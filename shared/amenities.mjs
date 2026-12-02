import { rackBalls, simulateShot } from './billiards.mjs'
export function newAmenities(saved) {
  return {
    mills: [null, null],
    pool: {
      players: [null, null],
      turn: 0,
      balls: saved?.balls ?? rackBalls(),
      serial: saved?.serial ?? 0,
      shot: null,
    },
    door: { at: 0, by: null },
    delivery: { holder: null, round: -1, done: -1, expires: 0 },
    revision: 0,
  }
}
function requireThat(test, msg, status = 409) {
  if (!test) throw Object.assign(Error(msg), { status })
}
export function leaveEquipment(state, id, releaseDelivery = false) {
  const mills = state.mills.map((m) => (m?.id === id ? null : m))
  const p = state.pool,
    players = p.players.map((uid) => (uid === id ? null : uid))
  const turn = players[p.turn] ? p.turn : Math.max(0, players.findIndex(Boolean))
  const delivery =
    releaseDelivery && state.delivery.holder === id
      ? { ...state.delivery, holder: null, expires: 0 }
      : state.delivery
  if (
    mills.every((m, i) => m === state.mills[i]) &&
    players.every((v, i) => v === p.players[i]) &&
    delivery === state.delivery
  )
    return state
  return { ...state, mills, pool: { ...p, players, turn }, delivery, revision: state.revision + 1 }
}
/** Pure room rule set used by hosted sessions and the separate offline showroom. */
export function useAmenity(initial, actor, cmd, now, hrRound) {
  const id = actor.id
  let state = initial
  if (state.delivery.holder && now >= state.delivery.expires)
    state = { ...state, delivery: { ...state.delivery, holder: null, expires: 0 } }
  if (cmd.action === 'leave') return leaveEquipment(state, id)
  const update = (partial) => ({ ...state, ...partial, revision: state.revision + 1 })
  if (cmd.action === 'mill.join' || cmd.action === 'mill.speed') {
    const i = cmd.index
    requireThat(i === 0 || i === 1, '请选择一台跑步机', 400)
    if (cmd.action === 'mill.join') {
      requireThat(!state.mills[i] || state.mills[i].id === id, '这台跑步机已经有人')
      if (state.mills[i]?.id === id) return state
      state = leaveEquipment(state, id)
    } else requireThat(state.mills[i]?.id === id, '只能调节自己那台跑步机', 403)
    const speed = cmd.action === 'mill.join' ? 5 : cmd.speed
    requireThat(Number.isInteger(speed) && speed >= 2 && speed <= 12, '速度范围为 2–12 km/h', 400)
    const mills = [...state.mills]
    mills[i] = { id, speed }
    return update({ mills })
  }
  if (cmd.action === 'pool.join') {
    if (state.pool.players.includes(id)) return state
    const i = state.pool.players.indexOf(null)
    requireThat(i >= 0, '这张球桌已经坐满了')
    state = leaveEquipment(state, id)
    const p = state.pool,
      players = [...p.players]
    players[i] = id
    return update({ pool: { ...p, players, turn: players[p.turn] ? p.turn : i } })
  }
  if (cmd.action === 'pool.shoot' || cmd.action === 'pool.rack') {
    const p = state.pool
    requireThat(p.players[p.turn] === id, '尚未轮到你击球', 403)
    requireThat(cmd.serial === p.serial, '球局已更新，请重新瞄准')
    requireThat(!p.shot || now >= p.shot.started + p.shot.duration, '球还在滚动')
    if (cmd.action === 'pool.rack') {
      requireThat(p.balls.length === 1, '打完本局才能重新摆球')
      return update({ pool: { ...p, balls: rackBalls(), serial: p.serial + 1, shot: null } })
    }
    requireThat(p.balls.length > 1, '本局已经清台')
    requireThat(
      Number.isFinite(cmd.angle) &&
        Math.abs(cmd.angle) <= Math.PI * 2 &&
        Number.isFinite(cmd.power) &&
        cmd.power >= 0 &&
        cmd.power <= 1,
      '瞄准方向或力度无效',
      400,
    )
    const result = simulateShot(p.balls, cmd.angle, cmd.power)
    const serial = p.serial + 1
    return update({
      pool: {
        ...p,
        serial,
        turn: p.players[1 - p.turn] ? 1 - p.turn : p.turn,
        balls: result.balls,
        shot: {
          serial,
          angle: cmd.angle,
          power: cmd.power,
          started: now,
          duration: result.duration,
          initial: p.balls,
          shooter: id,
          potted: result.potted,
          scratch: result.scratch,
        },
      },
    })
  }
  if (cmd.action === 'door.knock') {
    requireThat(!state.door.at || now - state.door.at > 3000, '会客灯已亮，请稍候')
    return update({ door: { at: now, by: id } })
  }
  const ticket = state.delivery
  if (cmd.action === 'hr.pickup') {
    requireThat(!ticket.holder, '附件已有人领取')
    requireThat(ticket.done !== hrRound, '这批附件已经送到了')
    return update({ delivery: { ...ticket, holder: id, round: hrRound, expires: now + 180000 } })
  }
  if (cmd.action === 'hr.deliver') {
    requireThat(ticket.holder === id, '请先去打印机领取附件')
    return update({
      delivery: { ...ticket, holder: null, done: ticket.round, expires: 0 },
      door: { at: now, by: id },
    })
  }
  throw Object.assign(Error('未知的设施操作'), { status: 400 })
}
