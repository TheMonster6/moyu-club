import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import {
  Armchair,
  Bot,
  Building2,
  Check,
  ChevronDown,
  Coffee,
  Gamepad2,
  Footprints,
  Hand,
  MessageCircle,
  MessageCircleMore,
  MousePointer2,
  Paintbrush,
  PlugZap,
  Send,
  Smile,
  StickyNote,
  Swords,
  Users,
  Zap,
} from 'lucide-react'
import { PlaySettings } from './PlaySettings'
import {
  playLabel,
  playSpaces,
  type RoomLabels,
  type PlayKind,
  type PlayPreferences,
} from './labels'
import type { PilotStyle, PlaySpace } from './pilot'
import { reactionFaces, reactionLabels } from '../reaction-copy'
import type { ReactionLevel } from '../../shared/prank-rules.mjs'
import './play.css'

export * from './labels'
export { MiniArcade } from './MiniArcade'
export type { PilotStyle, PlaySpace } from './pilot'
export type FreeActivity = 'happyRun' | 'happyWalk' | 'game' | 'roam'
export type { ReactionLevel } from '../../shared/prank-rules.mjs'
export { reactionLabels } from '../reaction-copy'
export interface PlayMember {
  id: string
  kind?: string
  nickname?: string
  name?: string
  space?: string
  zone?: string
  online?: boolean
  shift?: string
  playPrefs?: PlayPreferences
  reactionLevel?: ReactionLevel
  screenOff?: boolean
}
type Result = void | Promise<unknown>
export interface PlayDockProps {
  spaceTabsHost?: HTMLElement | null
  space: PlaySpace
  selfId: string | null
  members: PlayMember[]
  prefs: PlayPreferences
  labels?: RoomLabels
  canEditLabels?: boolean
  preview?: boolean
  locked?: boolean
  combo?: number
  pilotStatus?: string
  targetId?: string
  onTarget?: (id: string) => void
  onApproach?: (id: string) => Result
  onSpace: (space: PlaySpace) => Result
  onPlay: (kind: PlayKind, targetId: string) => Result
  onPrefs: (prefs: PlayPreferences) => Result
  onLabels: (labels: RoomLabels) => Result
  onStatus: () => Result
  onTakeover: () => Result
  onActivity: (activity: FreeActivity) => Result
  onMiniGame?: () => Result
}
const spaceIcons = { office: Building2, pantry: Coffee, arcade: Gamepad2 }
function TomatoIcon(_: { size?: number }) {
  return (
    <span aria-hidden="true" className="play-tomato">
      🍅
    </span>
  )
}
const actionIcons = {
  tap: MousePointer2,
  paper: Send,
  tomato: TomatoIcon,
  argue: Swords,
  unplug: PlugZap,
  sticky: StickyNote,
  squeak: () => (
    <span aria-hidden="true" className="play-tomato">
      🦆
    </span>
  ),
  tea: () => (
    <span aria-hidden="true" className="play-tomato">
      🧋
    </span>
  ),
}
const moveGroups: { name: string; kinds: PlayKind[] }[] = [
  { name: '当面互动', kinds: ['tap', 'argue', 'tea'] },
  {
    name: '整蛊道具',
    kinds: ['paper', 'tomato', 'sticky', 'squeak', 'unplug'],
  },
]
const spaceOf = (p: PlayMember) => p.space ?? p.zone ?? 'office'
const inRoom = (p: PlayMember) => p.online !== false && p.shift !== 'off'
const playerName = (p: PlayMember) => p.nickname || p.name || '同事'
const acceptsPlay = (p: PlayMember) => p.kind === 'ai' || p.playPrefs?.allowPlay !== false

export function PlayDock(p: PlayDockProps) {
  const [localTarget, setLocalTarget] = useState('')
  const [settings, setSettings] = useState<'labels' | 'phrases' | null>(null)
  const [err, setError] = useState('')
  const [pending, setPending] = useState(false)
  const pendingRef = useRef(false)
  const visible = p.members.filter(
    (m) => m.id !== p.selfId && inRoom(m) && spaceOf(m) === p.space,
  )
  const eligible = visible.filter(acceptsPlay)
  const preferred = p.targetId ?? localTarget
  const target = eligible.find((m) => m.id === preferred) ?? eligible[0]
  const level = target?.reactionLevel ?? 'calm'
  const unavailable = !!p.locked || !p.selfId
  const roomLabels = p.labels || {}
  const l = (key: Parameters<typeof playLabel>[1]) => playLabel(roomLabels, key)
  useEffect(() => {
    setError('')
  }, [p.space, p.selfId])
  // Keep keyboard and double-click entry points in sync with the visible default.
  useEffect(() => {
    if (
      p.onTarget &&
      p.targetId !== undefined &&
      p.targetId !== (target?.id ?? '')
    )
      p.onTarget(target?.id ?? '')
  }, [target?.id, p.targetId, p.onTarget])

  async function invoke(fn: () => Result, serialize = false) {
    if (serialize && pendingRef.current) return
    if (serialize) {
      pendingRef.current = true
      setPending(true)
    }
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败，请再试一次')
    } finally {
      if (serialize) {
        pendingRef.current = false
        setPending(false)
      }
    }
  }
  const stations = (
    <div className="play-stations" role="group" aria-label="切换空间">
      {playSpaces.map((space) => {
        const Icon = spaceIcons[space],
          selected = p.space === space
        return (
          <button
            key={space}
            className={
              'play-station play-station-' + space + (selected ? ' active' : '')
            }
            type="button"
            disabled={pending || unavailable}
            aria-pressed={selected}
            onClick={() => {
              if (!selected) void invoke(() => p.onSpace(space), true)
            }}
          >
            <span className="play-station-icon">
              <Icon size={19} />
            </span>
            <span className="play-station-name">{l(space)}</span>
            {selected && <Check className="play-station-check" size={14} />}
          </button>
        )
      })}
    </div>
  )
  return (
    <section className="play-dock" aria-label="摸鱼游乐场">
      {p.spaceTabsHost ? createPortal(stations, p.spaceTabsHost) : stations}
      <div className="play-controls">
        <div className="play-interaction">
          <div className="play-target-row">
            <h2>
              <Zap size={17} /> 逗逗同事
            </h2>
            <label className="play-target">
              <Users size={14} />
              <select
                aria-label="互动对象"
                value={target?.id ?? ''}
                disabled={!eligible.length || unavailable}
                onChange={(e) => {
                  setLocalTarget(e.target.value)
                  p.onTarget?.(e.target.value)
                }}
              >
                {!eligible.length && (
                  <option value="">
                    {visible.length ? '同事暂未开启互动' : '当前空间没有同事'}
                  </option>
                )}
                {[false,true].map(ai=>{
                  const peers=visible.filter(m=>(m.kind==='ai')===ai)
                  if(!peers.length) return null
                  return <optgroup key={String(ai)} label={ai?'AI 同事':p.preview?'演示同事':'真人同事'}>
                    {peers.map(m=><option value={m.id} key={m.id} disabled={!acceptsPlay(m)}>
                      {playerName(m)}{ai?' · AI':p.preview?' · 演示':''}{!acceptsPlay(m)?' · 暂不互动':''}
                    </option>)}
                  </optgroup>
                })}
              </select>
              <ChevronDown size={12} />
            </label>
            {p.onApproach && target && (
              <button
                type="button"
                className="approach"
                title="走到同事身边"
                aria-label="走到同事身边"
                disabled={unavailable}
                onClick={() => void invoke(() => p.onApproach?.(target.id))}
              >
                <Footprints size={15} />
              </button>
            )}
          </div>
          {target && (
            <div
              className="play-reaction"
              data-level={level}
              role="status"
              aria-label="目标反应"
            >
              <span aria-hidden="true">{reactionFaces[level]}</span>
              <span className="play-react-name">{playerName(target)}</span>
              {target.kind==='ai' && <small className="play-ai-label">AI</small>}
              <strong>{reactionLabels[level]}</strong>
              {target.screenOff && (
                <span className="play-screen-off">
                  <PlugZap size={12} /> 屏幕已熄
                </span>
              )}
            </div>
          )}
          {moveGroups.map((group) => (
            <div
              key={group.name}
              className="play-move-set"
              role="group"
              aria-label={group.name}
            >
              <h3>{group.name}</h3>
              <div className="play-moves">
                {group.kinds.map((kind) => {
                  const Icon = actionIcons[kind]
                  const wrongSpace = kind === 'unplug' && p.space !== 'office'
                  const hint =
                    kind === 'tap'
                      ? '靠近后按 J，或双击同事'
                      : kind === 'tea'
                      ? '缓和对方情绪，也能取消 AI 正准备的还手'
                        : kind === 'unplug'
                          ? '仅在办公室生效，先走到对方的工位旁'
                          : l(kind)
                  return (
                    <button
                      key={kind}
                      type="button"
                      className={'play-move play-move-' + kind}
                      disabled={!target || unavailable || wrongSpace}
                      title={hint}
                      aria-describedby={
                        kind === 'unplug' ? 'play-unplug-hint' : undefined
                      }
                      onClick={() => {
                        if (target) void invoke(() => p.onPlay(kind, target.id))
                      }}
                    >
                      <Icon size={17} />
                      <span>{l(kind)}</span>
                      {kind === 'tap' && <kbd>J</kbd>}
                      {kind === 'tea' && <small aria-hidden="true">安抚</small>}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <p className="play-move-hint" id="play-unplug-hint">
            {l('unplug')}需在{l('office')}内，靠近对方工位。
          </p>
          {Number(p.combo) > 1 && (
            <span className="play-combo" role="status">
              {p.combo} 连击
            </span>
          )}
        </div>
        <div className="play-my-turn">
          <div className="play-pilot-row">
            <button
              type="button"
              className={'play-pilot' + (p.prefs.autopilot ? ' on' : '')}
              disabled={pending || unavailable}
              aria-pressed={!!p.prefs.autopilot}
              onClick={() =>
                void invoke(
                  () => p.onPrefs({ autopilot: !p.prefs.autopilot }),
                  true,
                )
              }
            >
              <Bot size={16} />
              {p.prefs.autopilot ? '托管中' : '角色托管'}
            </button>
            {p.prefs.autopilot && (
              <button
                className="play-takeover"
                type="button"
                disabled={pending || unavailable}
                onClick={() => void invoke(p.onTakeover, true)}
              >
                <Hand size={14} /> 我来接管
              </button>
            )}
            <label className="play-allow">
              <input
                type="checkbox"
                checked={p.prefs.allowPlay!==false}
                disabled={pending || unavailable}
                onChange={(e) =>
                  void invoke(
                    () => p.onPrefs({ allowPlay: e.target.checked }),
                    true,
                  )
                }
              />
              允许被逗
            </label>
          </div>
          {p.prefs.autopilot && p.pilotStatus && (
            <div className="play-pilot-status">
              <i />
              {p.pilotStatus}
            </div>
          )}
          <div className="play-activities">
            <label className="play-style">
              <span>托管风格</span>
              <select
                aria-label="托管风格"
                disabled={pending || unavailable}
                value={p.prefs.pilotStyle || 'balanced'}
                onChange={(e) =>
                  void invoke(
                    () =>
                      p.onPrefs({ pilotStyle: e.target.value as PilotStyle }),
                    true,
                  )
                }
              >
                <option value="balanced">工作为主</option>
                <option value="focused">专注工作</option>
                <option value="social">爱串门</option>
              </select>
            </label>
            <button
              type="button"
              disabled={unavailable}
              onClick={() => void invoke(() => p.onActivity('happyWalk'))}
            >
              <Footprints size={15} />
              举手走
            </button>
            <button
              type="button"
              disabled={unavailable}
              onClick={() => void invoke(() => p.onActivity('happyRun'))}
            >
              <Footprints size={15} />
              举手跑
            </button>
            <button
              type="button"
              disabled={unavailable}
              onClick={() =>
                void invoke(() =>
                  p.onActivity(p.space === 'arcade' ? 'game' : 'roam'),
                )
              }
            >
              {p.space === 'arcade' ? (
                <Gamepad2 size={15} />
              ) : (
                <Armchair size={15} />
              )}
              {p.space === 'arcade' ? l('game') : '自由闲逛'}
            </button>
            {p.space === 'arcade' && p.onMiniGame && (
              <button
                type="button"
                disabled={unavailable}
                onClick={() => void invoke(p.onMiniGame!)}
              >
                <Gamepad2 size={15} />
                开一局
              </button>
            )}
          </div>
        </div>
      </div>
      <footer className="play-tools">
        <button
          type="button"
          disabled={unavailable}
          onClick={() => void invoke(p.onStatus)}
        >
          <Smile size={14} />
          自定义状态
        </button>
        <button
          type="button"
          disabled={unavailable}
          onClick={() => setSettings('phrases')}
        >
          <MessageCircleMore size={14} />
          动作短语
        </button>
        {p.canEditLabels && (
          <button
            type="button"
            disabled={unavailable}
            onClick={() => setSettings('labels')}
          >
            <Paintbrush size={14} />
            空间与文字
          </button>
        )}
      </footer>
      {err && (
        <div className="play-error" role="alert">
          <MessageCircle size={14} />
          {err}
        </div>
      )}
      {settings && (
        <PlaySettings
          mode={settings}
          prefs={p.prefs}
          labels={roomLabels}
          onLabels={p.onLabels}
          onPrefs={p.onPrefs}
          onClose={() => setSettings(null)}
        />
      )}
    </section>
  )
}
