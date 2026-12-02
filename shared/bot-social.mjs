import { PRANK_RANGES, reactionAt } from './prank-rules.mjs'

export const BOT_REST_MS = 120_000
export const PLAYER_REST_MS = 180_000
export const REPLY_DELAY_MS = 2_100
const passingDistance = 3.5

// One instance per occupied room. Decisions never write to the itinerary or the player's pose.
export function createBotSocial(random = Math.random) {
  const encounters = new Map()
  const replies = new Map()
  const quietUntil = new Map()
  const protectedUntil = new Map()
  const leg = (bot) => bot.spaceVersion + '/' + bot.activity
  const distance = (bot, player) =>
    Math.hypot(bot.pose.x - player.x, bot.pose.z - player.z)

  function received(bot, player, kind, previous, next, now) {
    quietUntil.set(
      bot.id,
      Math.max(
        quietUntil.get(bot.id) || 0,
        now + (kind === 'tea' ? 30_000 : 12_000),
      ),
    )
    if (kind === 'tea' || reactionAt(next, now).level !== 'angry') {
      replies.delete(bot.id)
      return
    }
    const pending = replies.get(bot.id)
    if (!pending && reactionAt(previous, now).level === 'angry') return
    // Further hits can change the offender, but cannot postpone or rearm this episode.
    replies.set(bot.id, {
      playerId: player.id,
      playerVersion: player.spaceVersion,
      botVersion: bot.spaceVersion,
      due: pending?.due ?? now + REPLY_DELAY_MS,
    })
  }

  function cancelPlayer(id) {
    for (const [bot, reply] of replies)
      if (reply.playerId === id) replies.delete(bot)
  }
  function playerMoved(bots, player) {
    for (const [id, reply] of replies) {
      if (reply.playerId !== player.id) continue
      const bot = bots.find((b) => b.id === id)
      if (!bot || distance(bot, player) > PRANK_RANGES.paper) replies.delete(id)
    }
  }

  function tick(bots, now, nearby, emit) {
    for (const [id, until] of protectedUntil)
      if (until <= now) protectedUntil.delete(id)
    for (const bot of bots) {
      const reply = replies.get(bot.id)
      let target, kind, reason
      if (reply) {
        target = nearby(bot).find(
          (player) =>
            player.id === reply.playerId &&
            player.spaceVersion === reply.playerVersion &&
            distance(bot, player) <= PRANK_RANGES.paper,
        )
        if (
          !target ||
          bot.spaceVersion !== reply.botVersion ||
          now > reply.due + 2_000
        ) {
          replies.delete(bot.id)
          continue
        }
        if (now < reply.due) continue
        replies.delete(bot.id)
        kind = distance(bot, target) <= PRANK_RANGES.tap ? 'tap' : 'paper'
        reason = 'retort'
      } else {
        if (
          bot.pose.action !== 'walk' ||
          protectedUntil.has(bot.id) ||
          encounters.get(bot.id) === leg(bot) ||
          now < (quietUntil.get(bot.id) || 0)
        )
          continue
        const candidates = nearby(bot)
          .filter(
            (player) =>
              !protectedUntil.has(player.id) &&
              distance(bot, player) <= passingDistance,
          )
          .sort((a, b) => distance(bot, a) - distance(bot, b))
        if (!candidates.length) continue
        encounters.set(bot.id, leg(bot))
        if (random() >= 0.32) continue
        target = candidates[0]
        kind = 'paper'
        reason = 'passing'
      }
      if (protectedUntil.has(target.id) || protectedUntil.has(bot.id)) continue
      if (emit(bot, target, kind, reason)) {
        protectedUntil.set(bot.id, now + BOT_REST_MS)
        protectedUntil.set(target.id, now + PLAYER_REST_MS)
      }
    }
  }
  return { received, cancelPlayer, playerMoved, tick }
}
