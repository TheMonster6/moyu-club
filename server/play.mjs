import { randomUUID } from 'node:crypto'
/* ○2 · 111 110 115 116 */
import { BOT_REST_MS, PLAYER_REST_MS } from '../shared/bot-social.mjs'
import { entranceForSeat } from '../shared/ai-office.mjs'
import { choice, object, reject, str } from './validate.mjs'
import {
  applyPrank,
  EMPTY_REACTION,
  isAtTargetDesk,
  PRANK_RANGES,
  reactionAt,
  REACTION_DECAY_MS,
  seatPoint,
} from '../shared/prank-rules.mjs'

export const spaces = ['office', 'pantry', 'arcade']
const kinds = Object.keys(PRANK_RANGES)
const labelKeys = [
  ...spaces,
  ...kinds,
  'work',
  'coffee',
  'lounge',
  'game',
  'lunch',
  'meeting',
  'exit',
  'desk',
  'board',
  'lunchBoard',
  'chat',
  'people',
  'status',
  'pass',
  'travel',
  'boardNav',
  'chatOpen',
]
export function entrancePose(seat) {
  return { ...entranceForSeat(seat), angle: Math.PI, action: 'idle' }
}

function patchStrings(current, patch, keys, max, label) {
  object(patch)
  const result = { ...current }
  for (const [key, raw] of Object.entries(patch)) {
    choice(key, keys, label)
    const value = str(raw, max, label)
    if (value) result[key] = value
    else delete result[key]
  }
  return result
}
export function roomLabels(current, patch) {
  return patchStrings(current, patch, labelKeys, 24, '办公室自定义文字')
}
export function preferences(row) {
  return {
    allowPlay: true,
    autopilot: false,
    pilotStyle: 'balanced',
    phrases: {},
    ...JSON.parse(row.play_prefs),
  }
}
export function patchPreferences(row, patch) {
  object(patch)
  // Preserve absent keys as absent; an unrelated edit is not an explicit consent choice.
  const next = JSON.parse(row.play_prefs)
  for (const [key, value] of Object.entries(patch)) {
    choice(key, ['allowPlay', 'autopilot', 'pilotStyle', 'phrases'], '互动偏好')
    if (key === 'phrases')
      next.phrases = patchStrings(next.phrases, value, kinds, 40, '互动短语')
    else if (key === 'pilotStyle')
      next.pilotStyle = choice(
        value,
        ['balanced', 'focused', 'social'],
        '托管风格',
      )
    else if (typeof value === 'boolean') next[key] = value
    else reject(400, '互动偏好需要布尔值')
  }
  return JSON.stringify(next)
}

function currentPoint(row, live) {
  const pose = live.positions.get(row.id) ?? JSON.parse(row.pose || 'null')
  if (pose && Number.isFinite(pose.x) && Number.isFinite(pose.z)) return pose
  if (row.space !== 'office' || row.shift === 'idle')
    return entranceForSeat(row.seat)
  // The office renders a returning worker without a saved pose at their assigned seat.
  return seatPoint(row.seat)
}
export function reactionSnapshot(row, now = Date.now()) {
  if (!row?.reaction) return EMPTY_REACTION
  const base = JSON.parse(row.reaction)
  const { points, screenOff } = reactionAt(base, now)
  // Preserve partial decay progress, including the next 12-second boundary.
  return {
    points,
    at: base.at + (base.points - points) * REACTION_DECAY_MS,
    screenUntil: screenOff ? base.screenUntil : 0,
  }
}
export function playActions(db, live, member, pairBlocked, roomSend) {
  function apply(roomId, id, bot, kind, at) {
    const saved = bot
      ? db.get(
          'SELECT reaction FROM ai_reactions WHERE room=? AND seat=? AND expires>?',
          roomId,
          bot.seat,
          at,
        )
      : db.get('SELECT reaction FROM users WHERE id=?', id)
    const previous = reactionSnapshot(saved, at)
    if (kind === 'unplug' && previous.screenUntil > at)
      reject(409, '显示器已熄屏，等屏幕亮起再试')
    const reaction = applyPrank(previous, kind, at)
    if (bot) {
      const expires = Math.max(
        reaction.screenUntil,
        at + Math.max(1, reaction.points) * REACTION_DECAY_MS,
      )
      db.run(
        'INSERT OR REPLACE INTO ai_reactions(room,seat,reaction,expires) VALUES(?,?,?,?)',
        roomId,
        bot.seat,
        JSON.stringify(reaction),
        expires,
      )
    } else
      db.run(
        'UPDATE users SET reaction=? WHERE id=?',
        JSON.stringify(reaction),
        id,
      )
    return { previous, reaction }
  }
  function publish(roomId, fields) {
    const item = { id: randomUUID(), ...fields }
    roomSend(
      roomId,
      { type: 'play', item },
      (id) =>
        live.peers.get(id)?.space === item.space &&
        !pairBlocked(id, item.from) &&
        !pairBlocked(id, item.to),
    )
    return { item }
  }
  function eligible(roomId, bot, peer) {
    if (
      !peer ||
      peer.room !== roomId ||
      peer.space !== bot.space ||
      peer.socket.readyState !== 1
    )
      return null
    const row = db.get(
      'SELECT id,room,seat,space,space_version,pose,shift,play_prefs FROM users WHERE id=? AND room=?',
      peer.uid,
      roomId,
    )
    if (
      !row ||
      row.shift === 'off' ||
      row.space !== bot.space ||
      !preferences(row).allowPlay ||
      pairBlocked(row.id, bot.id)
    )
      return null
    const pose = live.positions.get(row.id) ?? JSON.parse(row.pose || 'null')
    if (pose && ['pack', 'escape', 'off'].includes(pose.action)) return null
    return {
      id: row.id,
      spaceVersion: row.space_version,
      ...currentPoint(row, live),
    }
  }
  function botPlayers(roomId, bot, peers) {
    const players = []
    for (const peer of peers) {
      const player = eligible(roomId, bot, peer)
      if (player) players.push(player)
    }
    return players
  }
  function botThrow(roomId, planned, player, kind, initiative) {
    const bot = live.botTarget(roomId, planned.id)
    if (
      !bot ||
      bot.spaceVersion !== planned.spaceVersion ||
      bot.space !== planned.space
    )
      return false
    const target = eligible(roomId, bot, live.peers.get(player.id))
    if (
      !target ||
      target.spaceVersion !== player.spaceVersion ||
      Math.hypot(target.x - bot.pose.x, target.z - bot.pose.z) >
        (initiative === 'passing' ? 3.5 : PRANK_RANGES[kind])
    )
      return false
    const at = Date.now()
    const state = db.get(
      'SELECT reaction FROM ai_reactions WHERE room=? AND seat=? AND expires>?',
      roomId,
      bot.seat,
      at,
    )
    const angry = reactionAt(reactionSnapshot(state, at), at).level === 'angry'
    if (angry !== (initiative === 'retort')) return false
    const changed = db.atomic(() => {
      if (
        db.get(
          'SELECT 1 FROM ai_play_rest WHERE actor IN (?,?) AND expires>? LIMIT 1',
          bot.id,
          target.id,
          at,
        )
      )
        return null
      const { reaction } = apply(roomId, target.id, null, kind, at)
      db.run(
        'INSERT OR REPLACE INTO ai_play_rest(actor,expires) VALUES(?,?),(?,?)',
        bot.id,
        at + BOT_REST_MS,
        target.id,
        at + PLAYER_REST_MS,
      )
      return reaction
    })
    if (!changed) return false
    publish(roomId, {
      from: bot.id,
      to: target.id,
      kind,
      initiative,
      space: bot.space,
      combo: 1,
      at,
      reaction: changed,
    })
    return true
  }
  // Bound each entry's lifetime to the combo window, including after disconnect.
  const recent = new Map()
  function play(row, body) {
    const kind = choice(body.kind, kinds, '互动动作')
    const bot =
      typeof body.to === 'string' && body.to.startsWith('ai:')
        ? live.botTarget(row.room, body.to)
        : null
    const target = bot ?? member(row, body.to)
    const ownConnection = live.peers.get(row.id),
      targetConnection = bot ? bot.id : live.peers.get(target.id)
    if (
      !ownConnection ||
      !targetConnection ||
      row.shift === 'off' ||
      target.shift === 'off'
    )
      reject(409, '双方都需要在线并在场')
    if (row.space !== target.space) reject(409, '请先前往同一空间')
    if (body.space !== undefined && body.space !== row.space)
      reject(409, '所在空间已改变')
    if (
      body.spaceVersion !== undefined &&
      body.spaceVersion !== row.space_version
    )
      reject(409, '空间已切换，请重新互动')
    if (
      pairBlocked(row.id, target.id) ||
      !(bot ? bot.playPrefs : preferences(target)).allowPlay
    )
      reject(403, '对方目前未开放趣味互动')
    const from = currentPoint(row, live),
      to = bot ? bot.pose : currentPoint(target, live)
    if (kind === 'unplug') {
      if (row.space !== 'office') reject(409, '拔虚拟显示器需要在办公室进行')
      if (!isAtTargetDesk(from, to, target.seat))
        reject(409, '请和对方都走到对方的工位旁')
    }
    const radius = PRANK_RANGES[kind]
    if (Math.hypot(from.x - to.x, from.z - to.z) > radius)
      reject(409, '请先靠近同事')
    const at = Date.now(),
      prior = recent.get(row.id)
    const targetVersion = bot ? bot.spaceVersion : target.space_version
    if (prior && at - prior.at < 350) reject(429, '等上一招结束再来')
    const chained =
      prior &&
      at - prior.at <= 2000 &&
      prior.to === target.id &&
      prior.kind === kind &&
      prior.room === row.room &&
      prior.version === row.space_version &&
      prior.targetVersion === targetVersion &&
      prior.ownConnection === ownConnection &&
      prior.targetConnection === targetConnection
    const { previous, reaction } = db.atomic(() =>
      apply(row.room, target.id, bot, kind, at),
    )
    const item = {
      from: row.id,
      to: target.id,
      kind,
      space: row.space,
      combo: chained ? Math.min(99, prior.combo + 1) : 1,
      at,
      reaction,
    }
    const entry = {
      ...item,
      room: row.room,
      version: row.space_version,
      targetVersion,
      ownConnection,
      targetConnection,
    }
    recent.set(row.id, entry)
    setTimeout(() => {
      if (recent.get(row.id) === entry) recent.delete(row.id)
    }, 2001).unref()
    if (bot)
      live.botReceived(
        row.room,
        bot,
        { id: row.id, spaceVersion: row.space_version },
        kind,
        previous,
        reaction,
        at,
      )
    return publish(row.room, item)
  }
  return { play, botPlayers, botThrow }
}
