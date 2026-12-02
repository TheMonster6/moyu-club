import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { OrthographicCamera, Vector3 } from 'three'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'

const target=process.env.MOYU_REMOTE_QA_URL
let remote,qaToken
if(target) {
  if(!/^https:\/\/114\.215\.255\.8\/moyu\/__verify-[a-f0-9]+\/$/.test(target) || new URL(target).href!==target)
    throw Error('远端验收必须使用指定主机的临时 __verify-<hex>/ 路径')
  remote=new URL(target)
  qaToken=process.env.MOYU_QA_TOKEN
  // An unquoted RFC 6265 cookie value: reject invalid bytes before they reach
  // an HTTP client whose diagnostic might include the original header.
  if(!qaToken || !/^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]+$/.test(qaToken))
    throw Error('临时验收需要有效的 MOYU_QA_TOKEN')
}
const dist=resolve(process.env.MOYU_DIST || 'dist')
const out=resolve(process.env.MOYU_EVIDENCE || 'output/playwright')
await mkdir(out,{recursive:true})
const scratch=remote?null:await temporaryOffice('colleagues')
const service=scratch?makeServer({directory:scratch.directory,distribution:dist}):null
const base=remote?remote.href.slice(0,-1):'http://127.0.0.1:'+(await service.listen(0,'127.0.0.1')).port
const sessionKey=(remote?.pathname || '')+'offwork.session.v1'
const accountSuffix=remote?'_'+randomUUID().slice(0,8):''
const password=remote?randomUUID():'local-colleagues-1'
const report={checks:[],errors:[],passed:false,bundle:remote?null:(await readFile(join(dist,'index.html'),'utf8')).match(/assets\/[^"]+\.js/)?.[0]}
const safeMessage=e=>qaToken?String(e).replaceAll(qaToken,'[redacted]'):String(e)
let browser,guestBrowser,a,b
const btn=(p,name)=>p.getByRole('button',{name,exact:true})
const person=(p,id)=>p.page.locator('.world [data-person-id="'+id+'"]')
const member=(p,id)=>p.page.locator('.ow-person[data-member-id="'+id+'"]')
const ok=s=>{report.checks.push(s);console.log('PASS '+s)}
async function until(fn,message,ms=16000) {
  const end=Date.now()+ms
  while(!await fn()){if(Date.now()>end) throw Error(message);await delay(60)}
}
async function contextFor(engine) {
  const ctx=await engine.newContext({locale:'zh-CN',viewport:{width:1380,height:900},...(remote?{serviceWorkers:'block'}:{})})
  if(!remote) return ctx
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url())
    if(url.origin!==remote.origin || !url.pathname.startsWith(remote.pathname)) {
      await route.abort('blockedbyclient');return
    }
    if(req.method()==='GET'||req.method()==='HEAD') {await route.continue();return}
    // Do not allow a temporary endpoint to redirect a state-changing QA
    // request to any other database, even elsewhere on the same origin.
    let response
    try {
      response=await route.fetch({maxRedirects:0})
      if(response.status()>=300 && response.status()<400) await route.abort('blockedbyclient')
      else await route.fulfill({response})
    } catch {
      // The browser may have disconnected mid-request. Some lower-level HTTP
      // errors include request headers, so report failure via the page only.
      await route.abort('failed').catch(()=>{})
    } finally {await response?.dispose()}
  })
  await ctx.routeWebSocket(url=>url.href!==base.replace(/^https:/,'wss:')+'/ws',ws=>ws.close())
  return ctx
}
async function attach(ctx) {
  if(remote) {
    try {
      await ctx.addCookies([{name:'moyu_qa',value:qaToken,domain:remote.hostname,path:remote.pathname,
        secure:true,httpOnly:true,sameSite:'Strict'}])
    } catch { throw Error('无法设置临时验收 cookie') }
  }
  const page=await ctx.newPage(), events=[]
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>report.errors.push(safeMessage(e.message)))
  page.on('websocket',ws=>ws.on('framereceived',frame=>{
    const msg=JSON.parse(frame.payload.toString())
    if(['snapshot','bots','pose','member'].includes(msg.type))events.push(msg)
  }))
  await page.goto(base+'/')
  if(remote) assert.equal(page.url(),remote.href,'初始页面必须保留临时前缀')
  return {page,ctx,events}
}
async function register(p,username,nickname) {
  await p.page.locator('.join').click()
  const d=p.page.getByRole('dialog')
  await btn(d,'注册').click()
  await d.getByLabel('用户名').fill(username+accountSuffix)
  await d.getByLabel('昵称').fill(nickname)
  await d.getByLabel('密码').fill(password)
  const done=p.page.waitForResponse(r=>r.url()===base+'/api/register')
  await btn(d,'注册通行证').click()
  const response=await done
  assert.equal(response.status(),200)
  const {user,token}=await response.json()
  p.id=user.id;p.token=token
}
async function openRoster(p) {
  if(!await p.page.locator('.ow-people').isVisible()) await p.page.getByTitle('成员列表',{exact:true}).click()
  await p.page.locator('.ow-people').waitFor()
}
const closeRoster=p=>p.page.getByTitle('关闭面板').click()
const online=p=>p.page.locator('.scenefooter').getByText(/实时已连接/).waitFor()
async function stats(p,total,onlineCount) {
  await p.page.locator('.ow-human-count[data-total="'+total+'"][data-online="'+onlineCount+'"]').waitFor()
  assert.equal(await p.page.locator('.ow-person[data-member-id]').count(),total)
  assert.equal(await p.page.locator('.ow-ai-person[data-bot-id]').count(),3)
}

// Derive the initial ortho projection from its real canvas size. Before
// clicking, the player's visible hover hint must identify the intended desk.
async function clickDesk(p,seat) {
  const page=p.page
  await page.getByRole('button',{name:'复位视角',exact:true}).click()
  const canvas=page.locator('.world canvas')
  await canvas.scrollIntoViewIfNeeded()
  const rect=await canvas.boundingBox(),ratio=rect.width/rect.height
  const height=Math.max(23.2,33.2/ratio)
  const cam=new OrthographicCamera(-height*ratio/2,height*ratio/2,height/2,-height/2,.1,150)
  cam.position.set(16.8,23.53,27.8-5.75)
  cam.lookAt(0,1.33,-5.75);cam.updateMatrixWorld()
  const bench=Math.floor(seat/2),sign=seat%2?-1:1
  const x=-6.65+bench%3*2.75,z=-2.52+Math.floor(bench/3)*4.59+sign*.74
  const suffix=String(seat+1).padStart(2,'0')
  for(const dz of [0,-.2,.16,.4]) for(const dx of [0,-.4,.4,-.8,.8]) {
    const v=new Vector3(x+dx,.78,z+dz*sign).project(cam)
    const at={x:rect.x+(v.x*.5+.5)*rect.width,y:rect.y+(.5-v.y*.5)*rect.height}
    await page.mouse.move(at.x,at.y)
    const hint=page.locator('.world [role=tooltip]')
    if(await hint.isVisible() && (await hint.innerText()).trim().endsWith(suffix)) {
      const tooltip=await hint.innerText()
      await page.mouse.click(at.x,at.y)
      return {...at,seat,tooltip}
    }
  }
  throw Error('真实鼠标探测未命中目标桌椅 '+suffix)
}

try {
  const launch={channel:process.env.BROWSER_CHANNEL||'msedge',chromiumSandbox:true}
  browser=await chromium.launch(launch)
  guestBrowser=await chromium.launch(launch)
  a=await attach(await contextFor(browser))
  if(remote) report.bundle=await a.page.locator('script[type=module][src]').first().getAttribute('src')
  await register(a,'colleague_host','小樱')
  let d=a.page.getByRole('dialog')
  await d.getByLabel('办公室名称').fill('橙花小组')
  const created=a.page.waitForResponse(r=>r.url()===base+'/api/rooms')
  await btn(d,'创建并进入').click()
  const {user:host}=await (await created).json()
  await online(a)
  const origin=await a.page.evaluate(()=>performance.timeOrigin)
  await btn(a.page,'邀请同事').click()
  const code=await a.page.locator('.inviteline b').innerText()
  await btn(a.page.getByRole('dialog'),'关闭').click()
  await openRoster(a);await stats(a,1,1)
  ok('第一位真人通过界面建房并在线；名册为 1 名真人与独立的 3 位 AI')

  b=await attach(await contextFor(guestBrowser))
  await register(b,'colleague_guest','阿楠')
  d=b.page.getByRole('dialog')
  await btn(d,'邀请码加入').click()
  await d.getByLabel('办公室邀请码').fill(code)
  await btn(d,'加入办公室').click()
  await online(b)
  await stats(a,2,2)
  await member(a,b.id).locator('[aria-expanded]').click()
  assert.ok(await btn(member(a,b.id),'私聊').isEnabled())
  await openRoster(b);await stats(b,2,2)
  assert.equal(await member(a,b.id).getAttribute('data-presence'),'here')
  assert.equal(await member(b,a.id).getAttribute('data-presence'),'here')
  const rosterA=a.page.locator('.ow-ai-person'), rosterB=b.page.locator('.ow-ai-person')
  const ids=await rosterA.evaluateAll(rows=>rows.map(r=>r.dataset.botId).sort())
  assert.deepEqual(ids,await rosterB.evaluateAll(rows=>rows.map(r=>r.dataset.botId).sort()))
  for(const id of ids) {
    const row=a.page.locator('[data-bot-id="'+id+'"]')
    assert.equal(await row.getByRole('button').count(),1)
    assert.match(await row.getByRole('button').innerText(),/去看看/)
    assert.match(await row.innerText(),/AI/)
    const peerRow=b.page.locator('[data-bot-id="'+id+'"]')
    await until(async()=>{
      const [first,second]=await Promise.all([row.innerText(),peerRow.innerText()])
      return first===second
    },'同一个 AI 在两个名册中的位置、名称和当前活动不一致')
  }
  await a.page.locator('.drawer').screenshot({path:join(out,'colleagues-roster.png')})
  await Promise.all([closeRoster(a),closeRoster(b)])
  await Promise.all([person(a,b.id).waitFor(),person(b,a.id).waitFor()])
  assert.equal(await a.page.evaluate(()=>performance.timeOrigin),origin)
  ok('房主保持原文档，访客稍后通过邀请码加入后，双方见到同空间真人头顶；AI 独立列名且只有查看操作')

  const start=b.events.length
  report.hit=await clickDesk(a,host.seat)
  const motions=()=>b.events.slice(start).filter(e=>e.type==='pose'&&e.id===a.id)
  await until(()=>motions().some(e=>e.action==='type'),'访客未接到实际桌面点击引发的码字动作',65000)
  report.actions=[...new Set(motions().map(e=>e.action))]
  assert.ok(report.actions.some(s=>s==='walk'||s==='happyWalk'),'缺少真实走近工位的动作')
  assert.ok(report.actions.includes('sit'),'缺少坐下过渡')
  await Promise.all([a,b].map(p=>p.page.locator('.world [data-person-id="'+a.id+'"][data-action="type"]').waitFor()))
  for(const p of [a,b]) {
    assert.match((await person(p,a.id).getAttribute('data-at-seat'))||'',/^(?:true|1)$/,'角色的实际渲染控制器应已落座')
  }
  const end=motions().findLast(e=>e.action==='type')
  assert.ok(Number.isFinite(end.x)&&Number.isFinite(end.z))
  const bench=Math.floor(host.seat/2), seatX=-6.65+bench%3*2.75
  const seatZ=-2.52+Math.floor(bench/3)*4.59+(host.seat%2?-1:1)*1.18
  assert.ok(Math.hypot(end.x-seatX,end.z-seatZ)<.1,'最终码字姿态应在被点击的工位')
  await b.page.locator('.world').screenshot({path:join(out,'colleagues-desk-observer.png')})
  ok('鼠标在真实投影的桌椅表面悬停确认工位，点击后本地角色走近、坐下并码字，观察端收到对应坐标和动作并渲染')

  const snapshot=async()=>{
    const response=await fetch(base+'/api/room',{redirect:'error',
      headers:{Authorization:'Bearer '+a.token,...(remote?{Cookie:'moyu_qa='+qaToken}:{})}})
    assert.equal(response.status,200)
    return response.json()
  }
  const beforeMove=await snapshot()
  const guestSeat=beforeMove.members.find(m=>m.id===b.id).seat
  const freeSeat=[6,7,8,9].find(seat=>beforeMove.members.every(m=>m.seat!==seat))
  assert.notEqual(freeSeat,undefined)
  const guestEvents=b.events.length
  const commit=a.page.waitForResponse(r=>r.url()===base+'/api/room/seat')
  report.freeSeatHit=await clickDesk(a,freeSeat)
  const changed=await commit
  assert.equal(changed.status(),200)
  assert.equal(changed.request().postDataJSON().seat,freeSeat)
  assert.equal((await changed.json()).user.seat,freeSeat)
  const bench2=Math.floor(freeSeat/2), targetX=-6.65+bench2%3*2.75
  const targetZ=-2.52+Math.floor(bench2/3)*4.59+(freeSeat%2?-1:1)*1.18
  await until(()=>b.events.slice(guestEvents).some(e=>e.type==='pose'&&e.id===a.id&&e.action==='type'&&Math.hypot(e.x-targetX,e.z-targetZ)<.1),'新认领的工位没有向访客同步落座码字',65000)
  const newActions=b.events.slice(guestEvents).filter(e=>e.type==='pose'&&e.id===a.id).map(e=>e.action)
  assert.ok(newActions.includes('sit'))
  await Promise.all([a,b].map(p=>p.page.locator('.world [data-person-id="'+a.id+'"][data-action="type"][data-at-seat="true"]').waitFor()))
  const attempts=[]
  const observe=req=>{if(req.url()===base+'/api/room/seat')attempts.push(req.method())}
  a.page.on('request',observe)
  try {
    report.occupiedSeatHit=await clickDesk(a,guestSeat)
    await a.page.locator('.toast').filter({hasText:'阿楠的工位'}).waitFor()
    const afterClick=await snapshot()
    assert.equal(afterClick.members.find(m=>m.id===a.id).seat,freeSeat)
    assert.equal(afterClick.members.find(m=>m.id===b.id).seat,guestSeat)
    assert.deepEqual(attempts,[])
  } finally {a.page.off('request',observe)}
  ok('点击空工位后服务端确认归属，另一客户端看到房主在新位置坐下码字；点击已占桌椅提示同事名且双方工位归属不变')

  const sharedBot=await (async()=>{
    let paired
    await until(()=>{
      const map=new Map(a.events.filter(e=>e.type==='bots').flatMap(e=>(e.bots||[]).map(bot=>[JSON.stringify([bot.id,bot.space,bot.pose,bot.activity]),bot])))
      for(const e of b.events.filter(e=>e.type==='bots')) for(const bot of e.bots||[]){
        if(!map.has(JSON.stringify([bot.id,bot.space,bot.pose,bot.activity])))continue
        paired=bot;return true
      }
      return false
    },'两个客户端没有观察到同一 AI 的真实共享活动和坐标',50000)
    return paired
  })()
  report.sharedBot={id:sharedBot.id,space:sharedBot.space,activity:sharedBot.activity,pose:sharedBot.pose}
  ok('两位真人从 WebSocket 收到同一名 AI 的一致空间、活动、动作和位置')

  await b.page.locator('.play-station-pantry').click()
  await b.page.locator('.play-station-pantry[aria-pressed=true]').waitFor()
  await person(a,b.id).waitFor({state:'hidden'})
  await person(b,a.id).waitFor({state:'hidden'})
  await openRoster(a)
  await until(async()=>await member(a,b.id).getAttribute('data-presence')==='elsewhere','同屋其他空间未显示')
  assert.match(await member(a,b.id).innerText(),/其他空间.*茶水间/)
  await b.page.locator('.play-station-office').click()
  await until(async()=>await member(a,b.id).getAttribute('data-presence')==='here','回到办公室未同步')
  await btn(b.page,'开始上班').click()
  await btn(b.page,'立刻下班').click()
  await b.page.locator('.stamp').waitFor({timeout:90000})
  await until(async()=>await member(a,b.id).getAttribute('data-presence')==='off','下班状态未同步')
  ok('换空间后真人从另一端的原场景消失但仍出现在同屋名册；回场和主动下班各自同步')
  const guestId=b.id, ctx=b.ctx
  assert.ok(await b.page.evaluate(key=>Boolean(localStorage.getItem(key)),sessionKey),'重连前应已保存当前路径的登录会话')
  await b.page.close()
  await stats(a,2,1)
  assert.equal(await member(a,guestId).getAttribute('data-presence'),'offline')
  b=await attach(ctx);b.id=guestId
  await online(b);await stats(a,2,2)
  assert.equal(await member(a,guestId).getAttribute('data-presence'),'off')
  await btn(b.page,'重新进场').click()
  await until(async()=>await member(a,b.id).getAttribute('data-presence')==='here','重连入场未同步')
  await closeRoster(a)
  await person(a,b.id).waitFor()
  assert.equal(await a.page.evaluate(()=>performance.timeOrigin),origin)
  ok('关闭访客窗口后可见离线，重新打开后恢复本人及已下班状态；再次进场，房主始终未刷新')
  await openRoster(a)
  const ai=a.page.locator('.ow-ai-person[data-space]:not([data-space=office])').first()
  // HR stays in the office on errand rounds. A gap between the other two breaks can span two slots.
  await ai.waitFor({timeout:150000})
  const followId=await ai.getAttribute('data-bot-id'), followSpace=await ai.getAttribute('data-space')
  await ai.getByRole('button').click()
  await a.page.locator('.play-station-'+followSpace+'[aria-pressed=true]').waitFor()
  await person(a,followId).waitFor()
  ok('从 AI 名册跨空间去看看，能抵达对应空间并看见所选 AI')
  assert.deepEqual(report.errors,[]);report.passed=true
} catch(e) {
  report.failure=safeMessage(e.message)
  if(remote) throw new Error(report.failure)
  throw e
} finally {
  await Promise.all([browser?.close(),guestBrowser?.close()])
  await service?.close();await scratch?.dispose()
  await writeFile(join(out,'colleagues-live.json'),JSON.stringify(report,null,2)+'\n')
}
