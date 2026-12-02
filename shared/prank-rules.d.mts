export type PrankKind =
  'tap' | 'paper' | 'tomato' | 'argue' | 'unplug' | 'sticky' | 'squeak' | 'tea'
export type ReactionLevel = 'calm' | 'startled' | 'annoyed' | 'angry'
export interface ReactionState {
  points: number
  at: number
  screenUntil: number
}
export interface ReactionView {
  points: number
  level: ReactionLevel
  screenOff: boolean
}
export interface ScenePoint {
  x: number
  z: number
}
export const PRANK_RANGES: Readonly<Record<PrankKind, number>>
export const EMPTY_REACTION: Readonly<ReactionState>
export const REACTION_DECAY_MS: number
export const SCREEN_OFF_MS: number
export function seatPoint(seat: number): ScenePoint
export function isAtTargetDesk(
  from: ScenePoint,
  to: ScenePoint,
  targetSeat: number,
): boolean
export function reactionAt(
  reaction: ReactionState | null | undefined,
  now: number,
): ReactionView
export function applyPrank(
  previous: ReactionState | null | undefined,
  kind: PrankKind,
  now: number,
): ReactionState
