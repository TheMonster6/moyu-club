import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { reactionAt, seatPoint } from '../shared/prank-rules.mjs'

const dist=path.resolve(process.env.MOYU_DIST || process.env.GAME_DIST || 'dist')
const out=path.resolve(process.env.GAME_EVIDENCE || 'output/playwright')
const db=await temporaryOffice('mischief-ui')
const service=makeServer({directory:db.directory,distribution:dist})
const {port}=await service.listen(0,'127.0.0.1')
const base='http://127.0.0.1:'+port
await mkdir(out,{recursive:true})
const report={bundle:(await readFile(path.join(dist,'index.html'),'utf8')).match(/assets\/[^"]+\.js/)?.[0],
  checks:[],events:[],errors:[],passed:false}
let browser
async function api(route,token,body,method=body?'POST':'GET') {
  const response=await fetch(base+'/api'+route,{
    method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    body:body?JSON.stringify(body):undefined,
  })
  const result=await response.json()
  assert.ok(response.ok,route+' '+(result.error||response.status))
  return result
}
async function until(check,message,timeout=14000) {
  const end=Date.now()+timeout
  while(!await check()) {if(Date.now()>end) throw Error(message);await delay(45)}
}
function passed(s) {report.checks.push(s);console.log('PASS '+s)}
const password='mischief-local-12'
async function register(username,nickname) {
  const account=await api('/register',null,{username,nickname,password})
  return {username,nickname,id:account.user.id,token:account.token}
}
// Select the same office desk using normal room/pose messages before opening
// the browsers. All pranks, calming, consent and renaming below use actual UI.
async function position(account,x,z) {
  await api('/shift',account.token,{mode:'working'})
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws')
  await new Promise((done,fail)=>{
    ws.once('error',fail)
    ws.on('open',()=>ws.send(JSON.stringify({type:'auth',token:account.token})))
    ws.on('message',m=>{if(JSON.parse(m).type==='snapshot')done()})
  })
  try {
    ws.send(JSON.stringify({type:'pose',space:'office',spaceVersion:0,x,z,angle:0,action:'idle'}))
    await until(async()=>Math.abs((await api('/me',account.token)).user.pose?.x-x)<.001,'测试角色起点未保存')
  } finally {
    const closed=new Promise(done=>ws.once('close',done));ws.close();await closed
  }
}
async function login(account,clockSkewMs=0) {
  const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:1360,height:850}})
  if(clockSkewMs) await ctx.addInitScript(skew=>{
    const localNow=Date.now.bind(Date)
    Date.now=()=>localNow()+skew
  },clockSkewMs)
  const page=await ctx.newPage(),events=[]
  page.setDefaultTimeout(13000)
  page.on('pageerror',e=>report.errors.push(e.message))
  page.on('websocket',ws=>ws.on('framereceived',frame=>{
    const data=JSON.parse(frame.payload.toString())
    if(data.type==='play') events.push(data.item)
  }))
  await page.goto(base)
  await page.getByRole('button',{name:'加入办公室',exact:true}).click()
  const dialog=page.getByRole('dialog')
  await dialog.getByLabel('用户名').fill(account.username)
  await dialog.getByLabel('密码').fill(password)
  const finished=page.waitForResponse(r=>r.url()===base+'/api/login')
  await dialog.getByRole('button',{name:'登录办公室',exact:true}).click()
  const auth=await (await finished).json()
  await page.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  return {...account,token:auth.token,page,events,dock:page.locator('.play-dock')}
}
async function takeTurn(who,kind,target,all) {
  await who.dock.getByLabel('互动对象').selectOption(target.id)
  // Each action starts after the previous animation input cooldown.
  await delay(410)
  const [response]=await Promise.all([who.page.waitForResponse(r=>r.url()===base+'/api/play'),
    who.dock.locator('.play-move-'+kind).click()])
  const data=await response.json()
  assert.ok(response.ok(),kind+' '+data.error)
  const {item}=data
  assert.equal(item.from,who.id)
  assert.equal(item.to,target.id)
  assert.equal(item.kind,kind)
  await until(()=>all.every(c=>c.events.some(e=>e.id===item.id)),'各客户端没有收到相同互动')
  const state=reactionAt(item.reaction,item.at)
  report.events.push({sender:who.nickname,kind,id:item.id,level:state.level,screenOff:state.screenOff})
  return state.level
}
async function mood(target,level,actors) {
  await target.page.locator('.sidecard.mood[data-reaction-level="'+level+'"]').waitFor()
  for(const p of actors) {
    const label=p.page.locator('.world [data-person-id="'+target.id+'"][data-reaction="'+level+'"]')
    await label.waitFor()
    if(level!=='calm') assert.ok(!(await label.innerText()).includes('心情不错'),'临时反应应取代快乐气泡')
    if(p.id!==target.id) await p.dock.locator('.play-reaction[data-level="'+level+'"]').waitFor()
  }
}
async function snap(page,selector,name) {
  await page.locator(selector).screenshot({path:path.join(out,'mischief-'+name+'.png')})
}
try {
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',chromiumSandbox:true})
  report.edge=browser.version()
  const [bb,aa,cc]=await Promise.all([register('mischief-lao','快乐小林'),register('mischief-he','小禾'),register('mischief-song','小松')])
  const {room,user:owner}=await api('/rooms',bb.token,{name:'工位玩笑屋'})
  await api('/rooms/join',aa.token,{code:room.code})
  await api('/rooms/join',cc.token,{code:room.code})
  const desk=seatPoint(owner.seat)
  await Promise.all([position(bb,desk.x,desk.z),position(aa,desk.x+.8,desk.z+.12),position(cc,desk.x+.5,desk.z+.45)])
  await api('/status',bb.token,{name:'心情不错',text:'午饭很好吃',emoji:'🌞',action:'cheer',visibility:'room',duration:60},'PATCH')
  const [b,a,c]=await Promise.all([login(bb),login(aa),login(cc,300_000)])
  const peers=[a,b,c]
  await Promise.all(peers.map(p=>p.page.locator('.world canvas[data-actors="3"]').waitFor()))
  await b.page.locator('.world [data-person-id="'+b.id+'"]').getByText(/心情不错/).waitFor()
  assert.equal(await b.dock.getByLabel('允许被逗').isChecked(),true)
  await b.dock.getByLabel('允许被逗').uncheck()
  await until(async()=>!(await a.dock.locator('.play-target option[value="'+b.id+'"]:enabled').count()),'主动关闭后仍可选择真人')
  await b.dock.getByLabel('允许被逗').check()
  for(const attacker of [a,c]) {
    await attacker.dock.getByLabel('互动对象').selectOption(b.id)
  }
  await b.dock.getByRole('button',{name:'空间与文字'}).click()
  let dialog=b.page.getByRole('dialog',{name:'自定义办公室文字'})
  await dialog.getByLabel('贴摸鱼签',{exact:true}).fill('贴个便签')
  await dialog.getByRole('button',{name:'保存修改'}).click()
  await a.dock.getByRole('button',{name:'贴个便签',exact:true}).waitFor()
  await a.dock.getByRole('button',{name:'动作短语'}).click()
  dialog=a.page.getByRole('dialog',{name:'我的动作短语'})
  await dialog.getByLabel('贴个便签',{exact:true}).fill('下午来喝茶')
  await dialog.getByRole('button',{name:'保存修改'}).click()
  await until(async()=>(await api('/me',a.token)).user.playPrefs.phrases.sticky==='下午来喝茶','新增道具的自定义短语未保存')
  passed('三份独立登录会话；关闭互动时不可操作，房主改道具名、玩家改短语均保存')
  assert.equal(await takeTurn(a,'sticky',b,peers),'startled')
  await mood(b,'startled',peers)
  assert.equal(await takeTurn(c,'squeak',b,peers),'annoyed')
  await mood(b,'annoyed',peers)
  await c.page.evaluate(seat=>{
    const canvas=document.querySelector('.world canvas')
    const result=window.measuredScreen={offAt:null,onAt:null}
    const observer=new MutationObserver(()=>{
      const power=canvas.dataset.monitorPower?.[seat]
      if(power==='0' && result.offAt===null) result.offAt=performance.now()
      if(power==='1' && result.offAt!==null && result.onAt===null) {
        result.onAt=performance.now()
        observer.disconnect()
      }
    })
    observer.observe(canvas,{attributes:true,attributeFilter:['data-monitor-power']})
  },owner.seat)
  assert.equal(await takeTurn(a,'unplug',b,peers),'angry')
  await mood(b,'angry',peers)
  for(const p of peers) {
    await p.page.waitForFunction(seat=>{
      const d=document.querySelector('.world canvas')?.dataset
      return !!d?.screenOffSeats?.split(',').includes(String(seat))&&d.monitorPower?.[seat]==='0'
    },owner.seat,{timeout:3500})
  }
  await Promise.all([snap(a.page,'.play-dock','wide'),snap(b.page,'.world','power-off'),snap(b.page,'.sidecard.mood','angry-target')])
  assert.equal((await api('/me',b.token)).user.status.name,'心情不错')
  passed('不同玩家接力后，全端由愣住升至气鼓鼓，目标原心情仍保存；工位真实电源位同步熄灭')
  await takeTurn(a,'tap',b,peers)
  await mood(b,'angry',peers)
  assert.equal(await takeTurn(c,'tea',b,peers),'annoyed')
  await mood(b,'annoyed',peers)
  assert.equal(await takeTurn(a,'tea',b,peers),'startled')
  assert.equal(await takeTurn(c,'tea',b,peers),'calm')
  await mood(b,'calm',peers)
  await b.page.locator('.world [data-person-id="'+b.id+'"]').getByText(/心情不错/).waitFor()
  await Promise.all(peers.map(p=>p.page.waitForFunction(seat=>document.querySelector('.world canvas')?.dataset.monitorPower?.[seat]==='1',owner.seat,{timeout:10000})))
  await c.page.waitForFunction(()=>window.measuredScreen?.onAt!==null,null,{timeout:10000})
  const screenOffMs=await c.page.evaluate(()=>window.measuredScreen.onAt-window.measuredScreen.offAt)
  assert.ok(screenOffMs>=3800 && screenOffMs<=6800,'观察者时钟偏移下的屏幕恢复间隔异常：'+screenOffMs)
  report.skewedObserver={clockSkewMs:300000,screenOffMs:Math.round(screenOffMs)}
  passed('连续点击后迭加反应，奶茶逐步安抚并恢复原开心气泡，断电计时后各端工位自动亮屏')
  await a.page.setViewportSize({width:390,height:740})
  await snap(a.page,'.play-dock','narrow')
  assert.equal(await a.page.evaluate(()=>document.querySelector('.play-dock').scrollWidth<=document.querySelector('.play-dock').clientWidth+1),true)
  await Promise.all([a,b].map(p=>p.page.locator('.play-station-pantry').click()))
  await a.page.locator('.world canvas[data-actors="2"]').waitFor()
  await a.dock.getByLabel('互动对象').selectOption(b.id)
  assert.equal(await a.dock.locator('.play-move-paper').isEnabled(),true)
  assert.equal(await a.dock.locator('.play-move-unplug').isDisabled(),true)
  await Promise.all([a,b].map(p=>p.page.locator('.play-station-office').click()))
  await Promise.all([a,b].map(p=>p.page.locator('.world canvas[data-actors="3"]').waitFor()))
  await Promise.all([a,c].map(p=>p.dock.getByLabel('互动对象').selectOption(b.id)))
  const refused=a.page.waitForResponse(r=>r.url()===base+'/api/play')
  await a.dock.locator('.play-move-unplug').click()
  const denial=await refused
  assert.equal(denial.status(),409)
  assert.match((await denial.json()).error,/工位/)
  passed('390px 道具区无横向溢出；同处茶水间可用纸团而无法拔电；办公区入口附近也不能远程关工位屏幕')
  // Tea calms the character without withdrawing consent. Exercise the
  // recipient's own persistent opt-out as a separate second encounter.
  assert.equal(await b.dock.getByLabel('允许被逗').isChecked(),true)
  for(const kind of ['paper','sticky','squeak','tap']) await takeTurn(a,kind,b,peers)
  await mood(b,'angry',peers)
  await b.page.locator('.sidecard.mood').getByRole('button',{name:'我想静静',exact:true}).click()
  async function checkOptOut() {
    await b.page.locator('.sidecard.mood[data-reaction-level="calm"]').waitFor()
    await b.page.locator('.world [data-person-id="'+b.id+'"]').getByText(/心情不错/).waitFor()
    assert.equal(await b.dock.getByLabel('允许被逗').isChecked(),false)
    for(const attacker of [a,c]) {
      await until(async()=>await attacker.dock.getByLabel('互动对象').inputValue()!==b.id,'已退出的玩家仍被选为目标')
      const option=attacker.dock.locator('.play-target option[value="'+b.id+'"]')
      assert.ok(!(await option.count()) || await option.isDisabled(),'已退出的玩家仍可被选中')
    }
    const response=await fetch(base+'/api/play',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+a.token},
      body:JSON.stringify({kind:'paper',to:b.id,space:'office'})})
    assert.equal(response.status,403,'退出后服务端必须拒绝互动')
    assert.match((await response.json()).error,/开放|同意|互动/)
  }
  await checkOptOut()
  await b.page.reload()
  await b.page.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  await checkOptOut()
  passed('奶茶安抚后保留同意；再次生气时本人点击「我想静静」恢复原状态并取消同意，两个发送者均不可再选、服务端拒绝，刷新后仍生效')
  assert.deepEqual(report.errors,[])
  report.passed=true
} catch(error) {
  report.failure=error.message
  throw error
} finally {
  await browser?.close()
  await service.close()
  await db.dispose()
  await writeFile(path.join(out,'mischief-ui.json'),JSON.stringify(report,null,2)+'\n')
}
