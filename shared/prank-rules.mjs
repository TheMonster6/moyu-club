import { AI_SEATS } from './ai-office.mjs'
import {CAPACITY,SEATS} from './office-layout.mjs'

/** Coordinates, ranges, and clock units are shared by the real server and the preview. */
export const PRANK_RANGES = Object.freeze({
  tap: 2.8,
  paper: 8,
  tomato: 8,
  argue: 2.8,
  unplug: 2.8,
  sticky: 2.8,
  squeak: 2.8,
  tea: 2.8,
})
export const EMPTY_REACTION = Object.freeze({
  points: 0,
  at: 0,
  screenUntil: 0,
})
export const REACTION_DECAY_MS = 12_000
export const SCREEN_OFF_MS = 5_000
const deskRadius = 1.85

export function seatPoint(seat) {
  const point = SEATS[seat] || AI_SEATS[seat-CAPACITY]
  return point ? {x:point.x,z:point.z} : {x:NaN,z:NaN}
}

export function isAtTargetDesk(from, to, targetSeat) {
  if (!Number.isInteger(targetSeat) || targetSeat < 0 || targetSeat >= CAPACITY + AI_SEATS.length)
    return false
  const desk = seatPoint(targetSeat)
  return (
    Math.hypot(from.x - desk.x, from.z - desk.z) <= deskRadius &&
    Math.hypot(to.x - desk.x, to.z - desk.z) <= deskRadius
  )
}

export function reactionAt(reaction, now) {
  const base = reaction || EMPTY_REACTION
  const elapsed = Math.max(0, now - base.at)
  const points = Math.max(
    0,
    Math.min(6, base.points) - Math.floor(elapsed / REACTION_DECAY_MS),
  )
  const level =
    points >= 4
      ? 'angry'
      : points >= 2
        ? 'annoyed'
        : points === 1
          ? 'startled'
          : 'calm'
  return { points, level, screenOff: base.screenUntil > now }
}

export function applyPrank(previous, kind, now) {
  const current = reactionAt(previous, now)
  if (kind === 'unplug' && current.screenOff) return { ...previous }
  const delta = kind === 'unplug' ? 2 : kind === 'tea' ? -2 : 1
  const screenUntil =
    kind === 'unplug'
      ? now + SCREEN_OFF_MS
      : current.screenOff
        ? previous.screenUntil
        : 0
  return {
    points: Math.min(6, Math.max(0, current.points + delta)),
    at: now,
    screenUntil,
  }
}
