import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { digest, hashPassword } from '../server/validate.mjs'
import { temporaryOffice } from './temp-office.mjs'

async function until(check) {
  const end = Date.now() + 3500
  while (!(await check())) {
    if (Date.now() >= end) assert.fail('未收到预期的办公室状态')
    await sleep(15)
  }
}

async function setup(t, seed) {
  const temp = await temporaryOffice('space-play')
  let app, base
  t.after(async () => {
    await app?.close()
    await temp.dispose()
  })
  if (seed) await seed(temp.directory)
  async function start() {
    app = makeServer({ directory: temp.directory })
    const { port } = await app.listen(0, '127.0.0.1')
    base = 'http://127.0.0.1:' + port
  }
  await start()
  async function api(method, path, token, body, status = 200) {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: { 'Content-Type':'application/json', ...(token ? { Authorization:'Bearer ' + token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const value = await response.json()
    assert.equal(response.status, status, path + ' ' + (value.error ?? ''))
    return value
  }
  async function connect(token) {
    const ws = new WebSocket(base.replace('http:', 'ws:') + '/ws')
    const events = []
    ws.on('message', raw => events.push(JSON.parse(raw)))
    await new Promise((resolve, reject) => {
      ws.once('open', resolve)
      ws.once('error', reject)
    })
    ws.send(JSON.stringify({ type:'auth', token }))
    await until(() => events.some(e => e.type === 'snapshot'))
    return { ws, events }
  }
  const register = name => api('POST', '/register', null, {username:name,password:'fictional-account-42'})
  return {api, connect, register, restart: async () => { await app.close(); await start() }}
}

test('原有数据库迁移可重复，保留用户会话、工位、位置、历史和自定义字段', async t => {
  const token = randomBytes(32).toString('hex')
  const { api, restart } = await setup(t, async directory => {
    const db = new DatabaseSync(join(directory, 'office.sqlite'))
    const password = await hashPassword('account-from-original-release')
    try {
      db.exec(`
        CREATE TABLE rooms(id TEXT PRIMARY KEY,name TEXT NOT NULL,code TEXT NOT NULL UNIQUE,owner TEXT NOT NULL,theme TEXT NOT NULL DEFAULT 'day');
        CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT NOT NULL UNIQUE,password TEXT NOT NULL,nickname TEXT NOT NULL,
          avatar TEXT NOT NULL DEFAULT '🌱',job TEXT NOT NULL DEFAULT '实习生',signature TEXT NOT NULL DEFAULT '',
          appearance TEXT NOT NULL DEFAULT '{}',decoration TEXT NOT NULL DEFAULT '{}',schedule TEXT NOT NULL DEFAULT '{}',
          status TEXT,room TEXT REFERENCES rooms(id),seat INTEGER,pose TEXT,shift TEXT NOT NULL DEFAULT 'idle',UNIQUE(room,seat));
        CREATE TABLE sessions(user TEXT PRIMARY KEY REFERENCES users(id),digest TEXT NOT NULL UNIQUE,expires INTEGER NOT NULL);
        CREATE TABLE messages(id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT NOT NULL REFERENCES rooms(id),sender TEXT NOT NULL,
          recipient TEXT,text TEXT NOT NULL,at INTEGER NOT NULL);
        INSERT INTO rooms VALUES('retained-room','周一工作室','MONDAY','retained-user','dusk');
        INSERT INTO messages(room,sender,text,at) VALUES('retained-room','retained-user','上个版本发出的问候',1000);
      `)
      db.prepare('INSERT INTO users(id,username,password,nickname,room,seat,pose,shift) VALUES(?,?,?,?,?,?,?,?)')
        .run('retained-user','original-member',password,'小橙','retained-room',8,'{"x":4,"z":3,"angle":0,"action":"wave"}','working')
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run('retained-user',digest(token),Date.now()+86400000)
    } finally { db.close() }
  })
  const original = await api('GET','/me',token)
  assert.equal(original.user.seat,8)
  assert.equal(original.user.pose.x,4)
  assert.equal(original.user.space,'office')
  assert.deepEqual(original.user.reaction,{points:0,at:0,screenUntil:0})
  assert.deepEqual(original.user.playPrefs,{allowPlay:true,autopilot:false,pilotStyle:'balanced',phrases:{}})
  assert.deepEqual(original.room.labels,{})
  assert.equal(original.room.theme,'dusk')
  assert.equal((await api('GET','/messages',token)).items[0].text,'上个版本发出的问候')
  await api('PATCH','/room',token,{labels:{arcade:'像素厅',paper:'咻'}})
  await api('PATCH','/room',token,{labels:{office:'暖暖工坊',paper:''}})
  await api('PATCH','/profile',token,{playPrefs:{allowPlay:true,pilotStyle:'social',phrases:{tap:'你好呀',paper:'起飞'}}})
  await api('PATCH','/profile',token,{playPrefs:{autopilot:true,phrases:{tap:''}}})
  await api('POST','/space',token,{space:'arcade'})
  await restart()
  const login = await api('POST','/login',null,{username:'original-member',password:'account-from-original-release'})
  assert.equal(login.user.id,'retained-user')
  assert.equal(login.user.seat,8)
  assert.equal(login.user.space,'arcade')
  assert.equal(login.user.spaceVersion,1)
  assert.deepEqual(login.user.playPrefs,{allowPlay:true,autopilot:true,pilotStyle:'social',phrases:{paper:'起飞'}})
  assert.deepEqual(login.room.labels,{arcade:'像素厅',office:'暖暖工坊'})
  assert.equal(login.room.theme,'dusk')
  assert.equal((await api('GET','/messages',login.token)).items.length,1)
})

test('真实客户端切空间，迟到的坐标被丢弃，工位和同屋成员保留', async t => {
  const {api,register,connect} = await setup(t)
  const [a,b,c] = await Promise.all(['space-one','space-two','space-three'].map(register))
  const {room} = await api('POST','/rooms',a.token,{name:'联机楼层'})
  for (const actor of [b,c]) await api('POST','/rooms/join',actor.token,{code:room.code})
  const [aw,bw,cw] = await Promise.all([a,b,c].map(u=>connect(u.token)))
  const send = (x, extra={}) => aw.ws.send(JSON.stringify({type:'pose',x,z:1,angle:0,action:'walk',...extra}))
  send(-1)
  await until(()=>bw.events.some(e=>e.type==='pose'&&e.x===-1))
  await api('POST','/space',a.token,{space:'pantry'})
  await api('POST','/space',b.token,{space:'pantry'})
  await until(()=>cw.events.some(e=>e.type==='member'&&e.user.id===a.user.id&&e.user.space==='pantry'))
  send(2,{space:'office',spaceVersion:0})
  send(3)
  send(4,{space:'pantry',spaceVersion:1})
  await until(()=>bw.events.some(e=>e.type==='pose'&&e.x===4&&e.space==='pantry'))
  assert.ok(!cw.events.some(e=>e.type==='pose'&&e.x===4))
  assert.ok(!bw.events.some(e=>e.type==='pose'&&[2,3].includes(e.x)))
  const same=(await api('POST','/space',a.token,{space:'pantry'})).user
  assert.equal(same.pose.x,4)
  assert.equal(same.spaceVersion,1)
  assert.equal(same.seat,0)
  const back=(await api('POST','/space',a.token,{space:'office'})).user
  assert.equal(back.pose.x,1.75)
  assert.equal(back.spaceVersion,2)
  send(5,{space:'office',spaceVersion:0})
  send(6,{space:'office',spaceVersion:2})
  await until(()=>cw.events.some(e=>e.type==='pose'&&e.x===6))
  assert.ok(!cw.events.some(e=>e.type==='pose'&&e.x===5))
  await api('PATCH','/room',b.token,{labels:{office:'改名'}},403)
  await api('PATCH','/room',a.token,{theme:'night',labels:{invalid:'x'}},400)
  await api('PATCH','/room',a.token,{labels:{paper:'x'.repeat(25)}},400)
  assert.equal((await api('GET','/room',a.token)).room.theme,'day')
  await api('PATCH','/profile',a.token,{playPrefs:{autopilot:'yes'}},400)
  await api('PATCH','/profile',a.token,{playPrefs:{pilotStyle:'unknown'}},400)
  const focused=await api('PATCH','/profile',a.token,{playPrefs:{pilotStyle:'focused'}})
  assert.equal(focused.user.playPrefs.pilotStyle,'focused')
  const extraLabels=Object.fromEntries(['board','lunchBoard','chat','people','status','pass','travel','boardNav','chatOpen'].map(key=>[key,'聚会空间']))
  const customized=await api('PATCH','/room',a.token,{labels:extraLabels})
  assert.deepEqual(customized.room.labels,extraLabels)
  await api('PATCH','/profile',a.token,{playPrefs:{phrases:{tap:'x'.repeat(41)}}},400)
  await api('POST','/space',a.token,{space:'unknown'},400)
})

test('同空间、距离、授权、屏蔽、在线、连击和瞬时事件均由服务端判定', async t => {
  const {api,register,connect} = await setup(t)
  const [a,b,c,d] = await Promise.all(['play-one','play-two','play-three','other-room'].map(register))
  const {room} = await api('POST','/rooms',a.token,{name:'互动内测'})
  for (const u of [b,c]) await api('POST','/rooms/join',u.token,{code:room.code})
  await api('POST','/rooms',d.token,{name:'独立办公室'})
  const [aw,bw,cw,dw] = await Promise.all([a,b,c,d].map(u=>connect(u.token)))
  const act=(kind,status=200,to=b.user.id) => api('POST','/play',a.token,{to,kind},status)
  await api('PATCH','/profile',b.token,{playPrefs:{allowPlay:false}})
  await act('tap',403)
  await act('tap',404,d.user.id)
  await api('PATCH','/profile',b.token,{playPrefs:{allowPlay:true}})
  await until(()=>aw.events.some(e=>e.type==='member'&&e.user.id===b.user.id&&e.user.playPrefs.allowPlay))
  await api('POST','/space',c.token,{space:'arcade'})
  await api('POST','/space',a.token,{space:'arcade'})
  const returned=await api('POST','/space',a.token,{space:'office'})
  const playRequest={kind:'tap',to:b.user.id,space:'office'}
  await api('POST','/play',a.token,{...playRequest,spaceVersion:0},409)
  const first=(await api('POST','/play',a.token,{...playRequest,spaceVersion:returned.user.spaceVersion})).item
  await until(()=>bw.events.some(e=>e.type==='play'&&e.item.id===first.id))
  assert.equal(first.from,a.user.id)
  assert.equal(first.combo,1)
  await act('tap',429)
  await sleep(365)
  assert.equal((await act('tap')).item.combo,2)
  await api('POST','/space',b.token,{space:'pantry'})
  await act('paper',409)
  await api('POST','/space',b.token,{space:'office'})
  await sleep(365)
  await api('POST','/shift',b.token,{mode:'off'})
  await act('paper',409)
  await api('POST','/shift',b.token,{mode:'working'})
  async function moveB(x) {
    bw.ws.send(JSON.stringify({type:'pose',space:'office',spaceVersion:2,x,z:6.23,angle:0,action:'idle'}))
    await until(async()=> (await api('GET','/me',b.token)).user.pose.x===x)
  }
  await moveB(-5)
  await act('argue',409)
  assert.equal((await act('paper')).item.combo,1)
  await sleep(365)
  await moveB(-7)
  await act('tomato',409)
  await sleep(60)
  await moveB(1.7)
  await api('POST','/blocks',b.token,{userId:a.user.id})
  await act('tomato',403)
  await api('DELETE','/blocks/'+a.user.id,b.token)
  const original=(await api('GET','/me',b.token)).user
  const last=(await act('tomato')).item
  await until(()=>bw.events.some(e=>e.type==='play'&&e.item.id===last.id))
  const changed=(await api('GET','/me',b.token)).user
  assert.deepEqual(changed.reaction,last.reaction)
  assert.deepEqual({...changed,reaction:original.reaction},original)
  await sleep(2050)
  assert.equal((await act('tomato')).item.combo,1)
  assert.ok(!cw.events.some(e=>e.type==='play'))
  assert.ok(!dw.events.some(e=>e.type==='play'))
  const closed=new Promise(done=>bw.ws.once('close',done))
  bw.ws.close()
  await closed
  await until(async()=>!(await api('GET','/me',b.token)).user.online)
  await act('tap',409)
  const reconnected=await connect(b.token)
  assert.ok(!reconnected.events.some(e=>e.type==='play'))
  assert.equal((await api('GET','/messages',b.token)).items.length,0)
})
