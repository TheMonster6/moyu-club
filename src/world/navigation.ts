import {AI_SEATS} from '../../shared/ai-office.mjs'
import {BACK,SEATS,EXTENSION_OBSTACLES} from '../../shared/office-layout.mjs'
export interface Point {
  x: number
  z: number
}
export interface Obstacle {
  x: number
  z: number
  w: number
  d: number
}
export const roomBounds = { left: -9.35, right: 9.35, back: BACK, front: 6.75 }
export const exitPoint = { x: 1.75, z: 6.23 }
export const seats = SEATS
export const worldSeats = [...seats, ...AI_SEATS]
export const facilities: Record<string, Point> = {
  coffee: { x: 6.35, z: -4.45 },
  lunch: { x: 3.41, z: -2.79 },
  lounge: { x: 4.35, z: 1.56 },
  meeting: { x: -5.91, z: 5.35 },
  board: { x: -8.48, z: 0.02 },
  exit: exitPoint,
}
const step = 0.245,
  radius = 0.185
const directions = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
]
const obstacles: Obstacle[] = [
  ...EXTENSION_OBSTACLES,
  ...seats
    .filter((s) => s.sign === 1)
    .map((s) => ({ x: s.x, z: s.benchZ, w: 2.46, d: 1.72 })),
  ...seats.map((s) => ({ x: s.x, z: s.z, w: 0.62, d: 0.56 })),
  ...AI_SEATS.map((s) => ({ x: s.x, z: s.benchZ, w: 1.82, d: 1.03 })),
  ...AI_SEATS.map((s) => ({ x: s.x, z: s.z, w: 0.62, d: 0.56 })),
  { x: 5.5, z: -5.94, w: 5.7, d: 1.02 },
  { x: 5.6, z: -2.65, w: 2.35, d: 1.45 },
  { x: 5.58, z: -3.64, w: 1.89, d: 0.39 },
  { x: 5.58, z: -1.69, w: 1.89, d: 0.39 },
  { x: 8.08, z: 1.55, w: 1.28, d: 3.1 },
  { x: 5.49, z: 2.04, w: 1.78, d: 0.95 },
  { x: 6.04, z: 0.29, w: 1.19, d: 1.01 },
  { x: 7.67, z: 4.58, w: 0.74, d: 0.74 },
  { x: -4.32, z: 5.52, w: 1.71, d: 1.25 },
  { x: -4.58, z: 6.41, w: 0.56, d: 0.42 },
  { x: -8.82, z: 3.04, w: 0.8, d: 1.81 },
  { x: -8.87, z: -4.89, w: 0.76, d: 0.93 },
  { x: 8.57, z: -14.05, w: 0.83, d: 0.79 },
  { x: 8.57, z: -4.43, w: 0.78, d: 0.85 },
  { x: -7.15, z: 5.55, w: 0.9, d: 0.59 },
  { x: 8.22, z: -0.46, w: 0.5, d: 0.5 },
  { x: 0.57, z: 6.38, w: 0.23, d: 0.23 },
  { x: 2.91, z: 6.38, w: 0.23, d: 0.23 },
  { x: 3.95, z: 5.72, w: 0.45, d: 0.44 },
]
export function createNavigation(obstacles: Obstacle[], bounds = roomBounds) {
  const cols = Math.floor((bounds.right - bounds.left) / step) + 1
  const rows = Math.floor((bounds.front - bounds.back) / step) + 1
  function openPoint(p: Point) {
    return (
      p.x >= bounds.left + radius &&
      p.x <= bounds.right - radius &&
      p.z >= bounds.back + radius &&
      p.z <= bounds.front - radius &&
      obstacles.every(
        (b) =>
          Math.abs(p.x - b.x) > b.w / 2 + radius ||
          Math.abs(p.z - b.z) > b.d / 2 + radius,
      )
    )
  }
  const gridPoint = (n: number): Point => ({
    x: bounds.left + (n % cols) * step,
    z: bounds.back + Math.floor(n / cols) * step,
  })
  const open = new Uint8Array(cols * rows)
  for (let i = 0; i < open.length; i++)
    open[i] = Number(openPoint(gridPoint(i)))
  function nearest(p: Point) {
    let best = -1,
      dist = Infinity
    for (let i = 0; i < open.length; i++) {
      if (!open[i]) continue
      const q = gridPoint(i),
        d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2
      if (d < dist) {
        best = i
        dist = d
      }
    }
    return best
  }
  function visible(a: Point, b: Point) {
    if (!openPoint(a) || !openPoint(b)) return false
    const dx = b.x - a.x,
      dz = b.z - a.z
    // Intersect the full segment with each expanded rectangle. Sampling missed tangencies at chair corners.
    for (const o of obstacles) {
      const l = o.x - o.w / 2 - radius,
        r = o.x + o.w / 2 + radius,
        back = o.z - o.d / 2 - radius,
        front = o.z + o.d / 2 + radius
      if (
        Math.max(a.x, b.x) < l ||
        Math.min(a.x, b.x) > r ||
        Math.max(a.z, b.z) < back ||
        Math.min(a.z, b.z) > front
      )
        continue
      let tx0 = -Infinity,
        tx1 = Infinity,
        tz0 = -Infinity,
        tz1 = Infinity
      if (Math.abs(dx) > 1e-9) {
        tx0 = (l - a.x) / dx
        tx1 = (r - a.x) / dx
      }
      if (Math.abs(dz) > 1e-9) {
        tz0 = (back - a.z) / dz
        tz1 = (front - a.z) / dz
      }
      if (
        Math.max(0, Math.min(tx0, tx1), Math.min(tz0, tz1)) <=
        Math.min(1, Math.max(tx0, tx1), Math.max(tz0, tz1))
      )
        return false
    }
    return true
  }
  /** Eight-neighbour A* forbids cutting a blocked corner; string pulling removes staircase motion. */
  function route(from: Point, to: Point): Point[] {
    const start = nearest(from),
      target = nearest(to)
    if (start < 0 || target < 0) return []
    const end = gridPoint(target)
    if (visible(from, to)) return [to]
    const parent = new Int32Array(open.length).fill(-1),
      g = new Float32Array(open.length).fill(Infinity)
    const seen = new Uint8Array(open.length),
      queue = [start]
    g[start] = 0
    const heuristic = (n: number) =>
      Math.hypot(
        (n % cols) - (target % cols),
        Math.floor(n / cols) - Math.floor(target / cols),
      )
    while (queue.length) {
      let best = 0,
        min = Infinity
      for (let i = 0; i < queue.length; i++) {
        const f = g[queue[i]] + heuristic(queue[i])
        if (f < min) {
          best = i
          min = f
        }
      }
      const n = queue.splice(best, 1)[0]
      if (n === target) break
      if (seen[n]) continue
      seen[n] = 1
      const x = n % cols,
        z = Math.floor(n / cols)
      for (const [dx, dz] of directions) {
        const nx = x + dx,
          nz = z + dz,
          next = n + dx + dz * cols
        if (
          nx < 0 ||
          nz < 0 ||
          nx >= cols ||
          nz >= rows ||
          !open[next] ||
          seen[next]
        )
          continue
        if (dx && dz && (!open[n + dx] || !open[n + dz * cols])) continue
        const cost = g[n] + (dx && dz ? Math.SQRT2 : 1)
        if (cost >= g[next]) continue
        parent[next] = n
        g[next] = cost
        queue.push(next)
      }
    }
    if (start !== target && parent[target] === -1) return []
    const chain: Point[] = []
    for (let n = target; n !== -1; n = parent[n]) {
      chain.push(gridPoint(n))
      if (n === start) break
    }
    chain.reverse()
    if (openPoint(to) && visible(end, to)) chain.push(to)
    let anchor = from
    const simplified: Point[] = []
    for (let i = 0; i < chain.length; ) {
      let j = i
      while (j + 1 < chain.length && visible(anchor, chain[j + 1])) j++
      anchor = chain[j]
      simplified.push(anchor)
      i = j + 1
    }
    return simplified
  }

  return { route, openPoint, nearestOpen: (p: Point) => gridPoint(nearest(p)) }
}
export const { route, openPoint } = createNavigation(obstacles)
