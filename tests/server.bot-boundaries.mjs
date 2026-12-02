import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { AI_SEATS } from '../shared/ai-office.mjs'
import { REPLY_DELAY_MS } from '../shared/bot-social.mjs'

test('真实连接：走开又回来、撤销再开启、切换空间和下班都不会补打；重启仍有保护期', async (t) => {
  const temp = await temporaryOffice('npc-cancel')
  const clock = Date.now(),
    events = []
  let app,
    base,
    ws,
    token,
    bot,
    version = 0
  async function start() {
    app = makeServer({ directory: temp.directory, botClock: () => clock })
    base = 'http://127.0.0.1:' + (await app.listen(0)).port
  }
  await start()
  t.after(async () => {
    ws?.terminate()
    await app.close()
    await temp.dispose()
  })
  async function api(path, body, method = 'POST') {
    const r = await fetch(base + '/api' + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const result = await r.json()
    assert.ok(r.ok, path + ' ' + result.error)
    return result
  }
  async function position(x, z) {
    ws.send(
      JSON.stringify({
        type: 'pose',
        space: 'office',
        spaceVersion: version,
        x,
        z,
        angle: 0,
        action: 'idle',
      }),
    )
    for (let n = 0; n < 40; n++) {
      const { user } = await api('/me', null, 'GET')
      if (user.pose?.x === x && user.pose?.z === z) return
      await delay(20)
    }
    throw Error('position not stored')
  }
  async function connect() {
    ws = new WebSocket(base.replace('http:', 'ws:') + '/ws')
    await once(ws, 'open')
    const initial = once(ws, 'message')
    ws.on('message', (bytes) => {
      const msg = JSON.parse(bytes)
      if (msg.type === 'play' && msg.item.initiative) events.push(msg.item)
    })
    ws.send(JSON.stringify({ type: 'auth', token }))
    const snapshot = JSON.parse((await initial)[0])
    bot = snapshot.bots[0]
    version = snapshot.members[0].spaceVersion
    await position(AI_SEATS[0].approach.x, AI_SEATS[0].approach.z)
  }
  token = (
    await api('/register', {
      username: 'npc-cancellation',
      password: 'only-local-fixture',
    })
  ).token
  await api('/rooms', { name: '还手取消测试' })
  await connect()
  async function play(kind) {
    await delay(375)
    return (
      await api('/play', {
        to: bot.id,
        kind,
        space: 'office',
        spaceVersion: version,
      })
    ).item.reaction
  }
  async function provoke() {
    let state = await play('tea')
    while (state.points) state = await play('tea')
    for (let i = 0; i < 4; i++) state = await play('tap')
    assert.equal(state.points, 4)
  }
  for (const mode of ['away', 'optout', 'space', 'off']) {
    await provoke()
    if (mode === 'away') {
      await position(1.75, 6.23)
      await delay(70)
      await position(AI_SEATS[0].approach.x, AI_SEATS[0].approach.z)
    } else if (mode === 'optout') {
      await api('/profile', { playPrefs: { allowPlay: false } }, 'PATCH')
      await api('/profile', { playPrefs: { allowPlay: true } }, 'PATCH')
    } else if (mode === 'space') {
      await api('/space', { space: 'pantry' })
      const { user } = await api('/space', { space: 'office' })
      version = user.spaceVersion
      await position(AI_SEATS[0].approach.x, AI_SEATS[0].approach.z)
    } else {
      await api('/shift', { mode: 'off' })
      await api('/shift', { mode: 'working' })
    }
    await delay(REPLY_DELAY_MS + 500)
    assert.equal(events.length, 0, mode)
  }
  await provoke()
  await delay(REPLY_DELAY_MS + 550)
  assert.equal(events.length, 1)
  await app.close()
  await start()
  await connect()
  await provoke()
  await delay(REPLY_DELAY_MS + 550)
  assert.equal(events.length, 1, '进程重启后真人保护期仍有效')
})
