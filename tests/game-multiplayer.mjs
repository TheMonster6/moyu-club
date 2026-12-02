import assert from 'node:assert/strict'
import {mkdir, writeFile, readFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {chromium} from 'playwright'
import {WebSocket} from 'ws'
import {makeServer} from '../server/index.mjs'
import {temporaryOffice} from './temp-office.mjs'

const distribution=resolve(process.env.GAME_DIST || 'dist')
const output=resolve(process.env.GAME_EVIDENCE || 'output/playwright')
const scratch=await temporaryOffice('dual-edge-play')
const service=makeServer({directory:scratch.directory, distribution})
const {port}=await service.listen(0,'127.0.0.1')
const base='http://127.0.0.1:'+port
await mkdir(output,{recursive:true})
const report={checks:[],events:[],errors:[],bundle:(await readFile(join(distribution,'index.html'),'utf8')).match(/assets\/[^"]+\.js/)?.[0]}
let browser, peerBrowser, phase, a, b
async function api(route,token,body) {
  const response=await fetch(base+'/api'+route,{method:body?'POST':'GET',
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined})
  const value=await response.json()
  assert.ok(response.ok,route+' '+value.error)
  return value
}
async function until(fn, label, timeout=15000) {
  const end=Date.now()+timeout
  while (!await fn()) {
    if(Date.now()>=end) throw Error(label)
    await sleep(30)
  }
}
function passed(label) {report.checks.push(label); console.log('PASS',label)}
async function createAccount(username,nickname) {
  const password='only-for-this-test'
  return {...await api('/register',null,{username,nickname,password}),username,nickname,password}
}
// Publish a starting pose with the normal protocol. Each actual game action below goes through its UI.
async function startingPosition(account,x) {
  await api('/shift',account.token,{mode:'working'})
  const socket=new WebSocket(base.replace('http:','ws:')+'/ws')
  try {
    const ready=new Promise((done,fail)=>{
      socket.on('message',raw=>{if(JSON.parse(raw).type==='snapshot')done()})
      socket.on('error',fail)
    })
    socket.on('open',()=>socket.send(JSON.stringify({type:'auth',token:account.token})))
    await ready
    socket.send(JSON.stringify({type:'pose',x,z:4.65,angle:0,action:'idle',space:'office',spaceVersion:0}))
    await until(async()=>(await api('/me',account.token)).user.pose?.x===x,'无法预置测试角色')
  } finally {
    const closed=new Promise(done=>socket.once('close',done))
    socket.close();await closed
  }
}
async function openClient(account, engine) {
  const ctx=await engine.newContext({locale:'zh-CN',viewport:{width:1440,height:950}})
  const page=await ctx.newPage(),events=[]
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('websocket',ws=>ws.on('framereceived',frame=>{
    const event=JSON.parse(frame.payload.toString())
    if(['play','member','snapshot'].includes(event.type) || (event.type==='pose'&&event.action==='game'))events.push(event)
  }))
  await page.goto(base)
  await page.locator('.join').click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('用户名').fill(account.username)
  await dialog.getByLabel('密码').fill(account.password)
  const [login]=await Promise.all([
    page.waitForResponse(r=>r.url()===base+'/api/login'),
    dialog.getByRole('button',{name:'登录办公室',exact:true}).click(),
  ])
  const {token}=await login.json()
  await page.locator('.scenefooter').getByText('实时已连接').waitFor()
  return {page,token,id:account.user.id,name:account.nickname,events,dock:page.locator('.play-dock')}
}
async function actors(client,n,space='office') {
  await client.page.waitForFunction(({n,space})=>{
    const world=document.querySelector('.world canvas')
    return world?.dataset.actors===String(n) && world.dataset.space===space
  },{n,space})
}
function bubble(client,id){return client.page.locator('[data-prank-person="'+id+'"]')}
async function perform(kind, trigger, from=a, to=b) {
  phase=kind
  const [response]=await Promise.all([
    from.page.waitForResponse(r=>r.url()===base+'/api/play'&&r.request().method()==='POST'),
    trigger(),
  ])
  const data=await response.json()
  assert.ok(response.ok(),kind+' '+data.error)
  const {item}=data
  assert.equal(item.kind,kind);assert.equal(item.from,from.id);assert.equal(item.to,to.id)
  await until(()=>[a,b].every(c=>c.events.some(e=>e.type==='play'&&e.item.id===item.id)),'两个客户端未收到同一互动')
  await Promise.all([a,b].map(c=>bubble(c,to.id).first().waitFor({state:'visible',timeout:3500})))
  report.events.push({id:item.id,kind:item.kind,combo:item.combo,space:item.space,receivedByBoth:true})
  return item
}
async function pairedShot() {
  for(const c of [a,b]) {
    await bubble(c,a.id).filter({hasText:'#！'}).first().waitFor({timeout:2500})
    await bubble(c,b.id).filter({hasText:'💢'}).first().waitFor({timeout:2500})
  }
  const captures=await Promise.all([a,b].map((c,i)=>c.page.locator('.world').screenshot({
    path:join(output,'game-argue-'+(i+1)+'.png')})))
  const contact=await browser.newPage({viewport:{width:1460,height:540}})
  try {
    await contact.setContent('<style>*{box-sizing:border-box}body{margin:0;padding:16px;display:flex;gap:12px;background:#eee8d8;color:#274c38;font:16px system-ui}figure{flex:1;margin:0}b{display:block;margin:0 0 8px}img{width:100%;height:auto;border-radius:10px}</style>')
    await contact.evaluate(frames=>{
      for(const f of frames) {
        const figure=document.createElement('figure'),label=document.createElement('b'),img=document.createElement('img')
        label.textContent=f.name+' 的客户端';img.src='data:image/png;base64,'+f.png
        figure.append(label,img);document.body.appendChild(figure)
      }
    },captures.map((png,i)=>({name:[a,b][i].name,png:png.toString('base64')})))
    await contact.locator('img').evaluateAll(images=>Promise.all(images.map(i=>i.decode())))
    await contact.locator('body').screenshot({path:join(output,'game-dual-argue.png')})
  } finally {await contact.close()}
}
async function changeSpace(client,name,space) {
  const [response]=await Promise.all([client.page.waitForResponse(r=>r.url()===base+'/api/space'),
    client.page.getByRole('group',{name:'切换空间'}).getByRole('button',{name,exact:true}).click()])
  assert.ok(response.ok());assert.equal((await response.json()).user.space,space)
}
try {
  const launch={channel:process.env.BROWSER_CHANNEL||'msedge',headless:true,chromiumSandbox:true}
  browser=await chromium.launch(launch)
  peerBrowser=await chromium.launch(launch)
  report.edge=browser.version()
  report.clients='两份独立 Edge 进程、两个空白浏览器配置和各自的登录会话'
  phase='登录与独立会话'
  const [aa,bb]=await Promise.all([createAccount('play-summer','夏至'),createAccount('play-peach','蜜桃')])
  const {room}=await api('/rooms',aa.token,{name:'游戏联机内测'})
  await api('/rooms/join',bb.token,{code:room.code})
  await Promise.all([startingPosition(aa,.2),startingPosition(bb,2)])
  ;[a,b]=await Promise.all([openClient(aa,browser),openClient(bb,peerBrowser)])
  await Promise.all([actors(a,2),actors(b,2)])
  assert.notEqual(a.token,b.token);assert.notEqual(a.id,b.id)
  passed('两份独立 Edge 会话真实登录，同一办公室显示两个角色')
  phase='互动授权'
  assert.equal(await b.dock.getByLabel('允许被逗').isChecked(),true)
  await b.dock.getByLabel('允许被逗').uncheck()
  await until(async()=>!(await a.dock.locator('.play-target option[value="'+b.id+'"]:enabled').count()),'关闭后仍可选择真人同事')
  const scene=a.page.locator('.world canvas')
  await scene.focus();await a.page.keyboard.press('j');await sleep(450)
  assert.ok(!b.events.some(e=>e.type==='play'&&e.item.to===b.id))
  await Promise.all([a,b].map(c=>c.dock.getByLabel('允许被逗').check()))
  await a.dock.getByLabel('互动对象').selectOption(b.id)
  passed('关闭互动时 J 不触发对方反应，双方在界面主动开启后同步')
  phase='近距离连击'
  await scene.focus()
  const first=await perform('tap',()=>a.page.keyboard.press('j'))
  assert.equal(first.combo,1)
  await sleep(395)
  const second=await perform('tap',()=>a.page.locator('.world button').filter({hasText:b.name}).dblclick({delay:55}))
  assert.equal(second.combo,2)
  passed('J 与双击同事触发同一组近距离连击，双方收到相同事件 ID')
  for(const kind of ['paper','tomato','argue']) {
    await sleep(400)
    await perform(kind,()=>a.dock.locator('.play-move-'+kind).click())
  }
  await pairedShot()
  passed('纸团、番茄、双方斗嘴均由真实 UI 触发，两端显示反应')
  phase='不同空间'
  await changeSpace(b,'茶水间','pantry')
  await Promise.all([actors(a,1),actors(b,1,'pantry')])
  assert.equal(await a.dock.locator('.play-target option[value="'+b.id+'"]').count(),0)
  const before=b.events.filter(e=>e.type==='play').length
  await scene.focus();await a.page.keyboard.press('j');await sleep(400)
  assert.equal(b.events.filter(e=>e.type==='play').length,before)
  assert.ok(a.events.some(e=>e.type==='member'&&e.user.id===b.id&&e.user.space==='pantry'))
  await changeSpace(a,'茶水间','pantry')
  await Promise.all([actors(a,2,'pantry'),actors(b,2,'pantry')])
  await a.dock.getByLabel('互动对象').selectOption(b.id)
  await perform('paper',()=>a.dock.locator('.play-move-paper').click())
  passed('各空间正确隔离，转入同一茶水间后立即恢复双人互动')
  phase='托管与手动接管'
  await a.dock.getByRole('button',{name:'角色托管',exact:true}).click()
  await until(async()=>(await api('/me',a.token)).user.playPrefs.autopilot,'未启用托管')
  await actors(a,1,'office')
  await a.dock.locator('.play-pilot-status').getByText('码字').waitFor()
  await a.dock.getByRole('button',{name:'举手跑',exact:true}).click()
  await a.dock.locator('.play-pilot-status').getByText('手动操作中').waitFor()
  await until(async()=>(await api('/me',a.token)).user.pose?.action==='happyRun','手动动作没有打断当前托管行程')
  await a.dock.getByRole('button',{name:'我来接管',exact:true}).click()
  await until(async()=>!(await api('/me',a.token)).user.playPrefs.autopilot,'接管未终止托管')
  await a.dock.getByRole('button',{name:'角色托管',exact:true}).waitFor()
  passed('托管从茶水间到工位，手动举手跑中断当前行程，明确接管后服务端关闭托管')
  phase='双人街机厅'
  await Promise.all([a,b].map(c=>changeSpace(c,'游戏休息区','arcade')))
  await Promise.all([actors(a,2,'arcade'),actors(b,2,'arcade')])
  await b.dock.getByRole('button',{name:'玩街机',exact:true}).click()
  await until(()=>a.events.some(e=>e.type==='pose'&&e.id===b.id&&e.space==='arcade'&&e.action==='game'),'对方未观察到街机动作',25000)
  await a.page.locator('.world').screenshot({path:join(output,'game-arcade-online.png')})
  passed('两人进入街机厅，玩家走到机器前玩街机，另一端收到同空间的动作')
  assert.deepEqual(report.errors,[])
  report.passed=true
} catch(error) {
  report.passed=false;report.failure=phase+' / '+error.message
  if(a) await a.page.screenshot({path:join(output,'game-multiplayer-failure.png')}).catch(()=>{})
  throw error
} finally {
  await peerBrowser?.close()
  await browser?.close()
  await service.close()
  await scratch.dispose()
  await writeFile(join(output,'game-multiplayer.json'),JSON.stringify(report,null,2)+'\n')
}
