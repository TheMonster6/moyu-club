import { useState } from 'react'
import {
  Avatar,
  Empty,
  Icon,
  LoadState,
  Notice,
  formatTime,
  inviteNames,
  lastEvent,
  memberById,
  nameOf,
  post,
  useAction,
  useResource,
} from './shared'
import type { ChatMessage, Invitation, SocialProps } from './shared'

export function Notifications(p: SocialProps) {
  const unread = useResource<{
    items: { peer: string | null; count: number; latest: ChatMessage }[]
  }>(
    p.api,
    '/messages/unread',
    lastEvent(
      p.events,
      (e) =>
        e.type === 'message' || (e.type === 'refresh' && e.scope === 'blocks'),
    ),
  )
  const invites = useResource<{ items: Invitation[] }>(
    p.api,
    '/invites',
    lastEvent(
      p.events,
      (e) =>
        e.type === 'invite' || (e.type === 'refresh' && e.scope === 'blocks'),
    ),
  )
  const [showHistory, setShowHistory] = useState(false)
  const action = useAction()
  const all = [...(invites.data?.items || [])].sort((a, b) => b.at - a.at)
  const isPending = (i: Invitation) =>
    i.to === p.self?.id && i.state === 'pending'
  const waiting = all.filter(isPending)
  const history = all.filter((i) => !isPending(i))
  function respond(item: Invitation, accept: boolean) {
    return action.run(
      async () => {
        await p.api(
          '/invites/' + encodeURIComponent(item.id),
          post({ decision: accept ? 'accepted' : 'declined' }),
        )
        await invites.reload()
        p.onRefresh()
        if (accept) {
          p.onCommand(item.kind)
          p.onClose()
        }
      },
      accept ? '已接受邀约' : '已婉拒邀约',
    )
  }
  const ignore = (id: number) =>
    action.run(async () => {
      await p.api('/invites/' + id, post({ decision: 'ignored' }))
      await invites.reload()
      p.onRefresh()
    }, '已忽略，对方不会收到回应')
  return (
    <div className="ow-pad">
      <Notice action={action} />
      <div className="ow-section-title">
        <Icon name="chat" />
        未读消息
      </div>
      <LoadState resource={unread} />
      {unread.data?.items.map((row) => (
        <button
          className="ow-inbox-row"
          key={row.peer || 'room'}
          onClick={() => {
            if (row.peer) p.onCommand('visit', row.peer)
            p.onTarget(row.peer || '')
          }}
        >
          <Icon name={row.peer ? 'lock' : 'chat'} />
          <span>
            <strong>
              {row.peer ? nameOf(p.members, row.peer) : '办公室群聊'}
            </strong>
            <small>
              {nameOf(p.members, row.latest.from)} · {row.latest.text}
            </small>
          </span>
          <b>{row.count}</b>
        </button>
      ))}
      {unread.data?.items.length === 0 && (
        <p className="ow-inline-empty">消息都读完了。</p>
      )}
      <div className="ow-divider" />
      <div className="ow-section-title">
        <Icon name="cup" />
        待回应的邀请
      </div>
      <LoadState resource={invites} />
      {waiting.map((item) => (
        <div key={item.id} className="ow-card">
          <div className="ow-author">
            <Avatar person={memberById(p.members, item.from)} />
            <div>
              <strong>{nameOf(p.members, item.from)}</strong>
              <small>{formatTime(item.at)}</small>
            </div>
          </div>
          <p>邀请你{inviteNames[item.kind]}。</p>
          <div className="ow-actions">
            <button
              className="ow-btn ow-primary"
              disabled={action.busy}
              onClick={() => void respond(item, true)}
            >
              接受
            </button>
            <button
              className="ow-btn"
              disabled={action.busy}
              onClick={() => void respond(item, false)}
            >
              婉拒
            </button>
            <button
              className="ow-link"
              disabled={action.busy}
              onClick={() => void ignore(item.id)}
            >
              忽略
            </button>
          </div>
        </div>
      ))}
      {invites.data && !waiting.length && (
        <Empty icon="bell" title="暂时没有待回应的邀请">
          收到的咖啡、午餐和下班邀约会在这里出现。
        </Empty>
      )}
      {!!history.length && (
        <>
          <button
            className="ow-disclosure"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((x) => !x)}
          >
            邀约记录（{history.length}）<Icon name="down" />
          </button>
          {showHistory &&
            history.map((item) => {
              const mine = item.from === p.self?.id
              const other = mine ? item.to : item.from
              const label =
                item.state === 'accepted'
                  ? '已接受'
                  : item.state === 'declined'
                    ? '已婉拒'
                    : item.state === 'ignored'
                      ? '已忽略'
                      : '等待回应'
              return (
                <div className="ow-history-row" key={item.id}>
                  <strong>
                    {mine ? '约 ' : '来自 '}
                    {nameOf(p.members, other)}
                  </strong>
                  <span>
                    {inviteNames[item.kind]} · {label}
                  </span>
                  <small>{formatTime(item.at)}</small>
                </div>
              )
            })}
        </>
      )}
    </div>
  )
}
