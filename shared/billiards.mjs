/** Casual six-ball pool, metres in a 2:1 playfield. The server computes the outcome before publishing a shot. */
export const BALL_R = 0.033,
  W = 2,
  H = 1
export const POCKETS = [
  [0, 0],
  [1, 0],
  [2, 0],
  [0, 1],
  [1, 1],
  [2, 1],
]
export function rackBalls() {
  const balls = [{ id: 0, x: 0.48, z: 0.5 }]
  for (let col = 0, id = 1; col < 3; col++)
    for (let row = 0; row <= col; row++, id++)
      balls.push({ id, x: 1.31 + col * BALL_R * 1.78, z: 0.5 + (row - col / 2) * BALL_R * 2.05 })
  return balls
}
function positions(balls) {
  return balls.filter((b) => !b.down).map(({ id, x, z }) => ({ id, x, z }))
}
function respot(balls) {
  for (let col = 0; col < 22; col++)
    for (let row = 0; row < 11; row++) {
      const x = 0.48 + (col % 2 ? -1 : 1) * Math.ceil(col / 2) * 0.08,
        z = 0.5 + (row % 2 ? -1 : 1) * Math.ceil(row / 2) * 0.08
      if (
        x > BALL_R &&
        x < W - BALL_R &&
        balls.every((b) => Math.hypot(x - b.x, z - b.z) > BALL_R * 2.05)
      )
        return { id: 0, x, z }
    }
  return { id: 0, x: 0.1, z: 0.5 }
}
export function simulateShot(initial, angle, power, capture = false) {
  const balls = initial.map((b) => ({ ...b, vx: 0, vz: 0, down: false }))
  const cue = balls.find((b) => b.id === 0),
    speed = 0.55 + power * 2.65
  if (!cue) throw Error('球桌缺少母球')
  cue.vx = Math.cos(angle) * speed
  cue.vz = Math.sin(angle) * speed
  const frames = capture ? [positions(balls)] : [],
    dt = 1 / 120
  let i = 0
  for (; i < 1200; i++) {
    for (const b of balls) {
      if (b.down) continue
      b.x += b.vx * dt
      b.z += b.vz * dt
      if (POCKETS.some(([x, z]) => Math.hypot(b.x - x, b.z - z) < 0.069)) {
        b.down = true
        b.vx = b.vz = 0
        continue
      }
      if (b.x < BALL_R || b.x > W - BALL_R) {
        b.x = Math.max(BALL_R, Math.min(W - BALL_R, b.x))
        b.vx *= -0.84
      }
      if (b.z < BALL_R || b.z > H - BALL_R) {
        b.z = Math.max(BALL_R, Math.min(H - BALL_R, b.z))
        b.vz *= -0.84
      }
      const v = Math.hypot(b.vx, b.vz)
      if (v) {
        const damp = Math.max(0, 1 - (0.58 * dt) / v)
        b.vx *= damp
        b.vz *= damp
      }
    }
    for (let a = 0; a < balls.length; a++)
      for (let c = a + 1; c < balls.length; c++) {
        const p = balls[a],
          q = balls[c]
        if (p.down || q.down) continue
        const dx = q.x - p.x,
          dz = q.z - p.z,
          d = Math.hypot(dx, dz)
        if (d >= 2 * BALL_R) continue
        const nx = d ? dx / d : 1,
          nz = d ? dz / d : 0,
          over = (2 * BALL_R - d) * 0.5
        p.x -= nx * over
        p.z -= nz * over
        q.x += nx * over
        q.z += nz * over
        const closing = (p.vx - q.vx) * nx + (p.vz - q.vz) * nz
        if (closing > 0) {
          const impulse = 0.965 * closing
          p.vx -= impulse * nx
          p.vz -= impulse * nz
          q.vx += impulse * nx
          q.vz += impulse * nz
        }
      }
    if (capture && (i + 1) % 4 === 0) frames.push(positions(balls))
    if (!balls.some((b) => b.vx || b.vz)) {
      i++
      break
    }
  }
  const final = positions(balls)
  if (cue.down) final.unshift(respot(final))
  return {
    balls: final,
    frames,
    duration: Math.ceil((i * 1000) / 120),
    potted: initial.length - final.length,
    scratch: cue.down,
  }
}
export function sampleShot(shot, settled, frames, now) {
  if (!shot || now >= shot.started + shot.duration || !frames?.length) return settled
  return frames[Math.max(0, Math.min(frames.length - 1, Math.floor((now - shot.started) * 0.03)))]
}
