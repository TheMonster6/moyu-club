import * as T from 'three'
import { Studio } from './model'
import {mischiefProps,type PlayActor,type PropKind} from './mischief-props'

export type PrankKind = 'tap' | 'paper' | 'tomato' | 'argue'|PropKind
export interface PrankEvent {
  id: string
  from: string
  to: string
  kind: PrankKind
  combo: number
  phrase?: string
  reaction?:{points:number;at:number;screenUntil?:number|null}|null
}
interface Effect {
  event: PrankEvent
  age: number
  flight: number
  duration: number
  object: T.Group | null
  labels: { element: HTMLDivElement; person: string; offset: number }[]
}
export interface BadgeRect {x:number;y:number;w:number;h?:number}
const profiles={
  tap:{flight:.12,duration:1.43,source:'tap',recipient:'surprised'},
  paper:{flight:.52,duration:1.43,source:'toss',recipient:'surprised'},
  tomato:{flight:.47,duration:1.43,source:'toss',recipient:'surprised'},
  argue:{flight:.12,duration:2.45,source:'argue',recipient:'argue'},
  unplug:{flight:.37,duration:2.25,source:'unplug',recipient:'surprised'},
  sticky:{flight:.43,duration:5.0,source:'stick',recipient:'peekBack'},
  squeak:{flight:.14,duration:2.02,source:'squeeze',recipient:'surprised'},
  tea:{flight:.66,duration:2.9,source:'offerTea',recipient:'receiveTea'},
} as const
function toy(kind:PrankKind):kind is PropKind{return kind==='unplug'||kind==='sticky'||kind==='squeak'||kind==='tea'}

/** Short-lived local artwork for server-approved interactions. Actor coordinates and saved poses stay untouched. */
export function makePlayEffects(
  s: Studio,
  scene: T.Scene,
  overlay: HTMLElement,
  find: (id: string) => PlayActor | undefined,
) {
  const effects: Effect[] = [],
    seen = new Set<string>(),
    moods = new Map<string, { pose: string; strength: number; face?: number }>()
  const toys=mischiefProps(s)
  const feedbackRects: BadgeRect[] = []
  const p = new T.Vector3(),
    q = new T.Vector3(),
    screen = new T.Vector3()
  function bubble(person: string, text: string, color: string, offset: number) {
    const element = document.createElement('div')
    element.dataset.prankPerson = person
    element.style.cssText =
      'position:absolute;left:0;top:0;z-index:255;pointer-events:none;white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis;padding:4px 8px;border-radius:12px 12px 12px 3px;background:' +
      color +
      ';color:#4a3c3c;border:1.5px solid #774e52;box-shadow:2px 2px 0 #a97c624d;font:700 12px/1.22 system-ui,"Microsoft YaHei",sans-serif;'
    element.textContent = text;element.style.display='none';element.title=text
    overlay.appendChild(element)
    return { element, person, offset }
  }
  function prop(kind: PrankKind) {
    if(toy(kind))return toys.create(kind,scene)
    if (kind === 'argue' || kind === 'tap') return null
    const group = s.group(scene)
    if (kind === 'tomato') {
      s.oval(group, 0, 0, 0, 0.34, 0.32, 0.33, '#e56a54')
      for (let i = 0; i < 5; i++) {
        const a = (i * 2 * Math.PI) / 5
        const petal = s.oval(
          group,
          0.056 * Math.cos(a),
          0.143,
          0.056 * Math.sin(a),
          0.155,
          0.028,
          0.064,
          '#59875a',
        )
        petal.rotation.y = -a
      }
      s.rod(group, [0, 0.14, 0], [0.041, 0.22, 0.015], 0.017, '#6a895f')
    } else {
      const sheet = s.box(group, 0, 0, 0, 0.24, 0.22, 0.22, '#fff3da', 0.065)
      sheet.rotation.z = 0.47
      const fold = s.box(
        group,
        0.035,
        0.038,
        0.092,
        0.21,
        0.027,
        0.054,
        '#cfc5ac',
        0.013,
      )
      fold.rotation.z = -0.51
      const side = s.box(
        group,
        -0.062,
        0.064,
        0.02,
        0.132,
        0.108,
        0.151,
        '#f1debd',
        0.028,
      )
      side.rotation.z = 0.54
    }
    group.traverse((o) => {
      o.layers.set(1)
      o.castShadow = false
    })
    return group
  }
  function release(fx: Effect) {
    fx.object?.removeFromParent()
    fx.labels.forEach((x) => x.element.remove())
  }
  function play(event: PrankEvent) {
    if (
      !event?.id ||
      seen.has(event.id) ||
      event.from === event.to ||
      !find(event.from) ||
      !find(event.to)||find(event.to)?.allowPlay===false
    )
      return
    if (!Object.prototype.hasOwnProperty.call(profiles,event.kind)) return
    seen.add(event.id)
    if (seen.size > 160) seen.delete(seen.values().next().value!)
    const profile=profiles[event.kind],flight=profile.flight
    for (let i = effects.length - 1; i >= 0; i--) {
      const old = effects[i]
      if (
        old.event.from === event.from &&
        old.event.to === event.to &&
        old.event.kind === event.kind
      ) {
        release(old)
        effects.splice(i, 1)
      }else if(old.event.to===event.to||old.event.to===event.from||old.event.from===event.to||old.event.from===event.from){
        for(const label of old.labels)label.element.remove()
        old.labels=[]
      }
    }
    if (effects.length >= 24) release(effects.shift()!)
    const phrase = event.phrase?.trim().slice(0, 40)
    const feedback:Partial<Record<PrankKind,string>>={unplug:'咔哒！屏幕熄了',sticky:'啪！鱼签贴好',squeak:'吱——吱！',tea:'呼～ 收到奶茶'}
    const labels =
      event.kind === 'argue'
        ? [
            bubble(event.from, '#！⚡％？', '#fff0bb', -0.22),
            bubble(event.to, '💢 ＆？！', '#f7c7b8', 0.22),
          ]
        : toy(event.kind)
          ? [bubble(event.kind==='squeak'?event.from:event.to,feedback[event.kind]!,event.kind==='tea'?'#cee8cc':event.kind==='squeak'?'#ffdc84':'#ffe3b2',.18)]
        : [
            bubble(
              event.to,
              '💢' + (event.combo > 1 ? ' ×' + Math.min(99, event.combo) : ''),
              '#ffceba',
              0.17,
            ),
          ]
    if (phrase) labels.push(bubble(event.from, phrase, '#fff4d8', -0.29))
    labels.forEach(item=>{item.element.dataset.prankKind=event.kind})
    effects.push({
      event,
      flight,
      age: 0,
      duration:profile.duration+(phrase&&event.kind!=='argue'?.55:0),
      object: prop(event.kind),
      labels,
    })
  }
  function draw(dt: number, camera: T.Camera, width: number, height: number, nameBadges:BadgeRect[]=[]) {
    moods.clear()
    feedbackRects.length = 0
    if(!effects.length)return
    const placed=[...nameBadges]
    for (let i = effects.length - 1; i >= 0; i--) {
      const e = effects[i],
        from = find(e.event.from),
        to = find(e.event.to)
      e.age += dt
      if (!from || !to || to.allowPlay===false || e.age > e.duration) {
        release(e)
        effects.splice(i, 1)
        continue
      }
      const t = Math.min(1, e.age / e.flight),
        after = e.age - e.flight
      p.copy(from.position)
      p.y += from.atSeat ? 1.09 : 1.32
      q.copy(to.position)
      q.y += to.atSeat ? 1.3 : 1.52
      if(e.object&&toy(e.event.kind)){toys.position(e.event.kind,e.object,from,to,e.age,e.flight,camera)}
      else if (e.object) {
        e.object.visible = t < 1
        e.object.position.lerpVectors(p, q, t)
        e.object.position.y +=
          Math.sin(Math.PI * t) * (0.49 + 0.12 * p.distanceTo(q))
        e.object.rotation.set(e.age * 8.1, e.age * 5.7, e.age * 9)
      }
      const arguing = e.event.kind === 'argue'
      const kind=e.event.kind,profile=profiles[kind],peace=kind==='tea'
      const face = Math.atan2(q.x - p.x, q.z - p.z)
      const holdSource=arguing||kind==='squeak'||(peace&&after<.35)||e.age<e.flight+.32
      if (!moods.has(e.event.from) && holdSource)
        moods.set(e.event.from, {
          pose:profile.source,
          strength: 0,
          face,
        })
      const holdTarget=peace||arguing||(after>=0&&after<(kind==='sticky'?1.43:.75))
      if (!moods.has(e.event.to) && holdTarget)
        moods.set(e.event.to, {
          pose:profile.recipient,
          strength: peace?0:Math.max(0,1-Math.max(0,after)/.74),
          face:kind==='sticky'?undefined:face+Math.PI,
        })
      e.labels.forEach((label, j) => {
        const a = label.person === e.event.from ? from : to,
          show = arguing || label.person === e.event.from || t >= 1
        label.element.style.display = show ? 'block' : 'none'
        if (!show) return
        screen.copy(a.position)
        screen.y +=
          (a.atSeat ? 2.2 : 2.42) +
          (j >= 2 ? 0.58 : 0) +
          0.035 * Math.sin(e.age * 9)
        screen.project(camera)
        const w=label.element.offsetWidth,h=label.element.offsetHeight
        const centerX=(screen.x*.5+.5)*width+label.offset*48,centerY=(.5-screen.y*.5)*height
        let chosen:BadgeRect|undefined
        // Place the latest reply pair before names; the name pass receives
        // these rectangles directly. This avoids a top-edge deadlock where a
        // wall of long name tags formerly hid one participant's whole reply.
        const blockers = i === effects.length-1 ? feedbackRects : placed
        const side = Math.max(38, w + 10)
        for(const [dx,dy] of [[0,-14],[0,-40],[-side*.55,-30],[side*.55,-30],[-side,-8],[side,-8],[0,-65],[-side,16],[side,16],[0,h+14],[-side*.55,2*h+12],[side*.55,2*h+12],[0,3*h+12]]){
          const x=Math.max(w/2+3,Math.min(width-w/2-3,centerX+dx)),y=Math.max(h+3,Math.min(height-3,centerY+dy))
          if(blockers.some(r=>Math.abs(x-r.x)<(w+r.w)/2+4&&y-h<r.y+4&&y>r.y-(r.h||17)-4))continue
          chosen={x,y,w,h};break
        }
        if(!chosen){label.element.style.display='none';return}
        const {x,y}=chosen;placed.push(chosen);feedbackRects.push(chosen)
        label.element.style.zIndex=String(255+i)
        label.element.style.opacity = String(
          Math.min(1, (e.duration - e.age) * 4),
        )
        label.element.style.transform =
          'translate(' +
          Math.round(x) +
          'px,' +
          Math.round(y) +
          'px) translate(-50%,-100%) rotate(' +
          Math.sin(e.age * 12) * (arguing ? 3 : 1.2) +
          'deg)'
      })
    }
  }
  return {
    play,
    draw,
    feedbackRects,
    mood: (id: string) => moods.get(id),
    dispose() {
      effects.forEach(release)
      effects.length = 0
      moods.clear()
      seen.clear()
    },
  }
}
