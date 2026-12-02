export const CAPACITY = 24
export const AISLE_X = 1.75
export const BACK = -18.25
export const SEATS = Array.from({ length: CAPACITY }, (_, id) => {
  const group = Math.floor(id / 6),
    sign = id % 2 === 0 ? 1 : -1
  const x = -6.65 + Math.floor((id % 6) / 2) * 2.75,
    benchZ = [-2.52, 2.07, -9.4, -14.0][group]
  return {
    id,
    group,
    x,
    z: benchZ + sign * 1.18,
    benchZ,
    sign,
    yaw: sign === 1 ? Math.PI : 0,
    approach: { x: x + 0.74, z: benchZ + sign * 1.33 },
  }
})
export const BOSS = { x: 3.52, z: -15.33, w: 7.0, d: 4.96, h: 3.22, doorX: AISLE_X, front: -12.85 }
export const MILLS = [
  { x: 4.15, z: -7.98 },
  { x: 6.3, z: -7.98 },
]
export const POOL = { x: 6.25, z: -10.75, w: 3.32, d: 1.72 }
export const POINTS = {
  reception: { x: 4.47, z: 4.94 },
  printer: { x: 4.13, z: 3.92 },
  boss: { x: AISLE_X + .91, z: -12.08 },
  mill0: { x: 3.12, z: -7.75 },
  mill1: { x: 7.37, z: -7.75 },
  pool0: { x: 4.12, z: -10.4 },
  pool1: { x: 8.3, z: -10.4 },
}
export const EXTENSION_OBSTACLES = [
  BOSS,
  ...MILLS.map((p) => ({ ...p, w: 1.08, d: 2.12 })),
  POOL,
  { x: 5.5, z: 5.72, w: 2.48, d: 0.86 },
  { x: 5.19, z: 3.92, w: 0.97, d: 0.78 },
]
/** Prefer the nearest unclaimed desk in an occupied island, then a nearby island. */
export function adjacentSeat(occupied) {
  const taken = SEATS.filter((s) => occupied.has(s.id))
  let choice,
    best = Infinity
  for (const s of SEATS) {
    if (occupied.has(s.id)) continue
    const cost = taken.length
      ? Math.min(
          ...taken.map((t) => Math.hypot(s.x - t.x, s.z - t.z) + (t.group === s.group ? 0 : 20)),
        )
      : s.id
    if (cost < best) {
      best = cost
      choice = s.id
    }
  }
  return choice
}
