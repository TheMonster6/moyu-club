import { useState } from 'react'
import { reactionFaces, reactionLabels } from '../reaction-copy'
import { playLabel } from '../play/labels'
import {
  Avatar,
  Empty,
  Icon,
  LoadState,
  Notice,
  inviteNames,
  lastEvent,
  post,
  useAction,
  useResource,
} from './shared'
import type { InviteKind, Member, SocialProps } from './shared'

type Presence = 'here' | 'elsewhere' | 'off' | 'offline'
const priority: Record<Presence,number> = {here:0, elsewhere:1, off:2, offline:3}
function presence(person: Member, currentSpace: Member['space']): Presence {
  if (!person.online) return 'offline'
  if (person.shift === 'off') return 'off'
  return (person.space || 'office') === (currentSpace || 'office') ? 'here' : 'elsewhere'
}
function botActivity(bot: Member) {
  if (bot.activityLabel) return bot.activityLabel
  const moving = ['walk','run','happyWalk','happyRun'].includes(bot.pose?.action || '')
  if (bot.activity === 'coffee') return moving ? '去喝咖啡' : '喝咖啡'
  if (bot.activity === 'game') return moving ? '去街机台' : '玩街机'
  if (bot.activity === 'code') return moving ? '走向工位' : '码字'
  return bot.status?.name || '休息中'
}

export function People(p: SocialProps) {
  const [expanded, setExpanded] = useState(p.targetId || '')
  const [manage, setManage] = useState(false)
  const blocks = useResource<{ items: string[] }>(
    p.api,
    '/blocks',
    lastEvent(p.events, (e) => e.type === 'refresh' && e.scope === 'blocks'),
  )
  const action = useAction()
  const currentSpace = p.members.find(m=>m.id === p.self?.id)?.space ?? p.self?.space
  const bots = p.bots || []
  const list = [...p.members].sort(
    (a, b) =>
      priority[presence(a,currentSpace)] - priority[presence(b,currentSpace)] ||
      (a.seat ?? 999) - (b.seat ?? 999),
  )
  const blocked = blocks.data?.items || []
  const invite = (to: string, kind: InviteKind) =>
    action.run(async () => {
      await p.api('/invites', post({ to, kind }))
      p.onRefresh()
    }, '邀请已送达消息中心')
  return (
    <div className="ow-pad">
      <div className="ow-meta-row">
        <span className="ow-human-count" data-online={list.filter(p=>p.online).length} data-total={list.length}>
          <i className="ow-online" /> 真人在线 {list.filter(x=>x.online).length} / {list.length}
        </span>
        <button className="ow-link" onClick={() => setManage(!manage)}>
          {manage ? '返回名册' : '屏蔽管理'}
        </button>
      </div>
      <Notice action={action} />
      {manage ? (
        <>
          <LoadState resource={blocks} />
          {blocks.data && !blocked.length && (
            <Empty icon="people" title="没有屏蔽的同事" />
          )}
          {blocked.map((id) => (
            <div className="ow-card ow-meta-row" key={id}>
              <strong>
                {p.members.find((x) => x.id === id)?.nickname || '已屏蔽的同事'}
              </strong>
              <button
                className="ow-btn"
                disabled={action.busy}
                onClick={() =>
                  void action.run(async () => {
                    await p.api('/blocks/' + encodeURIComponent(id), {
                      method: 'DELETE',
                    })
                    await blocks.reload()
                    p.onRefresh()
                  }, '已解除屏蔽')
                }
              >
                解除屏蔽
              </button>
            </div>
          ))}
        </>
      ) : (
        <>
        <div className="ow-people" role="group" aria-label="真人同事">
          {list.map((person) => {
            const own = person.id === p.self?.id
            const hidden = blocked.includes(person.id)
            const open = expanded === person.id
            const connection = presence(person,currentSpace)
            const where = playLabel(p.room?.labels, person.space || 'office')
            const presenceText = connection === 'here' ? '同空间 · '+where
              : connection === 'elsewhere' ? '在其他空间 · '+where
              : connection === 'off' ? '已下班'
              : person.shift === 'off' ? '离线 · 已下班' : '离线'
            const reaction = person.reactionLevel
            const status =
              reaction && reaction !== 'calm'
                ? {
                    name: reactionLabels[reaction],
                    emoji: reactionFaces[reaction],
                    text: '',
                  }
                : !own && person.status?.visibility === 'private'
                  ? null
                  : person.status
            return (
              <div
                key={person.id}
                className={'ow-person' + (open ? ' open' : '')}
                data-member-id={person.id}
                data-presence={connection}
              >
                <button
                  className="ow-person-top"
                  aria-expanded={open}
                  onClick={() => setExpanded(open ? '' : person.id)}
                >
                  <Avatar person={person} />
                  <span className="ow-person-name">
                    <strong>
                      {person.nickname}
                      {own && <small>我</small>}
                    </strong>
                    <span>
                      {[
                        person.job,
                        Number.isInteger(person.seat)
                          ? String((person.seat ?? 0) + 1).padStart(2, '0') +
                            ' 号工位'
                          : '',
                        presenceText,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {status?.emoji && (
                    <span className="ow-status-emoji" title={status.name}>
                      {status.emoji}
                    </span>
                  )}
                  <Icon name="down" size={14} />
                </button>
                {open && (
                  <div className="ow-person-body">
                    {person.signature && <p>{person.signature}</p>}
                    {status?.name && (
                      <div className="ow-status-line">
                        <strong>
                          {status.emoji} {status.name}
                        </strong>
                        {status.text && <span>{status.text}</span>}
                      </div>
                    )}
                    {!own && !hidden && (
                      <>
                        <div className="ow-button-grid">
                          <button
                            className="ow-btn"
                            onClick={() => {
                              p.onCommand('visit', person.id)
                              p.onTarget(person.id)
                            }}
                          >
                            <Icon name="chat" />
                            私聊
                          </button>
                          <button
                            className="ow-btn"
                            onClick={() => p.onCommand('visit', person.id)}
                          >
                            去串门 <Icon name="arrow" size={13} />
                          </button>
                          <button
                            className="ow-btn"
                            disabled={action.busy}
                            onClick={() =>
                              void action.run(async () => {
                                await p.api(
                                  '/messages',
                                  post({ to: person.id, text: '👋' }),
                                )
                                p.onCommand('wave')
                              }, '已经挥手打招呼')
                            }
                          >
                            👋 挥手问好
                          </button>
                          {(['coffee', 'lunch', 'leave'] as const).map(
                            (kind) => (
                              <button
                                className="ow-btn"
                                key={kind}
                                disabled={action.busy}
                                onClick={() => void invite(person.id, kind)}
                              >
                                邀约 · {inviteNames[kind]}
                              </button>
                            ),
                          )}
                        </div>
                        <button
                          disabled={action.busy}
                          className="ow-link ow-subtle-action"
                          onClick={() =>
                            void action.run(async () => {
                              await p.api(
                                '/blocks',
                                post({ userId: person.id }),
                              )
                              await blocks.reload()
                              p.onRefresh()
                            }, '已屏蔽，可在屏蔽管理中解除')
                          }
                        >
                          屏蔽这位同事
                        </button>
                      </>
                    )}
                    {hidden && <span className="ow-muted">已屏蔽</span>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {bots.length > 0 && <section className="ow-ai-list" aria-label="AI 同事">
          <h3>AI 同事 <small>{bots.length} 位</small></h3>
          {bots.map(bot=><div className="ow-ai-person" key={bot.id} data-bot-id={bot.id} data-space={bot.space||'office'} data-activity={bot.activity}>
            <Avatar person={bot}/>
            <span className="ow-person-name"><strong>{bot.nickname} <small>AI</small></strong>
              <span>{playLabel(p.room?.labels,bot.space||'office')} · {botActivity(bot)}</span>
            </span>
            <button type="button" className="ow-btn ow-small" aria-label={'去看看'+bot.nickname}
              onClick={()=>{p.onCommand('visitAI',bot.id);p.onClose()}}>去看看 <Icon name="arrow" size={13}/></button>
          </div>)}
        </section>}
        </>
      )}
    </div>
  )
}
