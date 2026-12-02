import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactionState } from '../shared/prank-rules.mjs'
import type {OfficeBot} from '../shared/ai-office.mjs'
import {newAmenities,type Amenities} from '../shared/amenities.mjs'
import { appPath, appStorageKey, socketAddress } from './data'

const KEY = appStorageKey('offwork.session.v1')
export type Member = { id: string; nickname: string; [key: string]: any }
export type AiColleague=OfficeBot
// An HTTP profile/room read can arrive after a more recent hit was pushed on the socket.
// Keep its newer reaction only when the player is still in the same consenting session.
function mergeHttpMember(previous: Member | null | undefined, fresh: Member) {
  if (
    previous?.id === fresh.id &&
    previous.space === fresh.space &&
    previous.spaceVersion === fresh.spaceVersion &&
    previous.playPrefs?.allowPlay &&
    fresh.playPrefs?.allowPlay &&
    previous.shift !== 'off' &&
    fresh.shift !== 'off' &&
    previous.reaction?.at > (fresh.reaction?.at ?? 0)
  ) {
    return { ...fresh, reaction: previous.reaction }
  }
  return fresh
}
export function useOffice(notify: (text: string) => void) {
  const [token, setToken] = useState(() => localStorage.getItem(KEY) || '')
  const [me, setMe] = useState<Member | null>(null),
    [room, setRoom] = useState<any>(null)
  const [members, setMembers] = useState<Member[]>([]),
    [events, setEvents] = useState<any[]>([])
  const [bots,setBots]=useState<AiColleague[]>([])
  const [amenities,setAmenities]=useState<Amenities>(()=>newAmenities())
  const applyAmenities=useCallback((next:Amenities)=>setAmenities(prev=>next.revision>=prev.revision?next:prev),[])
  const rosterRevision=useRef(0), botRevision=useRef(0)
  const [unread, setUnread] = useState(0),
    [invites, setInvites] = useState<any[]>([])
  const [link, setLink] = useState('预览中'),
    [retry, setRetry] = useState(0)
  const ws = useRef<WebSocket | null>(null),
    tokenRef = useRef(token)
  const roomRef = useRef(room?.id)
  roomRef.current = room?.id
  const authenticated = useRef(false)
  const membershipChange=useRef(0)
  const serverClock = useRef<{ epoch: number; received: number } | null>(null)
  const syncClock = useCallback((epoch?: number) => {
    if (
      typeof epoch === 'number' &&
      Number.isFinite(epoch) &&
      epoch >= (serverClock.current?.epoch ?? 0)
    ) {
      serverClock.current = { epoch, received: performance.now() }
    }
  }, [])
  const serverNow = useCallback(() => {
    const sample = serverClock.current
    return sample
      ? sample.epoch + performance.now() - sample.received
      : Date.now()
  }, [])
  const applyReaction = useCallback(
    (target: string, reaction: ReactionState, space: string) => {
      if(target.startsWith('ai:')){
        setBots(old=>old.map(bot=>bot.id===target&&bot.space===space&&(!bot.reaction||reaction.at>=bot.reaction.at)
          ? {...bot,reaction} : bot))
        return
      }
      const update = (m: Member) =>
        m.id === target &&
        (m.space || 'office') === space &&
        m.playPrefs?.allowPlay !== false &&
        m.shift !== 'off' &&
        (!m.reaction || reaction.at >= m.reaction.at)
          ? { ...m, reaction }
          : m
      setMembers((old) => old.map(update))
      setMe((old) => (old ? update(old) : old))
    },
    [],
  )
  const pendingPose = useRef<{
    room: string
    space: string
    version: number
    value: string
  } | null>(null)
  tokenRef.current = token
  const forget = useCallback(() => {
    membershipChange.current++
    roomRef.current=undefined
    localStorage.removeItem(KEY)
    tokenRef.current = ''
    pendingPose.current = null
    authenticated.current = false
    serverClock.current = null
    setToken('')
    setMe(null)
    setRoom(null)
    setMembers([])
    setBots([])
    setAmenities(newAmenities())
    rosterRevision.current=0
    botRevision.current=0
    setEvents([])
    setUnread(0)
    setInvites([])
    setLink('预览中')
  }, [])
  const api = useCallback(
    async (path: string, options: RequestInit = {}) => {
      const auth = tokenRef.current
      const headers = new Headers(options.headers)
      if (auth) headers.set('Authorization', 'Bearer ' + auth)
      if (options.body) headers.set('Content-Type', 'application/json')
      const res = await fetch(appPath('api' + path), { ...options, headers })
      const data = await res
        .json()
        .catch(() => ({ error: '服务没有返回有效数据' }))
      if (auth === tokenRef.current) syncClock(data.serverNow)
      if (!res.ok) {
        if (
          res.status === 401 &&
          auth &&
          auth === tokenRef.current &&
          !['/login', '/register'].includes(path)
        ) {
          forget()
          notify('登录已失效，请重新登录。')
        }
        throw Error(data.error || '连接失败，请重试')
      }
      return data
    },
    [forget, notify, syncClock],
  )
  const accept = useCallback((data: any) => {
    membershipChange.current++
    if(!data.token && data.room?.id && data.room.id===roomRef.current) {
      setMe(old=>mergeHttpMember(old,data.user))
      setRoom(data.room)
      return
    }
    pendingPose.current = null
    roomRef.current=data.room?.id
    rosterRevision.current=0
    botRevision.current=0
    if (data.token) {
      localStorage.setItem(KEY, data.token)
      tokenRef.current = data.token
      setToken(data.token)
    }
    setMe(data.user)
    setRoom(data.room)
    setMembers([])
    setBots([])
    setAmenities(newAmenities())
    setEvents([])
    setInvites([])
    setUnread(0)
  }, [])
  const setUser = useCallback((user: Member) => {
    setMe((old) => mergeHttpMember(old, user))
    setMembers((old) =>
      old.map((m) => (m.id === user.id ? mergeHttpMember(m, user) : m)),
    )
  }, [])
  const refresh = useCallback(async () => {
    if (!tokenRef.current || !room) return
    const auth = tokenRef.current,
      id = room.id
    const data = await api('/room')
    if (
      tokenRef.current !== auth ||
      data.room?.id !== id ||
      roomRef.current !== id
    )
      return
    const version=Number(data.roomRevision)||0
    if(version>=rosterRevision.current){
    rosterRevision.current=version
    setMembers((old) =>
      data.members.map((m: Member) =>
        mergeHttpMember(
          old.find((prior) => prior.id === m.id),
          m,
        ),
      ),
    )
    const current = data.members?.find((m: Member) => m.id === me?.id)
    if (current)
      setMe((old) => mergeHttpMember(old, { ...old, ...current } as Member))
    }
    if(Array.isArray(data.bots)&&version>=botRevision.current){
      botRevision.current=version
      setBots(data.bots)
    }
    if(data.amenities)applyAmenities(data.amenities)
    setUnread(data.unread || 0)
    setInvites(data.invites || [])
    setRoom(data.room)
  }, [api, room?.id, me?.id])
  useEffect(() => {
    if (!token) return
    let alive = true
    const requestAt=membershipChange.current
    setLink('正在连接')
    api('/me')
      .then((data) => {
        if (alive && requestAt===membershipChange.current) {
          setMe((old) => mergeHttpMember(old, data.user))
          setRoom(data.room)
        }
      })
      .catch((e) => {
        if (alive) {
          setLink('连接失败')
          notify(e.message)
        }
      })
    return () => {
      alive = false
    }
  }, [token, api, retry, notify])
  useEffect(() => {
    if (!token || !room?.id || !me?.id) return
    let active = true,
      handle: ReturnType<typeof setTimeout>,
      attempt = 0,
      socket: WebSocket
    function open() {
      if (!active) return
      authenticated.current = false
      setLink(attempt ? '正在重连' : '正在连接')
      socket = new WebSocket(socketAddress())
      const onlinePeople=new Set<string>()
      ws.current = socket
      socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', token }))
      socket.onmessage = (event) => {
        if (!active || tokenRef.current!==token || roomRef.current!==room.id) return
        let data
        try {
          data = JSON.parse(event.data)
        } catch {
          return
        }
        if(data.roomId && data.roomId!==room.id)return
        syncClock(data.serverNow)
        if (data.type === 'play' && data.item) {
          data.item.receivedAt = performance.now()
          if (data.item.reaction) {
            const watermark=data.item.to.startsWith('ai:')?botRevision:rosterRevision
            watermark.current=Math.max(watermark.current,Number(data.roomRevision)||0)
            applyReaction(data.item.to, data.item.reaction, data.item.space)
          }
        }
        const item = data.item
        const version=Number(data.roomRevision)||0
        if (data.type === 'snapshot') {
          authenticated.current = true
          attempt = 0
          setLink('实时已连接')
          setRoom(data.room)
          setMembers(data.members)
          setAmenities(data.amenities||newAmenities())
          setBots(data.bots||[])
          rosterRevision.current=version
          botRevision.current=version
          onlinePeople.clear()
          for(const person of data.members)if(person.online)onlinePeople.add(person.id)
          setUnread(data.unread || 0)
          setInvites(data.invites || [])
          setEvents((old) => [...old.slice(-79), data])
          const own = data.members.find((m: Member) => m.id === me?.id)
          if (own) setMe((old) => ({ ...old, ...own }) as Member)
          const pending = pendingPose.current
          if (
            pending &&
            pending.room === data.room.id &&
            pending.space === (own?.space || 'office') &&
            pending.version === (own?.spaceVersion ?? 0)
          )
            socket.send(pending.value)
          pendingPose.current = null
          return
        }
        if(data.type==='amenities'){applyAmenities(data.amenities);return}
        if(data.type==='bots'){
          if(!Array.isArray(data.bots)||version<botRevision.current)return
          botRevision.current=version
          const updates=new Map<string,Partial<AiColleague>>(data.bots.map((patch:Partial<AiColleague>)=>[patch.id,patch]))
          setBots(old=>old.map(bot=>updates.has(bot.id)?{...bot,...updates.get(bot.id)}:bot))
          return
        }
        if(['member','pose','left'].includes(data.type)){
          if(version<rosterRevision.current)return
          rosterRevision.current=version
        }
        if (data.type === 'pose') {
          if (data.id !== me?.id)
            setMembers((old) =>
              old.map((m) =>
                m.id === data.id &&
                (data.space || 'office') === (m.space || 'office') &&
                (data.spaceVersion ?? 0) === (m.spaceVersion ?? 0)
                  ? { ...m, pose: data }
                  : m,
              ),
            )
          return
        }
        if (data.type === 'member') {
          if(data.user.online) {
            if(data.user.id!==me?.id&&!onlinePeople.has(data.user.id)){
              notify(data.user.nickname+' 已上线')
            }
            onlinePeople.add(data.user.id)
          }else onlinePeople.delete(data.user.id)
          setMembers((old) =>
            old.some((m) => m.id === data.user.id)
              ? old.map((m) => (m.id === data.user.id ? data.user : m))
              : [...old, data.user],
          )
          if (data.user.id === me?.id)
            setMe((old) => ({ ...old, ...data.user }) as Member)
          return
        }
        if (data.type === 'left') {
          onlinePeople.delete(data.id)
          setMembers((old) => old.filter((m) => m.id !== data.id))
          return
        }
        if (data.type === 'message' && item.from !== me?.id)
          setUnread((old) => old + 1)
        if (data.type === 'invite') {
          setInvites((old) => [item, ...old.filter((i) => i.id !== item.id)])
          if (item.to === me?.id && item.state === 'pending')
            notify('收到同事的互动邀请')
        }
        if (data.type === 'refresh' && ['room', 'blocks'].includes(data.scope))
          void refresh().catch(() => {})
        setEvents((old) => [...old.slice(-79), data])
      }
      socket.onclose = (event) => {
        if (!active||tokenRef.current!==token||roomRef.current!==room.id) return
        authenticated.current = false
        ws.current = null
        if (event.code === 4001) {
          forget()
          notify('账号会话已更新，请重新登录。')
          return
        }
        if (event.code === 4002) {
          setLink('此窗口已断开')
          return
        }
        if (event.code === 4003) {
          setLink('等待加入房间')
          return
        }
        setLink('连接中断')
        handle = setTimeout(open, Math.min(1000 * 2 ** attempt++, 12000))
      }
      socket.onerror = () => socket.close()
    }
    open()
    return () => {
      active = false
      clearTimeout(handle)
      if (socket) {
        socket.onclose = null
        socket.close()
      }
      ws.current = null
    }
  }, [
    token,
    room?.id,
    me?.id,
    refresh,
    notify,
    forget,
    retry,
    syncClock,
    applyReaction,
  ])
  const pose = useCallback(
    (
      x: number,
      z: number,
      action: string,
      angle = 0,
      space = 'office',
      spaceVersion = 0,
    ) => {
      const value = JSON.stringify({
        type: 'pose',
        x,
        z,
        action,
        angle,
        space,
        spaceVersion,
      })
      if (authenticated.current && ws.current?.readyState === WebSocket.OPEN)
        ws.current.send(value)
      else if (roomRef.current)
        pendingPose.current = {
          room: roomRef.current,
          space,
          version: spaceVersion,
          value,
        }
    },
    [],
  )
  return {
    token,
    me,
    room,
    members,
    amenities,applyAmenities,
    bots,
    events,
    link,
    unread,
    invites,
    api,
    serverNow,
    accept,
    setUser,
    refresh,
    pose,
    forget,
    reconnect: () => setRetry((v) => v + 1),
  }
}
