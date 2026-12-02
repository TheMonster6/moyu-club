import type { PilotStyle, PlaySpace } from './pilot'
import type { PrankKind } from '../../shared/prank-rules.mjs'

export type PlayKind = PrankKind
export const playSpaces: PlaySpace[] = ['office', 'pantry', 'arcade']
export const playKinds: PlayKind[] = [
  'tap',
  'paper',
  'tomato',
  'argue',
  'unplug',
  'sticky',
  'squeak',
  'tea',
]
export const defaultPlayLabels = {
  office: '办公室',
  pantry: '茶水间',
  arcade: '游戏休息区',
  tap: '戳一下',
  paper: '丢纸团',
  tomato: '扔番茄',
  argue: '拌嘴',
  unplug: '拔屏幕电源',
  sticky: '贴摸鱼签',
  squeak: '捏吱吱鸭',
  tea: '请喝奶茶',
  work: '码字',
  coffee: '喝咖啡',
  lounge: '休息',
  game: '玩街机',
  lunch: '午餐区',
  meeting: '会议角',
  exit: '下班出口',
  desk: '我的工位',
  board: '打工人茶水间',
  lunchBoard: '今天吃什么',
  chat: '办公室聊天',
  people: '办公室成员',
  status: '我的状态',
  pass: '我的下班车票',
  travel: '快速前往',
  boardNav: '茶水间动态',
  chatOpen: '打开办公室聊天',
}
export type LabelKey = keyof typeof defaultPlayLabels
export type RoomLabels = Partial<Record<LabelKey, string>>
export type PlayPreferences = {
  allowPlay?: boolean
  autopilot?: boolean
  pilotStyle?: PilotStyle
  phrases?: Partial<Record<PlayKind, string>>
}
export function playLabel(labels: RoomLabels | undefined, key: LabelKey) {
  return labels?.[key]?.trim() || defaultPlayLabels[key]
}
