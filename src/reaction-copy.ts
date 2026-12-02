import type { ReactionLevel } from '../shared/prank-rules.mjs'

export const reactionLabels: Record<ReactionLevel, string> = {
  calm: '平静',
  startled: '愣了一下',
  annoyed: '不爽了',
  angry: '气鼓鼓',
}
export const reactionFaces: Record<ReactionLevel, string> = {
  calm: '🙂',
  startled: '😳',
  annoyed: '😒',
  angry: '💢',
}
export const reactionLines: Record<Exclude<ReactionLevel, 'calm'>, string> = {
  startled: '咦？刚刚是谁？',
  annoyed: '我看见你了啊。',
  angry: '先别闹了，让我缓一缓！',
}
