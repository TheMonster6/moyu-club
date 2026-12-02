import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ReactionLevel } from '../../shared/prank-rules.mjs'

export type SocialTab = 'chat' | 'people' | 'lunch' | 'board' | 'notifications'
export type Api = (path: string, options?: RequestInit) => Promise<any>
export type InviteKind = 'coffee' | 'lunch' | 'leave' | 'wave'
export interface Member {
  id: string
  nickname: string
  space?: 'office' | 'pantry' | 'arcade'
  shift?: string
  reactionLevel?: ReactionLevel
  job?: string
  avatar?: string
  signature?: string
  seat?: number
  online?: boolean
  activity?: string
  activityLabel?: string
  pose?: { x?: number; z?: number; action?: string } | null
  status?: { name?: string; text?: string; emoji?: string; visibility?: string }
}
export interface SocialProps {
  tab: SocialTab
  session: any
  room: any
  self: Member | null
  members: Member[]
  bots?: Member[]
  events: any[]
  targetId?: string
  api: Api
  onCommand: (action: string, target?: string) => void
  onClose: () => void
  onTarget: (id: string) => void
  onRefresh: () => void
}
export interface ChatMessage {
  id: number
  from: string
  to?: string | null
  text: string
  at: number
}
export interface Invitation {
  id: number
  from: string
  to: string
  kind: InviteKind
  state: 'pending' | 'accepted' | 'declined' | 'ignored'
  at: number
}
export const inviteNames: Record<InviteKind, string> = {
  coffee: '喝咖啡',
  lunch: '一起吃午饭',
  leave: '一起下班',
  wave: '打个招呼',
}

export function memberById(members: Member[], id?: string | null) {
  return members.find((person) => person.id === id)
}
export function nameOf(members: Member[], id?: string | null) {
  return memberById(members, id)?.nickname || '已离开的同事'
}
export function formatTime(at: number) {
  const day = new Date(at)
  if (isNaN(day.getTime())) return ''
  return day.toLocaleString(
    'zh-CN',
    day.toDateString() === new Date().toDateString()
      ? { hour: '2-digit', minute: '2-digit', hour12: false }
      : {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        },
  )
}
export function post(body: unknown = {}): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }
}
const symbols = {
  chat: (
    <>
      <path d="M4 4.5h16v12H9l-5 4z" />
      <path d="M8 9h8m-8 3h5" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 4 5" />
    </>
  ),
  lunch: (
    <>
      <path d="M5 3v6c0 3 5 3 5 0V3M7.5 3v18M18 3c-3 3-4 7-3 10h4M19 3v18" />
    </>
  ),
  board: (
    <>
      <path d="M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h5" />
    </>
  ),
  bell: (
    <>
      <path d="M5 17h14l-2-3V9a5 5 0 0 0-10 0v5zM10 20h4" />
    </>
  ),
  cup: (
    <>
      <path d="M3 8h13v6a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5zM16 9h2a3 3 0 0 1 0 6h-2M6 4v1m4-2v2" />
    </>
  ),
  plus: <path d="M12 4v16m-8-8h16" />,
  arrow: <path d="m5 12 14 0m-5-5 5 5-5 5" />,
  send: (
    <>
      <path d="m3 4 18 8-18 8 3-8zM6 12h10" />
    </>
  ),
  heart: <path d="M12 20 4.8 13.5C-1 7.8 6.5 1 12 7c5.5-6 13 .8 7.2 6.5z" />,
  dice: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <circle cx="8" cy="8" r=".65" />
      <circle cx="16" cy="16" r=".65" />
      <circle cx="12" cy="12" r=".65" />
    </>
  ),
  down: <path d="m6 9 6 6 6-6" />,
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8" cy="9" r="1.5" />
      <path d="m4 18 5-5 3 3 4-6 5 8" />
    </>
  ),
  check: <path d="m4 12 5 5L20 6" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="10" rx="2" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
}
export type SymbolName = keyof typeof symbols
export function Icon({ name, size = 16 }: { name: SymbolName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {symbols[name]}
    </svg>
  )
}
const avatarColors = ['#dce8d6', '#f4d5bb', '#cde5e0', '#e1daf0', '#e9dcb2']
export function Avatar({ person }: { person?: Member }) {
  const seed = Array.from(person?.id || '').reduce(
    (n, c) => n + c.charCodeAt(0),
    0,
  )
  return (
    <span
      aria-hidden="true"
      className="ow-avatar"
      style={{ backgroundColor: avatarColors[seed % avatarColors.length] }}
    >
      {person?.avatar || Array.from(person?.nickname || '友')[0]}
    </span>
  )
}
export function Empty({
  icon,
  title,
  children,
}: {
  icon: SymbolName
  title: string
  children?: ReactNode
}) {
  return (
    <div className="ow-empty">
      <span className="ow-empty-icon">
        <Icon name={icon} size={25} />
      </span>
      <strong>{title}</strong>
      {children && <div className="ow-muted">{children}</div>}
    </div>
  )
}
function message(error: unknown) {
  return error instanceof Error ? error.message : '请求失败，请再试一次'
}
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(
    null,
  )
  const pending = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  const run = async (work: () => Promise<void>, success = '') => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setNotice(null)
    try {
      await work()
      if (success && live.current) setNotice({ text: success, error: false })
    } catch (error) {
      if (live.current) setNotice({ text: message(error), error: true })
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }
  return { busy, run, notice }
}
export type Action = ReturnType<typeof useAction>
export function Notice({ action }: { action: Action }) {
  if (!action.notice) return null
  return (
    <div
      role={action.notice.error ? 'alert' : 'status'}
      className={'ow-notice' + (action.notice.error ? ' ow-error' : '')}
    >
      {action.notice.text}
    </div>
  )
}
export function useResource<T>(api: Api, path: string, event?: unknown) {
  const apiRef = useRef(api)
  apiRef.current = api
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const reload = useCallback(async () => {
    const token = ++sequence.current
    try {
      const next = await apiRef.current(path)
      if (token === sequence.current) {
        setData(next)
        setError('')
      }
    } catch (e) {
      if (token === sequence.current) {
        setError(message(e))
        setData(null)
      }
    }
  }, [path])
  useEffect(() => {
    setData(null)
    setError('')
    return () => {
      sequence.current++
    }
  }, [path])
  useEffect(() => {
    void reload()
  }, [reload, event])
  return { data, error, reload }
}
export function lastEvent(events: any[], matches: (event: any) => boolean) {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i]?.type === 'snapshot' || matches(events[i])) return events[i]
  }
  return undefined
}
export function LoadState({
  resource,
}: {
  resource: { data: unknown; error: string; reload: () => Promise<void> }
}) {
  if (resource.error)
    return (
      <div className="ow-notice ow-error" role="alert">
        {resource.error}{' '}
        <button
          type="button"
          className="ow-link"
          onClick={() => void resource.reload()}
        >
          重试
        </button>
      </div>
    )
  if (!resource.data)
    return (
      <p className="ow-loading" role="status">
        正在读取…
      </p>
    )
  return null
}
