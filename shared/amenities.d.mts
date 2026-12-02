import type { Ball, Shot } from './billiards.mjs'
export interface Amenities {
  mills: ({ id: string; speed: number } | null)[]
  pool: {
    players: (string | null)[]
    turn: number
    balls: Ball[]
    serial: number
    shot: Shot | null
  }
  door: { at: number; by: string | null }
  delivery: { holder: string | null; round: number; done: number; expires: number }
  revision: number
}
export interface FacilityCommand {
  action:
    | 'mill.join'
    | 'mill.speed'
    | 'pool.join'
    | 'pool.shoot'
    | 'pool.rack'
    | 'door.knock'
    | 'hr.pickup'
    | 'hr.deliver'
    | 'leave'
  index?: number
  speed?: number
  angle?: number
  power?: number
  serial?: number
}
export function newAmenities(saved?: { balls: Ball[]; serial: number }): Amenities
export function leaveEquipment(s: Amenities, id: string, releaseDelivery?: boolean): Amenities
export function useAmenity(
  s: Amenities,
  actor: { id: string },
  cmd: FacilityCommand,
  now: number,
  hrRound: number,
): Amenities
