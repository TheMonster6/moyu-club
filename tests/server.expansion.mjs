import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { openDatabase } from '../server/db.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { CAPACITY, SEATS, POINTS, MILLS, adjacentSeat } from '../shared/office-layout.mjs'
import { AI_SEATS, sampleOfficeBots } from '../shared/ai-office.mjs'
import { rackBalls, simulateShot } from '../shared/billiards.mjs'

test('四个六席岛就近分配，AI 保留身份，原反应数据迁移可重复', async (t) => {
  assert.equal(CAPACITY, 24)
  for (let g = 0; g < 4; g++) assert.equal(SEATS.filter((p) => p.group === g).length, 6)
  assert.equal(adjacentSeat(new Set()), 0)
  assert.equal(adjacentSeat(new Set([23])), 22)
  assert.deepEqual(
    AI_SEATS.map((s) => s.id),
    [24, 25, 26],
  )
  assert.match(sampleOfficeBots('same', 0)[0].id, /:12$/)
  const tmp = await temporaryOffice('extension-migration')
  t.after(() => tmp.dispose())
  let db = openDatabase(tmp.directory)
  db.close()
  const c = new DatabaseSync(join(tmp.directory, 'office.sqlite'))
  c.exec(`PRAGMA foreign_keys=ON;
 INSERT INTO rooms(id,name,code,owner) VALUES('r','旧房','OLD','owner');DROP TABLE ai_reactions;
 CREATE TABLE ai_reactions(room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,seat INTEGER NOT NULL CHECK(seat BETWEEN 12 AND 14),reaction TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(room,seat));
 INSERT INTO ai_reactions VALUES('r',12,'{"points":3,"at":100,"screenUntil":101}',999999);
 INSERT INTO users(id,username,password,nickname,room,seat) VALUES('one','migration','unused','试验','r',11);`)
  c.close()
  for (let i = 0; i < 2; i++) {
    db = openDatabase(tmp.directory)
    assert.equal(db.get('SELECT seat FROM users WHERE id=?', 'one').seat, 11)
    assert.equal(db.get('SELECT seat FROM ai_reactions WHERE room=?', 'r').seat, 24)
    db.close()
  }
})

test('台球有碰撞、反弹、入袋、母球复位，固定输入和回放结算一致', () => {
  const shot = simulateShot(rackBalls(), 0, 0.9, true)
  assert.ok(shot.duration > 300 && shot.frames.length > 10)
  assert.ok(
    shot.balls.some(
      (b) => b.id !== 0 && Math.abs(b.x - rackBalls().find((a) => a.id === b.id).x) > 0.04,
    ),
  )
  assert.deepEqual(shot.balls, simulateShot(rackBalls(), 0, 0.9).balls)
  const sunk = simulateShot(
    [
      { id: 0, x: 1, z: 0.5 },
      { id: 1, x: 1, z: 0.2 },
    ],
    -Math.PI / 2,
    0.5,
  )
  assert.equal(sunk.potted, 1)
  assert.equal(sunk.balls.length, 1)
  const scratched = simulateShot(
    [
      { id: 0, x: 1, z: 0.12 },
      { id: 1, x: 0.48, z: 0.5 },
    ],
    -Math.PI / 2,
    0.4,
  )
  assert.ok(scratched.scratch)
  assert.ok(Math.hypot(scratched.balls[0].x - 0.48, scratched.balls[0].z - 0.5) > 0.06)
  const bank = simulateShot([{ id: 0, x: 0.5, z: 0.3 }], Math.PI, 0.8, true)
  assert.ok(
    bank.frames.some(
      (f, i) => i > 0 && f[0] && bank.frames[i - 1][0] && f[0].x > bank.frames[i - 1][0].x,
    ),
  )
})

test('两台跑步机独占和独立调速；球局轮换、接手和重启保留；附件自愿递交', async (t) => {
  const tmp = await temporaryOffice('recreation'),
    wsList = []
  let server, base
  async function boot() {
    server = makeServer({ directory: tmp.directory })
    base = 'http://127.0.0.1:' + (await server.listen(0)).port
  }
  await boot()
  t.after(async () => {
    for (const w of wsList) w.terminate()
    await server.close()
    await tmp.dispose()
  })
  async function api(who, path, body, exp = 200) {
    const res = await fetch(base + '/api' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(who ? { Authorization: 'Bearer ' + who.token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const d = await res.json()
    assert.equal(res.status, exp, path + ' ' + JSON.stringify(d).slice(0, 160))
    return d
  }
  const create = (n) =>
    api(null, '/register', {
      username: 'facility' + n,
      password: 'local-test-only',
      nickname: '会员' + n,
    })
  const [a, b, c, d] = await Promise.all([1, 2, 3, 4].map(create))
  const { room } = await api(a, '/rooms', { name: '休息区试验室' })
  for (const u of [b, c]) await api(u, '/rooms/join', { code: room.code })
  await api(d, '/rooms', { name: '另一间' })
  async function connect(u) {
    const ws = new WebSocket(base.replace('http', 'ws') + '/ws')
    wsList.push(ws)
    await once(ws, 'open')
    const first = once(ws, 'message')
    ws.send(JSON.stringify({ type: 'auth', token: u.token }))
    const snapshot = JSON.parse((await first)[0])
    u.ws = ws
    assert.ok(snapshot.amenities)
    return snapshot
  }
  await Promise.all([a, b, c, d].map(connect))
  const act = (u, action, args = {}, exp = 200) => api(u, '/amenities', { action, ...args }, exp)
  async function go(u, k) {
    const pt = POINTS[k]
    await new Promise((r) => setTimeout(r, 65))
    u.ws.send(
      JSON.stringify({
        type: 'pose',
        space: 'office',
        spaceVersion: 0,
        x: pt.x,
        z: pt.z,
        angle: 0,
        action: 'idle',
      }),
    )
    for (let i = 0; i < 30; i++) {
      if ((await api(u, '/me')).user.pose?.x === pt.x) return
      await new Promise((r) => setTimeout(r, 20))
    }
    throw Error('pose timeout')
  }
  await act(a, 'mill.join', { index: 0 }, 409)
  await Promise.all([go(a, 'mill0'), go(b, 'mill1'), go(c, 'mill0')])
  await act(a, 'mill.join', { index: 0 })
  await act(b, 'mill.join', { index: 1 })
  await act(c, 'mill.join', { index: 0 }, 409)
  await act(a, 'mill.speed', { index: 0, speed: 10 })
  await act(c, 'mill.speed', { index: 0, speed: 12 }, 403)
  assert.deepEqual(
    (await api(a, '/room')).amenities.mills.map((m) => m.speed),
    [10, 5],
  )
  assert.deepEqual((await api(d, '/room')).amenities.mills, [null, null])
  await act(a, 'leave')
  await new Promise(r=>setTimeout(r,80))
  b.ws.send(JSON.stringify({type:'pose',space:'office',spaceVersion:0,...MILLS[1],angle:0,action:'treadmill'}))
  for(let i=0;i<30&&(await api(b,'/me')).user.pose?.action!=='treadmill';i++)await new Promise(r=>setTimeout(r,20))
  assert.equal((await api(b,'/me')).user.pose.action,'treadmill')
  const closed=once(b.ws,'close')
  b.ws.close()
  await closed
  const rejoined=await connect(b)
  assert.deepEqual(rejoined.amenities.mills,[null,null])
  const resumed=rejoined.members.find(m=>m.id===b.user.id).pose
  assert.equal(resumed.action,'idle')
  assert.equal(resumed.x,POINTS.mill1.x)
  await Promise.all([go(a, 'pool0'), go(b, 'pool1'), go(c, 'pool0')])
  await act(a, 'pool.join')
  let r = await act(a, 'pool.shoot', { serial: 0, angle: 0, power: 0.14 })
  assert.equal(r.amenities.pool.serial, 1)
  await act(b, 'pool.join')
  await act(c, 'pool.join', {}, 409)
  await act(b, 'pool.shoot', { serial: 1, angle: 0, power: 0.1 }, 403)
  await new Promise((r2) => setTimeout(r2, r.amenities.pool.shot.duration + 40))
  r = await act(a, 'pool.shoot', { serial: 1, angle: 0.58, power: 0.2 })
  const balls = r.amenities.pool.balls
  assert.equal(r.amenities.pool.players[r.amenities.pool.turn], b.user.id)
  await act(a, 'leave')
  await act(c, 'pool.join')
  r = await api(c, '/room')
  assert.deepEqual(r.amenities.pool.balls, balls)
  assert.deepEqual(r.amenities.pool.players, [c.user.id, b.user.id])
  await Promise.all([go(a, 'printer'), go(c, 'printer')])
  await act(a, 'hr.pickup')
  await act(c, 'hr.pickup', {}, 409)
  await act(a, 'hr.deliver', {}, 409)
  await go(a, 'boss')
  const delivered = await act(a, 'hr.deliver')
  assert.equal(delivered.amenities.delivery.done, 0)
  assert.equal(delivered.amenities.door.by, a.user.id)
  await act(a, 'door.knock', {}, 409)
  await server.close()
  await boot()
  const restored = await connect(a)
  assert.deepEqual(restored.amenities.pool.balls, balls)
  assert.equal(restored.amenities.pool.serial, 2)
  assert.deepEqual(restored.amenities.pool.players, [null, null])
})
