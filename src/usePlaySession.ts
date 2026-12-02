import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { AiColleague, useOffice } from './useOffice'
import type { createOffice } from './world'
import { choosePilotStep, manualPilotUntil, type PlaySpace } from './play/pilot'
import {
  playLabel,
  type PlayKind,
  type PlayPreferences,
  type RoomLabels,
} from './play/labels'
import { appStorageKey, samples } from './data'
import { createBotSocial } from '../shared/bot-social.mjs'
import {
  PRANK_RANGES,
  applyPrank,
  isAtTargetDesk,
  reactionAt,
  type ReactionState,
  type ReactionLevel,
} from '../shared/prank-rules.mjs'

type World = ReturnType<typeof createOffice>
type Trip = { space: PlaySpace; command: string; target?: string }
type Props = {
  o: ReturnType<typeof useOffice>
  bots: AiColleague[]
  world: RefObject<World | null>
  worldSpace: RefObject<PlaySpace | null>
  ready: boolean
  leaving: boolean
  shift: string
  blockedUI: boolean
  usingFacility: RefObject<boolean>
}
type DemoPreferences = {
  profile: Record<string, any>
  prefs: PlayPreferences
  labels: RoomLabels
}
const previewKey = appStorageKey('moyu.preview.v2')
const demoReactionsKey = appStorageKey('moyu.preview.reactions.v1')
function readDemoReactions(): Record<string, ReactionState> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(demoReactionsKey) || '{}')
    return Object.fromEntries(
      Object.entries(saved).filter(([id, value]) => {
        const state = value as ReactionState | null
        if (
          !(id.startsWith('show-') || /^ai:showroom:1[234]$/.test(id)) ||
          !state ||
          ![state.points, state.at, state.screenUntil].every(Number.isFinite)
        )
          return false
        const view = reactionAt(state, Date.now())
        return view.points > 0 || view.screenOff
      }),
    ) as Record<string, ReactionState>
  } catch {
    return {}
  }
}
function getDemo(): DemoPreferences {
  const defaults = {
    profile: {},
    prefs: { allowPlay: true, autopilot: false },
    labels: {},
  }
  try {
    return {
      ...defaults,
      ...JSON.parse(localStorage.getItem(previewKey) || '{}'),
    }
  } catch {
    return defaults
  }
}
const demoNeighbors = [
  { ...samples[1], seat: 1, space: 'office' },
  { ...samples[2], space: 'office' },
  {
    ...samples[1],
    id: 'show-4',
    space: 'pantry',
    seat: 2,
    nickname: '薄荷',
    x: 2.7,
    z: 5.8,
    pose: { x: 2.7, z: 5.8, action: 'drink' },
    appearance: { hair: 'bun', outfit: 'sundress', shirt: '#6b9895' },
  },
  {
    ...samples[2],
    id: 'show-5',
    space: 'arcade',
    seat: 3,
    nickname: '栗饼',
    pose: { x: 2.7, z: 5.8, action: 'game' },
    appearance: { hair: 'waves', outfit: 'varsity', shirt: '#b17558' },
  },
].map((p) => ({ ...p, playPrefs: { allowPlay: true } }))

export function usePlaySession({
  o,
  bots: sourceBots,
  world,
  worldSpace,
  ready,
  leaving,
  shift,
  blockedUI,
  usingFacility,
}: Props) {
  const preview = !o.room
  const [previewSocial] = useState(() => createBotSocial())
  const [demo, setDemo] = useState(getDemo),
    [demoSpace, setDemoSpace] = useState<PlaySpace>('office')
  const [demoReactions, setDemoReactions] = useState(readDemoReactions)
  const demoReactionsRef = useRef(demoReactions)
  function updateDemoReaction(targetId: string, reaction: ReactionState) {
    const next = { ...demoReactionsRef.current, [targetId]: reaction }
    demoReactionsRef.current = next
    setDemoReactions(next)
    try {
      sessionStorage.setItem(demoReactionsKey, JSON.stringify(next))
    } catch {
      /* tab storage is optional */
    }
  }
  const [target, setTarget] = useState(''),
    [combo, setCombo] = useState(0),
    [pilotStatus, setPilotStatus] = useState('')
  const id = preview ? samples[0].id : o.me?.id || ''
  const space: PlaySpace = preview ? demoSpace : o.me?.space || 'office'
  const spaceVersion = preview ? 0 : (o.me?.spaceVersion ?? 0)
  const prefs: PlayPreferences = preview ? demo.prefs : o.me?.playPrefs || {}
  const labels: RoomLabels = preview ? demo.labels : o.room?.labels || {}
  const demoUser = {
    ...samples[0],
    ...demo.profile,
    id: samples[0].id,
    space,
    shift,
    playPrefs: prefs,
  }
  const now = preview ? Date.now() : o.serverNow()
  const sourceMembers: typeof o.members = preview
    ? [demoUser, ...demoNeighbors]
    : o.members
  const allMembers = sourceMembers.map<
    (typeof o.members)[number] & {
      reactionLevel: ReactionLevel
      screenOff: boolean
    }
  >((member) => {
    const available =
      member.playPrefs?.allowPlay !== false && member.shift !== 'off'
    const state = available
      ? preview
        ? demoReactions[member.id]
        : member.reaction
      : undefined
    const view = reactionAt(state, now)
    return { ...member, reactionLevel: view.level, screenOff: view.screenOff }
  })
  const members = allMembers.filter((p) => (p.space || 'office') === space)
  const bots = sourceBots.map((bot) => {
    const state = preview ? demoReactions[bot.id] : bot.reaction
    const view = reactionAt(state, now)
    return { ...bot, reactionLevel: view.level, screenOff: view.screenOff }
  })
  const targets = [...members, ...bots.filter((bot) => bot.space === space && !bot.hr?.hidden)]
  const reactionKey = [...allMembers, ...bots]
    .map((p) => p.id + '/' + p.reactionLevel + '/' + Number(p.screenOff))
    .join('|')
  const pending = useRef<Trip | null>(null),
    traveling = useRef(false),
    nextStep = useRef(0)
  const localCombo = useRef({ at: 0, count: 0, target: '', kind: '' }),
    seen = useRef(new Set<string>())
  const live = useRef<any>({}),
    comboTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sessionKey = o.room?.id + ':' + id
  function persist(change: (old: DemoPreferences) => DemoPreferences) {
    setDemo((old) => {
      const value = change(old)
      localStorage.setItem(previewKey, JSON.stringify(value))
      return value
    })
  }
  function savePreviewProfile(patch: Record<string, unknown>) {
    persist((old) => ({ ...old, profile: { ...old.profile, ...patch } }))
  }
  function manual() {
    if (!prefs.autopilot) return
    nextStep.current = manualPilotUntil(Date.now())
    setPilotStatus('手动操作中')
    pending.current = null
  }
  async function changePrefs(patch: PlayPreferences) {
    if (preview) {
      if (patch.allowPlay === false) {
        previewSocial.cancelPlayer(id)
        updateDemoReaction(id, { points: 0, at: Date.now(), screenUntil: 0 })
      }
      persist((old) => ({
        ...old,
        prefs: {
          ...old.prefs,
          ...patch,
          phrases: { ...old.prefs.phrases, ...patch.phrases },
        },
      }))
    } else {
      o.setUser(
        (
          await o.api('/profile', {
            method: 'PATCH',
            body: JSON.stringify({ playPrefs: patch }),
          })
        ).user,
      )
    }
    if (patch.autopilot !== undefined) {
      pending.current = null
      nextStep.current = 0
      setPilotStatus(patch.autopilot ? '准备活动' : '')
      if (!patch.autopilot && !leaving && shift !== 'off')
        world.current?.command('idle')
    }
  }
  async function changeLabels(patch: RoomLabels) {
    if (preview) {
      persist((old) => ({ ...old, labels: { ...old.labels, ...patch } }))
      return
    }
    await o.api('/room', {
      method: 'PATCH',
      body: JSON.stringify({ labels: patch }),
    })
    await o.refresh()
  }
  async function go(
    destination: PlaySpace,
    action?: string,
    who?: string,
    automatic = false,
  ) {
    if (
      leaving ||
      (shift === 'off' && action !== 'enter' && action !== 'overtime')
    )
      throw Error('重新进场后即可逛空间。')
    if (!automatic) manual()
    if (traveling.current) throw Error('正在切换空间，请稍候。')
    if (
      destination === space &&
      world.current &&
      worldSpace.current === space &&
      ready
    ) {
      if (action) world.current.command(action, who)
      return
    }
    pending.current = action
      ? { space: destination, command: action, target: who }
      : null
    if (destination === space) return
    traveling.current = true
    try {
      if (preview) {
        previewSocial.cancelPlayer(id)
        setDemoSpace(destination)
      } else {
        const { user } = await o.api('/space', {
          method: 'POST',
          body: JSON.stringify({ space: destination }),
        })
        if (live.current.sessionKey === sessionKey) o.setUser(user)
      }
    } catch (e) {
      pending.current = null
      throw e
    } finally {
      traveling.current = false
    }
  }
  function worldPopulated() {
    const trip = pending.current
    if (trip && trip.space === space && worldSpace.current === space) {
      pending.current = null
      world.current?.command(trip.command, trip.target)
    }
  }
  function render(event: any) {
    if (!event?.id || seen.current.has(event.id)) return
    seen.current.add(event.id)
    if (seen.current.size > 160)
      seen.current.delete(seen.current.values().next().value!)
    if (
      event.space !== space ||
      (event.receivedAt !== undefined &&
        performance.now() - event.receivedAt > 3500) ||
      worldSpace.current !== space
    )
      return
    const author = members.find((p) => p.id === event.from)
    world.current?.playPrank({
      ...event,
      phrase:
        event.initiative === 'retort'
          ? '这下扯平啦！'
          : event.initiative === 'passing'
            ? '接好啦！'
            : author?.playPrefs?.phrases?.[event.kind] || '',
    })
    if (event.from === id) {
      setCombo(event.kind === 'tea' ? 0 : event.combo)
      clearTimeout(comboTimer.current)
      comboTimer.current = setTimeout(() => setCombo(0), 2000)
    }
  }
  async function prank(kind: PlayKind, preferred = '') {
    if (
      blockedUI ||
      leaving ||
      shift === 'off' ||
      (!preview && o.link !== '实时已连接')
    )
      throw Error('请先回到已连接的游戏空间。')
    if (!ready || worldSpace.current !== space || !world.current)
      throw Error('空间正在打开。')
    if (kind === 'unplug' && space !== 'office')
      throw Error('拔电源是办公区的玩法，先去同事的工位。')
    const range = PRANK_RANGES[kind]
    const to = world.current.nearbyTarget(preferred || undefined, range)
    if (!to)
      throw Error(
        preferred ? '离对方远了，走近一点再试。' : '附近没有开启互动的同事。',
      )
    manual()
    if (preview) {
      const last = localCombo.current,
        now = Date.now()
      if (now - last.at < 350) return
      const previous = demoReactionsRef.current[to]
      if (kind === 'unplug') {
        const fromPos = world.current.actorPosition(id),
          toPos = world.current.actorPosition(to)
        const targetSeat = targets.find((p) => p.id === to)?.seat
        if (!fromPos || !toPos || !isAtTargetDesk(fromPos, toPos, targetSeat))
          throw Error('两人要在对方的工位旁。点击「走到同事身边」试试。')
        if (reactionAt(previous, now).screenOff)
          throw Error('屏幕还黑着，等它亮起来再试。')
      }
      const reaction = applyPrank(previous, kind, now)
      const bot = sourceBots.find((b) => b.id === to)
      if (bot)
        previewSocial.received(
          bot,
          { id, spaceVersion },
          kind,
          previous,
          reaction,
          now,
        )
      updateDemoReaction(to, reaction)
      const count =
        now - last.at <= 2000 && to === last.target && kind === last.kind
          ? last.count + 1
          : 1
      localCombo.current = { at: now, count, target: to, kind }
      render({
        id: 'demo-' + now,
        from: id,
        to,
        space,
        kind,
        combo: count,
        at: now,
        reaction,
      })
      return
    }
    const { item } = await o.api('/play', {
      method: 'POST',
      body: JSON.stringify({ to, kind, space, spaceVersion }),
    })
    if (sessionKey === live.current.sessionKey) live.current.render(item)
  }
  function previewTick() {
    if (
      !ready ||
      worldSpace.current !== space ||
      !world.current ||
      document.hidden ||
      blockedUI ||
      leaving ||
      shift === 'off' ||
      prefs.allowPlay === false
    ) {
      previewSocial.cancelPlayer(id)
      return
    }
    const pos = world.current.actorPosition(id)
    if (!pos) return
    const now = Date.now()
    previewSocial.tick(
      sourceBots,
      now,
      (bot) => (bot.space === space ? [{ id, spaceVersion, ...pos }] : []),
      (bot, player, kind, initiative) => {
        const angry =
          reactionAt(demoReactionsRef.current[bot.id], now).level === 'angry'
        if (angry !== (initiative === 'retort')) return false
        const reaction = applyPrank(
          demoReactionsRef.current[player.id],
          kind,
          now,
        )
        updateDemoReaction(player.id, reaction)
        render({
          id: 'demo-npc-' + bot.seat + '-' + now,
          from: bot.id,
          to: player.id,
          kind,
          space,
          initiative,
          combo: 1,
          at: now,
          reaction,
        })
        return true
      },
    )
  }
  live.current = {
    previewTick,
    sessionKey,
    space,
    go,
    prefs,
    labels,
    render,
    preview,
    link: o.link,
    ready,
    shift,
    blockedUI,
    leaving,
  }
  useEffect(() => {
    seen.current.clear()
    pending.current = null
    nextStep.current = 0
    setCombo(0)
    setTarget('')
    setPilotStatus('')
    return () => clearTimeout(comboTimer.current)
  }, [sessionKey])
  useEffect(() => {
    for (const event of o.events)
      if (event.type === 'play') live.current.render(event.item)
  }, [o.events])
  useEffect(() => {
    if (!preview) return
    const timer = setInterval(() => live.current.previewTick(), 350)
    return () => {
      clearInterval(timer)
      previewSocial.cancelPlayer(id)
    }
  }, [preview, previewSocial, id])
  useEffect(() => {
    if (!prefs.autopilot) return
    const tick = async () => {
      const ctx = live.current
      if (
        ctx.sessionKey !== sessionKey ||
        !ctx.ready ||
        ctx.blockedUI ||
        usingFacility.current ||
        ctx.leaving ||
        ctx.shift === 'off' ||
        document.hidden ||
        (!ctx.preview && ctx.link !== '实时已连接') ||
        traveling.current ||
        Date.now() < nextStep.current
      )
        return
      const now = Date.now()
      const step =
        nextStep.current === 0
          ? ({ space: 'office', command: 'work', until: now + 45000 } as const)
          : choosePilotStep({
              space: ctx.space,
              now,
              style: ctx.prefs.pilotStyle,
            })
      nextStep.current = step.until
      setPilotStatus(playLabel(ctx.labels, step.command))
      try {
        await ctx.go(step.space, step.command, undefined, true)
      } catch {
        nextStep.current = Date.now() + 4000
      }
    }
    const timer = setInterval(() => void tick(), 700)
    return () => clearInterval(timer)
  }, [prefs.autopilot, sessionKey])
  const l = useCallback(
    (key: Parameters<typeof playLabel>[1]) => playLabel(labels, key),
    [labels],
  )
  return {
    id,
    space,
    spaceVersion,
    prefs,
    labels,
    l,
    members,
    allMembers,
    targets,
    bots,
    reactionKey,
    demoUser,
    target,
    setTarget,
    combo,
    pilotStatus,
    go,
    prank,
    manual,
    changePrefs,
    changeLabels,
    savePreviewProfile,
    worldPopulated,
  }
}
