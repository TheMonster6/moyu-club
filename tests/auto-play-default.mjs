import assert from 'node:assert/strict'
import { mkdir,readFile,writeFile } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { AI_SEATS } from '../shared/ai-office.mjs'
import { reactionAt } from '../shared/prank-rules.mjs'

const dist=resolve(process.env.MOYU_DIST || 'dist')
const output=resolve(process.env.MOYU_EVIDENCE || 'output/playwright')
await mkdir(output,{recursive:true})
const scratch=await temporaryOffice('default-player-tools')
const service=makeServer({directory:scratch.directory,distribution:dist})
const {port}=await service.listen(0,'127.0.0.1')
const base='http://127.0.0.1:'+port
const report={passed:false,checks:[],actions:[],errors:[],bundle:(await readFile(join(dist,'index.html'),'utf8')).match(/assets\/[^"]+\.js/)?.[0]}
let aBrowser,bBrowser
const ok=s=>{report.checks.push(s);console.log('PASS '+s)}
async function until(fn,label,ms=14000){
  const end=Date.now()+ms
  while(!await fn()){if(Date.now()>=end) throw Error(label);await delay(40)}
}
async function api(route,token,body,expected=200){
  const response=await fetch(base+'/api'+route,{method:body?'POST':'GET',headers:{
    'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined})
  const data=await response.json()
  assert.equal(response.status,expected,route+' '+(data.error||''))
  return data
}
const password='default-play-fixture'
async function account(username,nickname){
  const {user,token}=await api('/register',null,{username,nickname,password})
  return {username,id:user.id,token}
}
// Start next to the third AI's workbench via the normal pose channel. This
// peer stays at its desk for the first two minutes of a new office session.
async function position(account,x,z){
  await api('/shift',account.token,{mode:'working'})
  const ws=new WebSocket(base.replace('http:','ws:')+'/ws')
  try{
    await new Promise((done,fail)=>{
      ws.once('error',fail);ws.once('open',()=>ws.send(JSON.stringify({type:'auth',token:account.token})))
      ws.on('message',raw=>{if(JSON.parse(raw).type==='snapshot')done()})
    })
    ws.send(JSON.stringify({type:'pose',x,z,angle:0,action:'idle',space:'office',spaceVersion:0}))
    await until(async()=>Math.abs((await api('/me',account.token)).user.pose?.x-x)<.001,'初始角色位置未保存')
  } finally {
    const closed=new Promise(done=>ws.once('close',done));ws.close();await closed
  }
}
async function login(engine,account){
  const page=await engine.newPage({locale:'zh-CN',viewport:{width:1420,height:900}}), events=[]
  page.setDefaultTimeout(14000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('websocket',ws=>ws.on('framereceived',f=>{
    const e=JSON.parse(f.payload.toString());if(e.type==='play')events.push(e.item)
  }))
  await page.goto(base)
  await page.locator('.join').click()
  const d=page.getByRole('dialog')
  await d.getByLabel('用户名').fill(account.username)
  await d.getByLabel('密码').fill(password)
  const auth=page.waitForResponse(r=>r.url()===base+'/api/login')
  await d.getByRole('button',{name:'登录办公室',exact:true}).click()
  const {token}=await (await auth).json()
  await page.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  return {...account,token,page,events,dock:page.locator('.play-dock'),target:page.getByLabel('互动对象')}
}
async function play(actor,id,kind,all,trigger){
  await delay(410)
  await actor.target.selectOption(id)
  const [res]=await Promise.all([
    actor.page.waitForResponse(r=>r.url()===base+'/api/play'),
    trigger?trigger():actor.dock.locator('.play-move-'+kind).click(),
  ])
  const data=await res.json()
  assert.ok(res.ok(),kind+' '+data.error)
  const item=data.item
  assert.deepEqual([item.from,item.to,item.kind],[actor.id,id,kind])
  await until(()=>all.every(c=>c.events.some(e=>e.id===item.id)),'两个客户端未收到同一互动 ID')
  const level=reactionAt(item.reaction,item.at).level
  // The squeaky duck makes a sound in its holder's hand. All other
  // interactions show at least one bubble at the recipient.
  const bubbleOwner=kind==='squeak'?actor.id:id
  await Promise.all(all.flatMap(c=>[
    c.page.locator('.world [data-person-id="'+id+'"][data-reaction="'+level+'"]').waitFor({timeout:4500}),
    c.page.locator('.world [data-prank-person="'+bubbleOwner+'"][data-prank-kind="'+kind+'"]').first().waitFor({timeout:3500}),
    ...(kind==='argue'?[c.page.locator('.world [data-prank-person="'+actor.id+'"][data-prank-kind="argue"]').first().waitFor({timeout:3500})]:[]),
  ]))
  if(kind==='argue') await all[1].page.locator('.world').screenshot({path:join(output,'auto-play-ai-argue-observer.png')})
  report.actions.push({id:item.id,kind,to:id,level})
  return {item,level}
}
try {
  const launch={channel:process.env.BROWSER_CHANNEL||'msedge',chromiumSandbox:true}
  ;[aBrowser,bBrowser]=await Promise.all([chromium.launch(launch),chromium.launch(launch)])
  const [aa,bb]=await Promise.all([account('default_sky','晴空'),account('default_rain','小雨')])
  const {room}=await api('/rooms',aa.token,{name:'真人与 AI 工具箱'})
  await api('/rooms/join',bb.token,{code:room.code})
  const desk=AI_SEATS[2]
  await Promise.all([position(aa,desk.x+.63,desk.z+.16),position(bb,desk.x-.91,desk.z+.28)])
  const [a,b]=await Promise.all([login(aBrowser,aa),login(bBrowser,bb)])
  const all=[a,b]
  await Promise.all(all.map(c=>c.page.locator('.world canvas[data-actors="2"]').waitFor()))
  for(const c of all) assert.equal(await c.dock.getByLabel('允许被逗').isChecked(),true)
  const allies=(await api('/room',a.token)).bots
  assert.equal(allies.length,3)
  const ai=allies.find(x=>x.seat===desk.id)
  const ids=allies.map(x=>x.id)
  await until(async()=>(await a.target.locator('optgroup[label="AI 同事"] option:enabled').count())===3,'三个 AI 没有同时进入当前空间的目标列表',60000)
  for(const id of [b.id,...ids]) {
    await a.target.selectOption(id)
    assert.equal(await a.target.inputValue(),id)
    assert.equal(await a.dock.locator('.play-move:not([disabled])').count(),8)
    if(id!==b.id) {
      assert.match(await a.target.locator('option:checked').innerText(),/AI/)
      await a.dock.locator('.play-ai-label').waitFor()
    }
  }
  ok('双方首次进入即开启互动；一名真人及三位明确标记的 AI 均可选，同空间办公室八个动作可用')
  await play(a,b.id,'tap',all)
  await Promise.all(all.map(c=>c.target.selectOption(ai.id)))
  const actorLabel=a.page.locator('.world [data-person-id="'+ai.id+'"][data-kind="ai"]')
  const first=await play(a,ai.id,'tap',all,async()=>{
    await a.page.locator('.world canvas').focus()
    await a.page.keyboard.press('j')
  })
  assert.equal(first.level,'startled')
  const repeat=await play(a,ai.id,'tap',all,()=>actorLabel.dblclick({delay:40}))
  assert.equal(repeat.level,'annoyed')
  assert.ok(repeat.item.combo>=2)
  await play(a,ai.id,'paper',all)
  const power=await play(a,ai.id,'unplug',all)
  assert.equal(power.level,'angry')
  for(const c of all) {
    await c.page.waitForFunction(seat=>{
      const data=document.querySelector('.world canvas')?.dataset
      return data?.aiMonitorPower?.[seat-24]==='0'&&data?.screenOffSeats?.split(',').includes(String(seat))
    },ai.seat,{timeout:4000})
    await c.dock.locator('.play-reaction[data-level="angry"] .play-ai-label').waitFor()
  }
  await Promise.all(all.map((c,i)=>c.page.locator('.world').screenshot({path:join(output,'auto-play-ai-power-'+(i+1)+'.png')})))
  ok('真人按钮、对 AI 的 J 和双击命中正确对象；两端收到相同连击和生气反馈，AI 自己的虚拟显示器同步熄灭')
  assert.equal((await play(a,ai.id,'tea',all)).level,'annoyed')
  for(const kind of ['tomato','sticky','squeak','argue']) await play(a,ai.id,kind,all)
  let calm=false
  for(let i=0;i<3&&!calm;i++) calm=(await play(a,ai.id,'tea',all)).level==='calm'
  assert.equal(calm,true)
  await Promise.all(all.map(c=>c.page.waitForFunction(seat=>document.querySelector('.world canvas')?.dataset.aiMonitorPower?.[seat-24]==='1',ai.seat)))
  ok('八种工具都实际命中 AI，奶茶逐步缓和 AI 情绪，两个客户端显示屏幕恢复')

  await b.dock.getByLabel('允许被逗').uncheck()
  await until(async()=>!(await a.target.locator('option[value="'+b.id+'"]:enabled').count()),'主动关闭后该真人仍可选')
  await api('/play',a.token,{to:b.id,kind:'tap',space:'office'},403)
  await play(b,ai.id,'tea',all)
  await a.page.getByTitle('成员列表',{exact:true}).click()
  const row=a.page.locator('.ow-ai-person[data-bot-id="'+ai.id+'"]')
  assert.equal(await row.getByRole('button').count(),1)
  assert.match(await row.getByRole('button').innerText(),/去看看/)
  await a.page.locator('.drawerTabs').getByTitle('办公室聊天',{exact:true}).click()
  assert.equal(await a.page.getByLabel('聊天频道').locator('option[value="'+ai.id+'"]').count(),0)
  const denied=await fetch(base+'/api/messages',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token},body:JSON.stringify({to:ai.id,text:'测试私聊限制'})})
  assert.ok([400,403,404].includes(denied.status))
  ok('真人随时退出，服务拒绝对其命中；AI 继续可互动，名册和聊天入口没有 AI 私聊，直接请求也被拒绝')
  assert.deepEqual(report.errors,[]);report.passed=true
} catch(e) {
  report.failure=e.message;throw e
} finally {
  await Promise.all([aBrowser?.close(),bBrowser?.close()])
  await service.close();await scratch.dispose()
  await writeFile(join(output,'auto-play-default.json'),JSON.stringify(report,null,2)+'\n')
}
