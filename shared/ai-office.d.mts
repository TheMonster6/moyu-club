export interface OfficePoint { x: number; z: number }
export interface AiSeat extends OfficePoint {
  id: number; benchZ: number; sign: number; yaw: number; approach: OfficePoint
}
export const AI_SEATS: AiSeat[]
export function entranceForSeat(seat: number): OfficePoint
export interface OfficeBot {
  id: string; nickname: string; job: string; seat: number; kind: 'ai'; isBot: true; shift: 'working'
  appearance: {hair: string; outfit: string; shirt: string; hairColor: string}
  playPrefs: {allowPlay: true}
  reaction: {points: number; at: number; screenUntil: number}
  hr?:{round:number;stage:string;load:number;door:boolean;hidden:boolean}
  space: 'office' | 'pantry' | 'arcade'; spaceVersion: number; activity: 'code' | 'coffee' | 'game'|'hr'
  pose: OfficePoint & {angle: number; action: 'type'|'stand'|'walk'|'drink'|'game'|'sit'|'answer'|'carry'|'collect'|'remember'|'knock'|'idle'}
}
export function sampleOfficeBots(roomId: string, elapsedMs: number): OfficeBot[]
export function planOfficeBots(roomId: string, elapsedMs: number): {bots: OfficeBot[]; wakeIn: number}
