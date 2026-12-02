import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Studio } from './model'
import {BOSS,POINTS,MILLS,POOL} from '../../shared/office-layout.mjs'
import type {Amenities} from '../../shared/amenities.mjs'
import { cacheOffice } from './cache'
import { buildRoom, type Hit } from './office'
import { makeAvatar, seated, statusAction,reactionNames,type ReactionLevel, type WorldPerson } from './avatar'
import {
  exitPoint,
  facilities as officeFacilities,
  route as officeRoute,
  openPoint as officeOpen,
  seats,
  worldSeats,
  type Point,
} from './navigation'
import {
  buildBreakRoom,
  breakFacilities,
  breakNavigation,
  spawnPoint,
  type SpaceId,
} from './breakrooms'
import { makePlayEffects, type PrankEvent } from './play'
export type { WorldPerson, Hit,ReactionLevel }
export type { PrankEvent, SpaceId }
type Callbacks = {
  onSelect(hit: Hit): void
  onMove(x: number, z: number, action: string, angle?: number): void
  onDeparted(): void
  onFacilityReached?(key:string):void
  onPrank?(targetId: string): void
}
type Stop =
  | { kind: 'go'; points: Point[]; action: string; yaw?:number }
  | {
      kind: 'act'
      action: string
      seconds: number
      seat?: boolean
      yaw?: number
    }
  | { kind: 'finish' }
  | { kind: 'arrive'; key:string }
type Actor = {
  data: WorldPerson
  figure: ReturnType<typeof makeAvatar>
  appearance: string
  label: HTMLButtonElement
  hit: T.Mesh
  name: HTMLSpanElement
  line: HTMLSpanElement
  kindBadge:HTMLSpanElement
  behavior: string
  atSeat: boolean
  queue: Stop[]
  heading: number
  target: Point
  off: boolean
  leaving: boolean
  seatGoal:number|null
  remotePath:Point[]
}
const px = (n: number) => Math.round(n) + 'px'
const validPoint = (p: WorldPerson) =>
  Number.isFinite(p.x) && Number.isFinite(p.z)
const at = (a: Point, b: Point, dist: number) =>
  Math.hypot(a.x - b.x, a.z - b.z) < dist
const chairAt=(p:Point,tolerance=.46)=>worldSeats.find(seat=>at(p,seat,tolerance))
const leavingChair=new Set(['walk','run','happyRun','happyWalk','escape','gripChair','chairTurn','stand','off'])
const labels: Record<string, string> = {
  coffee: '茶水间',
  lunch: '午餐区',
  meeting: '会议角',
  board: '公告栏',
  lounge: '沙发区',
  exit: '下班出口',
  game: '游戏机',
  portal: '空间路牌',
  mill:'跑步机',pool:'台球桌',boss:'老板办公室 · 敲门',printer:'打印机 · 取附件',reception:'前台 · HR 值班',
}

export function createOffice(
  container: HTMLElement,
  callbacks: Callbacks,
  spaceId: string = 'office',
) {
  const space: SpaceId =
      spaceId === 'pantry' || spaceId === 'arcade' ? spaceId : 'office',
    office = space === 'office'
  const nav =
    space === 'office'
      ? { route: officeRoute, openPoint: officeOpen }
      : breakNavigation[space]
  const route = nav.route,
    facilities = space === 'office' ? officeFacilities : breakFacilities[space]
  const scene = new T.Scene(),
    studio = new Studio()
  const renderer = new T.WebGLRenderer({
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5))
  renderer.outputColorSpace = T.SRGBColorSpace
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.style.cssText =
    'width:100%;height:100%;display:block;touch-action:none;outline:none;'
  renderer.domElement.setAttribute(
    'aria-label',
    '三维虚拟办公室，可点击地面移动，拖动旋转，右键拖动平移，滚轮缩放',
  )
  renderer.domElement.tabIndex = 0
  if (getComputedStyle(container).position === 'static')
    container.style.position = 'relative'
  const canvas = renderer.domElement
  canvas.dataset.space = space
  canvas.setAttribute(
    'aria-label',
    (
      {
        office: '三维办公区',
        pantry: '三维茶水间',
        arcade: '三维摸鱼游戏厅',
      } as const
    )[space] + '，点击地面移动、拖动旋转、滚轮缩放',
  )
  const cache = cacheOffice(renderer)
  container.appendChild(canvas)
  const overlay = document.createElement('div')
  overlay.style.cssText =
    'position:absolute;inset:0;overflow:hidden;pointer-events:none;user-select:none;'
  container.appendChild(overlay)
  const hint = document.createElement('div')
  hint.setAttribute('role', 'tooltip')
  hint.style.cssText =
    'display:none;position:absolute;z-index:4;white-space:nowrap;background:#fff7df;color:#435649;border:1px solid #b8ac8d;border-radius:5px;padding:4px 8px;font:600 11px system-ui;box-shadow:0 2px 6px #664d2b25;'
  overlay.appendChild(hint)
  const hemi = new T.HemisphereLight('#fff0d6', '#baaa90', 1.85)
  const sun = new T.DirectionalLight('#ffead0', 2.27),
    fill = new T.DirectionalLight('#fff8e9', 0.73)
  const lightCenter=office?-5.5:0
  sun.target.position.z=lightCenter
  sun.position.set(-5, 14, -5.5+lightCenter)
  fill.position.set(8, 5, 9)
  scene.add(hemi, sun, sun.target, fill)
  for (const light of [hemi, sun, fill]) light.layers.enable(1)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, {
    left: office?-19:-14,
    right: office?19:14,
    top: office?19:14,
    bottom: office?-19:-14,
    near: 0.1,
    far: 43,
  })
  sun.shadow.bias = -0.00047
  sun.shadow.normalBias = 0.015
  sun.shadow.radius = 2
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  const shadow = new T.Mesh(
    new T.PlaneGeometry(80, 80),
    new T.ShadowMaterial({ opacity: 0.13 }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = -0.631
  shadow.receiveShadow = true
  scene.add(shadow)
  const monitors = office ? buildRoom(studio,scene) : null
  const room = monitors ?? buildBreakRoom(studio,scene,space==='pantry'?'pantry':'arcade')
  const contact = new T.Mesh(
    new T.PlaneGeometry(office ? 19.45 : 15.48, office?25.7:14.2),
    new T.ShadowMaterial({ opacity: 0.25, depthWrite: false }),
  )
  contact.rotation.x = -Math.PI / 2
  contact.position.y = 0.029
  if(office)contact.position.z=-5.75
  contact.receiveShadow = true
  scene.add(contact)
  const lampTex = studio.canvas(128, 128, (c) => {
    c.clearRect(0, 0, 128, 128)
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,205,107,.89)')
    g.addColorStop(0.33, 'rgba(255,194,94,.4)')
    g.addColorStop(1, 'rgba(255,181,82,0)')
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })
  lampTex.transparent = true
  lampTex.depthWrite = false
  const lamps = studio.group(scene)
  for (const seat of seats.filter((s) => office && s.id % 4 === 0)) {
    const gl = studio.card(
      lamps,
      seat.x + 0.69,
      0.982,
      seat.benchZ + 0.3,
      1.0,
      0.81,
      lampTex,
    )
    gl.rotation.x = -Math.PI / 2
  }
  const camera = new T.OrthographicCamera(-10, 10, 10, -10, 0.1, 150)
  camera.layers.enable(1)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.dampingFactor = 0.11
  controls.minZoom = 0.67
  controls.maxZoom = 3.8
  controls.minPolarAngle = 0.51
  controls.maxPolarAngle = 1.17
  controls.minAzimuthAngle = office?-Infinity:-0.18
  controls.maxAzimuthAngle = office?Infinity:1.23
  controls.rotateSpeed = 0.65
  controls.panSpeed = 0.8
  controls.zoomSpeed = 0.86
  controls.enableZoom = true
  controls.zoomToCursor = true
  let width = 1,
    height = 1
  function resetView() {
    controls.target.set(0, 1.33, office?-5.75:0)
    camera.position.copy(controls.target).add(new T.Vector3(16.8, 22.2, 27.8))
    camera.zoom = 1
    camera.updateProjectionMatrix()
    controls.update()
    hint.style.display = 'none'
  }
  function resize() {
    width = Math.max(container.clientWidth, 1)
    height = Math.max(container.clientHeight, 1)
    const ratio = width / height
    const viewH = Math.max(
      office ? 23.2 : 15.65,
      (office ? 33.2 : 23.0) / ratio,
    )
    camera.top = viewH / 2
    camera.bottom = -viewH / 2
    camera.right = (viewH * ratio) / 2
    camera.left = -camera.right
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resetView()
  resize()
  function setTime(mode: 'day' | 'dusk' | 'night') {
    const d = mode === 'day',
      n = mode === 'night'
    hemi.color.set(n ? '#b1c7ee' : d ? '#eaf2ff' : '#f3caa8')
    hemi.groundColor.set(n ? '#797c83' : d ? '#b0b5a7' : '#b1a090')
    hemi.intensity = n ? 0.79 : d ? 1.48 : 1.32
    sun.color.set(n ? '#95b6db' : d ? '#fff4dd' : '#ffbb82')
    sun.intensity = n ? 0.8 : d ? 2.7 : 2.1
    sun.position.set(d ? -7 : -8, n ? 10 : d ? 15 : 8.5, lightCenter+(d ? -7 : -4.4))
    fill.color.set(n ? '#ffd399' : d ? '#f6fbff' : '#fff0d5')
    fill.intensity = n ? 0.91 : d ? 0.91 : 0.75
    lamps.visible = !d
    renderer.shadowMap.needsUpdate = true
    room.lighting(mode)
    container.style.background = n
      ? 'radial-gradient(ellipse at 47% 49%,#b2b4aa 2%,#929fa1 100%)'
      : d
        ? 'radial-gradient(ellipse at 43% 44%,#f6eedb 6%,#e9e0ce 100%)'
        : 'radial-gradient(ellipse at 43% 44%,#f3dec6 8%,#e4c8a9 100%)'
    if (space === 'arcade')
      container.style.background = n
        ? 'radial-gradient(ellipse at 44% 40%,#77738e,#57586e)'
        : 'radial-gradient(ellipse at 44% 40%,#e4dbe5,#c7c1d4)'
  }
  setTime('day')
  const actors = new Map<string, Actor>()
  let selfId: string | null = null
  const footShade = studio.canvas(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 1, 32, 32, 31)
    g.addColorStop(0, 'rgba(47,55,39,.35)')
    g.addColorStop(0.5, 'rgba(59,57,41,.20)')
    g.addColorStop(1, 'rgba(59,57,41,0)')
    c.fillStyle = g
    c.fillRect(0, 0, 64, 64)
  })
  footShade.transparent = true
  footShade.depthWrite = false
  function figureFor(p: WorldPerson) {
    const avatar = makeAvatar(studio, scene, p)
    const shade = studio.card(avatar.root, 0, 0.019, 0, 0.81, 0.64, footShade)
    shade.rotation.x = -Math.PI / 2
    avatar.root.traverse((o) => o.layers.set(1))
    return avatar
  }
  const hitG = new T.BoxGeometry(0.62, 1.7, 0.62),
    hitM = new T.MeshBasicMaterial({ visible: false })
  let elapsed = 0,
    frame = 0,
    sentAt = 0,
    lastSent = '',
    disposed = false
  const where = (a: Actor) => ({
    x: a.figure.root.position.x,
    z: a.figure.root.position.z,
  })
  const own = () => {
    const a=selfId?actors.get(selfId):undefined
    return a?.data.kind==='ai'?undefined:a
  }
  const effects = makePlayEffects(studio, scene, overlay, (id) => {
    const a = actors.get(id)
    return a && !a.off && !a.data.insideBoss
      ? { position: a.figure.root.position, atSeat: a.atSeat,seat:a.data.seat,yaw:a.figure.root.rotation.y,anchor:a.figure.anchor,allowPlay:a.data.allowPlay }
      : undefined
  })
  let wanderMode: 'walk' | 'happyWalk' | 'happyRun' | null = null
  let pendingPerson = '',
    personTimer: ReturnType<typeof setTimeout> | undefined
  function nearbyTarget(preferredId?: string, range = 2.8) {
    const me = own()
    if (!me || me.off || me.leaving) return null
    let closest: string | null = null,
      best = Math.max(0, range)
    for (const a of actors.values()) {
      if (
        a === me ||
        a.off ||
        a.data.insideBoss ||
        a.data.allowPlay === false ||
        (preferredId && a.data.id !== preferredId)
      )
        continue
      const d = Math.hypot(
        a.figure.root.position.x - me.figure.root.position.x,
        a.figure.root.position.z - me.figure.root.position.z,
      )
      if (d <= best) {
        best = d
        closest = a.data.id
      }
    }
    return closest
  }
  function choosePerson(id: string, keyboard = false) {
    function inspect() {
      const target = actors.get(id)
      if (target && !target.off) {
        callbacks.onSelect({ kind: target.data.kind === 'ai' ? 'ai' : 'person', id })
      }
    }
    if (keyboard || !callbacks.onPrank || id === selfId) {
      clearTimeout(personTimer)
      pendingPerson = ''
      inspect()
      return
    }
    if (pendingPerson === id) {
      clearTimeout(personTimer)
      pendingPerson = ''
      const target = actors.get(id)
      if (target && !target.off && target.data.allowPlay !== false) callbacks.onPrank(id)
      else inspect()
      return
    }
    clearTimeout(personTimer)
    pendingPerson = id
    personTimer = setTimeout(() => {
      pendingPerson = ''
      inspect()
    }, 320)
  }
  function prankKey(e: KeyboardEvent) {
    if (
      !callbacks.onPrank ||
      e.key.toLowerCase() !== 'j' ||
      e.repeat ||
      e.isComposing ||
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      e.defaultPrevented
    )
      return
    const focused = document.activeElement
    if (
      focused instanceof HTMLElement &&
      (focused.isContentEditable ||
        focused.closest(
          'input,textarea,select,button,[role=button],[role=textbox]',
        ))
    )
      return
    if (
      e.target instanceof HTMLElement &&
      (e.target.isContentEditable ||
        e.target.closest(
          'input,textarea,select,button,[role=button],[role=textbox]',
        ))
    )
      return
    if (
      [
        ...document.querySelectorAll(
          'dialog[open],[role=dialog],[aria-modal=true]',
        ),
      ].some((el) => el.getClientRects().length)
    )
      return
    e.preventDefault()
    callbacks.onPrank(nearbyTarget() || '')
  }
  window.addEventListener('keydown', prankKey)
  function publish(a: Actor, force = false) {
    if (a !== own()) return
    const p = a.figure.root.position,
      key = [
        p.x.toFixed(2),
        p.z.toFixed(2),
        a.behavior,
        a.heading.toFixed(2),
      ].join('/')
    if (key !== lastSent && (force || elapsed - sentAt >= 0.14)) {
      sentAt = elapsed
      lastSent = key
      callbacks.onMove(p.x, p.z, a.behavior, a.heading)
    }
  }
  function makeLabel(id: string) {
    const label = document.createElement('button')
    label.type = 'button'
    label.dataset.personId=id
    label.style.cssText =
      'position:absolute;left:0;top:0;padding:2px 6px 3px;max-width:126px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;pointer-events:auto;cursor:pointer;border:1px solid #afaf92;border-radius:6px;color:#394b3d;background:rgba(255,248,222,.95);font:600 10px/1.26 system-ui,"Microsoft YaHei",sans-serif;box-shadow:0 2px 2px #675b3d24;'
    const kindBadge=document.createElement('span')
    kindBadge.textContent='AI'
    kindBadge.style.cssText='background:#507c70;color:#fff3d0;border-radius:3px;font:bold 9px/1.1 Arial;padding:1px 3px;margin-right:4px;vertical-align:1px'
    kindBadge.hidden=true
    const name = document.createElement('span'),
      line = document.createElement('span')
    line.style.cssText = 'color:#6b725a;margin-left:4px;font-weight:500;'
    label.append(kindBadge,name, line)
    overlay.appendChild(label)
    label.addEventListener('click', (e) => choosePerson(id, e.detail === 0))
    return { label, name, line,kindBadge }
  }
  function remove(a: Actor) {
    a.figure.dispose()
    a.label.remove()
    a.hit.removeFromParent()
  }
  const deskOwners=new Map<number,{id:string;key:string;on:boolean;disrupted:boolean}>()
  function syncRegisteredDesks(members:WorldPerson[]){
    if(!monitors)return
    const occupied=new Set<number>()
    const assignedLaptops = new Set<number>()
    for(const p of members){
      if(p.kind==='ai'){
        if(Number.isInteger(p.seat) && p.seat>=seats.length && worldSeats[p.seat]){
          assignedLaptops.add(p.seat)
          monitors.disrupt(p.seat,p.screenOff===true)
        }
        continue
      }
      if(!Number.isInteger(p.seat)||!seats[p.seat])continue
      occupied.add(p.seat)
      const previous=deskOwners.get(p.seat),actor=actors.get(p.id)
      const key=JSON.stringify([p.decor,p.role||p.job]),newOwner=previous?.id!==p.id
      const on=p.online!==false&&p.shift!=='off'&&p.action!=='off'&&!actor?.off&&!actor?.leaving&&actor?.behavior!=='pack'&&actor?.behavior!=='escape'
      const disrupted=p.screenOff===true
      if(newOwner||previous?.key!==key)monitors.dress(p.seat,p.decor,p.role||p.job)
      if(newOwner||previous?.on!==on)monitors.powered(p.seat,on)
      if(newOwner||previous?.disrupted!==disrupted)monitors.disrupt(p.seat,disrupted)
      if(newOwner||previous?.key!==key||previous?.on!==on||previous?.disrupted!==disrupted)deskOwners.set(p.seat,{id:p.id,key,on,disrupted})
    }
    for(const seat of deskOwners.keys()){
      if(occupied.has(seat))continue
      deskOwners.delete(seat);monitors.dress(seat);monitors.disrupt(seat,false);monitors.powered(seat,true)
    }
    for (const desk of worldSeats.slice(seats.length)) {
      if (!assignedLaptops.has(desk.id)) monitors.disrupt(desk.id,false)
    }
  }
  function setPeople(members: WorldPerson[], id: string | null) {
    const people = members.filter((p) => !p.space || p.space === space).map(p=>{
      const allowPlay = p.allowPlay ?? p.playPrefs?.allowPlay
      if (!p.pose && allowPlay === p.allowPlay) return p
      return {...p,allowPlay,x:p.x??p.pose?.x,z:p.z??p.pose?.z,angle:p.angle??p.pose?.angle,action:p.action??p.pose?.action}
    })
    selfId = id
    const ids = new Set(people.map((p) => p.id))
    for (const [key, a] of actors)
      if (!ids.has(key)) {
        remove(a)
        actors.delete(key)
      }
    for (const p of people) {
      const seat = worldSeats[p.seat] || seats[0],
        appearance = JSON.stringify(p.appearance || {})
      let a = actors.get(p.id)
      const isSelf = p.id === selfId&&p.kind!=='ai'
      if (!a) {
        const figure = figureFor(p),
          hit = new T.Mesh(hitG, hitM)
        hit.userData.hit = { kind: 'person', id: p.id }
        scene.add(hit)
        const pos =
          validPoint(p) && (office || nav.openPoint({ x: p.x!, z: p.z! }))
            ? { x: p.x!, z: p.z! }
            : office&&(p.shift==='working'||p.shift==='overtime'||p.kind==='ai'&&seated.has(p.action||''))
              ? seat : spawnPoint(p.seat)
        const heading = Number.isFinite(p.angle)
          ? p.angle!
          : at(pos, spawnPoint(p.seat), 0.4)
            ? Math.PI
            : seat.yaw
        figure.root.position.set(pos.x, 0.018, pos.z)
        figure.root.rotation.y = heading
        a = {
          data: p,
          figure,
          appearance,
          ...makeLabel(p.id),
          hit,
          behavior: p.action || statusAction(p.status || '', p.role || p.job),
          atSeat: office && !!chairAt(pos)&&!leavingChair.has(p.action||'idle'),
          queue: [],
          heading,
          target: { ...pos },
          off: false,
          leaving: false,
          seatGoal:null,
          remotePath:[],
        }
        actors.set(p.id, a)
      } else {
        if (a.appearance !== appearance) {
          const pos = a.figure.root.position.clone(),
            rot = a.figure.root.rotation.y
          a.figure.dispose()
          a.figure = figureFor(p)
          a.figure.root.position.copy(pos)
          a.figure.root.rotation.y = rot
          a.appearance = appearance
        }
        if (
          !isSelf &&
          validPoint(p) &&
          (office || nav.openPoint({ x: p.x!, z: p.z! }))
        ){
          const next={x:p.x!,z:p.z!}
          if(p.kind==='ai'&&!at(a.target,next,.001)){
            const current=where(a)
            // Normal server steps are small. If snapshots skip a turn in an
            // aisle, follow the same static navigation before interpolating.
            a.remotePath=!at(current,next,.65)&&nav.openPoint(current)&&nav.openPoint(next)
              ?route(current,next).slice(0,-1):[]
          }
          a.target=next
        }
        if (!isSelf && Number.isFinite(p.angle)) a.heading = p.angle!
        if (
          !isSelf &&
          p.action === 'cheer' &&
          a.data.action === 'escape' &&
          at(a.target, exitPoint, 0.9)
        )
          burst()
        if (
          office &&
          isSelf &&
          a.data.seat !== p.seat &&
          a.atSeat &&
          !a.off &&
          !a.leaving
        ) {
          queueSeat(a,seat,true)
        }
        if (
          (!isSelf || !a.queue.length) &&
          (p.action !== a.data.action || p.status !== a.data.status)
        )
          a.behavior = p.action || statusAction(p.status || '', p.role || p.job)
        a.data = p
      }
      if ((p.action === 'off' && !a.queue.length) || p.online === false)
        a.off = true
      else if (!isSelf || !a.leaving) {
        if (
          p.action !== 'off' &&
          (a.behavior !== 'off' || p.action === 'enter')
        )
          a.off = false
      }
      if (!isSelf) a.atSeat = office && !leavingChair.has(a.behavior)&&!!chairAt(a.target)
      const kind=p.kind==='ai'?'ai':'human'
      if(a.label.dataset.kind!==kind){
        a.label.dataset.kind=kind;a.kindBadge.hidden=kind!=='ai'
        a.label.style.background=kind==='ai'?'#e8efdd':'rgba(255,248,222,.95)'
      }
      const level=p.allowPlay!==false&&p.reactionLevel&&Object.hasOwn(reactionNames,p.reactionLevel)?p.reactionLevel:'calm'
      const line=[reactionNames[level],p.bubble||(!reactionNames[level]?p.status:'')].filter(Boolean).join(' · ')
      if(a.name.textContent!==(p.name||'同事'))a.name.textContent=p.name||'同事'
      if(a.line.textContent!==line)a.line.textContent=line
      if(a.label.dataset.reaction!==level){
        a.label.dataset.reaction=level
        a.line.style.color=level==='angry'?'#99502d':level==='annoyed'?'#8f7041':'#6b725a'
      }
      a.label.title = [p.kind==='ai'?'AI 同事':'',p.name, line].filter(Boolean).join(' · ')
      a.label.style.borderColor = isSelf ? '#508571' : '#b4b598'
      a.label.style.display = a.off ? 'none' : 'block'
    }
    syncRegisteredDesks(members)
  }
  // Low-draw celebration: individually coloured and tumbling paper strips burst from the exit.
  const confettiCount = 65,
    confG = new T.BoxGeometry(0.077, 0.028, 0.14),
    confMat = new T.MeshBasicMaterial()
  const confetti = new T.InstancedMesh(confG, confMat, confettiCount)
  confetti.frustumCulled = false
  confetti.visible = false
  confetti.layers.set(1)
  scene.add(confetti)
  const ticker = document.createElement('div')
  ticker.textContent = '下班快乐！'
  ticker.style.cssText =
    'display:none;position:absolute;left:0;top:0;background:#386b54;color:#fff4cb;border:2px solid #f6d785;border-radius:18px;padding:6px 13px;font:bold 14px system-ui;box-shadow:0 4px 10px #5f634333;white-space:nowrap;'
  overlay.appendChild(ticker)
  let spark = -4
  const dummy = new T.Object3D(),
    projection = new T.Vector3()
  const closedRoom=new T.Box3(new T.Vector3(BOSS.x-BOSS.w/2-.10,0,BOSS.z-BOSS.d/2-.1),new T.Vector3(BOSS.x+BOSS.w/2+.1,BOSS.h+.21,BOSS.front+.12))
  const sight=new T.Ray(),towardCamera=new T.Vector3(),cover=new T.Vector3()
  for (let i = 0; i < confettiCount; i++)
    confetti.setColorAt(
      i,
      new T.Color(
        ['#f2c952', '#d97954', '#7fb69b', '#e8aa8f', '#ffffdf'][i % 5],
      ),
    )
  function burst() {
    spark = 0
    confetti.visible = true
    ticker.style.display = 'block'
  }
  function drawBurst(dt: number) {
    if (!confetti.visible) return
    spark += dt
    for (let i = 0; i < confettiCount; i++) {
      const angle = i * 2.39996,
        velocity = 0.45 + (i % 13) * 0.144
      dummy.position.set(
        exitPoint.x + Math.cos(angle) * velocity * spark,
        Math.max(
          0.1,
          1.05 + (2.65 + (i % 9) * 0.31) * spark - 2.9 * spark * spark,
        ),
        exitPoint.z + Math.sin(angle) * velocity * spark,
      )
      dummy.rotation.set(
        i + spark * ((i % 5) + 2),
        spark * 3 + i,
        angle + spark * 4.1,
      )
      dummy.scale.setScalar(Math.max(0, 1 - Math.max(0, spark - 1.24) * 0.97))
      dummy.updateMatrix()
      confetti.setMatrixAt(i, dummy.matrix)
    }
    confetti.instanceMatrix.needsUpdate = true
    projection.set(exitPoint.x, 2.42, exitPoint.z).project(camera)
    ticker.style.transform =
      'translate(' +
      px((projection.x * 0.5 + 0.5) * width) +
      ',' +
      px((0.5 - projection.y * 0.5) * height) +
      ') translate(-50%,-100%)'
    if (spark > 2.32) {
      confetti.visible = false
      ticker.style.display = 'none'
    }
  }
  const markerG = new T.RingGeometry(0.178, 0.239, 28),
    markerM = new T.MeshBasicMaterial({
      color: '#49846f',
      transparent: true,
      opacity: 0.8,
      side: T.DoubleSide,
      depthWrite: false,
    })
  const marker = new T.Mesh(markerG, markerM)
  marker.rotation.x = -Math.PI / 2
  marker.visible = false
  marker.layers.set(1)
  scene.add(marker)
  let markerAt = 0
  function mark(p: Point) {
    marker.position.set(p.x, 0.039, p.z)
    markerAt = elapsed
    marker.visible = true
  }
  const act = (
    action: string,
    seconds: number,
    seat?: boolean,
    yaw?: number,
  ): Stop => ({ kind: 'act', action, seconds, seat, yaw })
  const go = (points: Point[], action = 'walk',yaw?:number): Stop => ({
    kind: 'go',
    points: [...points],
    action,
    yaw,
  })
  function pathTo(a: Actor, dest: Point, move = 'walk') {
    const start = where(a),seat=a.atSeat?chairAt(start,.57):undefined,
      stops: Stop[] = []
    if (seat) {
      stops.push(act('stand', 0.39, false, seat.yaw), go([seat.approach], move))
      stops.push(go(route(seat.approach, dest), move))
    } else stops.push(go(route(start, dest), move))
    return stops
  }
  function wander(a: Actor, move: 'walk' | 'happyWalk' | 'happyRun') {
    const start = where(a)
    for (let tries = 0; tries < 24; tries++) {
      const dest = {
        x:
          room.bounds.left +
          0.4 +
          Math.random() * (room.bounds.right - room.bounds.left - 0.8),
        z:
          room.bounds.back +
          0.4 +
          Math.random() * (room.bounds.front - room.bounds.back - 0.8),
      }
      if (
        nav.openPoint(dest) &&
        Math.hypot(dest.x - start.x, dest.z - start.z) > 3
      ) {
        a.queue = [
          ...pathTo(a, dest, move),
          act(
            move === 'walk' ? 'idle' : 'cheer',
            move === 'walk' ? 1.1 : 0.58,
            false,
          ),
        ]
        return
      }
    }
    a.queue = [act('idle', 1, false)]
  }
  function idleWork(a: Actor) {
    const role = a.data.role || a.data.job || ''
    return /设计/.test(role)
      ? 'mouse'
      : /行政|产品|运营/.test(role)
        ? 'read'
        : 'type'
  }
  function queueSeat(a:Actor,seat:(typeof worldSeats)[number],keyboard:boolean){
    const workAction=keyboard?'type':idleWork(a)
    const final=a.queue.at(-1)
    if(a.seatGoal===seat.id&&final?.kind==='act'&&final.seconds===Infinity&&final.seat){
      if(keyboard)final.action='type'
      return
    }
    a.seatGoal=seat.id
    if(a.atSeat&&at(where(a),seat,.36)){
      a.queue=[act(workAction,Infinity,true,seat.yaw)]
      return
    }
    const approach=pathTo(a,seat.approach)
    if(keyboard){
      const towardChair=Math.atan2(seat.x-seat.approach.x,seat.z-seat.approach.z)
      approach.push(act('gripChair',.48,false,towardChair))
      approach.push(go([{x:seat.x,z:seat.z}],'chairTurn',seat.yaw))
    }else approach.push(go([{x:seat.x,z:seat.z}]))
    a.queue=[...approach,act('sit',keyboard?.85:.62,true,seat.yaw),act(workAction,Infinity,true,seat.yaw)]
  }
  function command(action: string, target?: string) {
    if (action === 'reset') {
      resetView()
      return
    }
    const a = own(),
      seat = seats[a?.data.seat ?? 0] || seats[0]
    if (action === 'focusPerson' && target) {
      const person = actors.get(target)
      if (!person || person.off) return
      const d = person.figure.root.position
        .clone()
        .add(new T.Vector3(0, 0.96, 0))
        .sub(controls.target)
      camera.position.add(d)
      controls.target.add(d)
      camera.zoom = Math.max(1.95, camera.zoom)
      camera.updateProjectionMatrix()
      controls.update()
      return
    }
    if (action === 'focus') {
      const selected = worldSeats[Number(target)] || seat
      const d = new T.Vector3(selected.x, 0.7, selected.z).sub(controls.target)
      camera.position.add(d)
      controls.target.add(d)
      camera.zoom = Math.max(1.45, camera.zoom)
      camera.updateProjectionMatrix()
      controls.update()
      return
    }
    if (!a) return
    if (a.leaving) return
    wanderMode = null
    if(action==='facility' && office && target && Object.hasOwn(POINTS,target)){
      if(a.off)return
      const dest=POINTS[target as keyof typeof POINTS]
      a.seatGoal=null;mark(dest)
      a.queue=[...pathTo(a,dest),act('idle',.20,false,Math.PI),{kind:'arrive',key:target},act('idle',Infinity,false,Math.PI)]
      return
    }
    if(action==='mountMill'&&office){
      const belt=MILLS[Number(target)]
      if(belt&&!a.off)a.queue=[go([belt],'walk',Math.PI),act('treadmill',Infinity,false,Math.PI)]
      return
    }
    if(action==='dismountMill'&&office){
      const dest=Number(target)?POINTS.mill1:POINTS.mill0
      a.queue=[go([dest]),act('idle',Infinity,false)];return
    }
    if(action==='poolAim'||action==='cueStrike'||action==='knock'||action==='collect'){
      const p=where(a)
      const cue=action==='poolAim'||action==='cueStrike'
      const heading=cue?Math.atan2(POOL.x-p.x,POOL.z-p.z):action==='knock'?Math.atan2(BOSS.doorX-p.x,BOSS.front-p.z):Math.PI/2
      a.queue=action==='poolAim'?[act(action,Infinity,false,heading)]:[
        act(action,action==='knock'?1.4:.85,false,heading),act(cue?'poolAim':'idle',Infinity,false,heading)]
      return
    }
    if (action === 'state' && target) action = target
    if(!['seat','work','enter'].includes(action))a.seatGoal=null
    if (action === 'enter' && !office) {
      a.off = false
      a.leaving = false
      a.atSeat = false
      a.queue = [act('idle', Infinity, false)]
      return
    }
    if (
      !office &&
      (action === 'seat' || action === 'work' || action === 'overtime')
    )
      return
    if (action === 'enter' || action === 'work' || action === 'seat') {
      const dest = action === 'seat' ? seats[Number(target)] : seat
      if(!dest)return
      if (a.off) {
        const entrance=spawnPoint(a.data.seat)
        a.figure.root.position.set(entrance.x, 0.018, entrance.z)
        a.atSeat = false
      }
      a.off = false
      a.leaving = false
      room.powered(seat.id, true)
      const owner=deskOwners.get(dest.id)
      if (dest.id !== seat.id && owner && owner.id!==a.data.id) {
        a.seatGoal=null
        a.queue = [
          ...pathTo(a, dest.approach),
          act('chat', 1.14, false, dest.yaw),
          act('idle', Infinity, false),
        ]
        return
      }
      queueSeat(a,dest,action==='seat')
      return
    }
    if (a.off) return
    if (action === 'roam' || action === 'happyRun' || action === 'happyWalk') {
      if (action !== 'roam' && target && facilities[target]) {
        a.queue = [
          ...pathTo(a, facilities[target], action),
          act('cheer', 1.0, false),
          act('idle', Infinity, false),
        ]
        return
      }
      wanderMode = action === 'roam' ? 'walk' : action
      wander(a, wanderMode)
      return
    }
    if (action === 'game') {
      if (space !== 'arcade') return
      const dest = facilities['game:' + (target || '2')] || facilities.game
      mark(dest)
      a.queue = [
        ...pathTo(a, dest),
        act(target === 'dance' ? 'cheer' : 'game', Infinity, false, Math.PI),
      ]
      return
    }
    if (action === 'leave' || action === 'escape') {
      a.leaving = true
      a.queue = [
        act('pack', 0.73, a.atSeat, a.atSeat ? seat.yaw : undefined),
        act('wave', 0.72, a.atSeat),
        ...pathTo(a, exitPoint, 'escape'),
        act('cheer', 1.4, false),
        { kind: 'finish' },
      ]
      return
    }
    a.leaving = false
    if (action === 'visit' && target) {
      const other = actors.get(target)
      if (!other || other.off) return
      const their = chairAt(where(other))||worldSeats[other.data.seat] || seats[0],
        targetPoint = where(other)
      const dest = other.atSeat
        ? their.approach
        : { x: targetPoint.x + 0.58, z: targetPoint.z + 0.47 }
      mark(dest)
      a.queue = [
        ...pathTo(a, dest),
        act(
          'chat',
          Infinity,
          false,
          Math.atan2(targetPoint.x - dest.x, targetPoint.z - dest.z),
        ),
      ]
      return
    }
    if (action in facilities) {
      const dest = facilities[action]
      mark(dest)
      a.queue = [
        ...pathTo(a, dest),
        act(
          action === 'coffee'
            ? 'drink'
            : action === 'lounge'
              ? 'stretch'
              : 'chat',
          Infinity,
          false,
        ),
      ]
      return
    }
    if (action === 'overtime') {
      a.queue = [
        ...pathTo(a, seat.approach),
        go([{ x: seat.x, z: seat.z }]),
        act('sit', 0.48, true, seat.yaw),
        act('sigh', Infinity, true, seat.yaw),
      ]
      return
    }
    a.queue = [act(action, Infinity, a.atSeat)]
  }
  function takeStep(a: Actor, dt: number) {
    const step = a.queue[0]
    if (!step) return
    const pos = a.figure.root.position
    if(step.kind==='arrive'){a.queue.shift();publish(a,true);callbacks.onFacilityReached?.(step.key);return}
    if (step.kind === 'finish') {
      a.off = true
      a.leaving = false
      a.behavior = 'off'
      a.queue = []
      room.powered(a.data.seat, false)
      publish(a, true)
      callbacks.onDeparted()
      return
    }
    if (step.kind === 'act') {
      if (a.behavior !== step.action && step.action === 'cheer' && a.leaving)
        burst()
      a.behavior = step.action
      if (step.seat !== undefined) a.atSeat = step.seat
      if (step.yaw !== undefined) a.heading = step.yaw
      if (step.action === 'pack') room.powered(a.data.seat, false)
      step.seconds -= dt
      if (step.seconds <= 0) a.queue.shift()
      return
    }
    if (!step.points.length) {
      a.queue.shift()
      return
    }
    a.behavior = step.action
    a.atSeat = false
    let travel =
      (a.behavior === 'escape' ||
      a.behavior === 'run' ||
      a.behavior === 'happyRun'
        ? 4.4
        : a.behavior==='chairTurn'?1.42:2.43) * dt
    while (travel > 0 && step.points.length) {
      const next = step.points[0],
        dx = next.x - pos.x,
        dz = next.z - pos.z,
        d = Math.hypot(dx, dz)
      if(step.yaw!==undefined)a.heading=step.yaw
      else if (d > 0.04) a.heading = Math.atan2(dx, dz)
      if (d <= travel) {
        pos.x = next.x
        pos.z = next.z
        step.points.shift()
        travel -= d
      } else {
        pos.x += (dx / d) * travel
        pos.z += (dz / d) * travel
        travel = 0
      }
    }
    if (!step.points.length) a.queue.shift()
  }
  const ray = new T.Raycaster(),
    mouse = new T.Vector2()
  let down = { x: 0, y: 0 }
  let hover: Hit | null = null
  let names: Record<string, string | undefined> = {}
  const spaceNames: Record<string, string> = {
    office: '办公区',
    pantry: '茶水间',
    arcade: '游戏厅',
  }
  function describe(hit: Hit) {
    if(hit.kind==='ai-seat')return 'AI 专用笔记本 '+String(Number(hit.id)-seats.length+1).padStart(2,'0')
    if(hit.kind==='mill')return '跑步机 '+(Number(hit.id)+1)
    if (hit.kind === 'seat')
      return (
        (names.desk || '工位') +
        ' ' +
        String(Number(hit.id) + 1).padStart(2, '0')
      )
    if (hit.kind === 'portal')
      return '前往' + (names[hit.id] || spaceNames[hit.id] || '其他空间')
    return names[hit.kind] || labels[hit.kind] || hit.kind
  }
  function setLabels(next: Record<string, string | undefined>) {
    names = Object.fromEntries(
      Object.entries(next || {})
        .filter(([, v]) => typeof v === 'string' && v.trim())
        .map(([k, v]) => [k, v!.trim().slice(0, 24)]),
    )
    if (room.updateSigns(names)) cache.invalidate()
    canvas.setAttribute(
      'aria-label',
      '三维' +
        (names[space] || spaceNames[space]) +
        '，点击地面移动、拖动旋转、滚轮缩放',
    )
    if (hover) hint.textContent = describe(hover)
  }
  function picking(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    mouse.set(
      ((e.clientX - rect.left) / width) * 2 - 1,
      (-(e.clientY - rect.top) / height) * 2 + 1,
    )
    ray.setFromCamera(mouse, camera)
    const targets = room.colliders.concat(
      [...actors.values()].filter((a) => !a.off&&!a.data.insideBoss).map((a) => a.hit),
    )
    return ray.intersectObjects(targets, false)[0]
  }
  function pointerDown(e: PointerEvent) {
    down = { x: e.clientX, y: e.clientY }
    hint.style.display = 'none'
  }
  function pointerMove(e: PointerEvent) {
    if (e.buttons || e.pointerType === 'touch') {
      hint.style.display = 'none'
      return
    }
    const result = picking(e)
    hover = result?.object.userData.hit ?? null
    canvas.style.cursor = hover
      ? hover.kind === 'floor'
        ? 'crosshair'
        : 'pointer'
      : 'grab'
    if (!hover || hover.kind === 'floor' || hover.kind === 'person') {
      hint.style.display = 'none'
      return
    }
    const rect = canvas.getBoundingClientRect()
    hint.textContent = describe(hover)
    hint.style.display = 'block'
    hint.style.left = px(Math.min(width - 68, e.clientX - rect.left + 12))
    hint.style.top = px(Math.max(8, e.clientY - rect.top - 24))
  }
  function pointerUp(e: PointerEvent) {
    if (
      e.button !== 0 ||
      Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5
    )
      return
    const result = picking(e)
    if (!result) return
    const hit = result.object.userData.hit as Hit
    if (hit.kind === 'person') {
      choosePerson(hit.id)
      return
    }
    callbacks.onSelect(
      hit.kind === 'floor' ? hit : { ...hit, label: describe(hit) },
    )
    if (hit.kind === 'floor') {
      const a = own()
      if (!a || a.off || a.leaving) return
      wanderMode = null
      a.seatGoal=null
      const p = { x: result.point.x, z: result.point.z }
      mark(p)
      const gait = /开心|心情不错/.test(a.data.status || '')
        ? 'happyWalk'
        : 'walk'
      a.queue = [...pathTo(a, p, gait), act('idle', Infinity, false)]
    }
  }
  function pointerLeave() {
    hint.style.display = 'none'
  }
  canvas.addEventListener('pointerdown', pointerDown)
  canvas.addEventListener('pointermove', pointerMove)
  canvas.addEventListener('pointerup', pointerUp)
  canvas.addEventListener('pointerleave', pointerLeave)
  let roomRevision = -1
  let renderedFrames = 0,
    nextFrameAt = 0
  const interval = 1000 / 60
  let previousBadges:{x:number;y:number;w:number}[]=[]
  let prev = performance.now(),
    perfTime = 0,
    perfFrames = 0,
    slowWindows = 0
  function draw(now: number) {
    if (disposed) return
    frame = requestAnimationFrame(draw)
    if (document.hidden) {
      prev = now
      nextFrameAt = now
      return
    }
    // The office can stay open for a whole shift. Avoid spinning the GPU at 240 Hz on high-refresh screens.
    if (now + 0.55 < nextFrameAt) return
    nextFrameAt = Math.max(nextFrameAt + interval, now + interval * 0.55)
    const raw = (now - prev) / 1000,
      dt = Math.min(0.18, Math.max(0, raw))
    prev = now
    elapsed += dt
    controls.update()
    effects.draw(dt, camera, width, height, previousBadges)
    if ('tick' in room && typeof room.tick === 'function') room.tick(elapsed)
    camera.getWorldDirection(towardCamera).negate()
    const badges: { a: Actor; x: number; y: number; faceY: number }[] = []
    const smallFigures=office&&cache.enabled&&actors.size>=12&&height*camera.zoom*1.75/(camera.top-camera.bottom)<52
    for (const a of actors.values()) {
      if (a === own() && !a.off) {
        if (wanderMode && !a.queue.length) wander(a, wanderMode)
        takeStep(a, dt)
      }
      const hidden=a.off||!!a.data.insideBoss
      a.figure.root.visible = !hidden
      a.hit.visible = !hidden
      a.label.style.display = hidden ? 'none' : 'block'
      if (hidden) continue
      a.figure.setOverview(smallFigures)
      const p = a.figure.root.position
      if (a !== own()) {
        const dest=a.remotePath[0]||a.target
        const dx = dest.x - p.x,
          dz = dest.z - p.z,
          dist = Math.hypot(dx, dz)
        if (dist > 0.04) {
          const f = 1 - Math.exp(-dt * 11.8)
          p.x += dx * f
          p.z += dz * f
          if (dist > 0.11 && !Number.isFinite(a.data.angle))
            a.heading = Math.atan2(dx, dz)
        }
        else {p.x=dest.x;p.z=dest.z;if(a.remotePath.length)a.remotePath.shift()}
        if (a.atSeat && seated.has(a.behavior))
          a.heading = (chairAt(a.target)||worldSeats[a.data.seat] || seats[0]).yaw
      }
      const floorY = a.behavior==='treadmill' ? .39 :
        space === 'arcade' &&
        Math.abs(p.x + 4.66) < 1.74 &&
        Math.abs(p.z - 1.87) < 1.73
          ? 0.137
          : 0.018
      p.y += (floorY - p.y) * (1 - Math.exp(-dt * 17))
      const angle = a.figure.root.rotation.y
      const mood = effects.mood(a.data.id)
      const walkingGesture=a.behavior==='walk' && (mood?.pose==='toss'||mood?.pose==='tap')
      const facing = walkingGesture ? a.heading : mood?.face ?? a.heading
      a.figure.root.rotation.y +=
        Math.atan2(Math.sin(facing - angle), Math.cos(facing - angle)) *
        (1 - Math.exp(-dt * (mood ? 21 : 12)))
      a.figure.tick(a.behavior, dt, elapsed, a.atSeat, a.data.allowPlay===false?'calm':a.data.reactionLevel, mood?.pose,a.data.pace,a.data.documents)
      if(a.label.dataset.action!==a.behavior)a.label.dataset.action=a.behavior
      if(a.label.dataset.atSeat!==String(a.atSeat))a.label.dataset.atSeat=String(a.atSeat)
      a.figure.reaction(mood?.strength || 0, elapsed)
      a.hit.position.set(p.x, p.y + 0.81, p.z)
      a.hit.updateMatrixWorld()
      a.figure.root.visible = true
      if(a===own())publish(a)
      if(monitors?.extension.doorClosed()){
        sight.origin.set(p.x,p.y+(a.atSeat?1.5:1.65),p.z);sight.direction.copy(towardCamera)
        if(sight.intersectBox(closedRoom,cover)){a.label.style.display='none';continue}
      }
      projection.set(p.x, p.y+(a.atSeat ? 1.89 : 2.1), p.z).project(camera)
      const x = (projection.x * 0.5 + 0.5) * width,
        y = (0.5 - projection.y * 0.5) * height
      projection.set(p.x, p.y+(a.atSeat ? 1.41 : 1.61), p.z).project(camera)
      badges.push({ a, x, y, faceY: (0.5 - projection.y * 0.5) * height })
      a.label.style.zIndex = String(Math.round((1 - projection.z) * 99))
    }
    const placed: { x: number; y: number; w: number }[] = []
    for (const badge of badges.sort((a, b) => a.y - b.y)) {
      const w = badge.a.label.offsetWidth
      let y = badge.y
      for (let tries = 0; tries < 5; tries++) {
        const head = badges.some(
          (b) =>
            Math.abs(b.x - badge.x) < w / 2 + 7 &&
            b.faceY > y - 23 &&
            b.faceY < y + 7,
        )
        const clash = placed.some(
          (b) =>
            Math.abs(b.x - badge.x) < (w + b.w) / 2 + 3 &&
            Math.abs(b.y - y) < 18,
        )
        const speech = effects.feedbackRects.some(
          (box) => Math.abs(box.x-badge.x)<(w+box.w)/2+4 && y-17<box.y+4 && y>box.y-(box.h||17)-4,
        )
        if (!head && !clash && !speech) break
        y -= 13
      }
      placed.push({ x: badge.x, y, w })
      badge.a.label.style.transform =
        'translate(' + px(badge.x) + ',' + px(y) + ') translate(-50%,-100%)'
    }
    previousBadges=placed
    if (marker.visible) {
      const age = elapsed - markerAt
      marker.scale.setScalar(1 + age * 0.64)
      markerM.opacity = Math.max(0, 0.83 - age * 0.64)
      if (age > 1.32) marker.visible = false
    }
    drawBurst(dt)
    if (roomRevision !== room.revision) {
      roomRevision = room.revision
      if(monitors){
        canvas.dataset.monitorPower=monitors.monitorPower()
        canvas.dataset.aiMonitorPower=monitors.aiMonitorPower()
        canvas.dataset.screenOffSeats=monitors.screenOffSeats()
      }
      cache.invalidate()
    }
    cache.draw(scene, camera)
    renderedFrames++
    perfTime += raw
    perfFrames++
    if (perfTime >= 2) {
      const fps = perfFrames / perfTime
      canvas.dataset.renderFps = fps.toFixed(1)
      canvas.dataset.avatarDetail=smallFigures?'overview':'full'
      if(monitors)canvas.dataset.extension=JSON.stringify(monitors.extension.info())
      canvas.dataset.drawCalls = String(renderer.info.render.calls)
      canvas.dataset.triangles = String(renderer.info.render.triangles)
      const visible=[...actors.values()].filter(a=>!a.off)
      const companions=visible.filter(a=>a.data.kind==='ai').length
      canvas.dataset.actors=String(visible.length-companions)
      canvas.dataset.aiActors=String(companions)
      canvas.dataset.totalActors=String(visible.length)
      if (fps < 20) slowWindows++
      else slowWindows = 0
      if (slowWindows >= 2 && renderer.getPixelRatio() > 0.76) {
        cache.enable()
        renderer.setPixelRatio(Math.max(0.76, renderer.getPixelRatio() * 0.88))
        resize()
        slowWindows = 0
      }
      perfTime = 0
      perfFrames = 0
    }
  }
  frame = requestAnimationFrame(draw)
  return {
    setAmenities(state:Amenities,offset:number,hr?:{door:boolean;hidden:boolean}){monitors?.extension.update(state,offset,hr)},
    focusFacility(key:keyof typeof POINTS){
      const point=POINTS[key]; if(!office||!point)return
      const dest=new T.Vector3(point.x,1,point.z)
      const sports=key.startsWith('mill')||key.startsWith('pool')
      camera.position.copy(dest).add(sports?new T.Vector3(-8.4,17,20.5):new T.Vector3(13,18,23))
      controls.target.copy(dest);camera.zoom=sports?2.1:1.78;camera.updateProjectionMatrix();controls.update()
    },
    setLabels,
    setPeople,
    command,
    nearbyTarget,
    actorPosition:(id:string)=>{const a=actors.get(id);return a&&!a.off&&!a.data.insideBoss?where(a):null},
    playPrank: (event: PrankEvent) => {if(event.kind!=='unplug'||monitors)effects.play(event)},
    setTime,
    resetView,
    renderedFrames: () => renderedFrames,
    zoom(delta: number) {
      camera.zoom = T.MathUtils.clamp(
        camera.zoom * (delta >= 0 ? 1.18 : 1 / 1.18),
        controls.minZoom,
        controls.maxZoom,
      )
      camera.updateProjectionMatrix()
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.dispose()
      clearTimeout(personTimer)
      window.removeEventListener('keydown', prankKey)
      effects.dispose()
      canvas.removeEventListener('pointerdown', pointerDown)
      canvas.removeEventListener('pointermove', pointerMove)
      canvas.removeEventListener('pointerup', pointerUp)
      canvas.removeEventListener('pointerleave', pointerLeave)
      for (const a of actors.values()) remove(a)
      actors.clear()
      studio.dispose()
      room.dispose()
      hitG.dispose()
      hitM.dispose()
      markerG.dispose()
      markerM.dispose()
      confG.dispose()
      confMat.dispose()
      confetti.dispose()
      shadow.geometry.dispose()
      shadow.material.dispose()
      sun.shadow.dispose()
      contact.geometry.dispose()
      contact.material.dispose()
      cache.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
      overlay.remove()
    },
  }
}
