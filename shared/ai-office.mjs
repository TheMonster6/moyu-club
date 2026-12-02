import {CAPACITY} from './office-layout.mjs'
import {hrItinerary} from './hr-story.mjs'
/** Physical AI seats follow the human seats. Historical bot IDs remain stable. */
export const AI_SEATS = [-6.85, -4.18, -1.51].map((x, i) => ({
  id: CAPACITY + i,
  x, z: -5.19, benchZ: -6.12, sign: 1, yaw: Math.PI,
  approach: { x: x + 0.72, z: -5.05 },
}))

export function entranceForSeat(seat) {
  if(Number.isInteger(seat)&&seat>=12&&seat<CAPACITY){
    const n=seat-12
    return {x:-.02-(n%4)*.78,z:6.14-Math.floor(n/4)*.78}
  }
  const index = Number.isInteger(seat) && seat >= CAPACITY && seat < CAPACITY+3 ? seat-CAPACITY+12 : Number.isInteger(seat)&&seat>=0&&seat<12 ? seat : 0
  return {
    x: 1.75 + [0, -0.78, 0.78][index % 3],
    z: 6.23 - 0.78 * Math.floor(index / 3),
  }
}

const door = { x: 1.75, z: 6.23 }
// Sampled from the same obstacle-expanded navigation grids used for the office art.
const officeToExit = [
  [[-3.96,-4.545],[-0.53,-4.3],[0.45,-3.565]],
  [[0.205,-4.055],[0.45,-2.095]],
  [[0.45,-3.32]],
]
const entranceToDesk = [
  [[0.45,-3.81],[-1.02,-4.3],[-5.92,-4.79]],
  [[0.45,-3.81],[-1.02,-4.3]],
  [[0.205,-4.055]],
]
const toPoints = pairs => pairs.map(([x,z]) => ({x,z}))
const profiles = [
  { nickname: '阿栈', job: '开发搭档', appearance: { hair:'crop', outfit:'hoodie', shirt:'#648d78', hairColor:'#463e30' } },
  { nickname: '小墨', job: '设计搭档', appearance: { hair:'bob', outfit:'overalls', shirt:'#b17b53', hairColor:'#57403a' } },
  { nickname: '栗桥', job: '产品搭档', appearance: { hair:'waves', outfit:'shirt', shirt:'#7775a4', hairColor:'#493f42' } },
]
const speed = 2.15
const slotMs = 60_000
const round = value => Math.round(value * 1000) / 1000

function itinerary(seat, index, space) {
  const activity = space === 'pantry' ? 'coffee' : 'game'
  const entry = entranceForSeat(seat.id)
  const officePath = [seat, seat.approach, ...toPoints(officeToExit[index]), door]
  const officeReturn = [entry,...toPoints(entranceToDesk[index]),seat.approach,seat]
  const counter = space === 'pantry' ? {x:2.34,z:-3.51} : {x:-2.18,z:-3.4}
  const bend = index === 1 ? [[1.535,0.845],[1.29,-0.38]] : [[1.29,-0.38]]
  const points = space === 'pantry' ? [entry,counter] : [entry,...toPoints(bend),counter]
  const steps = []
  let end = 0
  function add(zone, visit, action, from, to, angle, duration, task) {
    const start = end
    end += duration
    steps.push({ start, end, zone, visit, action, from, to, angle, task })
  }
  function walk(zone, visit, route, task) {
    for (let i = 1; i < route.length; i++) {
      const from = route[i-1], to = route[i]
      const dx = to.x-from.x, dz = to.z-from.z
      add(zone, visit, 'walk', from, to, Math.atan2(dx, dz), 1000 * Math.hypot(dx, dz) / speed, task)
    }
  }
  add('office', 0, 'stand', seat, seat, seat.yaw, 800, activity)
  walk('office', 0, officePath, activity)
  walk(space, 1, points, activity)
  add(space, 1, space === 'pantry' ? 'drink' : 'game', counter, counter, Math.PI, 8500 + index * 950, activity)
  walk(space, 1, space === 'pantry' ? [counter,door] : [counter,{x:-1.65,z:1.825},door], 'code')
  walk('office', 2, officeReturn, 'code')
  add('office', 2, 'sit', seat, seat, seat.yaw, 900, 'code')
  return steps
}

const trips = AI_SEATS.map((seat, index) => ({
  pantry: itinerary(seat, index, 'pantry'), arcade: itinerary(seat, index, 'arcade'),
}))
const errands=[hrItinerary(AI_SEATS[0],true),hrItinerary(AI_SEATS[0],false)]

function sample(seat, index, elapsed) {
  const active = elapsed >= 0
  const cycle = active ? Math.floor(elapsed / (slotMs * 3)) : 0
  const phase = elapsed - cycle * slotMs * 3
  const destination = (index + cycle) % 2 ? 'arcade' : 'pantry'
  const onErrand=index===0 && cycle%3!==2
  const timeline=onErrand?errands[cycle%2]:trips[index][destination]
  const step = active && timeline.find(s => phase < s.end)
  const hr=index===0?{round:cycle,stage:step?.stage||'在工位处理文件',load:step?.load||0,door:!!step?.door,hidden:!!step?.hidden}:undefined
  if (!step) return {
    ...(hr?{hr}:{}),
    wakeIn:active ? slotMs*3-phase : -elapsed,
    space:'office', spaceVersion:active ? (cycle+1)*2 : 0, activity:'code',
    pose:{x:seat.x,z:seat.z,angle:seat.yaw,action:'type'},
  }
  const t = (phase-step.start) / (step.end-step.start)
  return {
    ...(hr?{hr}:{}),
    space:step.zone, spaceVersion:cycle*2 + step.visit, activity:step.task,
    wakeIn:step.from.x!==step.to.x||step.from.z!==step.to.z ? Math.min(350,step.end-phase) : step.end-phase,
    pose:{
      x:round(step.from.x+(step.to.x-step.from.x)*t), z:round(step.from.z+(step.to.z-step.from.z)*t),
      angle:round(step.angle), action:step.action,
    },
  }
}

/** In a real office only the server calls this clock; the local preview uses its own seed. */
export function planOfficeBots(roomId, elapsedMs) {
  let hash = 2166136261
  for (const c of roomId) hash = Math.imul(hash ^ c.charCodeAt(0),16777619)
  const firstBreak = 12_000 + (hash >>> 0) % 5000
  let wakeIn = Infinity
  const bots = profiles.map((profile,index) => {
    const {wakeIn:delay,...state} = sample(AI_SEATS[index], index, Math.max(0,elapsedMs) - firstBreak - index * slotMs)
    wakeIn = Math.min(wakeIn, delay)
    return {
      ...profile, job:index===0?'人事 HR':profile.job, id:'ai:'+roomId+':'+(12+index), isBot:true, kind:'ai',
      seat:AI_SEATS[index].id, shift:'working', playPrefs:{allowPlay:true},
      reaction:{ points:0, at:0, screenUntil:0 }, ...state,
    }
  })
  return { bots, wakeIn }
}

export function sampleOfficeBots(roomId, elapsedMs) {
  return planOfficeBots(roomId, elapsedMs).bots
}
