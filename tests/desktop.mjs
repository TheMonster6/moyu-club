import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {mkdtemp, mkdir, readFile, writeFile, realpath, readdir, stat, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve, join, dirname, basename, relative} from 'node:path'
import {createServer} from 'node:net'
import {_electron, chromium} from 'playwright'
import {makeServer} from '../server/index.mjs'

const executable = await realpath(process.argv[2] || 'release/win-unpacked/OffWorkRun.exe')
const output = resolve(process.argv[3] || 'output/playwright')
await mkdir(output, {recursive:true})
const profile = await mkdtemp(join(tmpdir(), 'offwork-desktop-'))
const other = makeServer({directory:join(profile, 'second-service')})
const {port:remotePort} = await other.listen(0)
const remote = 'http://127.0.0.1:' + remotePort
async function freePort() {
  const server = createServer()
  const port = await new Promise((done, fail) => {
    server.once('error',fail)
    server.listen(0,'127.0.0.1',() => done(server.address().port))
  })
  await new Promise(done => server.close(done))
  return port
}
const port = await freePort()
const local = 'http://127.0.0.1:' + port
let app, page, edge
const evidence = {executable, platform:process.platform, checks:[], errors:[]}
const check = label => {evidence.checks.push(label);console.log('PASS',label)}
async function hashFile(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}
async function inventory(directory) {
  const result={}
  for (const path of (await readdir(directory,{recursive:true,withFileTypes:true})).filter(e=>e.isFile())) {
    const file=join(path.parentPath,path.name)
    result[relative(directory,file)] = await hashFile(file)
  }
  return result
}
async function launch(origin) {
  app = await _electron.launch({
    executablePath:executable, timeout:35000, chromiumSandbox:true,
    env:{...process.env, OFFICE_LOCAL_PORT:String(port), OFFICE_USER_DATA_DIR:profile, OFFICE_SERVER_URL:''}
  })
  page = await app.firstWindow()
  await page.waitForURL(origin+'/', {timeout:30000})
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => evidence.errors.push(e.message))
  await page.locator('.world canvas').waitFor()
}
async function settings(){
  const opened = app.waitForEvent('window', {timeout:8000})
  await app.evaluate(({BrowserWindow}) => {
    const window=BrowserWindow.getAllWindows().find(w=>!w.isModal())
    window.focus()
    window.webContents.sendInputEvent({type:'keyDown',keyCode:'O',modifiers:['control','shift']})
    window.webContents.sendInputEvent({type:'keyUp',keyCode:'O',modifiers:['control','shift']})
  })
  const modal = await opened
  await modal.getByLabel('服务地址').waitFor()
  return modal
}
async function choose(modal, origin) {
  await modal.getByLabel('服务地址').fill(origin)
  await modal.getByRole('button',{name:'连接',exact:true}).click()
  await page.waitForURL(origin + '/')
  await page.locator('.world canvas').waitFor()
}
async function stop() {
  if (app) {await app.close(); app = null}
}
try {
  await launch(local)
  const runtime = await app.evaluate(({app,BrowserWindow}) => {
    const prefs=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return {packaged:app.isPackaged,electron:process.versions.electron,node:process.versions.node,
      version:app.getVersion(),sandbox:prefs.sandbox,contextIsolation:prefs.contextIsolation,nodeIntegration:prefs.nodeIntegration}
  })
  assert.equal(runtime.packaged,true)
  assert.ok(runtime.sandbox && runtime.contextIsolation && !runtime.nodeIntegration)
  Object.assign(evidence,{runtime,binarySha256:await hashFile(executable)})
  const installer=process.argv[4]
  if (installer) {
    evidence.installer={path:await realpath(installer),size:(await stat(installer)).size,sha256:await hashFile(installer)}
    const installedService=join(dirname(executable),'resources','office-service')
    const shipped=await inventory(join(installedService,'dist'))
    assert.deepEqual(shipped,await inventory(resolve('dist')))
    for (const file of (await readdir('server')).filter(f=>f.endsWith('.mjs'))) {
      assert.equal(await hashFile(join(installedService,'server',file)),await hashFile(join('server',file)),file)
    }
    evidence.rendererFiles=shipped
    check('已安装的前端与服务模块逐文件校验匹配整合构建')
  }
  check('已封装的 Electron 进程独立启动并开启渲染器沙盒')
  const api = async (route, body, token) => {
    const response=await fetch(local+'/api'+route,{method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
      body:body?JSON.stringify(body):undefined})
    const result=await response.json()
    assert.ok(response.ok,result.error)
    return result
  }
  const username='desktop-'+randomUUID().slice(0,8), password=randomUUID()
  const account=await api('/register',{username,nickname:'薄荷',password})
  await api('/rooms',{name:'薄荷编辑部'},account.token)
  await page.getByRole('button',{name:'加入办公室',exact:true}).click()
  await page.getByLabel('用户名').fill(username)
  await page.getByLabel('密码').fill(password)
  await page.getByRole('button',{name:'登录办公室',exact:true}).click()
  await page.locator('.scenefooter').getByText('实时已连接').waitFor()
  await page.getByRole('heading',{name:/薄荷编辑部/}).waitFor()
  await page.waitForFunction(()=>document.querySelector('.world canvas')?.dataset.actors==='1')
  await page.screenshot({path:join(output,'desktop-office.png')})
  const token=await page.evaluate(()=>localStorage.getItem('offwork.session.v1'))
  const me=await api('/me',null,token)
  const roomId=me.room.id
  check('安装版窗口通过本机子服务完成登录、进入办公室和 WebSocket 同步')
  const peerName='edge-'+randomUUID().slice(0,8), peerPass=randomUUID()
  const peer=await api('/register',{username:peerName,nickname:'小橘',password:peerPass})
  await api('/rooms/join',{code:me.room.code},peer.token)
  edge=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true})
  const web=await edge.newPage({viewport:{width:1280,height:850},locale:'zh-CN'})
  await web.goto(local)
  await web.getByRole('button',{name:'加入办公室',exact:true}).click()
  await web.getByLabel('用户名').fill(peerName)
  await web.getByLabel('密码').fill(peerPass)
  await web.getByRole('button',{name:'登录办公室',exact:true}).click()
  await web.locator('.scenefooter').getByText('实时已连接').waitFor()
  for (const client of [page,web]) {
    await client.waitForFunction(()=>document.querySelector('.world canvas')?.dataset.actors==='2')
    await client.getByRole('button',{name:'打开办公室聊天',exact:true}).click()
  }
  const fromBrowser='薄荷，去茶水间碰头吗？', fromDesktop='好呀，咖啡角见。'
  await web.getByLabel('消息内容').fill(fromBrowser)
  await web.getByRole('button',{name:'发送消息',exact:true}).click()
  await page.getByLabel('群聊消息').getByText(fromBrowser,{exact:true}).waitFor()
  await page.getByLabel('消息内容').fill(fromDesktop)
  await page.getByRole('button',{name:'发送消息',exact:true}).click()
  await web.getByLabel('群聊消息').getByText(fromDesktop,{exact:true}).waitFor()
  await page.screenshot({path:join(output,'desktop-cross-client.png')})
  await web.screenshot({path:join(output,'desktop-edge-client.png')})
  evidence.independentBrowser='Microsoft Edge '+edge.version()
  await edge.close()
  edge=null
  check('独立 Edge 与 Electron 分别登录两名用户、同屏显示两人并双向实时收发群聊')
  let modal=await settings()
  assert.equal(await modal.getByLabel('服务地址').inputValue(),local)
  await modal.screenshot({path:join(output,'desktop-settings.png')})
  await modal.getByLabel('服务地址').fill('https://127.0.0.1:1/')
  await modal.getByRole('button',{name:'连接',exact:true}).click()
  await modal.locator('output').getByText(/没有收到办公室服务响应/).waitFor()
  await choose(modal,remote)
  assert.equal(JSON.parse(await readFile(join(profile,'connection.json'),'utf8')).origin,remote)
  check('Ctrl+Shift+O 打开设置，错误地址可恢复，成功切换到第二个真实服务')
  await stop()
  const alive=await fetch(local+'/api/health',{signal:AbortSignal.timeout(1200)}).then(r=>r.ok,()=>false)
  assert.equal(alive,false)
  check('关闭桌面后，自有本机服务退出并释放端口')
  await launch(remote)
  check('重新启动后恢复上次选择的服务地址')
  modal=await settings()
  assert.equal(await modal.getByLabel('服务地址').inputValue(),remote)
  await choose(modal,local)
  await page.locator('.scenefooter').getByText('实时已连接').waitFor()
  const restored=await api('/me',null,token)
  assert.equal(restored.room.id,roomId)
  assert.equal(restored.user.id,me.user.id)
  assert.equal(restored.user.seat,0)
  assert.equal(await page.evaluate(()=>localStorage.getItem('offwork.session.v1')),token)
  check('切回重启后的本机服务，SQLite 身份、房间、工位与桌面会话全部恢复')
  assert.deepEqual(evidence.errors,[])
  evidence.passed=true
} catch(error) {
  evidence.passed=false
  evidence.failure=String(error)
  if(page && !page.isClosed()) await page.screenshot({path:join(output,'desktop-failure.png'),timeout:3000}).catch(()=>{})
  throw error
} finally {
  if (edge) await edge.close()
  await stop()
  await other.close()
  await writeFile(join(output,'desktop-test.json'),JSON.stringify(evidence,null,2))
  if(dirname(resolve(profile))===resolve(tmpdir()) && basename(profile).startsWith('offwork-desktop-')) {
    await rm(profile,{recursive:true,force:true,maxRetries:8,retryDelay:200}).catch(()=>{})
  }
}
