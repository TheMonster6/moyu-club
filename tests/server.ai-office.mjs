import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { AI_SEATS, entranceForSeat, sampleOfficeBots } from '../shared/ai-office.mjs'

async function until(check, message) {
  const end = Date.now() + 4500
  while (!(await check())) {
    assert.ok(Date.now()<end, message)
    await sleep(15)
  }
}
async function fixture(t) {
  const files = await temporaryOffice('ai-rooms')
  const start = Date.now()
  let elapsed = 0, clockCalls = 0, app, origin
  async function boot() {
    app = makeServer({directory:files.directory,botClock:()=>{clockCalls++; return start+elapsed}})
    const {port}=await app.listen(0,'127.0.0.1')
    origin='http://127.0.0.1:'+port
  }
  await boot()
  t.after(async()=>{await app.close(); await files.dispose()})
  async function api(user,method,path,body,status=200) {
    const response=await fetch(origin+'/api'+path,{method,headers:{'Content-Type':'application/json',
      ...(user?{Authorization:'Bearer '+user.token}:{})},body:body===undefined?undefined:JSON.stringify(body)})
    const data=await response.json()
    assert.equal(response.status,status,path+' '+data.error)
    return data
  }
  const register=username=>api(null,'POST','/register',{username,password:'ai-test-only-99'})
  function inspect(fn) {
    const db = new DatabaseSync(join(files.directory,'office.sqlite'))
    try { return fn(db) } finally { db.close() }
  }
  async function connect(user) {
    const socket=new WebSocket(origin.replace('http:','ws:')+'/ws'),events=[]
    socket.on('message',raw=>events.push(JSON.parse(raw)))
    socket.once('open',()=>socket.send(JSON.stringify({type:'auth',token:user.token})))
    await until(()=>events.some(e=>e.type==='snapshot'),'未收到初始快照')
    return {socket,events,snap:events.find(e=>e.type==='snapshot')}
  }
  return {api,register,connect,inspect,advance:n=>{elapsed+=n},calls:()=>clockCalls,
    restart:async()=>{await app.close();await boot()}}
}
function close(peer) {
  return new Promise(done=>{peer.socket.once('close',done);peer.socket.close()})
}

test('三个专属座位和错峰日程可从时刻重建，移动连贯且不回写任何用户',()=>{
  const room='studio-day'
  const idle=sampleOfficeBots(room,0)
  assert.deepEqual(idle.map(b=>b.seat),[24,25,26])
  assert.deepEqual(idle.map(b=>b.pose.action),['type','type','type'])
  assert.ok(idle.every(b=>b.isBot && b.kind==='ai' && b.online===undefined && b.playPrefs.allowPlay))
  assert.deepEqual(entranceForSeat(0),{x:1.75,z:6.23})
  assert.equal(new Set(Array.from({length:27},(_,i)=>JSON.stringify(entranceForSeat(i)))).size,27)
  const actions=idle.map(()=>new Set()),spaces=idle.map(()=>new Set()),working=[0,0,0]
  let previous=idle
  for(let at=250;at<=1080000;at+=250) {
    const bots=sampleOfficeBots(room,at)
    assert.ok(bots.filter(b=>b.pose.action!=='type').length<=1)
    for(const [i,b] of bots.entries()) {
      const p=previous[i]
      actions[i].add(b.pose.action);spaces[i].add(b.space)
      assert.equal(b.id,idle[i].id)
      if(b.space===p.space) {
        assert.ok(Math.hypot(b.pose.x-p.pose.x,b.pose.z-p.pose.z)<0.71,'沿通道连续移动')
      } else assert.equal(b.spaceVersion,p.spaceVersion+1)
      if(b.pose.action==='type') {
        working[i]++
        assert.equal(b.pose.x,AI_SEATS[i].x)
        assert.equal(b.pose.z,AI_SEATS[i].z)
      }
    }
    previous=bots
  }
  for(let i=0;i<3;i++) {
    for(const a of ['stand','walk','drink','sit','game','type'])assert.ok(actions[i].has(a),a)
    if(i===0)for(const a of ['answer','collect','carry','remember','knock'])assert.ok(actions[i].has(a),a)
    assert.deepEqual(spaces[i],new Set(['office','pantry','arcade']))
    assert.ok(working[i]>0.65*(1080000/250))
  }
})

test('房主看到晚加入者；两端 AI 增量一致、重连恢复、多办公室隔离、空房停表',async t=>{
  const {api,register,connect,advance,calls,restart}=await fixture(t)
  const [a,b,c]=await Promise.all(['owner-ai','second-ai','third-ai'].map(register))
  const {room}=await api(a,'POST','/rooms',{name:'主办公室'})
  const wa=await connect(a)
  const stale=await api(a,'GET','/room')
  assert.equal(stale.members.length,1)
  assert.equal(stale.bots.length,3)
  await api(b,'POST','/rooms/join',{code:room.code})
  const wb=await connect(b)
  await until(()=>wa.events.some(e=>e.type==='member' && e.user.id===b.user.id && e.user.online),'房主未收到后来者')
  const joined=wa.events.find(e=>e.type==='member' && e.user.id===b.user.id && e.user.online)
  assert.equal(joined.roomId,room.id)
  assert.ok(joined.roomRevision>stale.roomRevision)
  assert.ok(wb.snap.members.some(u=>u.id===a.user.id && u.online))
  assert.deepEqual(wa.snap.bots,wb.snap.bots)
  wb.socket.send(JSON.stringify({type:'pose',space:'office',spaceVersion:0,x:2,z:3,angle:0,action:'walk'}))
  await until(()=>wa.events.some(e=>e.type==='pose'&&e.id===b.user.id),'房主未收到后来者位置')
  const pose=wa.events.find(e=>e.type==='pose'&&e.id===b.user.id)
  assert.ok(pose.roomRevision>joined.roomRevision)
  assert.equal(pose.roomId,room.id)
  await sleep(420)
  assert.ok(!wa.events.some(e=>e.type==='bots'),'静坐时不应重复广播')
  advance(18000)
  await until(()=>wb.events.some(e=>e.type==='bots') && wa.events.some(e=>e.type==='bots'),'未收到移动中的 AI')
  const change=wb.events.find(e=>e.type==='bots')
  assert.equal(change.bots.length,1)
  assert.equal(change.bots[0].pose.action,'walk')
  assert.equal(change.roomRevision,wa.events.find(e=>e.type==='bots').roomRevision)
  assert.deepEqual(change.bots,wa.events.find(e=>e.type==='bots').bots)
  assert.ok(JSON.stringify(change).length<700)
  const fresh=await api(a,'GET','/room')
  assert.deepEqual(fresh.bots,sampleOfficeBots(room.id,18000))
  const other=(await api(c,'POST','/rooms',{name:'另一间办公室'})).room
  const wc=await connect(c)
  assert.ok(wc.snap.bots.every(bot=>!fresh.bots.some(b=>b.id===bot.id)))
  await close(wb)
  const again=await connect(b)
  assert.deepEqual(again.snap.bots,fresh.bots)
  advance(6000)
  await until(()=>again.events.some(e=>e.type==='bots'),'重连后未同步后续活动')
  assert.ok(!wc.events.some(e=>e.type==='bots'&&e.roomId===room.id))
  assert.ok(wc.snap.bots.every(b=>b.id.includes(other.id)))
  await Promise.all([close(wa),close(again),close(wc)])
  await until(async()=>!(await api(a,'GET','/me')).user.online,'用户未离线')
  const idleCalls=calls()
  await sleep(760)
  assert.equal(calls(),idleCalls,'最后一人离开后不再运行 AI 时钟')
  advance(13000)
  await restart()
  assert.deepEqual((await connect(a)).snap.bots,sampleOfficeBots(room.id,37000))
})

test('24 个真人全部在线，另有 3 位 AI；它们不占席位也不是社交账号',async t=>{
  const {api,register,connect}=await fixture(t)
  const users=await Promise.all(Array.from({length:25},(_,i)=>register('human-ai-'+i)))
  const host=users[0],{room}=await api(host,'POST','/rooms',{name:'真人满员'})
  for(const user of users.slice(1,24)) await api(user,'POST','/rooms/join',{code:room.code})
  await Promise.all(users.slice(0,24).map(connect))
  await api(users[24],'POST','/rooms/join',{code:room.code},409)
  const snap=await api(host,'GET','/room')
  assert.equal(snap.room.capacity,24)
  assert.equal(snap.members.filter(m=>m.online).length,24)
  assert.deepEqual(snap.members.map(m=>m.seat),Array.from({length:24},(_,i)=>i))
  assert.equal(snap.bots.length,3)
  const bot=snap.bots[0]
  await api(host,'POST','/messages',{to:bot.id,text:'你好'},404)
  await api(host,'POST','/invites',{to:bot.id,kind:'coffee'},404)
  await api(host,'POST','/play',{to:bot.id,kind:'tap'},409) // At the entrance, outside tap range.
  await api(host,'POST','/room/seat',{seat:bot.seat},400)
  const entered=(await api(users[1],'POST','/space',{space:'pantry'})).user
  assert.deepEqual({x:entered.pose.x,z:entered.pose.z},entranceForSeat(1))
})

test('默认允许互动；旧库缺键、新账号与明确关闭过的账号分别恢复', async t => {
  const {api, register, inspect, restart} = await fixture(t)
  const [newUser, oldUser, optedOut] = await Promise.all(['new-default','old-default','old-explicit'].map(register))
  inspect(db => {
    const save=db.prepare('UPDATE users SET play_prefs=? WHERE id=?')
    save.run('{"autopilot":true}',oldUser.user.id)
    save.run('{"allowPlay":false}',optedOut.user.id)
  })
  const prefs=user=>api(user,'GET','/me').then(v=>v.user.playPrefs)
  assert.equal((await prefs(newUser)).allowPlay,true)
  assert.equal((await prefs(oldUser)).allowPlay,true)
  assert.equal((await prefs(optedOut)).allowPlay,false)
  const adjust=(user,change)=>api(user,'PATCH','/profile',{playPrefs:change})
  await adjust(newUser,{pilotStyle:'social'})
  await adjust(oldUser,{phrases:{tap:'一起休息'}})
  await adjust(optedOut,{autopilot:true})
  const saved=user=>inspect(db=>JSON.parse(db.prepare('SELECT play_prefs FROM users WHERE id=?').get(user.user.id).play_prefs))
  assert.deepEqual(saved(newUser),{pilotStyle:'social'})
  assert.deepEqual(saved(oldUser),{autopilot:true,phrases:{tap:'一起休息'}})
  assert.equal(saved(optedOut).allowPlay,false)
  await adjust(oldUser,{allowPlay:false})
  await restart()
  assert.equal((await prefs(newUser)).allowPlay,true)
  assert.equal((await prefs(oldUser)).allowPlay,false)
  assert.equal((await prefs(optedOut)).allowPlay,false)
  await adjust(optedOut,{allowPlay:true})
  assert.equal(saved(optedOut).allowPlay,true)
})

test('茶水间受击的 AI 回办公区时带回真实心情，仅目的空间接收，普通走路包维持原字段', async t => {
  const {api,register,connect,advance}=await fixture(t)
  const [prankster,observer,outsider]=await Promise.all(['pantry-mood','office-mood','arcade-mood'].map(register))
  const {room}=await api(observer,'POST','/rooms',{name:'反应交接'})
  for(const u of [prankster,outsider]) await api(u,'POST','/rooms/join',{code:room.code})
  const [pantry,office,arcade]=await Promise.all([prankster,observer,outsider].map(connect))
  const self=(await api(prankster,'POST','/space',{space:'pantry'})).user
  await api(outsider,'POST','/space',{space:'arcade'})
  const botId=office.snap.bots[2].id
  const elapsedFor=predicate=>{
    for(let t=0;t<200_000;t+=100)
      if(predicate(sampleOfficeBots(room.id,t)[2])) return t
    assert.fail('日程缺少预期的路段')
  }
  const drinking=elapsedFor(b=>b.pose.action==='drink')
  const returning=elapsedFor(b=>b.spaceVersion===2&&b.space==='office'&&b.pose.action==='walk')
  const update=(p,version,after=0)=>p.events.find(e=>e.type==='bots'&&e.roomRevision>after&&
    e.bots.some(b=>b.id===botId&&b.spaceVersion===version))
  const row=e=>e.bots.find(b=>b.id===botId)
  advance(drinking)
  await until(()=>[pantry,office,arcade].every(p=>update(p,1)),'未收到茶水间到达事件')
  assert.equal(row(update(pantry,1)).reaction.points,0)
  assert.ok(!('reaction' in row(update(office,1))))
  const pose=row(update(pantry,1)).pose
  pantry.socket.send(JSON.stringify({type:'pose',space:'pantry',spaceVersion:self.spaceVersion,
    x:pose.x,z:pose.z,angle:0,action:'idle'}))
  await until(async()=>(await api(prankster,'GET','/me')).user.pose?.x===pose.x,'未靠近咖啡区')
  let last
  for(let i=0;i<4;i++) {
    if(i) await sleep(370)
    last=(await api(prankster,'POST','/play',{to:botId,kind:'tap'})).item
  }
  assert.equal(last.reaction.points,4)
  assert.ok(!office.events.some(e=>e.type==='play'))
  assert.ok(!arcade.events.some(e=>e.type==='play'))
  advance(returning-drinking)
  await until(()=>[pantry,office,arcade].every(p=>update(p,2)),'未收到办公区到达事件')
  const arrival=update(office,2)
  assert.deepEqual(row(arrival).reaction,last.reaction)
  for(const p of [pantry,arcade]) {
    assert.equal(update(p,2).roomRevision,arrival.roomRevision)
    assert.ok(!('reaction' in row(update(p,2))))
  }
  advance(600)
  await until(()=>[pantry,office,arcade].every(p=>update(p,2,arrival.roomRevision)),'未收到普通走路包')
  for(const p of [pantry,office,arcade]) {
    const movement=row(update(p,2,arrival.roomRevision))
    assert.deepEqual(Object.keys(movement).sort(),['activity','id','pose','space','spaceVersion'])
  }
})

test('三位 AI 的八种道具、跨人连击、跨房拒绝和虚拟工位断电恢复', async t => {
  const {api,register,connect,inspect,advance,restart}=await fixture(t)
  const [a,b,c]=await Promise.all(['ai-prank-a','ai-prank-b','foreign-ai'].map(register))
  const {room}=await api(a,'POST','/rooms',{name:'互动画室'})
  await api(b,'POST','/rooms/join',{code:room.code})
  await api(c,'POST','/rooms',{name:'另一间画室'})
  let [wa,wb,wc]=await Promise.all([a,b,c].map(connect))
  const [first,second,third]=wa.snap.bots
  const use=(user,bot,kind,status)=>api(user,'POST','/play',{to:bot.id,kind},status)
  const roomBots=async()=> (await api(a,'GET','/room')).bots
  async function near(user,peer,bot) {
    // Stand on the open approach rather than occupying the AI chair.
    await sleep(50)
    const point=AI_SEATS.find(seat=>seat.id===bot.seat).approach
    const me=(await api(user,'GET','/me')).user
    peer.socket.send(JSON.stringify({type:'pose',space:'office',spaceVersion:me.spaceVersion,...point,angle:0,action:'idle'}))
    await until(async()=> (await api(user,'GET','/me')).user.pose?.x===point.x,'真实玩家未到 AI 工位')
  }
  assert.ok(wa.snap.bots.every(bot=>bot.playPrefs.allowPlay && bot.reaction.points===0))
  await use(a,wc.snap.bots[0],'tap',404)
  await use(a,first,'tap',409)
  await api(a,'POST','/space',{space:'pantry'})
  await use(a,first,'tea',409)
  await api(a,'POST','/space',{space:'office'})
  await api(a,'POST','/messages',{to:first.id,text:'仅发给真人'},404)
  await api(a,'POST','/invites',{to:first.id,kind:'coffee'},404)
  await Promise.all([near(a,wa,first),near(b,wb,first)])
  const tapped=(await use(a,first,'tap')).item
  assert.equal(tapped.reaction.points,1)
  const sticky=(await use(b,first,'sticky')).item
  assert.equal(sticky.reaction.points,2)
  await sleep(365)
  const more=(await use(a,first,'tap')).item
  assert.equal(more.combo,2)
  assert.equal(more.reaction.points,3)
  const unplug=(await use(b,first,'unplug')).item
  assert.equal(unplug.reaction.points,5)
  assert.equal(unplug.reaction.screenUntil,unplug.at+5000)
  await sleep(365)
  assert.match((await use(a,first,'unplug',409)).error,/熄屏/)
  const tea=(await use(a,first,'tea')).item
  assert.equal(tea.reaction.points,3)
  assert.equal(tea.reaction.screenUntil,unplug.reaction.screenUntil)
  await until(()=>wb.events.some(e=>e.type==='play'&&e.item.id===tea.id),'旁观客户端未收到同一 AI 事件')
  assert.ok(!wc.events.some(e=>e.type==='play'))
  assert.deepEqual((await roomBots())[0].reaction,tea.reaction)
  await restart()
  ;[wa,wb]=await Promise.all([a,b].map(connect))
  assert.deepEqual(wa.snap.bots[0].reaction,tea.reaction)
  await Promise.all([near(a,wa,second),near(b,wb,second)])
  assert.equal((await use(a,second,'paper')).item.reaction.points,1)
  assert.equal((await use(b,second,'tomato')).item.reaction.points,2)
  await sleep(365)
  // Standing at another actor's monitor must not unplug the original one.
  assert.equal((await use(a,first,'unplug',409)).error,'请和对方都走到对方的工位旁')
  const secondScreen=(await use(a,second,'unplug')).item
  assert.equal(secondScreen.reaction.screenUntil,secondScreen.at+5000)
  await Promise.all([near(a,wa,third),near(b,wb,third)])
  assert.equal((await use(b,third,'squeak')).item.reaction.points,1)
  await sleep(365)
  assert.equal((await use(a,third,'argue')).item.reaction.points,2)
  const thirdScreen=(await use(b,third,'unplug')).item
  assert.equal(thirdScreen.reaction.screenUntil,thirdScreen.at+5000)
  assert.deepEqual((await roomBots()).map(bot=>bot.reaction.points),[3,4,4])
  await near(a,wa,first)
  await sleep(Math.max(0,unplug.reaction.screenUntil-Date.now())+35)
  assert.equal((await roomBots())[0].reaction.screenUntil,0)
  assert.equal((await use(a,first,'unplug')).item.reaction.points,5)
  advance(18000)
  await until(()=>wa.events.some(e=>e.type==='bots'),'未收到 AI 移动包')
  assert.ok(wa.events.filter(e=>e.type==='bots').every(e=>e.bots.every(bot=>!('reaction' in bot))))
  assert.equal(inspect(db=>db.prepare("SELECT COUNT(*) AS n FROM users WHERE id LIKE 'ai:%'").get().n),0)
  // Model expiry while the service was asleep; snapshots ignore old rows immediately, then the sweeper removes them.
  inspect(db=>db.prepare('UPDATE ai_reactions SET expires=0 WHERE room=?').run(room.id))
  assert.deepEqual((await roomBots()).map(bot=>bot.reaction.points),[0,0,0])
  await until(()=>inspect(db=>db.prepare('SELECT COUNT(*) AS n FROM ai_reactions').get().n)===0,'过期 AI 反应没有释放')
})
