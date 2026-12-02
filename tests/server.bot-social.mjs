import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createBotSocial,
  BOT_REST_MS,
  PLAYER_REST_MS,
  REPLY_DELAY_MS,
} from '../shared/bot-social.mjs'
import { applyPrank } from '../shared/prank-rules.mjs'

function fixture(roll = 0) {
  const bot = {
    id: 'ai:A:12',
    space: 'office',
    spaceVersion: 0,
    activity: 'coffee',
    pose: { x: 0, z: 0, action: 'type' },
  }
  const second = { ...bot, id: 'ai:A:13', pose: { ...bot.pose } }
  const human = (id) => ({ id, x: 2, z: 0, spaceVersion: 0 })
  const a = human('A'),
    b = human('B')
  let now = 10_000,
    players = [a, b],
    draws = 0
  const social = createBotSocial(() => {
    draws++
    return roll
  })
  const events = [],
    reactions = new Map()
  const tick = (bots = [bot]) =>
    social.tick(
      bots,
      now,
      () => players,
      (npc, p, kind, reason) => {
        events.push([npc.id, p.id, kind, reason])
        return true
      },
    )
  function hit(p, kind = 'tap', npc = bot) {
    const before = reactions.get(npc.id),
      next = applyPrank(before, kind, now)
    social.received(npc, p, kind, before, next, now)
    reactions.set(npc.id, next)
  }
  return {
    bot,
    second,
    a,
    b,
    events,
    tick,
    hit,
    social,
    advance: (n) => (now += n),
    draws: () => draws,
    setPlayers: (p) => (players = p),
  }
}
test('路过才有机会；每段路只掷一次，不改变路线，也不能三人轮番闹同一位玩家', () => {
  const f = fixture()
  f.setPlayers([f.a])
  f.tick()
  assert.equal(f.draws(), 0)
  f.bot.pose.action = 'walk'
  f.a.x = 5
  f.tick()
  assert.equal(f.draws(), 0)
  f.a.x = 2
  const pose = { ...f.bot.pose }
  f.tick()
  assert.deepEqual(f.events, [[f.bot.id, 'A', 'paper', 'passing']])
  assert.deepEqual(f.bot.pose, pose)
  f.second.pose.action = 'walk'
  f.advance(BOT_REST_MS + 1)
  f.tick([f.second])
  assert.equal(f.events.length, 1)
  f.advance(PLAYER_REST_MS - BOT_REST_MS)
  f.tick([f.second])
  assert.equal(f.events.length, 2)
  const miss = fixture(0.9)
  miss.bot.pose.action = 'walk'
  for (let i = 0; i < 30; i++) {
    miss.tick()
    miss.advance(350)
  }
  assert.equal(miss.draws(), 1)
  assert.equal(miss.events.length, 0)
})
test('普通生气不还手，抵达生气阈值后只回最近实际出手的人一次', () => {
  const f = fixture()
  for (let i = 0; i < 3; i++) f.hit(f.a)
  f.advance(3000)
  f.tick()
  assert.equal(f.events.length, 0)
  f.hit(f.a)
  f.advance(400)
  f.hit(f.b)
  f.b.x = 5
  f.advance(REPLY_DELAY_MS - 401)
  f.tick()
  assert.equal(f.events.length, 0)
  f.advance(1)
  f.tick()
  assert.deepEqual(f.events, [[f.bot.id, 'B', 'paper', 'retort']])
  for (let i = 0; i < 25; i++) {
    f.hit(f.b)
    f.advance(6000)
    f.tick()
  }
  assert.equal(f.events.length, 1)
})
test('即使怒气仍未消，递茶也撤销还手；离开范围再回来、切空间、取消互动都撤销', () => {
  for (const stop of [
    'tea',
    'away',
    'changed-space',
    'opt-out',
    'empty',
    'bot-left',
  ]) {
    const f = fixture()
    for (let i = 0; i < 6; i++) f.hit(f.a)
    if (stop === 'tea') {
      f.hit(f.b, 'tea')
      f.hit(f.a)
    } // still angry, no new episode
    if (stop === 'away') {
      f.social.playerMoved([f.bot], { ...f.a, x: 12 })
      f.a.x = 1
    }
    if (stop === 'changed-space') f.a.spaceVersion++
    if (stop === 'opt-out') f.social.cancelPlayer(f.a.id)
    if (stop === 'empty') f.setPlayers([])
    if (stop === 'bot-left') f.bot.spaceVersion++
    f.advance(REPLY_DELAY_MS + 1)
    f.tick()
    assert.deepEqual(f.events, [], stop)
  }
})
