export interface Ball {
  id: number
  x: number
  z: number
}
export interface Shot {
  serial: number
  angle: number
  power: number
  started: number
  duration: number
  initial: Ball[]
  shooter: string
  potted: number
  scratch: boolean
}
export const BALL_R: number, W: number, H: number, POCKETS: number[][]
export function rackBalls(): Ball[]
export function simulateShot(
  initial: Ball[],
  angle: number,
  power: number,
  capture?: boolean,
): { balls: Ball[]; frames: Ball[][]; duration: number; potted: number; scratch: boolean }
export function sampleShot(
  shot: Shot | null,
  settled: Ball[],
  frames: Ball[][] | null,
  now: number,
): Ball[]
