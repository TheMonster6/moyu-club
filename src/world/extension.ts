import * as T from 'three'
import { BOSS, MILLS, POOL } from '../../shared/office-layout.mjs'
import { newAmenities, type Amenities } from '../../shared/amenities.mjs'
import { simulateShot, sampleShot, POCKETS, type Ball } from '../../shared/billiards.mjs'
import { Studio, palette as P } from './model'

export function buildExtension(
  s: Studio,
  g: T.Group,
  scene: T.Scene,
  hit: (
    k: string,
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => void,
) {
  const B = s.box.bind(s),
    O = s.oval.bind(s),
    C = s.cyl.bind(s),
    R = s.rod.bind(s)
  const moving = s.group(scene)
  function print(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    cn: string,
    en: string,
    bg = '#325b4a',
    fg = '#fff2ce',
  ) {
    const mat = s.canvas(640, 180, (ctx) => {
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, 640, 180)
      ctx.fillStyle = fg
      ctx.font = 'bold 82px "Microsoft YaHei", sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText(cn, 320, 89)
      ctx.font = 'bold 33px monospace'
      ctx.fillText(en, 320, 149)
    })
    return s.card(parent, x, y, z, w, h, mat)
  }
  function sheet(parent: T.Object3D, x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++)
      B(
        parent,
        x + (i % 2) * 0.024,
        y + i * 0.033,
        z,
        0.39,
        0.029,
        0.28,
        i % 4 === 0 ? '#ce9665' : '#fff0ce',
        0.004,
      )
  }
  // Inlaid wayfinding runs from the front desk to the private office.
  for (const side of [-1, 1])
    B(g, 1.63 + side * 1.19, 0.013, -3.75, 0.04, 0.012, 17.18, '#97a18b', 0.002)
  for (let i = 0; i < 5; i++) B(g, 0.44, 0.022, 3.8 - i * 3.7, 0.15, 0.011, 0.12, P.brass, 0.003)
  for (const [i, depth] of [-9.3, -14.2].entries()) {
    const rail = s.group(g, -9.37, 1.82, depth, Math.PI / 2)
    B(rail, 0, 0, 0, 1.76, 1.2, 0.11, P.wood, 0.025)
    const canvas = s.canvas(288, 190, (c) => {
      c.fillStyle = i ? '#e0bb87' : '#82a598'
      c.fillRect(0, 0, 288, 190)
      c.fillStyle = '#f6e2bb'
      c.beginPath()
      c.arc(187, 62, 37, 0, Math.PI * 2)
      c.fill()
      c.fillStyle = i ? '#a46d56' : '#4b7968'
      c.beginPath()
      c.moveTo(0, 160)
      c.quadraticCurveTo(122, 43, 288, 146)
      c.lineTo(288, 190)
      c.lineTo(0, 190)
      c.fill()
    })
    s.card(rail, 0, 0, 0.061, 1.65, 1.1, canvas)
  }
  // Front desk: twin-height oak counter, handset, incoming tray, and a standalone printer.
  const counter = s.group(g, 5.5, 0, 5.72)
  B(counter, 0, 0.5, 0, 2.35, 0.98, 0.79, '#619585', 0.055)
  B(counter, 0, 1.01, 0, 2.48, 0.14, 0.88, P.oak, 0.054)
  for (let i = 0; i < 11; i++)
    B(counter, -1.06 + i * 0.208, 0.51, 0.404, 0.034, 0.73, 0.015, '#84ab98', 0.003)
  print(counter, -0.3, 0.65, 0.426, 1.24, 0.35, '前台', 'RECEPTION')
  const phone = s.group(counter, -0.71, 1.1, -0.055, -0.23)
  B(phone, 0, 0.066, 0, 0.4, 0.125, 0.28, P.coal, 0.035)
  R(phone, [-0.17, 0.185, -0.039], [0.17, 0.185, -0.039], 0.037, P.ink)
  for (const x of [-0.16, 0.16]) O(phone, x, 0.174, -0.036, 0.12, 0.11, 0.14, P.ink)
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++)
      B(phone, -0.056 + i * 0.055, 0.132, 0.022 + j * 0.03, 0.035, 0.008, 0.018, P.cream, 0)
  sheet(counter, 0.52, 1.104, -0.08, 4)
  hit('reception', 'reception', 5.5, 0.59, 5.72, 2.47, 1.28, 0.94)
  const printer = s.group(g, 5.19, 0, 3.92)
  B(printer, 0, 0.54, 0, 0.95, 1.02, 0.75, '#a8b7a8', 0.06)
  B(printer, 0, 1.11, 0, 1.01, 0.25, 0.8, P.cream, 0.05)
  B(printer, 0, 1.263, -0.04, 0.74, 0.036, 0.57, P.coal, 0.025)
  B(printer, 0, 1.313, -0.07, 0.79, 0.09, 0.53, '#8ca69a', 0.035)
  B(printer, 0, 0.89, 0.385, 0.64, 0.15, 0.036, '#465850', 0.015)
  sheet(printer, 0.02, 0.853, 0.41, 3)
  B(printer, -0.32, 1.254, 0.272, 0.2, 0.03, 0.125, P.teal, 0.012)
  O(printer, 0.36, 1.25, 0.29, 0.031, 0.019, 0.031, P.brass)
  print(printer, 0, 0.43, 0.386, 0.66, 0.17, '打印室', 'PAPER WORK', '#e1d4ac', '#375849')
  hit('printer', 'printer', 5.19, 0.72, 3.92, 1.02, 1.45, 0.85)
  // A closed six-sided room: the doorway has a continuous opaque slab, jambs and a lintel.
  const { x, z, w, d, h, doorX, front } = BOSS
  const left = x - w / 2,
    right = x + w / 2,
    back = z - d / 2,
    opening = 1.52,
    doorH = 2.46
  const wood = '#99775e',
    wall = '#c4b598'
  B(g, x, 0.045, z, w, 0.11, d, '#966e53', 0.013)
  B(g, x, h / 2, back, w, h, 0.19, wall, 0.015)
  for (const side of [left, right]) B(g, side, h / 2, z, 0.2, h, d, wall, 0.015)
  for (const [a, b] of [
    [left, doorX - opening / 2],
    [doorX + opening / 2, right],
  ]) {
    B(g, (a + b) / 2, h / 2, front, b - a, h, 0.21, wall, 0.015)
    B(g, (a + b) / 2, 0.47, front + 0.108, b - a, 0.94, 0.05, '#718b76', 0.008)
  }
  B(g, doorX, (h + doorH) / 2, front, opening + 0.1, h - doorH, 0.23, wall, 0.01)
  B(g, x, h + 0.03, z, w + 0.24, 0.2, d + 0.24, wood, 0.034)
  B(g, x, h + 0.154, z, w + 0.16, 0.1, d + 0.16, '#d5c5a6', 0.03)
  B(g, x, h + 0.21, z, w - 0.19, 0.055, d - 0.21, '#adb4a0', 0.015)
  for (let i = 0; i < 8; i++)
    B(g, left + 0.35 + i * 0.86, h + 0.246, z, 0.026, 0.033, d - 0.2, '#c5c6af', 0.004)
  for (let i = 0; i < 11; i++)
    B(g, right + 0.107, 1.52, back + 0.23 + i * 0.45, 0.06, 2.83, 0.065, '#aa8e70', 0.012)
  for (let i = 0; i < 8; i++)
    B(g, right - 1.52 + i * 0.2, 1.45, front + 0.14, 0.054, 2.83, 0.075, '#ad9173', 0.009)
  B(g, right - 0.8, h + 0.255, z - 0.27, 1.15, 0.09, 1.03, '#879584', 0.025)
  for (let i = 0; i < 6; i++)
    B(g, right - 0.8, h + 0.31, z - 0.63 + i * 0.14, 1.01, 0.043, 0.06, '#c6c7ad', 0.007)
  for (const side of [-1, 1])
    B(
      g,
      doorX + side * (opening / 2 + 0.03),
      doorH / 2,
      front + 0.12,
      0.12,
      doorH + 0.04,
      0.12,
      wood,
      0.011,
    )
  B(g, doorX, doorH + 0.055, front + 0.12, opening + 0.22, 0.14, 0.13, wood, 0.016)
  const hinge = s.group(moving, doorX - opening / 2, 0, front - 0.025)
  B(hinge, opening / 2, doorH / 2, 0, opening + 0.04, doorH + 0.03, 0.16, '#396052', 0.018)
  B(hinge, opening / 2, 1.63, 0.085, 1.2, 1.23, 0.038, '#4a7060', 0.025)
  B(hinge, opening / 2, 0.53, 0.085, 1.2, 0.69, 0.038, '#486957', 0.025)
  R(hinge, [1.26, 1.15, 0.16], [1.43, 1.15, 0.16], 0.038, P.brass)
  print(g, doorX + 2.29, 1.75, front + 0.142, 2.12, 0.57, '老板办公室', 'PRIVATE OFFICE', wood)
  const lamp = s.group(moving, doorX + 2.3, 2.33, front + 0.17)
  B(g, doorX + 2.3, 2.33, front + 0.13, 0.67, 0.23, 0.13, P.coal, 0.05)
  const lampColors = ['#8fc199', '#ffc26b', '#e58870']
  const lamps = lampColors.map((c) => B(lamp, 0, 0, 0.046, 0.5, 0.125, 0.083, c, 0.03))
  const inside = s.group(moving, x, 0, z)
  B(inside, 0, 0.84, -0.6, 2.2, 0.14, 1.01, P.oak, 0.042)
  for (const dx of [-0.84, 0.84]) B(inside, dx, 0.41, -0.6, 0.12, 0.8, 0.77, P.forest, 0.023)
  sheet(inside, -0.5, 0.94, -0.55, 6)
  B(inside, 0.25, 1.12, -0.75, 0.76, 0.43, 0.065, P.ink, 0.03)
  B(inside, 0.25, 0.48, -1.3, 0.69, 0.14, 0.69, P.teal, 0.07)
  B(inside, 0.25, 0.91, -1.6, 0.72, 0.89, 0.15, P.teal, 0.075)
  hit('boss', 'boss', x, h / 2, z, w + 0.21, h + 0.28, d + 0.22)
  // Two independent exercise belts with their own running lights and consoles.
  const tread = MILLS.map((pt, i) => {
    const m = s.group(g, pt.x, 0, pt.z)
    B(m, 0, 0.2, 0, 1.1, 0.28, 2.13, '#54675d', 0.088)
    B(m, 0, 0.355, 0.06, 0.82, 0.07, 1.76, '#394b48', 0.044)
    for (const side of [-1, 1]) {
      B(m, side * 0.49, 0.39, 0.05, 0.11, 0.095, 1.93, '#c9c8ab', 0.028)
      R(m, [side * 0.45, 0.34, -0.63], [side * 0.45, 1.29, -0.87], 0.058, P.ink)
      R(m, [side * 0.45, 1.25, -0.83], [side * 0.45, 1.12, -0.14], 0.042, i ? P.brass : P.teal)
    }
    B(m, 0, 1.32, -0.86, 1.05, 0.29, 0.19, '#526b61', 0.052)
    print(m, -0.17, 1.34, -0.753, 0.56, 0.19, i ? '二号' : '一号', 'RUN CLUB')
    const stripe = B(moving, pt.x, 0.395, pt.z, 0.7, 0.012, 0.05, i ? '#d0b386' : '#8cbdab', 0.003)
    const digits = s.canvas(96, 48, () => {})
    const display = s.card(moving, pt.x + 0.33, 1.34, pt.z - 0.756, 0.25, 0.15, digits)
    hit('mill', String(i), pt.x, 0.73, pt.z, 1.1, 1.52, 2.14)
    return { stripe, display, digits, z: pt.z, last: -1, phase: 0 }
  })
  // Wood surround, baize, six real pockets and a pair of cues on the apron.
  const pool = s.group(g, POOL.x, 0, POOL.z)
  for (const dx of [-1.25, 1.25])
    for (const dz of [-0.58, 0.58]) {
      C(pool, dx, 0.32, dz, 0.15, 0.105, 0.64, wood, 16)
      C(pool, dx, 0.05, dz, 0.135, 0.145, 0.1, P.brass, 16)
    }
  B(pool, 0, 0.74, 0, POOL.w, 0.32, POOL.d, wood, 0.085)
  B(pool, 0, 0.91, 0, 3.06, 0.051, 1.53, '#317a67', 0.025)
  for (const side of [-1, 1]) {
    B(pool, 0, 0.944, side * 0.815, 3.3, 0.13, 0.115, '#bb9566', 0.04)
    B(pool, side * 1.612, 0.944, 0, 0.114, 0.13, 1.58, '#bb9566', 0.035)
    for (const x of [-1.13, -0.76, -0.37, 0.37, 0.76, 1.13])
      O(pool, x, 1.013, side * 0.822, 0.032, 0.009, 0.032, P.cream)
  }
  for (const [px, pz] of POCKETS)
    C(pool, (px - 1) * 1.53, 0.948, (pz - 0.5) * 1.53, 0.088, 0.074, 0.045, '#263a33', 20)
  R(pool, [-1.32, 0.68, 0.876], [1.29, 0.68, 0.876], 0.016, P.honey)
  print(pool, 0, 0.74, 0.873, 1.09, 0.18, '台球俱乐部', 'POCKET CLUB')
  hit('pool', 'pool', POOL.x, 0.58, POOL.z, POOL.w, 1.22, POOL.d)
  const ballGroup = s.group(moving)
  const balls = ['#fff9d9', '#e6b450', '#598bab', '#cf755e', '#8473ae', '#6c9b76', '#b66677'].map(
    (c) => O(ballGroup, 0, 1, 0, 0.102, 0.102, 0.102, c),
  )
  // Signs make each six-chair island identifiable even after seats are manually reassigned.
  for (const [i, bz] of [-2.52, 2.07, -9.4, -14].entries())
    print(
      g,
      -1.15,
      1.01,
      bz + 0.904,
      0.89,
      0.21,
      ['一组', '二组', '三组', '四组'][i],
      'DESK ' + (i + 1),
    )
  s.batch(hinge)
  s.batch(inside)
  moving.traverse((o) => {
    o.castShadow = false
  })
  for (const belt of tread) belt.stripe.layers.set(1)
  let state: Amenities = newAmenities(),
    shotSerial = -1,
    frames: Ball[][] | null = null
  let timeOffset = 0,
    hrDoor = false,
    meeting = false,
    doorAngle = 0
  let revision = 0,
    lastLamp = -1,
    lastBalls: Ball[] | null = null
  function animated(group: T.Group, on: boolean) {
    const layer = on ? 1 : 0
    if (group.layers.isEnabled(layer)) return
    group.traverse((o) => o.layers.set(layer))
    revision++
  }
  function update(
    value: Amenities,
    clockOffset: number,
    hr: { door: boolean; hidden: boolean } | undefined,
  ) {
    state = value
    timeOffset = clockOffset
    hrDoor = !!hr?.door
    meeting = !!hr?.hidden
    if (value.pool.shot && value.pool.shot.serial !== shotSerial) {
      const shot = value.pool.shot
      shotSerial = shot.serial
      frames = simulateShot(shot.initial, shot.angle, shot.power, true).frames
    } else if (!value.pool.shot) {
      frames = null
      shotSerial = -1
    }
  }
  function tick(_elapsed: number) {
    const now = Date.now() + timeOffset,
      age = state.door.at ? now - state.door.at : Infinity
    const open = hrDoor || (!meeting && age >= 550 && age < 3850)
    const desiredAngle = open ? -1.37 : 0
    doorAngle += (desiredAngle - doorAngle) * 0.21
    if (Math.abs(desiredAngle - doorAngle) < 0.002) doorAngle = desiredAngle
    animated(hinge, doorAngle !== desiredAngle)
    // Hinges swing inward (towards -Z). Hide the interior when shut, including while orbiting.
    hinge.rotation.y = -doorAngle
    const visible = Math.abs(doorAngle) > 0.04
    if (inside.visible !== visible) {
      inside.visible = visible
      revision++
    }
    const color = meeting ? 2 : open || age < 550 ? 1 : 0
    if (lastLamp !== color) {
      lamps.forEach((l, i) => (l.visible = i === color))
      lastLamp = color
      revision++
    }
    for (const [i, t] of tread.entries()) {
      const pace = state.mills[i]?.speed || 0
      t.stripe.visible = !!pace
      t.stripe.position.z = t.z + 0.79 - ((now * pace * 0.00019) % 1) * 1.53
      if (pace !== t.last) {
        revision++
        const c = (t.digits.map!.image as HTMLCanvasElement).getContext('2d')!
        c.fillStyle = '#263e35'
        c.fillRect(0, 0, 96, 48)
        c.fillStyle = '#d8f3ae'
        c.font = 'bold 35px monospace'
        c.fillText(pace ? String(pace).padStart(2, '0') : '--', 19, 37)
        t.digits.map!.needsUpdate = true
        t.last = pace
      }
    }
    const positions = sampleShot(state.pool.shot, state.pool.balls, frames, now)
    const rolling = positions !== state.pool.balls
    animated(ballGroup, rolling)
    if (lastBalls !== positions) {
      balls.forEach((b, i) => {
        const p = positions.find((p) => p.id === i)
        b.visible = !!p
        if (p) b.position.set(POOL.x + (p.x - 1) * 1.53, 1.0, POOL.z + (p.z - 0.5) * 1.53)
      })
      lastBalls = positions
      if (!rolling) revision++
    }
  }
  return {
    update,
    tick,
    get revision() {
      return revision
    },
    doorClosed: () => doorAngle === 0,
    info: () => ({
      doorAngle,
      interiorVisible: inside.visible,
      light: ['空闲', '应门', '会客'][lamps.findIndex((l) => l.visible)],
      speeds: tread.map((t) => t.last),
    }),
  }
}
