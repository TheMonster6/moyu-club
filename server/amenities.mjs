import { newAmenities, useAmenity, leaveEquipment } from '../shared/amenities.mjs'
import { POINTS, MILLS, POOL } from '../shared/office-layout.mjs'
import { entranceForSeat } from '../shared/ai-office.mjs'
import { seatPoint } from '../shared/prank-rules.mjs'
import { reject } from './validate.mjs'

export function makeAmenities(db, live, broadcast) {
  const active = new Map()
  function snapshot(room) {
    let state = active.get(room)
    if (!state) {
      const row = db.get('SELECT pool,done FROM office_facilities WHERE room=?', room)
      state = newAmenities(row ? JSON.parse(row.pool) : undefined)
      if (row) state.delivery.done = row.done
      active.set(room, state)
    }
    return state
  }
  function commit(room, before, next) {
    if (next === before) return next
    // A shot is settled atomically before the animation is broadcast. Empty rooms retain the table only.
    if (next.pool.serial !== before.pool.serial || next.delivery.done !== before.delivery.done) {
      db.run(
        'INSERT OR REPLACE INTO office_facilities(room,pool,done) VALUES(?,?,?)',
        room,
        JSON.stringify({ balls: next.pool.balls, serial: next.pool.serial }),
        next.delivery.done,
      )
    }
    active.set(room, next)
    broadcast(room, { type: 'amenities', amenities: next })
    return next
  }
  function leave(room, id, delivery = true) {
    const s = active.get(room)
    if (s) {
      const i = s.mills.findIndex((m) => m?.id === id)
      const row =
        (i >= 0 || s.pool.players.includes(id)) &&
        db.get('SELECT room,space,pose FROM users WHERE id=?', id)
      if (row && row.room === room && row.space === 'office') {
        const pose = JSON.parse(row.pose || 'null')
        if (
          pose?.action === 'treadmill' ||
          pose?.action === 'poolAim' ||
          pose?.action === 'cueStrike'
        ) {
          const point = i >= 0 ? POINTS[i === 0 ? 'mill0' : 'mill1'] : pose
          db.run(
            'UPDATE users SET pose=? WHERE id=?',
            JSON.stringify({ ...pose, x: point.x, z: point.z, action: 'idle' }),
            id,
          )
        }
      }
      commit(room, s, leaveEquipment(s, id, delivery))
    }
    if (![...live.peers.values()].some((p) => p.room === room)) active.delete(room)
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
  function moved(peer, pose) {
    const s = active.get(peer.room)
    if (!s) return
    const mill = s.mills.findIndex((m) => m?.id === peer.uid)
    if (
      (mill >= 0 && dist(pose, MILLS[mill]) > 2.2) ||
      (s.pool.players.includes(peer.uid) && dist(pose, POOL) > 3.15)
    )
      leave(peer.room, peer.uid, false)
  }
  function act(row, body) {
    const peer = live.peers.get(row.id)
    if (!peer || peer.room !== row.room || row.space !== 'office' || row.shift === 'off')
      reject(409, '请先进入办公区')
    if (body.spaceVersion !== undefined && row.space_version !== body.spaceVersion)
      reject(409, '所在空间已改变')
    const pos =
      live.positions.get(row.id) ??
      JSON.parse(row.pose || 'null') ??
      (row.shift === 'idle' ? entranceForSeat(row.seat) : seatPoint(row.seat))
    const near = (point, r = 1.65) => {
      if (!point || dist(pos, point) > r) reject(409, '请先走到设施旁')
    }
    switch (body.action) {
      case 'mill.join':
      case 'mill.speed':
        near(MILLS[body.index], 2)
        break
      case 'pool.join':
      case 'pool.shoot':
      case 'pool.rack':
        near(POOL, 3)
        break
      case 'hr.pickup':
        near(POINTS.printer)
        break
      case 'hr.deliver':
      case 'door.knock':
        near(POINTS.boss)
        break
    }
    const hr = live.botSnapshot(row.room).find((b) => b.hr)
    const s = snapshot(row.room)
    return {
      amenities: commit(row.room, s, useAmenity(s, row, body, Date.now(), hr?.hr?.round ?? 0)),
    }
  }
  function expire(now) {
    const occupied = new Set([...live.peers.values()].map((p) => p.room))
    for (const [room, s] of active) {
      if (!occupied.has(room)) {
        active.delete(room)
        continue
      }
      if (s.delivery.holder && now >= s.delivery.expires)
        commit(room, s, {
          ...s,
          delivery: { ...s.delivery, holder: null, expires: 0 },
          revision: s.revision + 1,
        })
    }
  }
  return { snapshot, act, leave, moved, expire }
}
