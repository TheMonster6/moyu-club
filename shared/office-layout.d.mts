export const CAPACITY: number, AISLE_X: number, BACK: number
type Point = { x: number; z: number }
export const SEATS: (Point & {
  id: number
  group: number
  benchZ: number
  sign: number
  yaw: number
  approach: Point
})[]
export const BOSS: Point & { w: number; d: number; h: number; doorX: number; front: number }
export const MILLS: Point[]
export const POOL: Point & { w: number; d: number }
export const POINTS: Record<
  'reception' | 'printer' | 'boss' | 'mill0' | 'mill1' | 'pool0' | 'pool1',
  Point
>
export const EXTENSION_OBSTACLES: (Point & { w: number; d: number })[]
export function adjacentSeat(occupied: Set<number>): number | undefined
