import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Avatar,
  Empty,
  Icon,
  LoadState,
  Notice,
  formatTime,
  lastEvent,
  memberById,
  nameOf,
  post,
  useAction,
  useResource,
} from './shared'
import type { ChatMessage, SocialProps } from './shared'

export function Chat(props: SocialProps) {
  const peer = props.targetId || ''
  const others = props.members.filter((item) => item.id !== props.self?.id)
  return (
    <div className="ow-chat-layout">
      <label className="ow-channel">
        <Icon name={peer ? 'lock' : 'chat'} />
        <select
          aria-label="聊天频道"
          value={peer}
          onChange={(e) => {
            const id = e.target.value
            if (id) props.onCommand('visit', id)
            props.onTarget(id)
          }}
        >
          <option value="">办公室群聊</option>
          {others.map((item) => (
            <option key={item.id} value={item.id}>
              私聊 · {item.nickname}
            </option>
          ))}
          {peer && !others.some((person) => person.id === peer) && (
            <option value={peer}>私聊 · 已离开的同事</option>
          )}
        </select>
      </label>
      <Conversation key={peer} {...props} peer={peer} />
    </div>
  )
}
function Conversation(p: SocialProps & { peer: string }) {
  const selfId = p.self?.id
  const event = lastEvent(p.events, (e) => {
    if (e.type === 'refresh' && e.scope === 'blocks') return true
    if (e.type !== 'message' || !e.item) return false
    return p.peer
      ? !!e.item.to && (e.item.from === p.peer || e.item.to === p.peer)
      : !e.item.to
  })
  const resource = useResource<{ items: ChatMessage[]; unread: number }>(
    p.api,
    '/messages' + (p.peer ? '?peer=' + encodeURIComponent(p.peer) : ''),
    event,
  )
  const items = resource.data?.items
  const [history, setHistory] = useState<ChatMessage[]>([])
  const [startOfHistory, setStartOfHistory] = useState(false)
  useEffect(() => {
    if (event?.type === 'refresh' && event.scope === 'blocks') {
      setHistory([])
      setStartOfHistory(false)
    }
  }, [event])
  const messages = Array.from(
    new Map(
      [...history, ...(items || [])].map((item) => [item.id, item]),
    ).values(),
  ).sort((a, b) => a.id - b.id)
  const readThrough = useRef(0)
  const newestIncoming =
    messages.filter((item) => item.from !== selfId).at(-1)?.id || 0
  const [readError, setReadError] = useState('')
  const apiRef = useRef(p.api)
  const refreshRef = useRef(p.onRefresh)
  apiRef.current = p.api
  refreshRef.current = p.onRefresh
  useEffect(() => {
    let active = true
    const mark = async () => {
      if (
        !newestIncoming ||
        document.visibilityState === 'hidden' ||
        readThrough.current === newestIncoming
      )
        return
      readThrough.current = newestIncoming
      try {
        await apiRef.current(
          '/messages/read',
          post({ peer: p.peer || undefined, through: newestIncoming }),
        )
        if (active) {
          setReadError('')
          refreshRef.current()
        }
      } catch {
        if (active) {
          readThrough.current = 0
          setReadError('已读状态同步失败，可重试')
        }
      }
    }
    void mark()
    const visible = () => void mark()
    document.addEventListener('visibilitychange', visible)
    window.addEventListener('focus', visible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', visible)
      window.removeEventListener('focus', visible)
    }
  }, [newestIncoming, p.peer])
  const action = useAction()
  const [draft, setDraft] = useState('')
  const scroller = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const previousHeight = useRef<number | null>(null)
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && previousHeight.current !== null) {
      el.scrollTop = el.scrollHeight - previousHeight.current
      previousHeight.current = null
    }
  }, [history])
  const newest = messages.at(-1)?.id
  useLayoutEffect(() => {
    if (scroller.current && nearBottom.current)
      scroller.current.scrollTop = scroller.current.scrollHeight
  }, [newest])
  const send = (value: string) =>
    action.run(async () => {
      const text = value.trim()
      if (!text) return
      await p.api('/messages', post(p.peer ? { text, to: p.peer } : { text }))
      nearBottom.current = true
      setDraft('')
      await resource.reload()
    })
  return (
    <>
      <div
        className="ow-message-stream"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          nearBottom.current =
            el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
        aria-label={p.peer ? '私聊消息' : '群聊消息'}
      >
        <LoadState resource={resource} />
        {!!items && items.length >= 100 && !startOfHistory && (
          <button
            className="ow-disclosure"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                const query = new URLSearchParams({
                  before: String(messages[0].id),
                })
                if (p.peer) query.set('peer', p.peer)
                const { items: older } = await p.api('/messages?' + query)
                if (older.length < 100) setStartOfHistory(true)
                if (older.length) {
                  previousHeight.current =
                    scroller.current?.scrollHeight ?? null
                  setHistory((current) => [...older, ...current])
                }
              })
            }
          >
            查看更早的消息
          </button>
        )}
        {items?.length === 0 && (
          <Empty icon="chat" title={p.peer ? '你们的第一句话' : '还没有人开口'}>
            {p.peer
              ? '发条消息，只有你们两人可见。'
              : '跟办公室的同事打声招呼吧。'}
          </Empty>
        )}
        {messages.map((item) => {
          const mine = item.from === selfId
          return (
            <div key={item.id} className={'ow-message' + (mine ? ' mine' : '')}>
              {!mine && <Avatar person={memberById(p.members, item.from)} />}
              <div>
                <div className="ow-byline">
                  {mine ? '我' : nameOf(p.members, item.from)}{' '}
                  <time>{formatTime(item.at)}</time>
                </div>
                <div className="ow-bubble">{item.text}</div>
              </div>
            </div>
          )
        })}
      </div>
      <div className="ow-composer">
        {readError && (
          <button
            className="ow-link"
            onClick={() => window.dispatchEvent(new Event('focus'))}
          >
            {readError}
          </button>
        )}
        <Notice action={action} />
        <div className="ow-emoji-row" aria-label="快捷表情">
          {['👋', '☕', '🍜', '🎉', '😴'].map((emoji) => (
            <button
              type="button"
              key={emoji}
              title={'插入 ' + emoji}
              onClick={() => setDraft((text) => (text + emoji).slice(0, 1000))}
            >
              {emoji}
            </button>
          ))}
        </div>
        <form
          className="ow-send-row"
          onSubmit={(e) => {
            e.preventDefault()
            void send(draft)
          }}
        >
          <textarea
            rows={2}
            maxLength={1000}
            required
            value={draft}
            aria-label="消息内容"
            placeholder={p.peer ? '写一条私信…' : '和同事说点什么…'}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.nativeEvent.keyCode !== 229
              ) {
                e.preventDefault()
                if (draft.trim()) void send(draft)
              }
            }}
          />
          <button
            type="submit"
            aria-label="发送消息"
            title="发送消息"
            className="ow-icon-btn ow-primary"
            disabled={!draft.trim() || action.busy}
          >
            <Icon name="send" />
          </button>
        </form>
      </div>
    </>
  )
}
