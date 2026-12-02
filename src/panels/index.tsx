import { Board } from './Board'
import { Chat } from './Chat'
import { Lunch } from './Lunch'
import { Notifications } from './Notifications'
import { People } from './People'
import { Empty } from './shared'
import type { SocialProps, SocialTab, SymbolName } from './shared'
import './panels.css'

export type { SocialProps, SocialTab }
const views = {
  board: Board,
  chat: Chat,
  lunch: Lunch,
  notifications: Notifications,
  people: People,
}
const icons: Record<SocialTab, SymbolName> = {
  board: 'board',
  chat: 'chat',
  lunch: 'lunch',
  notifications: 'bell',
  people: 'people',
}
export function SocialPanel(props: SocialProps) {
  const View = views[props.tab]
  return (
    <section className={'ow-panel ow-panel-' + props.tab}>
      {!props.self || !props.room ? (
        <div className="ow-pad">
          <Empty
            icon={icons[props.tab]}
            title={props.self ? '加入你的办公室' : '和真实同事一起玩'}
          >
            {props.self
              ? '创建办公室或输入同事的邀请码，就能开始互动。'
              : '登录并加入办公室，就能聊天、约饭和分享日常。'}
          </Empty>
          <button
            type="button"
            className="ow-btn ow-primary ow-wide"
            onClick={() => props.onCommand(props.self ? 'room' : 'login')}
          >
            {props.self ? '选择办公室' : '登录或注册'}
          </button>
        </div>
      ) : (
        <View
          key={props.room.id + '_' + props.self.id + '_' + props.tab}
          {...props}
        />
      )}
    </section>
  )
}
