import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dist = resolve(project,process.env.MOYU_DIST || 'dist')
for (const file of ['index.html','sw.js','manifest.webmanifest']) {
  await stat(join(dist,file)).catch(()=>{throw new Error('请先构建含 PWA 的生产 dist，再运行便携版验收。')})
}
const systemTemp = await realpath(tmpdir())
const scratch = await mkdtemp(join(systemTemp,'moyu-portable-ui-'))
const extracted = join(scratch,'我的便携办公室')
const relativePath = relative(project,scratch)
assert.ok(relativePath.startsWith('..'+sep) || isAbsolute(relativePath),'应在项目外验证独立解压')
const data = await temporaryOffice('portable-source')
const source = makeServer({distribution:dist,directory:data.directory})
const { port:sourcePort } = await source.listen(0,'127.0.0.1')
const sourceUrl = 'http://127.0.0.1:'+sourcePort
let child, browser
function post(body) {
  return {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}
}
async function boot(port=0) {
  child = spawn(process.execPath,['start.mjs'],{
    cwd:extracted,windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{...process.env,HOST:'127.0.0.1',PORT:String(port),DATA_DIR:join(extracted,'data'),NODE_PATH:''},
  })
  return new Promise((resolveBoot,reject)=>{
    let output=''
    const timer=setTimeout(()=>reject(new Error('便携服务未在 12 秒内启动。'+output)),12000)
    child.once('error',e=>{clearTimeout(timer);reject(e)})
    child.once('exit',code=>{clearTimeout(timer);reject(new Error('便携服务退出 '+code+' '+output))})
    child.stderr.on('data',c=>{output+=c.toString()})
    child.stdout.on('data',c=>{
      output+=c.toString()
      const match=output.match(/http:\/\/127\.0\.0\.1:(\d+)/)
      if(match) {clearTimeout(timer);resolveBoot(Number(match[1]))}
    })
  })
}
async function stop() {
  if(!child) return
  if(child.exitCode===null && child.signalCode===null) {
    const exited=once(child,'exit')
    child.kill()
    await exited
  }
  child=undefined
}
async function signupOrLogin(page,register) {
  await page.getByRole('button',{name:'加入办公室',exact:true}).click()
  const dialog=page.getByRole('dialog')
  if(register) await dialog.getByRole('button',{name:'注册',exact:true}).click()
  await dialog.getByLabel('用户名').fill('portable_player')
  if(register) await dialog.getByLabel('昵称').fill('便携小鱼')
  await dialog.getByLabel('密码').fill('portable-only-test-12')
  const result=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/'+(register?'register':'login'))
  await dialog.getByRole('button',{name:register?'注册通行证':'登录办公室',exact:true}).click()
  const response=await result
  assert.equal(response.status(),200)
  return response.json()
}
try {
  const sentinel={username:'source_only_fixture',password:'source-fixture-only',nickname:'源服测试账户'}
  assert.equal((await fetch(sourceUrl+'/api/register',post(sentinel))).status,200)
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge',chromiumSandbox:true})
  const downloadContext=await browser.newContext({acceptDownloads:true,locale:'zh-CN'})
  const downloadPage=await downloadContext.newPage()
  await downloadPage.goto(sourceUrl)
  await downloadPage.getByRole('button',{name:/下载|安装/}).filter({visible:true}).first().click()
  const downloading=downloadPage.waitForEvent('download')
  const downloadLink=downloadPage.getByRole('link',{name:/下载 ZIP/})
  assert.equal(await downloadLink.evaluate(link=>link.href),sourceUrl+'/downloads/moyu-portable.zip')
  await downloadLink.click()
  const download=await downloading
  assert.match(download.url(),/\/downloads\/moyu-portable\.zip$/)
  const archive=join(scratch,'moyu-portable.zip')
  await download.saveAs(archive)
  assert.equal(await download.failure(),null)
  await downloadContext.close()

  const bytes=await readFile(archive)
  const entries=unzipSync(bytes)
  for(const name of ['start.mjs','启动摸鱼万岁.cmd','开始游戏.txt','server/index.mjs','dist/sw.js','dist/THIRD-PARTY.txt']) {
    assert.ok(entries[name], '便携包缺少 '+name)
  }
  assert.ok(Object.keys(entries).every(n=>!/(?:^|\/)(?:data|\.git)(?:\/|$)|\.sqlite(?:-|$)|(?:^|\/)\.env(?:\.|$)/i.test(n)))
  for(const [name,content] of Object.entries(entries)) {
    const out=resolve(extracted,name)
    assert.ok(out.startsWith(extracted+sep),'压缩包条目必须位于新的解压目录内')
    await mkdir(dirname(out),{recursive:true});await writeFile(out,content)
  }
  console.log('实际浏览器下载并独立解压成功。',JSON.stringify({bytes:bytes.length,files:Object.keys(entries).length,sha256:createHash('sha256').update(bytes).digest('hex')}))
  const port=await boot()
  const local='http://127.0.0.1:'+port
  assert.equal((await fetch(local+'/api/login',post(sentinel))).status,401,'源服账号不得出现在便携服务中')
  assert.equal((await fetch(local+'/downloads/moyu-portable.zip',{method:'HEAD'})).status,200)
  const context=await browser.newContext({locale:'zh-CN'})
  const page=await context.newPage()
  page.setDefaultTimeout(15000)
  await page.goto(local)
  const manifestPath=await page.locator('link[rel="manifest"]').getAttribute('href')
  const manifestUrl=new URL(manifestPath,local)
  const manifest=await (await fetch(manifestUrl)).json()
  assert.equal(manifest.name,'摸鱼万岁')
  assert.equal(manifest.display,'standalone')
  assert.equal(new URL(manifest.start_url,manifestUrl).href,local+'/')
  assert.equal(new URL(manifest.scope,manifestUrl).href,local+'/')
  for(const dimension of [192,512]) {
    const icon=manifest.icons.find(i=>i.sizes===dimension+'x'+dimension)
    assert.ok(icon)
    const png=Buffer.from(await (await fetch(new URL(icon.src,manifestUrl))).arrayBuffer())
    assert.equal(png.readUInt32BE(16),dimension);assert.equal(png.readUInt32BE(20),dimension)
  }
  await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/sw.js'))
  const fresh=await signupOrLogin(page,true)
  await page.getByLabel('办公室名称').fill('便携测试室')
  await page.getByRole('button',{name:'创建并进入',exact:true}).click()
  await page.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  const paths=await page.evaluate(async()=>{
    const names=await caches.keys()
    const result=[]
    for(const name of names) {
      const cache=await caches.open(name)
      for(const req of await cache.keys()) result.push(new URL(req.url).pathname)
    }
    return result
  })
  assert.ok(paths.includes('/index.html') && paths.includes('/manifest.webmanifest') && paths.some(p=>p.startsWith('/assets/')))
  const allowed=new Set(Object.keys(entries).filter(n=>n.startsWith('dist/')).map(n=>n.slice(4)))
  assert.ok(paths.every(p=>allowed.has(p)),'缓存包含公开构建文件以外的内容')
  console.log('新数据库独立注册建房；manifest 图标、SW 页面控制和缓存白名单通过。',JSON.stringify({cachedPublicFiles:paths.length}))

  await stop()
  await context.setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await page.locator('.play-dock').waitFor()
  await page.locator('.play-station-arcade').click()
  await page.getByRole('button',{name:'玩街机',exact:true}).waitFor()
  await page.locator('.play-station-office').click()
  await page.locator('.play-station-office[aria-pressed=true]').waitFor()
  assert.equal(await page.locator('.scenefooter').getByText(/实时已连接/).count(),0)
  console.log('已关停服务并断开网络，重新加载后仍能在演示空间切换场景。')
  await context.close()
  assert.equal(await boot(port),port)
  const returning=await browser.newPage({locale:'zh-CN'})
  await returning.goto(local)
  const old=await signupOrLogin(returning,false)
  assert.equal(old.user.id,fresh.user.id)
  assert.equal(old.room?.name,'便携测试室')
  await returning.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  console.log('重启独立解压版后，从无本地会话的浏览器登录原账号，办公室和实时连接均已恢复。')
} finally {
  await browser?.close()
  await stop()
  await source.close()
  await data.dispose()
  const owned=await realpath(scratch)
  assert.equal(dirname(owned),systemTemp)
  assert.match(basename(owned),/^moyu-portable-ui-[\w-]+$/)
  await rm(owned,{recursive:true,force:true})
}
