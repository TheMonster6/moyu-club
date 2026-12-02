import { planOfficeBots, sampleOfficeBots } from '../shared/ai-office.mjs'
/* △2 · TW9uc3Rl */
import { reactionSnapshot } from './play.mjs'
import { createBotSocial } from '../shared/bot-social.mjs'

function moved(previous, next) {
  const a = previous.pose,
    b = next.pose
  return (
    previous.space !== next.space ||
    previous.spaceVersion !== next.spaceVersion ||
    previous.activity !== next.activity ||
    previous.hr?.stage!==next.hr?.stage || previous.hr?.round!==next.hr?.round || previous.hr?.door!==next.hr?.door || previous.hr?.hidden!==next.hr?.hidden || a.action !== b.action ||
    a.x !== b.x ||
    a.z !== b.z ||
    a.angle !== b.angle
  )
}

/** One clock for occupied offices. Empty offices retain only an epoch in SQLite. */
export function officeBots(db, broadcast, clock = Date.now, social) {
  const active = new Map()
  let timer
  function advance(id, room, now) {
    const { bots, wakeIn } = planOfficeBots(id, now - room.epoch)
    const changes = []
    for (const [i, bot] of bots.entries()) {
      const previous = room.bots[i]
      if (!moved(previous, bot)) continue
      const { space, spaceVersion, pose, activity } = bot
      const delta = { id: bot.id, space, spaceVersion, pose, activity }
      if(bot.hr && (bot.hr.stage!==previous.hr?.stage || bot.hr.round!==previous.hr?.round || bot.hr.door!==previous.hr?.door || bot.hr.hidden!==previous.hr?.hidden))delta.hr=bot.hr
      if (space !== previous.space || spaceVersion !== previous.spaceVersion) {
        const at = Date.now()
        const saved = db.get(
          'SELECT reaction FROM ai_reactions WHERE room=? AND seat=? AND expires>?',
          id,
          bot.seat,
          at,
        )
        delta.reaction = reactionSnapshot(saved, at)
      }
      changes.push(delta)
    }
    room.bots = bots
    room.next = now + wakeIn
    if (changes.length) broadcast(id, changes, room.peers)
  }
  function tick() {
    const now = clock()
    for (const [id, room] of active) {
      if (now >= room.next) advance(id, room, now)
      if (social)
        room.social.tick(
          room.bots,
          Date.now(),
          (bot) => social.players(id, bot, room.peers),
          (bot, player, kind, reason) =>
            social.throw(id, bot, player, kind, reason),
        )
    }
  }
  return {
    received(roomId, ...args) {
      active.get(roomId)?.social.received(...args)
    },
    cancel(roomId, id) {
      active.get(roomId)?.social.cancelPlayer(id)
    },
    playerMoved(peer, pose) {
      const room = active.get(peer.room)
      if (room)
        room.social.playerMoved(room.bots, {
          id: peer.uid,
          x: pose.x,
          z: pose.z,
        })
    },
    join(peer) {
      let room = active.get(peer.room)
      if (!room) {
        const now = clock()
        db.run(
          'UPDATE rooms SET bot_epoch=? WHERE id=? AND bot_epoch IS NULL',
          now,
          peer.room,
        )
        const epoch = db.get(
          'SELECT bot_epoch FROM rooms WHERE id=?',
          peer.room,
        ).bot_epoch
        const { bots, wakeIn } = planOfficeBots(peer.room, now - epoch)
        room = {
          epoch,
          bots,
          next: now + wakeIn,
          peers: new Set(),
          social: createBotSocial(social?.random),
        }
        active.set(peer.room, room)
      }
      room.peers.add(peer)
      timer ??= setInterval(tick, 350).unref()
    },
    leave(peer) {
      const room = active.get(peer.room)
      if (!room) return
      room.peers.delete(peer)
      if (!room.peers.size) active.delete(peer.room)
      if (!active.size) {
        clearInterval(timer)
        timer = undefined
      }
    },
    target(roomId, id) {
      const room = active.get(roomId)
      if (!room || !room.bots.some((bot) => bot.id === id)) return null
      return sampleOfficeBots(roomId, clock() - room.epoch).find(
        (bot) => bot.id === id && !bot.hr?.hidden,
      )
    },
    snapshot(id) {
      const room = active.get(id)
      if (room) return room.bots
      const epoch = db.get(
        'SELECT bot_epoch FROM rooms WHERE id=?',
        id,
      )?.bot_epoch
      return sampleOfficeBots(id, epoch == null ? 0 : clock() - epoch)
    },
  }
}
