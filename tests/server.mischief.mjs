import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { applyPrank, EMPTY_REACTION, isAtTargetDesk, reactionAt, seatPoint } from '../shared/prank-rules.mjs'

test('共享心情曲线与虚拟屏幕计时使用同一服务器时钟', () => {
  const at = 150000
  let r = applyPrank(null, 'sticky', at)
  assert.deepEqual(reactionAt(r, at), { points: 1, level: 'startled', screenOff: false })
  r = applyPrank(r, 'squeak', at + 1)
  assert.equal(reactionAt(r, at + 1).level, 'annoyed')
  r = applyPrank(r, 'unplug', at + 2)
  assert.deepEqual(reactionAt(r, at + 5001), { points: 4, level: 'angry', screenOff: true })
  assert.deepEqual(applyPrank(r, 'unplug', at + 100), r)
  assert.equal(reactionAt(r, at + 5002).screenOff, false)
  assert.equal(reactionAt(r, at + 12001).points, 4)
  assert.equal(reactionAt(r, at + 12002).points, 3)
  assert.equal(reactionAt(r, at + 24002).points, 2)
  assert.equal(reactionAt(r, at + 36002).level, 'startled')
  assert.equal(reactionAt(r, at + 48002).level, 'calm')
  assert.equal(applyPrank(r, 'tea', at + 12002).points, 1)
  assert.equal(applyPrank(null, 'tea', at).points, 0)
  for (let i = 0; i < 10; i++) r = applyPrank(r, 'tap', at + 100 + i)
  assert.equal(r.points, 6)
  const seat = seatPoint(7)
  assert.ok(isAtTargetDesk(seat, seat, 7))
  assert.ok(!isAtTargetDesk(seat, { x: seat.x + 3, z: seat.z }, 7))
})

async function eventually(fn) {
  const end = Date.now() + 4000
  while (!(await fn())) {
    assert.ok(Date.now() < end, '未观察到预期的办公室事件')
    await sleep(15)
  }
}

async function fixture(t) {
  const files = await temporaryOffice('mischief')
  let service, origin
  async function start() {
    service = makeServer({ directory: files.directory })
    const { port } = await service.listen(0, '127.0.0.1')
    origin = 'http://127.0.0.1:' + port
  }
  await start()
  t.after(async () => { await service.close(); await files.dispose() })
  async function api(user, method, path, body, status = 200) {
    const response = await fetch(origin + '/api' + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: 'Bearer ' + user.token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const result = await response.json()
    assert.equal(response.status, status, method + ' ' + path + ': ' + result.error)
    return result
  }
  async function connect(who) {
    const ws = new WebSocket(origin.replace('http:', 'ws:') + '/ws')
    const events = []
    ws.on('message', raw => events.push(JSON.parse(raw)))
    ws.once('open', () => ws.send(JSON.stringify({ type: 'auth', token: who.token })))
    await eventually(() => events.some(e => e.type === 'snapshot'))
    return { ws, events }
  }
  async function restart(edit) {
    await service.close()
    if (edit) {
      const db = new DatabaseSync(join(files.directory, 'office.sqlite'))
      try { edit(db) } finally { db.close() }
    }
    await start()
  }
  const users = await Promise.all(['mint','peach','lemon'].map(username =>
    api(null, 'POST', '/register', { username, password:'only-fictitious-users' })))
  const { room } = await api(users[0], 'POST', '/rooms', { name: '摸鱼小队' })
  for (const user of users.slice(1)) await api(user, 'POST', '/rooms/join', { code:room.code })
  return { users, api, connect, restart, room }
}

test('多人混招按目标累计，拒绝不改变数据；拔电、安抚、重连、离场和撤回同意', async t => {
  const { users:[a,b,target], api, connect, restart, room } = await fixture(t)
  const [aw,bw,tw] = await Promise.all([a,b,target].map(connect))
  const targetId = target.user.id
  const act = (who, kind, status) => api(who,'POST','/play',{to:targetId,kind},status)
  const me = async () => (await api(target,'GET','/me')).user
  const allow = value => api(target,'PATCH','/profile',{playPrefs:{allowPlay:value}})
  await allow(false)
  await act(a,'sticky',403)
  assert.deepEqual((await me()).reaction, EMPTY_REACTION)
  await allow(true)
  await api(a,'POST','/space',{space:'pantry'})
  await api(target,'POST','/space',{space:'pantry'})
  assert.match((await act(a,'unplug',409)).error,/办公室/)
  await api(a,'POST','/space',{space:'office'})
  await api(target,'POST','/space',{space:'office'})
  assert.match((await act(a,'unplug',409)).error,/工位/)
  const original = await me()
  const pair = await Promise.all([act(a,'sticky'),act(b,'squeak')])
  assert.deepEqual(pair.map(r=>r.item.reaction.points).sort(),[1,2])
  for (const result of pair) {
    await eventually(()=>tw.events.some(e=>e.type==='play' && e.item.id===result.item.id))
    assert.ok(result.serverNow >= result.item.at)
  }
  assert.equal((await me()).reaction.points,2)
  const seat = seatPoint(original.seat)
  async function move(who,peer,dx) {
    const user = (await api(who,'GET','/me')).user
    const x = seat.x + dx
    peer.ws.send(JSON.stringify({type:'pose',space:'office',spaceVersion:user.spaceVersion,x,z:seat.z,angle:0,action:'idle'}))
    await eventually(async()=> (await api(who,'GET','/me')).user.pose?.x===x)
  }
  // Check both constraints: a nearby sender alone cannot unplug a distant target.
  await move(a,aw,.8)
  await sleep(360)
  assert.match((await act(a,'unplug',409)).error,/工位/)
  await Promise.all([move(target,tw,0),move(b,bw,-.7)])
  const unplug = (await act(a,'unplug')).item
  assert.equal(unplug.reaction.points,4)
  assert.equal(unplug.reaction.screenUntil-unplug.at,5000)
  const before = await me()
  const playCount = tw.events.filter(e=>e.type==='play').length
  assert.match((await act(b,'unplug',409)).error,/熄屏/)
  assert.deepEqual(await me(),before)
  const tea = (await act(b,'tea')).item
  assert.equal(tea.reaction.points,2)
  assert.equal(tea.reaction.screenUntil,unplug.reaction.screenUntil)
  await eventually(()=>tw.events.some(e=>e.type==='play'&&e.item.id===tea.id))
  assert.equal(tw.events.filter(e=>e.type==='play').length,playCount+1)
  const after = await me()
  assert.deepEqual({...after,reaction:before.reaction},before)
  const snap = await api(target,'GET','/room')
  assert.ok(snap.serverNow >= tea.at)
  assert.deepEqual(snap.members.find(u=>u.id===targetId).reaction,tea.reaction)
  const tw2 = await connect(target)
  assert.deepEqual(tw2.events[0].members.find(u=>u.id===targetId).reaction,tea.reaction)
  assert.ok(tw2.events[0].serverNow >= tea.at)

  await restart()
  await Promise.all([a,b,target].map(connect))
  assert.deepEqual((await me()).reaction,tea.reaction)
  const kept=await api(target,'POST','/room/seat',{seat:original.seat})
  assert.deepEqual(kept.user.reaction,tea.reaction)
  await api(target,'POST','/room/seat',{seat:0},409)
  assert.deepEqual((await me()).reaction,tea.reaction)
  const moved=await api(target,'POST','/room/seat',{seat:7})
  assert.equal(moved.user.seat,7)
  assert.deepEqual(moved.user.reaction,{...tea.reaction,screenUntil:0})
  assert.equal((await api(b,'POST','/room/seat',{seat:original.seat})).user.seat,original.seat)
  await allow(false)
  assert.deepEqual((await me()).reaction,EMPTY_REACTION)
  await allow(true)
  assert.equal((await act(a,'tomato')).item.reaction.points,1)
  await api(target,'POST','/shift',{mode:'off'})
  assert.deepEqual((await me()).reaction,EMPTY_REACTION)
  await api(target,'POST','/shift',{mode:'working'})
  assert.equal((await act(b,'argue')).item.reaction.points,1)
  await api(target,'POST','/rooms',{name:'另一个办公室'})
  assert.deepEqual((await me()).reaction,EMPTY_REACTION)
  await api(target,'POST','/rooms/join',{code:room.code})
  assert.deepEqual((await me()).reaction,EMPTY_REACTION)
})

test('0.2 旧表迁移与停服期间的自然冷却；再入场使用剩余分数', async t => {
  const {users:[a,,target],api,connect,restart} = await fixture(t)
  await api(target,'PATCH','/profile',{playPrefs:{allowPlay:true,pilotStyle:'social'}})
  await restart(db=>db.exec('ALTER TABLE users DROP COLUMN reaction'))
  const retained = (await api(target,'GET','/me')).user
  assert.deepEqual(retained.reaction,EMPTY_REACTION)
  assert.equal(retained.playPrefs.pilotStyle,'social')
  // Represent a saved event from before shutdown; exercise the real service clock after restart.
  let recorded
  await restart(db=>{
    recorded=Date.now()-23500
    db.prepare('UPDATE users SET reaction=? WHERE id=?').run(
      JSON.stringify({points:5,at:recorded,screenUntil:recorded+5000}),target.user.id)
  })
  const read=async()=> (await api(target,'GET','/me')).user.reaction
  const cooling = await read()
  assert.equal(cooling.points,4)
  assert.equal(cooling.at,recorded+12000)
  assert.equal(cooling.screenUntil,0)
  await eventually(async()=> (await read()).points===3)
  await Promise.all([a,target].map(connect))
  const gentle=await api(a,'POST','/play',{to:target.user.id,kind:'tea'})
  assert.equal(gentle.item.reaction.points,1)
  await api(target,'POST','/logout',{})
  const login=await api(null,'POST','/login',{username:'lemon',password:'only-fictitious-users'})
  assert.deepEqual(login.user.reaction,EMPTY_REACTION)
})
