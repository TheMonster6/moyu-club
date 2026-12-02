import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { connect } from 'node:net'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { unzipSync } from 'fflate'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'

const dist=resolve(process.env.MOYU_DIST || 'dist')
const database=await temporaryOffice('subpath-ui')
const app=makeServer({directory:database.directory,distribution:dist})
const {port:upstream}=await app.listen(0,'127.0.0.1')
const mounts=['/moyu/','/side-room/']
const hits=[],outside=[],sockets=new Set()
let disconnected=false,browser

// The outer HTTP server behaves like a host with its own unrelated root app.
// Both game mounts strip their prefix before forwarding HTTP and websocket
// requests. Host is preserved so the production same-origin checks still run.
const proxy=createServer((req,res)=>{
  const raw=req.url
  if(disconnected) {req.socket.destroy();return}
  if(raw==='/host-probe/') {
    res.writeHead(200,{'Content-Type':'text/html'})
    res.end('<!doctype html><link rel="icon" href="data:,"><title>host cache fixture</title>')
    return
  }
  if(raw==='/moyu') {res.writeHead(308,{Location:'/moyu/'});res.end();return}
  const prefix=mounts.find(p=>raw.startsWith(p))
  if(!prefix) {outside.push(raw);res.writeHead(404);res.end();return}
  hits.push(raw)
  const upstreamRequest=request({hostname:'127.0.0.1',port:upstream,path:'/'+raw.slice(prefix.length),method:req.method,headers:req.headers},inner=>{
    res.writeHead(inner.statusCode,inner.headers)
    inner.pipe(res)
  })
  upstreamRequest.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()})
  req.pipe(upstreamRequest)
})
proxy.on('upgrade',(req,peer,head)=>{
  const prefix=mounts.find(p=>req.url===p+'ws')
  if(!prefix || disconnected) {
    if(!disconnected) outside.push(req.url)
    peer.destroy();return
  }
  hits.push(req.url)
  const tunnel=connect(upstream,'127.0.0.1',()=>{
    const headers=[]
    for(let i=0;i<req.rawHeaders.length;i+=2) headers.push(req.rawHeaders[i]+': '+req.rawHeaders[i+1])
    tunnel.write('GET /ws HTTP/1.1\r\n'+headers.join('\r\n')+'\r\n\r\n')
    if(head.length) tunnel.write(head)
    peer.pipe(tunnel);tunnel.pipe(peer)
  })
  tunnel.on('error',()=>peer.destroy())
  peer.on('error',()=>tunnel.destroy())
  peer.once('close',()=>tunnel.destroy())
  tunnel.once('close',()=>peer.destroy())
})
proxy.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s))})
proxy.listen(0,'127.0.0.1')
await once(proxy,'listening')
const origin='http://127.0.0.1:'+proxy.address().port
const base=origin+mounts[0], sibling=origin+mounts[1]
const prefix=p=>'moyu:web-shell:'+encodeURIComponent(p)+':'
const hostCache='host:unrelated:cache', staleGame=prefix(mounts[0])+'old-test-entry', legacy='moyu-shell-unrelated-test'
const checks=[]
const ok=msg=>{checks.push(msg);console.log('PASS '+msg)}
async function prepareAccount() {
  const upstreamBase='http://127.0.0.1:'+upstream+'/api'
  const options=(body,token)=>({method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
  const account=await fetch(upstreamBase+'/register',options({username:'path_player',nickname:'子路径同事',password:'path-fixture-only'}))
  assert.equal(account.status,200)
  const {token,user}=await account.json()
  assert.equal((await fetch(upstreamBase+'/rooms',options({name:'前缀办公室'},token))).status,200)
  return user.id
}
async function inspectInstall(context,page,scope) {
  await page.waitForFunction(url=>navigator.serviceWorker.controller?.scriptURL===url+'sw.js',scope)
  const registration=await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;return r.scope})
  assert.equal(registration,scope)
  const cdp=await context.newCDPSession(page)
  try {
    const parsed=await cdp.send('Page.getAppManifest')
    assert.equal(parsed.url,scope+'manifest.webmanifest')
    assert.ok(!parsed.errors.some(e=>e.critical),JSON.stringify(parsed.errors))
    const m=JSON.parse(parsed.data)
    assert.equal(m.name,'摸鱼万岁')
    assert.equal(m.display,'standalone')
    assert.equal(new URL(m.start_url,parsed.url).href,scope)
    assert.equal(new URL(m.scope,parsed.url).href,scope)
    for(const icon of m.icons) assert.ok(new URL(icon.src,parsed.url).href.startsWith(scope))
    const {appId}=await cdp.send('Page.getAppId')
    assert.equal(appId,scope,'浏览器计算的安装身份应独立于其他路径')
  } finally {await cdp.detach()}
}
try {
  const id=await prepareAccount()
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',chromiumSandbox:true})
  const context=await browser.newContext({locale:'zh-CN',acceptDownloads:true})
  const probe=await context.newPage()
  await probe.goto(origin+'/host-probe/')
  await probe.evaluate(async names=>{
    for(const name of names) await (await caches.open(name)).put('/host-probe/marker',new Response('preserve'))
  },[hostCache,legacy,staleGame])
  await probe.goto(sibling)
  await inspectInstall(context,probe,sibling)
  const siblingCache=await probe.evaluate(async key=>(await caches.keys()).find(name=>name.startsWith(key)),prefix(mounts[1]))
  assert.ok(siblingCache)
  assert.ok(await probe.evaluate(name=>caches.has(name),staleGame),'同源兄弟应用不应清理主应用旧缓存')
  await probe.close()
  const page=await context.newPage()
  // Observe only the text the app supplies to the clipboard API.
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text=>{window.fixtureShareAddress=text},
    }})
  })
  const events=[],errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('websocket',ws=>ws.on('framereceived',frame=>{
    const item=JSON.parse(frame.payload.toString())
    if(item.type==='snapshot') events.push({url:ws.url(),room:item.room?.name,hasUser:item.members.some(m=>m.id===id)})
  }))
  await page.goto(origin+'/moyu')
  assert.equal(page.url(),base)
  await inspectInstall(context,page,base)
  const names=await page.evaluate(()=>caches.keys())
  assert.ok(names.includes(hostCache)&&names.includes(legacy)&&names.includes(siblingCache)&&!names.includes(staleGame))
  const current=names.find(name=>name.startsWith(prefix(mounts[0])))
  const files=await page.evaluate(async name=>(await (await caches.open(name)).keys()).map(req=>req.url),current)
  assert.ok(files.length>6 && files.every(url=>url.startsWith(base)))
  for(const file of ['index.html','manifest.webmanifest','icon-192.png','icon-512.png','runner.webp']) assert.ok(files.includes(base+file),file)
  assert.ok(files.some(url=>url.startsWith(base+'assets/')&&url.endsWith('.js')))
  assert.ok(files.some(url=>url.startsWith(base+'assets/')&&url.endsWith('.css')))
  ok('两个同源路径的安装身份、图标、资源和 SW 作用域互相独立，仅清理本作用域旧缓存')

  await page.getByRole('button',{name:'加入办公室',exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('用户名').fill('path_player')
  await dialog.getByLabel('密码').fill('path-fixture-only')
  const logged=page.waitForResponse(r=>r.url()===base+'api/login')
  await dialog.getByRole('button',{name:'登录办公室',exact:true}).click()
  assert.equal((await logged).status(),200)
  await page.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  await page.locator('.world canvas').waitFor()
  assert.ok(events.some(s=>s.url===base.replace('http:','ws:')+'ws'&&s.hasUser&&s.room==='前缀办公室'))
  ok('通过 /moyu/api 登录，经过真实 Upgrade 隧道在 /moyu/ws 收到本人房间快照')
  await page.getByRole('button',{name:/下载|安装/}).filter({visible:true}).first().click()
  await page.getByRole('button',{name:'复制当前服务器地址',exact:true}).click()
  assert.equal(await page.evaluate(()=>window.fixtureShareAddress),base)
  const link=page.getByRole('link',{name:/下载 ZIP/})
  assert.equal(await link.evaluate(a=>a.href),base+'downloads/moyu-portable.zip')
  const downloading=page.waitForEvent('download')
  await link.click()
  const download=await downloading
  assert.equal(download.url(),base+'downloads/moyu-portable.zip')
  const bytes=[]
  for await(const part of await download.createReadStream()) bytes.push(part)
  const entries=unzipSync(Buffer.concat(bytes))
  assert.ok(entries['start.mjs']&&entries['dist/sw.js']&&entries['dist/manifest.webmanifest'])
  ok('分享地址指向当前子路径，实际下载的完整 ZIP 包含独立启动器、公开游戏文件和可移植 PWA')

  disconnected=true
  await context.setOffline(true)
  await page.reload({waitUntil:'domcontentloaded'})
  await page.locator('.play-station-arcade').click()
  await page.locator('.play-station-arcade[aria-pressed=true]').waitFor()
  assert.equal(page.url(),base)
  assert.equal(await page.locator('.scenefooter').getByText(/实时已连接/).count(),0)
  assert.ok(hits.includes('/moyu/api/login')&&hits.includes('/moyu/ws')&&hits.includes('/moyu/downloads/moyu-portable.zip'))
  assert.deepEqual(outside,[],'应用请求泄漏到宿主根路径')
  assert.deepEqual(errors,[])
  ok('反代断开并关闭网络后，从原子路径重载离线预览、切换街机空间，全程无宿主根路径泄漏')
  console.log(JSON.stringify({browser:browser.version(),scope:base,siblingScope:sibling,cachedFiles:files.length,outside,checks}))
} catch(error) {
  console.error('本机反代请求记录',JSON.stringify({outside,recent:hits.slice(-15)}))
  throw error
} finally {
  await browser?.close()
  for(const socket of sockets) socket.destroy()
  await new Promise(done=>proxy.close(done))
  await app.close()
  await database.dispose()
}
