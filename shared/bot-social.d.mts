import type { OfficeBot } from './ai-office.mjs'
import type { PrankKind, ReactionState } from './prank-rules.mjs'
export const BOT_REST_MS: number, PLAYER_REST_MS: number, REPLY_DELAY_MS: number
export interface SocialPlayer {
  id: string
  spaceVersion: number
  x: number
  z: number
}
export function createBotSocial(random?: () => number): {
  received(
    bot: OfficeBot,
    player: Pick<SocialPlayer, 'id' | 'spaceVersion'>,
    kind: PrankKind,
    previous: ReactionState | undefined,
    next: ReactionState,
    now: number,
  ): void
  cancelPlayer(id: string): void
  playerMoved(
    bots: OfficeBot[],
    player: { id: string; x: number; z: number },
  ): void
  tick(
    bots: OfficeBot[],
    now: number,
    nearby: (bot: OfficeBot) => SocialPlayer[],
    emit: (
      bot: OfficeBot,
      target: SocialPlayer,
      kind: 'tap' | 'paper',
      reason: 'passing' | 'retort',
    ) => boolean,
  ): void
}
