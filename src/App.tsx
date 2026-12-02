import {CAPACITY} from '../shared/office-layout.mjs'
import {FacilityLinks,FacilityPanel as ClubControls} from './FacilityPanel'
import {useFacilities,type FacilityPanel} from './useFacilities'
import type {POINTS} from '../shared/office-layout.mjs'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Coffee,
  Compass,
  DoorOpen,
  Download,
  Flag,
  Focus,
  HelpCircle,
  House,
  LogOut,
  MapPin,
  Maximize,
  MessageCircle,
  Monitor,
  MousePointer2,
  Palette,
  Plus,
  Minus,
  Settings2,
  Smile,
  Sun,
  Sunset,
  Moon,
  Ticket,
  Users,
  Utensils,
  X,
} from 'lucide-react'
import { SocialPanel, type SocialTab } from './panels'
import { AvatarMark, Brand } from './Brand'
import { useDialogFocus } from './useDialogFocus'
import { Dialogs, Modal } from './Dialogs'
import { useOffice } from './useOffice'
import {aiActivity,useColleagues} from './useColleagues'
import { appPath, appStorageKey, avatarColor, clockText, countdown, PRESETS } from './data'
import type { createOffice } from './world'
import { PlayDock, MiniArcade, type PlaySpace } from './play'
import { usePlaySession } from './usePlaySession'
import { reactionFaces, reactionLabels, reactionLines } from './reaction-copy'
import { Downloads, useWebInstall } from './Downloads'

const defaultSections: Record<SocialTab, string> = {
  people: '办公室成员',
  chat: '办公室聊天',
  board: '打工人茶水间',
  lunch: '今天吃什么',
  notifications: '消息通知',
}
const daily = [
  '给同事挥个手',
  '去茶水间收集趣事',
  '和同事交换午餐推荐',
  '给桌面换个新配色',
  '一起伸个懒腰',
  '约同事一起下班',
  '去休息角坐一会儿',
]
type TimeMode = 'day' | 'dusk' | 'night'
type World = ReturnType<typeof createOffice>
export default function App() {
  const [toast, setToast] = useState(''),
    toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const notify = useCallback((s: string) => {
    setToast(s)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 3800)
  }, [])
  const o = useOffice(notify),
    preview = !o.room
  const [inviteCode,setInviteCode]=useState(()=>{
    const code=new URL(location.href).searchParams.get('join')?.trim().toUpperCase()||''
    return /^[A-Z0-9]{6,16}$/.test(code)?code:''
  })
  const inviteShown=useRef(false)
  const [panel, setPanel] = useState<SocialTab | null>(null),
    [target, setTarget] = useState(''),
    [modal, setModal] = useState(''),
    [menu, setMenu] = useState(false)
  const [clock, setClock] = useState(() => new Date()),
    [mode, setMode] = useState<TimeMode>('day'),
    [worldReady, setWorldReady] = useState(false),
    [worldError, setWorldError] = useState(''),
    [worldKey, setWorldKey] = useState(0)
  const [demoShift, setDemoShift] = useState('working'),
    [leaving, setLeaving] = useState(false),
    [stamp, setStamp] = useState(false),
    [stampAt, setStampAt] = useState(new Date()),
    [full, setFull] = useState(false)
  const [bubble, setBubble] = useState<Record<string, string>>({})
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  useEffect(
    () => () => {
      for (const timer of timers.current.values()) clearTimeout(timer)
      timers.current.clear()
    },
    [o.room?.id],
  )
  const world = useRef<World | null>(null),
    worldSpace = useRef<PlaySpace | null>(null),
    view = useRef<HTMLDivElement>(null),
    frame = useRef<HTMLDivElement>(null),
    latest = useRef<any>({}),
    lastPose = useRef({ at: 0, action: '' }),
    exiting = useRef(false),
    tripDesk = useRef<Record<string, unknown>>({})
  const self = o.me,
    shift = preview ? demoShift : self?.shift || 'idle'
  useEffect(()=>{
    if(!inviteCode)return
    if(o.room?.code===inviteCode){
      const url=new URL(location.href);url.searchParams.delete('join')
      window.history.replaceState(window.history.state,'',url)
      setInviteCode('')
    }else if(!inviteShown.current&&(!o.token||self)){
      inviteShown.current=true;setModal(self?'room':'auth')
    }
  },[inviteCode,o.room?.code,o.token,self?.id])
  const [spaceTabsHost, setSpaceTabsHost] = useState<HTMLDivElement | null>(
    null,
  )
  const install = useWebInstall()
  const botSource=useColleagues(preview,o.bots)
  const usingFacility=useRef(false)
  const play = usePlaySession({
    usingFacility,
    o,
    bots:botSource,
    world,
    worldSpace,
    ready: worldReady,
    leaving,
    shift,
    blockedUI: !!modal || !!panel || menu || stamp,
  })
  const status = preview ? play.demoUser.status : self?.status
  const sectionNames = {
    ...defaultSections,
    people: play.l('people'),
    board: play.l('board'),
    chat: play.l('chat'),
    lunch: play.l('lunchBoard'),
  }
  const tripKey =
    self && o.room ? appStorageKey('offwork.departure.' + o.room.id + '.' + self.id) : ''
  const hasSelf = !!self && o.members.some((p) => p.id === self.id)
  const people = play.members
  const bots = play.bots
  const hr=bots.find(b=>b.hr)?.hr
  const club=useFacilities({o,world,id:play.id,space:play.space,spaceVersion:play.spaceVersion,shift,hrRound:hr?.round??0,manual:play.manual,notify})
  const timeNow=preview?Date.now():o.serverNow()
  usingFacility.current=!!club.travelling||club.state.mills.some(m=>m?.id===play.id)||
    club.state.pool.players.includes(play.id)||(club.state.delivery.holder===play.id&&club.state.delivery.expires>timeNow)
  function showFacility(panel:FacilityPanel,key:keyof typeof POINTS){
    club.open(panel,key)
    if(window.matchMedia('(max-width:680px)').matches)requestAnimationFrame(()=>document.querySelector('.facility-card')?.scrollIntoView({block:'nearest'}))
  }
  const rosterPeople = preview ? people : [...play.allMembers].sort((a,b)=>
    Number(Boolean(b.online))-Number(Boolean(a.online)) || (a.seat??0)-(b.seat??0))
  const seatRequest=useRef(false)
  const pendingSeat=useRef<{user:string;room:string;seat:number}|null>(null)
  const ownAvatar = people.find((p) => p.id === play.id)
  const selfReaction = ownAvatar?.reactionLevel || 'calm'
  const roomName = o.room?.name || '松果办公室',
    end = self?.schedule?.end || '18:30',
    start = self?.schedule?.start || '09:00'
  const req = (path: string, body: any, method = 'POST') =>
    o.api(path, { method, body: JSON.stringify(body) })
  function openPanel(tab: SocialTab, id = '') {
    setMenu(false)
    setModal('')
    setTarget(id)
    setPanel(tab)
  }
  function show(name: string) {
    setMenu(false)
    setPanel(null)
    if (
      !['auth', 'help', 'download', 'minigame', 'profile', 'status'].includes(
        name,
      ) &&
      !self
    ) {
      setModal('auth')
      return
    }
    if (
      ![
        'auth',
        'help',
        'download',
        'minigame',
        'room',
        'profile',
        'status',
      ].includes(name) &&
      !o.room
    ) {
      setModal('room')
      return
    }
    setModal(name)
  }
  async function storeShift(value: string) {
    if (preview) {
      setDemoShift(value)
      return
    }
    const d = await req('/shift', {
      mode: value,
      desk:
        value === 'off'
          ? tripDesk.current
          : { ...self?.decoration, seat: self?.seat },
    })
    o.setUser(d.user)
  }
  async function depart() {
    if (!exiting.current) return
    try {
      await storeShift('off')
      setStampAt(new Date())
      setStamp(true)
      notify(clock.getDay() === 5 ? '周五快乐，周末见！' : '下班成功，明天见！')
    } catch (e) {
      notify('离场未保存，可重新下班。' + (e as Error).message)
      world.current?.command('enter')
    } finally {
      if (tripKey) localStorage.removeItem(tripKey)
      exiting.current = false
      setLeaving(false)
    }
  }
  function command(action: string, id?: string, localFacility = false) {
    club.cancel()
    if (action === 'login') {
      show('auth')
      return
    }
    if (action === 'room') {
      show('room')
      return
    }
    if (
      !world.current ||
      (!preview && !o.members.some((p) => p.id === self?.id))
    ) {
      notify('正在获取办公室现场，请稍候')
      return
    }
    if (exiting.current) return
    play.manual()
    if(action==='visitAI'&&id){
      const bot=bots.find(b=>b.id===id)
      if(bot)void play.go(bot.space,'visit',id).catch(e=>notify(e.message))
      return
    }
    if (action === 'visit' && id) {
      const member = play.allMembers.find((p) => p.id === id)
      if (member) {
        void play
          .go(member.space || 'office', 'visit', id)
          .catch((e) => notify(e.message))
        return
      }
    }
    const destination = (
      {
        work: 'office',
        coffee: 'pantry',
        lunch: 'pantry',
        lounge: 'arcade',
        game: 'arcade',
      } as Record<string, PlaySpace>
    )[action]
    if (!localFacility && destination && play.space !== destination) {
      void play.go(destination, action, id).catch((e) => notify(e.message))
      return
    }
    if (action === 'state') {
      world.current.command(id || 'idle')
      return
    }
    if (action === 'leave') {
      if (shift === 'off') {
        notify('今天已经领过下班车票')
        return
      }
      tripDesk.current = { ...self?.decoration, seat: self?.seat }
      if (tripKey)
        localStorage.setItem(
          tripKey,
          JSON.stringify({ desk: tripDesk.current, at: Date.now() }),
        )
      exiting.current = true
      setLeaving(true)
      world.current.command('leave')
      return
    }
    if (action === 'enter' || action === 'overtime') {
      void storeShift(action === 'enter' ? 'working' : 'overtime')
        .then(async () => {
          if (play.space === 'office') world.current?.command(action)
          else await play.go('office', action, undefined, true)
          setStamp(false)
          notify(
            action === 'enter' ? '出发，前往你的工位' : '已自愿切换到加班模式',
          )
        })
        .catch((e) => notify(e.message))
      return
    }
    if (shift === 'off') {
      notify('点击「重新进场」回到办公室')
      return
    }
    world.current.command(action, id)
  }
  async function useDesk(raw:string){
    const seat=Number(raw)
    if(!Number.isInteger(seat)||seat<0||seat>=CAPACITY || exiting.current || seatRequest.current)return
    if(shift==='off'){notify('点击「重新进场」后就能坐回工位');return}
    if(!world.current||(!preview&&o.link!=='实时已连接')){notify('办公室尚未连接');return}
    const occupant=play.allMembers.find(p=>p.seat===seat)
    if(occupant&&occupant.id!==play.id){
      notify('这是'+occupant.nickname+'的工位。点击自己的或空着的工位可以坐下码字。')
      if(occupant.online&&occupant.space==='office'&&occupant.shift!=='off')command('visit',occupant.id)
      return
    }
    if(occupant?.id===play.id){command('seat',raw);return}
    const userId=play.id,roomId=o.room?.id||'preview'
    play.manual()
    seatRequest.current=true
    try{
      if(preview){
        play.savePreviewProfile({seat})
      }else{
        const result=await req('/room/seat',{seat})
        if(latest.current.o.room?.id!==roomId||latest.current.self?.id!==userId)return
        o.setUser(result.user)
      }
      pendingSeat.current={user:userId,room:roomId,seat}
    }catch(error){notify((error as Error).message)}
    finally{seatRequest.current=false}
  }
  function select(hit: { kind: string; id: string }) {
    if(hit.kind==='mill'){showFacility('fitness',Number(hit.id)?'mill1':'mill0');return}
    if(hit.kind==='pool'){showFacility('pool','pool0');return}
    if(hit.kind==='boss'){showFacility('boss','boss');return}
    if(hit.kind==='reception'||hit.kind==='printer'){showFacility('hr',hit.kind);return}
    if(hit.kind==='floor'||hit.kind==='seat'||hit.kind==='portal')club.cancel()
    if(hit.kind==='ai'||hit.kind==='ai-seat'){
      const bot=bots.find(b=>hit.kind==='ai'?b.id===hit.id:b.seat===Number(hit.id))
      if(bot){
        if(bot.space===play.space)play.setTarget(bot.id)
        if(preview){world.current?.command('focusPerson',bot.id);notify(bot.nickname+' · AI 同事 · '+aiActivity(bot))}
        else openPanel('people',bot.id)
      }
      return
    }
    if (hit.kind === 'floor') play.manual()
    if (hit.kind === 'portal') {
      void play.go(hit.id as PlaySpace).catch((e) => notify(e.message))
      return
    }
    if (hit.kind === 'game') {
      void play.go('arcade', 'game', hit.id).catch((e) => notify(e.message))
      return
    }
    if (hit.kind === 'person') {
      if (hit.id !== play.id) play.setTarget(hit.id)
      if (preview) {
        const person = people.find((p) => p.id === hit.id)
        if (person && play.space === 'office')
          world.current?.command('focus', String(person.seat))
        notify((person?.nickname || '办公室') + ' · 演示角色')
      } else openPanel('people', hit.id)
    } else if (hit.kind === 'seat') {
      void useDesk(hit.id)
    } else if (hit.kind === 'lunch') {
      command('lunch', undefined, true)
      openPanel('lunch')
    } else if (hit.kind === 'board') openPanel('board')
    else if (hit.kind === 'exit') command('leave')
    else if (['coffee', 'lounge', 'meeting'].includes(hit.kind))
      command(hit.kind, undefined, true)
  }
  latest.current = {
    club,
    o,
    depart,
    select,
    command,
    self,
    preview,
    play,
    modal,
    panel,
    menu,
    stamp,
  }
  useEffect(() => {
    const id = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPanel(null)
        setMenu(false)
        setStamp(false)
        setFull(false)
      }
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])
  useEffect(() => {
    setStamp(false)
    pendingSeat.current=null
    exiting.current = false
    setLeaving(false)
    setPanel(null)
    setTarget('')
    setBubble({})
    setMenu(false)
  }, [o.room?.id])
  useEffect(() => {
    const t = o.room?.theme
    const hour = clock.getHours()
    setMode(
      t === 'auto'
        ? hour >= 19 || hour < 6
          ? 'night'
          : hour >= 16
            ? 'dusk'
            : 'day'
        : ['day', 'dusk', 'night'].includes(t)
          ? t
          : 'day',
    )
  }, [o.room?.id, o.room?.theme, clock.getHours()])
  useEffect(() => {
    let alive = true
    setWorldReady(false)
    setWorldError('')
    import('./world')
      .then(({ createOffice }) => {
        if (!alive || !view.current) return
        const boundSpace = play.space,
          boundVersion = play.spaceVersion
        worldSpace.current = boundSpace
        world.current = createOffice(
          view.current,
          {
            onPrank: (id) => {
              const ctx = latest.current
              if (ctx.modal || ctx.panel || ctx.menu || ctx.stamp) return
              void ctx.play
                .prank('tap', id)
                .catch((err: Error) => notify(err.message))
            },
            onSelect: (hit) => latest.current.select(hit),
            onMove: (x, z, action, angle?: number) => {
              const ctx = latest.current
              ctx.club.onPose(x,z)
              if (
                ctx.preview ||
                ctx.play.space !== boundSpace ||
                ctx.play.spaceVersion !== boundVersion
              )
                return
              const now = performance.now()
              if (
                now - lastPose.current.at < 105 &&
                lastPose.current.action === action
              )
                return
              lastPose.current = { at: now, action }
              ctx.o.pose(x, z, action, angle, boundSpace, boundVersion)
            },
            onDeparted: () => void latest.current.depart(),
            onFacilityReached: key=>latest.current.club.arrived(key),
          },
          boundSpace,
        )
        setWorldReady(true)
      })
      .catch((e) => {
        if (alive) setWorldError(e.message || 'WebGL 未能启动')
      })
    return () => {
      alive = false
      world.current?.dispose()
      world.current = null
      worldSpace.current = null
    }
  }, [worldKey, preview, o.room?.id, play.space, play.spaceVersion])
  useEffect(() => {
    world.current?.setTime(mode)
  }, [mode, worldReady])
  useEffect(()=>{world.current?.setAmenities(club.state,preview?0:o.serverNow()-Date.now(),hr)},[club.state,preview,hr?.door,hr?.hidden,worldReady,play.space])
  useEffect(() => {
    world.current?.setLabels(play.labels)
  }, [play.labels, worldReady])
  const minute = Math.floor(clock.getTime() / 1000)
  const validStatus = (p: any) =>
    p.status &&
    (!p.status.expiresAt ||
      p.status.expiresAt > (preview ? Date.now() : o.serverNow()))
      ? p.status
      : null
  useEffect(() => {
    if (!worldReady) return
    world.current?.setPeople(
      [...play.allMembers.map((p) => {
        const mood = validStatus(p)
        const unsyncedActivity = p.pose?.action==='treadmill'&&!club.state.mills.some(m=>m?.id===p.id) ||
          ['poolAim','cueStrike'].includes(p.pose?.action)&&!club.state.pool.players.includes(p.id)
        const savedAction = unsyncedActivity?'idle':
          p.id === self?.id &&
          ['walk', 'run', 'escape', 'off', 'pack', 'stand'].includes(
            p.pose?.action,
          )
            ? 'idle'
            : p.pose?.action
        return {
          id: p.id,
          kind:'human' as const,
          name: p.nickname,
          space: p.space || 'office',
          seat: p.seat,
          status: mood ? [mood.emoji, mood.name].filter(Boolean).join(' ') : '',
          action:
            p.shift === 'off'
              ? 'off'
              : savedAction ||
                mood?.action ||
                (p.shift === 'working' ? 'type' : 'idle'),
          x: p.pose?.x,
          z: p.pose?.z,
          angle: p.pose?.angle,
          online: p.id === self?.id || p.online,
          allowPlay: p.playPrefs?.allowPlay !== false,
          reactionLevel: p.reactionLevel,
          screenOff: p.screenOff,
          pace:club.state.mills.find(m=>m?.id===p.id)?.speed,
          documents:club.state.delivery.holder===p.id&&club.state.delivery.expires>timeNow?2:0,
          appearance: p.appearance,
          decor: p.decoration,
          job: p.job,
          bubble: bubble[p.id] || '',
          shift: p.shift,
        }
      }),...bots.map(b=>({
        id:b.id,kind:'ai' as const,name:b.nickname,seat:b.seat,space:b.space,
        status:aiActivity(b),action:b.pose.action,x:b.pose.x,z:b.pose.z,angle:b.pose.angle,
        online:true,allowPlay:b.playPrefs.allowPlay,reactionLevel:b.reactionLevel,screenOff:b.screenOff,
        insideBoss:b.hr?.hidden,documents:b.hr?.load,
        appearance:b.appearance,job:b.job,shift:'working',
      }))],
      play.id || null,
    )
    play.worldPopulated()
    const requested=pendingSeat.current
    if(requested&&requested.room===(o.room?.id||'preview')&&requested.user===play.id&&
      play.space==='office'&&play.allMembers.find(p=>p.id===play.id)?.seat===requested.seat&&!exiting.current){
      pendingSeat.current=null
      world.current?.command('seat',String(requested.seat))
    }
  }, [
    o.members,
    botSource,
    demoShift,
    play.demoUser.status,
    play.demoUser.appearance,
    play.demoUser.nickname,
    play.demoUser.seat,
    play.prefs,
    play.reactionKey,
    club.state,
    play.space,
    worldReady,
    preview,
    self?.id,
    bubble,
    Math.floor(minute / 5),
  ])
  // Recover an explicitly requested departure if a refresh interrupted its animation.
  useEffect(() => {
    if (
      !tripKey ||
      !hasSelf ||
      !worldReady ||
      !world.current ||
      exiting.current
    )
      return
    const json = localStorage.getItem(tripKey)
    if (!json) return
    let pending
    try {
      pending = JSON.parse(json)
    } catch {
      localStorage.removeItem(tripKey)
      return
    }
    if (
      shift === 'off' ||
      !pending?.desk ||
      !(Date.now() - pending.at < 600000)
    ) {
      localStorage.removeItem(tripKey)
      return
    }
    tripDesk.current = pending.desk
    exiting.current = true
    setLeaving(true)
    world.current.command('leave')
  }, [tripKey, hasSelf, worldReady, shift])
  useEffect(() => {
    if (modal === 'minigame' && play.space !== 'arcade') setModal('')
  }, [modal, play.space])
  const lastEvent = o.events.at(-1)
  useEffect(() => {
    if (!lastEvent) return
    const i = lastEvent.item
    if (lastEvent.type === 'message') {
      clearTimeout(timers.current.get(i.from))
      setBubble((v) => ({ ...v, [i.from]: i.text }))
      timers.current.set(
        i.from,
        setTimeout(() => {
          setBubble((v) => ({ ...v, [i.from]: '' }))
          timers.current.delete(i.from)
        }, 4500),
      )
    }
    if (
      lastEvent.type === 'invite' &&
      i.state === 'accepted' &&
      i.from === self?.id
    ) {
      if (i.kind === 'leave')
        setPanel((p) => (p === 'people' || p === 'notifications' ? null : p))
      latest.current.command(i.kind)
    }
  }, [lastEvent, self?.id])
  async function quick(name: string, emoji: string, action: string) {
    if (leaving) return
    const next = {
      name,
      emoji,
      action,
      text: '',
      duration: 60,
      visibility: 'room',
    }
    try {
      if (preview)
        play.savePreviewProfile({
          status: { ...next, expiresAt: Date.now() + 3600000 },
        })
      else o.setUser((await req('/status', next, 'PATCH')).user)
      command('state', action)
      notify(preview ? '已预览「' + name + '」' : '已切换为「' + name + '」')
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const main = () => {
    setPanel(null)
    setModal('')
    setMenu(false)
  }
  const openChat = (id: string) => openPanel('chat', id)
  const drawerRef = useRef<HTMLElement | null>(null)
  useDialogFocus(drawerRef, Boolean(panel) && !stamp)
  const count =
    o.unread +
    o.invites.filter((i) => i.state === 'pending' && i.to === self?.id).length
  const counter = countdown(clock, end, start)
  const online = rosterPeople.filter((p) => p.online).length
  const present=people.filter(p=>p.online&&p.shift!=='off').length
  return (
    <div className="app" data-light={mode}>
      <header className="topbar">
        <button className="brandbtn" onClick={main} aria-label="摸鱼万岁首页">
          <Brand />
        </button>
        <nav className="topnav" aria-label="主导航">
          {[
            [House, '办公室', 'home'],
            [Coffee, play.l('boardNav'), 'board'],
            [Utensils, play.l('lunchBoard'), 'lunch'],
          ].map(([I, t, k]: any) => (
            <button
              key={k}
              className={
                (k === 'home' && !panel) || panel === k ? 'active' : ''
              }
              onClick={() => (k === 'home' ? main() : openPanel(k))}
            >
              <I size={17} />
              {t}
            </button>
          ))}
        </nav>
        <div className="rightnav">
          <button
            className="download-entry"
            title="下载与安装"
            onClick={() => show('download')}
          >
            <Download size={16} />
            <span>下载游戏</span>
          </button>
          <button
            className="iconbtn helpbtn"
            title="办公室指南"
            onClick={() => show('help')}
          >
            <HelpCircle />
          </button>
          <button
            className="iconbtn notif"
            title="消息通知"
            onClick={() => openPanel('notifications')}
          >
            <Bell />
            {count > 0 && <b>{count}</b>}
          </button>
          <i />
          <button
            className="account"
            onClick={() => (self ? setMenu(!menu) : show('auth'))}
          >
            <span
              className="avatar tiny"
              style={{ background: avatarColor(self?.id || 'preview') }}
            >
              {self?.avatar || <AvatarMark />}
            </span>
            <b>{self?.nickname || '游客'}</b>
            <ChevronDown size={13} />
          </button>
        </div>
      </header>
      {menu && (
        <>
          <div className="popback" onClick={() => setMenu(false)} />
          <div className="accountmenu">
            {[
              [Palette, '角色与资料', 'profile'],
              [Building2, '我的办公室', 'room'],
              [Monitor, '装扮工位', 'desk'],
              [Settings2, '个人时间', 'schedule'],
              [BookOpen, '下班手账', 'history'],
              [Sun, '办公室主题', 'light'],
              [MessageCircle, '反馈', 'feedback'],
            ].map(([I, t, k]: any) => (
              <button key={k} onClick={() => show(k)}>
                <I size={16} />
                {t}
              </button>
            ))}
            <button
              onClick={async () => {
                try {
                  await o.api('/logout', { method: 'POST' })
                  o.forget()
                  setMenu(false)
                  notify('已退出账号')
                } catch (e) {
                  notify((e as Error).message)
                }
              }}
            >
              <LogOut size={16} />
              退出登录
            </button>
          </div>
        </>
      )}
      <main>
        <div className="mast">
          <div>
            <div className="overline">
              <span className="shortline" /> SLACK BREAK CLUB
            </div>
            <h1>
              <span className="roomname" title={roomName}>
                {roomName}
              </span>
              <span className="roomtag">
                {preview ? '预览空间' : '共享办公室'}
              </span>
            </h1>
          </div>
          <div className="masttools">
            <span className="date">
              <CalendarDays size={15} />
              {clock.toLocaleDateString('zh-CN', {
                month: 'long',
                day: 'numeric',
                weekday: 'short',
              })}
            </span>
            <button
              className="outline join"
              onClick={() => show(self ? 'room' : 'auth')}
            >
              {preview ? <DoorOpen size={16} /> : <Users size={16} />}{' '}
              {preview ? '加入办公室' : '邀请同事'}
            </button>
          </div>
        </div>
        <div className="layout">
          <div className="leftcol">
            <div ref={setSpaceTabsHost} className="spaceTabsHost" />
            <section
              className={'scene ' + (full ? 'expanded' : '')}
              ref={frame}
              aria-label="三维办公室"
            >
              <div className="world" ref={view} />
              {!worldReady && (
                <div className="worldload">
                  <span>
                    {worldError ? '三维场景启动失败' : '正在打开三维办公室…'}
                  </span>
                  {worldError && (
                    <button
                      className="outline"
                      onClick={() => setWorldKey((v) => v + 1)}
                    >
                      重新加载
                    </button>
                  )}
                </div>
              )}
              <div className="scenetop">
                <div className="livepill">
                  <span className="greenled" />
                  {play.l(play.space)}
                  {preview ? ' · 预览' : ' · 现场'}
                </div>
                <div className="daymodes">
                  {[
                    [Sun, 'day', '日间'],
                    [Sunset, 'dusk', '黄昏'],
                    [Moon, 'night', '夜晚'],
                  ].map(([I, k, t]: any) => (
                    <button
                      key={k}
                      title={t}
                      aria-label={t}
                      className={mode === k ? 'on' : ''}
                      onClick={() => setMode(k)}
                    >
                      <I size={17} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="scenebottom">
                <span className="scenelegend">
                  <MousePointer2 size={13} /> {play.space==='office'?'点地面移动 · 点工位坐下码字':'点地面移动 · 拖动旋转'}
                </span>
                <div className="viewcmd">
                  {[
                    [Minus, '缩小', () => world.current?.zoom(-1)],
                    [Plus, '放大', () => world.current?.zoom(1)],
                    [
                      Monitor,
                      play.space === 'office' ? '近看我的工位' : '近看我的角色',
                      () =>
                        world.current?.command(
                          play.space === 'office' ? 'focus' : 'focusPerson',
                          play.space === 'office'
                            ? String(self?.seat ?? 0)
                            : play.id,
                        ),
                    ],
                    [Focus, '复位视角', () => world.current?.resetView()],
                    [
                      Maximize,
                      full ? '退出大视图' : '展开场景',
                      () => setFull(!full),
                    ],
                  ].map(([I, t, f]: any) => (
                    <button key={t} title={t} aria-label={t} onClick={f}>
                      <I size={16} />
                    </button>
                  ))}
                </div>
              </div>
            </section>
            {play.space==='office'&&<FacilityLinks open={showFacility}/>}
            <PlayDock
              onApproach={(id) => play.go(play.space, 'visit', id)}
              onMiniGame={async () => {
                await play.go('arcade', 'game')
                show('minigame')
              }}
              spaceTabsHost={spaceTabsHost}
              space={play.space}
              selfId={play.id}
              members={play.targets}
              prefs={play.prefs}
              labels={play.labels}
              canEditLabels={preview || o.room?.owner === self?.id}
              preview={preview}
              targetId={play.target}
              onTarget={play.setTarget}
              combo={play.combo}
              pilotStatus={play.pilotStatus}
              locked={leaving || (!preview && o.link !== '实时已连接')}
              onSpace={(space) => play.go(space)}
              onPlay={play.prank}
              onPrefs={play.changePrefs}
              onLabels={play.changeLabels}
              onStatus={() => show('status')}
              onTakeover={() => play.changePrefs({ autopilot: false })}
              onActivity={(action) =>
                play.go(action === 'game' ? 'arcade' : play.space, action)
              }
            />
            <section className="dest">
              <header>
                <h2>
                  <Compass size={19} /> {play.l('travel')}
                </h2>
                <span>办公室导览</span>
              </header>
              <div className="destgrid">
                {[
                  [Monitor, play.l('desk'), 'work', 'mint'],
                  [Coffee, play.labels.coffee || '咖啡角', 'coffee', 'sand'],
                  [Utensils, play.l('lunch'), 'lunch', 'peach'],
                  [
                    MessageCircle,
                    play.labels.lounge || '休息区',
                    'lounge',
                    'lilac',
                  ],
                ].map(([I, label, action, color]: any) => (
                  <button
                    key={label}
                    className={'place ' + color}
                    onClick={() => {
                      const dest = (
                        {
                          work: 'office',
                          coffee: 'pantry',
                          lounge: 'arcade',
                          lunch: 'pantry',
                        } as Record<string, PlaySpace>
                      )[action]
                      void play.go(dest, action).catch((e) => notify(e.message))
                      if (action === 'lunch') openPanel('lunch')
                    }}
                  >
                    <span className="placeicon">
                      <I />
                    </span>
                    <b>{label}</b>
                    <ArrowUpRight className="jumparrow" size={13} />
                  </button>
                ))}
              </div>
            </section>
            <div className="scenefooter">
              <span>
                <i
                  className={
                    'dot ' +
                    (!preview && o.link !== '实时已连接' ? 'amber' : '')
                  }
                />
                {preview
                  ? '演示空间 · ' + people.length + ' 位演示角色'
                  : o.link + ' · ' + online + ' 位真人在线'}
                {bots.length>0 && <span className="crew-count"> · {bots.length} 位 AI 同事</span>}
                {!preview && o.link !== '实时已连接' && (
                  <button onClick={o.reconnect}>重新连接</button>
                )}
              </span>
              <span>
                <MapPin size={12} /> {play.l(play.space)} ·{' '}
                {play.space === 'office' ? '4 组 · 24 个真人工位' : present + ' 人在场'}
              </span>
            </div>
          </div>
          <aside>
            {club.panel&&play.space==='office'&&<ClubControls key={o.room?.id||'preview'} panel={club.panel} s={club.state} id={play.id} now={timeNow} hr={hr} names={Object.fromEntries(play.allMembers.map(m=>[m.id,m.nickname]))} messages={preview?undefined:o.events.filter(e=>e.type==='message'&&e.item&&!e.item.to).slice(-3).map(e=>e.item)} busy={club.busy} travelling={club.travelling} close={club.close} doAction={club.perform} chat={async text=>{
              if(!preview){await req('/messages',{text});return}
              clearTimeout(timers.current.get(play.id));setBubble(v=>({...v,[play.id]:text}))
              timers.current.set(play.id,setTimeout(()=>setBubble(v=>({...v,[play.id]:''})),4500))
            }}/>}
            <section className="pass">
              <div className="passhead">
                <span>
                  <Ticket size={17} /> {play.l('pass')}
                </span>
                <button title="设置上下班时间" onClick={() => show('schedule')}>
                  <Settings2 size={16} />
                </button>
              </div>
              <div className="passbody">
                <div className="passcopy">
                  <div className="passcaption">
                    {shift === 'off' ? '车票已盖章' : '距离下班还有'}
                  </div>
                  {shift === 'off' ? (
                    <div className="offtitle">已下班</div>
                  ) : (
                    <div
                      className="digits"
                      aria-label={'倒计时 ' + counter.join(':')}
                    >
                      {counter[0]}
                      <i>:</i>
                      {counter[1]}
                      <small>:{counter[2]}</small>
                    </div>
                  )}
                  <span className="passtime">
                    <Flag size={12} />{' '}
                    {shift === 'off'
                      ? '目的地 · 自由时间'
                      : '目的地 · ' + end + ' 下班'}
                  </span>
                </div>
                <img
                  className="runner"
                  src={appPath('runner.webp')}
                  alt="拎着公文包飞奔的兔子"
                />
              </div>
              <div className="ticketfold" />
              <div className="passfoot">
                <button
                  disabled={
                    leaving ||
                    !worldReady ||
                    (!preview && !o.members.some((p) => p.id === self?.id))
                  }
                  onClick={() =>
                    command(
                      shift === 'idle' || shift === 'off' ? 'enter' : 'leave',
                    )
                  }
                >
                  <span>
                    {leaving
                      ? '正在奔向出口…'
                      : shift === 'idle'
                        ? '开始上班'
                        : shift === 'off'
                          ? '重新进场'
                          : '立刻下班'}
                  </span>
                  <ArrowRight size={18} />
                </button>
                {!preview && shift === 'working' && (
                  <button
                    className="overtime"
                    onClick={() => command('overtime')}
                  >
                    自愿加班
                  </button>
                )}
              </div>
            </section>
            <section
              className="sidecard mood"
              data-reaction-level={selfReaction}
            >
              <header>
                <h2>
                  <Smile size={18} /> {play.l('status')}
                </h2>
                <div className="mood-tools">
                  <button title="换装" onClick={() => show('profile')}>
                    <Palette size={15} />
                  </button>
                  <button title="自定义状态" onClick={() => show('status')}>
                    <Settings2 size={15} />
                  </button>
                </div>
              </header>
              {selfReaction !== 'calm' && (
                <div
                  className={'mood-reaction mood-' + selfReaction}
                  role="status"
                >
                  <span aria-hidden="true">{reactionFaces[selfReaction]}</span>
                  <div>
                    <strong>{reactionLabels[selfReaction]}</strong>
                    <small>
                      {ownAvatar?.screenOff
                        ? '咔哒！我的屏幕怎么黑了？'
                        : reactionLines[selfReaction]}
                    </small>
                  </div>
                  {selfReaction === 'angry' && (
                    <button
                      type="button"
                      title="关闭允许被逗"
                      onClick={() =>
                        void play
                          .changePrefs({ allowPlay: false })
                          .then(() =>
                            notify('已关闭「允许被逗」，想玩时可以再开启。'),
                          )
                          .catch((e) => notify(e.message))
                      }
                    >
                      我想静静
                    </button>
                  )}
                </div>
              )}
              {selfReaction === 'calm' &&
                status?.name &&
                ![0, 5, 8, 10].some((i) => PRESETS[i][0] === status.name) && (
                  <p className="personal-mood">
                    {status.emoji} {status.name}
                  </p>
                )}
              <div className="moodgrid">
                {[0, 5, 8, 10].map((i) => {
                  const [name, em, a] = PRESETS[i]
                  return (
                    <button
                      key={name}
                      className={
                        selfReaction === 'calm' && status?.name === name
                          ? 'chosen'
                          : ''
                      }
                      onClick={() => void quick(name, em, a)}
                    >
                      <span>{em}</span>
                      {name}
                    </button>
                  )
                })}
              </div>
            </section>
            <section className="sidecard company">
              <header>
                <h2>
                  <Users size={18} /> {play.l('people')}
                </h2>
                <button title="成员列表" onClick={() => openPanel('people')}>
                  <ArrowUpRight size={16} />
                </button>
              </header>
              <div className="room-presence-list">{rosterPeople.map((p) => (
                <button
                  className="memberrow"
                  key={p.id}
                  onClick={() => select({ kind: 'person', id: p.id })}
                >
                  <span
                    className="avatar"
                    style={{ background: avatarColor(p.id) }}
                  >
                    {p.avatar || p.nickname.slice(0, 1)}
                  </span>
                  <span>
                    <b>{p.nickname}</b>
                    <small>
                      {p.reactionLevel && p.reactionLevel !== 'calm'
                        ? reactionFaces[p.reactionLevel] +
                          ' ' +
                          reactionLabels[p.reactionLevel]
                        : [p.job, p.appearance?.title]
                            .filter(Boolean)
                            .join(' · ')}
                    </small>
                  </span>
                  <span className="memberstate">
                    <i className={'dot ' + (p.online ? '' : 'gray')} />
                    {p.online
                      ? preview
                        ? '演示'
                        : p.shift === 'off'
                          ? '已下班'
                          : play.l(p.space||'office')+' · 在线'
                      : '离线'}
                  </span>
                </button>
              ))}</div>
              {bots.length>0&&<div className="room-crew"><div className="crew-heading"><span>AI 同事</span><small>自主活动</small></div>{bots.map(b=>(
                <button type="button" key={b.id} className="crew-row" onClick={()=>select({kind:'ai',id:b.id})}>
                  <span className="crew-badge">AI</span><b>{b.nickname}</b><small>{play.l(b.space)} · {aiActivity(b)}</small>
                </button>
              ))}</div>}
              <button className="chatopen" onClick={() => openPanel('chat')}>
                <MessageCircle size={15} /> {play.l('chatOpen')}{' '}
                <ChevronRight size={14} />
              </button>
            </section>
          </aside>
        </div>
        <footer className="bottomline">
          <span>
            <span className="branddot" /> SLACK BREAK CLUB
          </span>
          <button onClick={() => show('help')}>
            办公室指南 <ArrowUpRight size={12} />
          </button>
          <button
            className="daily"
            title="参与今日小事"
            onClick={() => {
              const day = clock.getDay()
              if (day === 1 || day === 2 || day === 5)
                openPanel(day === 1 ? 'board' : day === 2 ? 'lunch' : 'people')
              else if (day === 3) show('desk')
              else
                command(day === 0 ? 'wave' : day === 4 ? 'stretch' : 'lounge')
            }}
          >
            <Sun size={13} /> 今日小事 · {daily[clock.getDay()]}{' '}
            <ArrowUpRight size={12} />
          </button>
        </footer>
      </main>
      {panel && (
        <div
          className="panelveil"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setPanel(null)
          }}
        >
          <section
            ref={drawerRef}
            className="drawer"
            role="dialog"
            aria-modal="true"
            aria-label={sectionNames[panel]}
          >
            <header>
              <div className="overline">OFFICE SOCIAL</div>
              <div>
                <h2>{sectionNames[panel]}</h2>
                <button
                  className="iconbtn"
                  title="关闭面板"
                  onClick={() => setPanel(null)}
                >
                  <X />
                </button>
              </div>
            </header>
            <nav className="drawerTabs">
              {(
                [
                  [Users, 'people'],
                  [MessageCircle, 'chat'],
                  [Utensils, 'lunch'],
                  [Coffee, 'board'],
                  [Bell, 'notifications'],
                ] as const
              ).map(([I, k]) => (
                <button
                  title={sectionNames[k]}
                  className={panel === k ? 'chosen' : ''}
                  key={k}
                  onClick={() => openPanel(k)}
                >
                  <I size={17} />
                </button>
              ))}
            </nav>
            <SocialPanel
              tab={panel}
              session={o.token}
              room={o.room}
              self={self as any}
              members={preview ? [] : play.allMembers}
              bots={preview?[]:bots.map(b=>({...b,activityLabel:aiActivity(b)}))}
              events={o.events}
              targetId={target}
              api={o.api}
              onCommand={command}
              onClose={() => setPanel(null)}
              onTarget={openChat}
              onRefresh={() => void o.refresh().catch((e) => notify(e.message))}
            />
          </section>
        </div>
      )}
      {modal === 'minigame' && play.space === 'arcade' && (
        <MiniArcade
          playerKey={o.room?.id ? o.room.id + ':' + play.id : 'preview'}
          onClose={() => setModal('')}
        />
      )}
      {modal === 'download' && (
        <Downloads install={install} close={() => setModal('')} />
      )}
      {modal && !['download', 'minigame'].includes(modal) && (
        <Dialogs
          key={modal}
          mode={modal}
          office={o}
          inviteCode={inviteCode}
          demo={
            preview && (!self || modal === 'status')
              ? { user: play.demoUser, save: play.savePreviewProfile }
              : undefined
          }
          close={() => setModal('')}
          onMode={setModal}
          notify={notify}
          command={command}
        />
      )}
      {stamp && (
        <Modal
          title={clock.getDay() === 5 ? '周五下班快乐！' : '下班车票已盖章'}
          close={() => setStamp(false)}
        >
          <div className="stamp">
            <img src={appPath('runner.webp')} alt="下班兔" />
            <div>
              <span>SLACK BREAK CLUB</span>
              <h3>{stampAt.getDay() === 5 ? '周末快乐！' : '明天见！'}</h3>
              <p>{roomName} → 自由时间</p>
              <b>
                {clockText(stampAt)} ·{' '}
                {preview
                  ? '演示车票'
                  : self?.schedule?.journal === false
                    ? '已离场'
                    : '已记录本次下班'}
              </b>
            </div>
          </div>
          <button className="primary" onClick={() => setStamp(false)}>
            收好车票 <Check size={16} />
          </button>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={15} />
          {toast}
        </div>
      )}
    </div>
  )
}
