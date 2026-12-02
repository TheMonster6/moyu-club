import {buildExtension} from './extension'
import * as T from 'three'
import { AI_SEATS } from '../../shared/ai-office.mjs'
import { Studio, palette as P } from './model'
import { seats, roomBounds } from './navigation'
import { createPrints } from './prints'
import { wayfinder } from './breakrooms'

export interface Hit {
  kind: string
  id: string
  label?: string
}
export function buildRoom(s: Studio, scene: T.Scene) {
  const g = s.group(scene),
    art = createPrints(s),
    B = s.box.bind(s),
    C = s.cyl.bind(s),
    O = s.oval.bind(s),
    R = s.rod.bind(s)
  const colliders: T.Mesh[] = []
  const pickMaterial = new T.MeshBasicMaterial({ visible: false })
  const pickGeometry = new T.BoxGeometry(1, 1, 1)
  function hit(
    kind: string,
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const box = new T.Mesh(pickGeometry, pickMaterial)
    box.scale.set(w, h, d)
    box.position.set(x, y, z)
    box.userData.hit = { kind, id }
    scene.add(box)
    colliders.push(box)
  }
  function book(
    p: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    tilt = 0,
  ) {
    const base = s.group(p, x, y, z)
    base.rotation.z = tilt
    B(base, 0, 0, 0, w, h, d, color, 0.015)
    B(base, 0, h * 0.12, d * 0.505, w * 0.62, 0.028, 0.012, P.cream, 0)
  }
  function plant(
    p: T.Object3D,
    x: number,
    y: number,
    z: number,
    size: number,
    seed = 0,
    large = false,
  ) {
    const pot = s.group(p, x, y, z)
    pot.scale.setScalar(size)
    C(pot, 0, 0.25, 0, 0.31, 0.235, 0.49, seed % 2 ? P.cream : '#c98765')
    C(pot, 0, 0.49, 0, 0.326, 0.326, 0.085, seed % 2 ? '#ede2c0' : '#d79770')
    C(pot, 0, 0.533, 0, 0.286, 0.286, 0.018, '#685f45')
    const leafColors = ['#5e8a60', '#7fa36e', '#4e805c', '#9ab579']
    for (let i = 0; i < (large ? 13 : 8); i++) {
      const angle = i * 2.399 + seed,
        h = 0.74 + ((i * 7 + seed) % 11) * 0.054,
        len = 0.22 + ((i * 13 + seed) % 9) * 0.029
      const ex = Math.cos(angle) * len,
        ez = Math.sin(angle) * len
      R(pot, [0, 0.5, 0], [ex * 0.64, h, ez * 0.64], 0.016, '#718758')
      const leaf = O(
        pot,
        ex * 0.79,
        h + 0.106,
        ez * 0.79,
        large ? 0.237 : 0.158,
        0.47,
        0.073,
        leafColors[i % 4],
      )
      leaf.rotation.order = 'YXZ'
      leaf.rotation.y = Math.PI / 2 - angle
      leaf.rotation.x = 0.64 + ((i + seed) % 3) * 0.2
    }
    return pot
  }
  function mug(p: T.Object3D, x: number, y: number, z: number, color: string) {
    C(p, x, y + 0.09, z, 0.091, 0.073, 0.17, color)
    C(p, x, y + 0.176, z, 0.073, 0.073, 0.009, '#6a4f3c')
    s.ring(p, x + 0.098, y + 0.103, z, 0.049, 0.017, color)
  }
  function stool(
    p: T.Object3D,
    x: number,
    z: number,
    color: string,
    angle = 0,
  ) {
    const a = s.group(p, x, 0, z, angle)
    for (const dx of [-1, 1])
      for (const dz of [-1, 1])
        R(
          a,
          [dx * 0.22, 0.04, dz * 0.18],
          [dx * 0.16, 0.57, dz * 0.12],
          0.044,
          P.wood,
        )
    B(a, 0, 0.59, 0, 0.62, 0.16, 0.48, color, 0.072)
    for (const dx of [-1, 1])
      R(a, [dx * 0.208, 0.56, 0.14], [dx * 0.208, 1.02, 0.234], 0.034, P.wood)
    B(a, 0, 0.945, 0.214, 0.58, 0.24, 0.087, color, 0.04)
  }
  const extra=11.5, middle=-extra/2
  // A single illustrated oak floor holds board seams, irregular grain and contact shadows.
  B(g, 0, -0.39, middle, 19.56, 0.44, 14.37+extra, '#937e5e', 0.16)
  B(g, 0, -0.38, middle, 19.59, 0.058, 14.4+extra, '#8ca296', 0.023)
  B(g, 0, -0.18, middle, 19.63, 0.23, 14.46+extra, '#c89f70', 0.103)
  B(g, 0, -0.084, middle, 19.52, 0.16, 14.33+extra, '#e3c49a', 0.075)
  const floorMat = s.canvas(1664, 1216, (c) => {
    const w = 1664,
      h = 1216,
      rows = 64,
      plank = 248
    let seed = 73
    function rand() {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    c.fillStyle = '#c3a780'
    c.fillRect(0, 0, w, h)
    for (let r = 0; r < rows; r++)
      for (let i = -1; i < 9; i++) {
        const y = (r * h) / rows,
          l = i * plank + ((r % 3) * plank) / 3
        const v = Math.floor(rand() * 12)
        c.fillStyle =
          'rgb(' + (220 + v) + ',' + (192 + v) + ',' + (150 + v) + ')'
        c.fillRect(l + 1, y + 1, plank - 1.4, h / rows - 1.4)
        for (let j = 0; j < 6; j++) {
          const xx = l + rand() * plank,
            yy = y + 4 + rand() * (h / rows - 8)
          c.strokeStyle = 'rgba(129,92,57,.085)'
          c.lineWidth = 0.8
          c.beginPath()
          c.moveTo(xx, yy)
          c.bezierCurveTo(
            xx + 12,
            yy - 2,
            xx + 43,
            yy + 3,
            Math.min(l + plank, xx + 51),
            yy + 1,
          )
          c.stroke()
        }
      }
    function shade(x: number, z: number, rx: number, rz: number, a: number) {
      c.save()
      c.translate((x / 19.45 + 0.5) * w, ((z-middle) / (14.2+extra) + 0.5) * h)
      c.scale((rx * w) / 19.45, (rz * h) / (14.2+extra))
      const grad = c.createRadialGradient(0, 0, 0.02, 0, 0, 1)
      grad.addColorStop(0, 'rgba(76,62,43,' + a + ')')
      grad.addColorStop(0.52, 'rgba(76,62,43,' + a * 0.64 + ')')
      grad.addColorStop(1, 'rgba(76,62,43,0)')
      c.fillStyle = grad
      c.fillRect(-1, -1, 2, 2)
      c.restore()
    }
    for (const seat of seats) {
      shade(seat.x, seat.z, 0.59, 0.5, 0.28)
      if (seat.sign === 1) shade(seat.x, seat.benchZ, 1.75, 1.37, 0.3)
    }
    for(const seat of AI_SEATS){
      shade(seat.x,seat.z,.60,.51,.24)
      shade(seat.x,seat.benchZ,1.18,.78,.27)
    }
    for (const a of [
      [8.08, 1.55, 1.22, 2.2],
      [5.6, -2.65, 1.7, 1.3],
      [5.5, -5.94, 3.36, 1.15],
      [-4.32, 5.52, 1.3, 0.93],
      [8.57, -14.05, 0.74, 0.67],
    ])
      shade(a[0], a[1], a[2], a[3], 0.29)
    // Warm strips entering through the back glazing are painted beneath the furniture.
    for (let i = 0; i < 4; i++) {
      const x = 90 + i * 181
      const light = c.createLinearGradient(0, 38, 0, 486)
      light.addColorStop(0, 'rgba(255,248,201,.26)')
      light.addColorStop(1, 'rgba(255,245,199,0)')
      c.fillStyle = light
      c.beginPath()
      c.moveTo(x, 35)
      c.lineTo(x + 130, 35)
      c.lineTo(x + 365, 487)
      c.lineTo(x + 230, 487)
      c.fill()
    }
  })
  const floor = s.card(g, 0, 0.004, middle, 19.45, 14.2+extra, floorMat)
  floor.rotation.x = -Math.PI / 2
  hit('floor', 'floor', 0, -0.12, middle, 19.45, 0.23, 14.2+extra)
  // Cutaway walls with stepped mouldings, wainscot, sash windows and deep timber sills.
  B(g, 0, 1.58, -6.99-extra, 19.42, 3.37, 0.25, '#e8d9b8', 0.044)
  B(g, -9.59, 1.48, middle, 0.25, 3.17, 14.2+extra, '#e7cfaa', 0.044)
  B(g, 5.49, .61, -6.50, 5.86, 1.20, .10, '#a5b4a0', .018)
  B(g, 0, 0.43, -6.81-extra, 19.38, 0.86, 0.14, '#a2b99d', 0.018)
  B(g, -9.41, 0.43, middle, 0.15, 0.86, 14.02+extra, '#a2b99d', 0.018)
  for (const [y, h] of [
    [0.13, 0.19],
    [0.86, 0.09],
    [3.22, 0.105],
  ]) {
    B(g, 0, y, -6.76-extra, 19.48, h, 0.2, y > 3 ? '#c6ad85' : '#81a18c', 0.025)
    if (y < 3) B(g, -9.36, y, middle, 0.207, h, 14.07+extra, '#83a58d', 0.025)
  }
  B(g, -9.58, 3.05, middle, 0.31, 0.13, 14.18+extra, '#c6ad85', 0.03)
  s.card(g, -3.755, 1.964, -6.712-extra, 10.18, 1.92, art.window)
  for (let i = 0; i < 4; i++) {
    const x = -7.67 + i * 2.61,
      win = s.group(g, x, 1.95, -6.77-extra)
    B(win, 0, 0, 0, 2.58, 2.14, 0.081, '#8e9c81', 0.025)
    for (const dx of [-1.2, 0, 1.2])
      B(win, dx, 0, 0.09, dx === 0 ? 0.061 : 0.094, 2.01, 0.1, '#faf0d4', 0.013)
    for (const dy of [-0.94, 0.32, 0.98])
      B(
        win,
        0,
        dy,
        0.105,
        2.47,
        dy === 0.32 ? 0.056 : 0.09,
        0.12,
        '#faf0d4',
        0.009,
      )
    B(win, 0, -1.03, 0.12, 2.64, 0.125, 0.36, P.honey, 0.027)
  }
  // Picture rail and a large original screen print face the room.
  B(g, 4.16, 2.02, -6.78-extra, 1.63, 2.13, 0.11, P.wood, 0.034)
  s.card(g, 4.16, 2.02, -6.709-extra, 1.48, 1.98, art.art)
  B(g, -9.36, 1.79, -0.14, 0.13, 1.47, 3.05, P.wood, 0.042)
  s.card(g, -9.282, 1.79, -0.14, 2.88, 1.29, art.notice, Math.PI / 2)
  hit('board', 'board', -9.27, 1.79, -0.14, 0.3, 1.62, 3.18)
  B(g, -9.34, 2.03, 4.91, 0.12, 1.29, 1.02, P.wood, 0.026)
  s.card(g, -9.262, 2.03, 4.91, 0.91, 1.17, art.art, Math.PI / 2)
  const crest = s.group(g, -9.32, 2.17, -4.2, Math.PI / 2)
  B(crest, 0, 0, 0, 2.49, 0.52, 0.11, '#8c7959', 0.025)
  s.card(crest, 0, 0, 0.066, 2.39, 0.445, art.sign)
  // Tall bookcase with cloth binders and storage boxes.
  const shelf = s.group(g, -8.91, 0, 3.03, Math.PI / 2)
  B(shelf, 0, 0.95, -0.21, 1.84, 1.89, 0.11, P.wood, 0.023)
  for (const x of [-0.89, 0.89])
    B(shelf, x, 0.96, 0, 0.094, 1.95, 0.6, P.honey, 0.021)
  for (const y of [0.11, 0.67, 1.26, 1.87])
    B(shelf, 0, y, 0, 1.88, 0.089, 0.62, P.honey, 0.022)
  for (let i = 0; i < 9; i++)
    book(
      shelf,
      -0.73 + i * 0.17,
      0.92,
      0.025,
      0.13,
      0.39 + (i % 2) * 0.06,
      0.38,
      [P.coral, P.forest, P.pale, P.brass][i % 4],
      i === 8 ? -0.1 : 0,
    )
  for (let i = 0; i < 6; i++)
    book(
      shelf,
      -0.74 + i * 0.149,
      1.51,
      0.015,
      0.12,
      0.4,
      0.34,
      [P.teal, P.cream, P.peach][i % 3],
    )
  B(shelf, 0.49, 1.51, 0, 0.55, 0.37, 0.43, '#bd9c79')
  B(shelf, 0.49, 1.51, 0.225, 0.19, 0.075, 0.014, P.cream, 0)
  for (let j = 0; j < 2; j++) {
    B(shelf, -0.43 + j * 0.84, 0.38, 0, 0.73, 0.41, 0.47, '#9cb7a0')
    B(shelf, -0.43 + j * 0.84, 0.4, 0.239, 0.24, 0.046, 0.016, P.wood, 0)
  }
  plant(shelf, 0.45, 1.92, 0, 0.56, 2)
  plant(g, -8.81, 0, -4.85, 1.47, 3, true)
  plant(g, 8.57, 0, -14.05, 1.39, 6, true)
  // Desks, stationery and individually upholstered swivel chairs.
  const screens: T.Mesh[] = []
  const laptops = new Map<number, {
    material: T.MeshBasicMaterial
    wallpaper: T.Texture | null
    screenOff: boolean
  }>()
  const props: T.Group[] = []
  function chair(x: number, z: number, yaw: number, idx: number) {
    const a = s.group(g, x, 0, z, yaw)
    const upholstery = ['#518c83', '#83a879', '#6a9286', '#c77c64'][idx % 4]
    for (let i = 0; i < 5; i++) {
      const angle = (i * 2 * Math.PI) / 5,
        ex = Math.cos(angle) * 0.31,
        ez = Math.sin(angle) * 0.31
      R(a, [0, 0.18, 0], [ex, 0.094, ez], 0.029, P.coal)
      O(a, ex, 0.067, ez, 0.095, 0.117, 0.097, P.coal)
    }
    C(a, 0, 0.32, 0, 0.049, 0.047, 0.38, P.coal)
    B(a, 0, 0.52, 0, 0.65, 0.14, 0.61, upholstery, 0.067)
    R(a, [0, 0.54, -0.17], [0, 0.9, -0.34], 0.046, P.coal)
    const back = B(a, 0, 0.889, -0.326, 0.631, 0.447, 0.133, upholstery, 0.063)
    back.rotation.x = -0.091
    for (const dx of [-0.31, 0.31]) {
      R(a, [dx * 0.82, 0.5, 0], [dx, 0.735, 0.025], 0.021, P.coal)
      B(a, dx, 0.74, 0.018, 0.064, 0.054, 0.238, P.coal, 0.025)
    }
  }
  const screenModes = ['code', 'design', 'notes', 'sunset']
  seats.forEach((seat) => {
    const { x, benchZ: z, id, sign } = seat
    if (sign === 1) {
      const a = s.group(g, x, 0, z)
      for (const dx of [-1.04, 1.04]) {
        for (const dz of [-0.64, 0.64]) {
          B(a, dx, 0.452, dz, 0.094, 0.88, 0.094, '#7d9481', 0.024)
          B(a, dx, 0.06, dz, 0.109, 0.1, 0.109, '#686c5e', 0.017)
        }
        B(a, dx, 0.76, 0, 0.102, 0.115, 1.34, '#799383', 0.018)
      }
      B(a, 0, 0.854, 0, 2.47, 0.166, 1.71, P.wood, 0.067)
      B(a, 0, 0.923, 0, 2.48, 0.099, 1.725, '#e1b67e', 0.045)
      B(a, 0, 1.079, 0, 2.38, 0.208, 0.067, '#aec4aa', 0.023)
    }
    const station = s.group(g, x, 0, z, sign === 1 ? 0 : Math.PI)
    B(station, -0.08, 1.006, 0.244, 0.405, 0.043, 0.19, '#6a7971', 0.019)
    B(station, -0.08, 1.117, 0.217, 0.089, 0.22, 0.078, '#7c8980', 0.019)
    B(station, -0.08, 1.357, 0.195, 1.06, 0.604, 0.079, '#455d54', 0.037)
    const screen = s.card(
      scene,
      x - sign * 0.08,
      1.365,
      z + sign * 0.239,
      0.972,
      0.504,
      art.screens[screenModes[id % 4]],
      sign === 1 ? 0 : Math.PI,
    )
    screens.push(screen)
    B(station, -0.095, 0.987, 0.672, 0.703, 0.041, 0.238, '#737f71', 0.018)
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 8; col++)
        B(
          station,
          -0.393 + col * 0.084,
          1.011,
          0.602 + row * 0.062,
          0.065,
          0.014,
          0.043,
          '#e0dec5',
          0.003,
        )
    O(station, 0.405, 1.007, 0.662, 0.119, 0.068, 0.165, '#e7e2cc')
    if (id % 3 === 0) plant(station, -0.88, 0.98, 0.285, 0.38, id)
    else if (id % 3 === 1) mug(station, -0.81, 0.977, 0.365, P.coral)
    else {
      B(
        station,
        -0.85,
        0.991,
        0.32,
        0.34,
        0.034,
        0.4,
        P.teal,
        0.012,
      ).rotation.y = -0.13
      B(station, -0.85, 1.016, 0.32, 0.29, 0.014, 0.35, P.cream, 0).rotation.y =
        -0.13
    }
    if (id % 4 === 0) {
      const lamp = s.group(station, 0.84, 0.98, 0.245)
      C(lamp, 0, 0.02, 0, 0.14, 0.14, 0.042, P.forest)
      R(lamp, [0, 0.03, 0], [0, 0.53, 0], 0.021, P.forest)
      R(lamp, [0, 0.53, 0], [-0.146, 0.579, 0], 0.024, P.forest)
      C(lamp, -0.15, 0.52, 0, 0.065, 0.14, 0.15, P.pale)
    }
    chair(x, seat.z, seat.yaw, id)
    const p = s.group(
      scene,
      x + sign * 0.78,
      0.974,
      z + sign * 0.57,
      sign === 1 ? 0 : Math.PI,
    )
    props.push(p)
    hit('seat', String(id), x, 0.71, z + sign * 0.738, 2.45, 1.46, 1.37)
  })
  // The three assistants use a narrow window counter with individual laptops.
  // These desks never enter the twelve human monitor / ownership slots.
  const aiPlate=s.canvas(250,84,c=>{
    c.fillStyle='#486c65';c.fillRect(0,0,250,84)
    c.fillStyle='#e9c985';c.fillRect(9,10,57,64);c.fillStyle='#425f53'
    c.textAlign='center';c.font='bold 36px Arial';c.fillText('AI',37,56)
    c.fillStyle='#fff1cd';c.font='bold 29px "Microsoft YaHei",sans-serif';c.fillText('协作专席',156,53)
  })
  for(const [i,seat] of AI_SEATS.entries()){
    const table=s.group(g,seat.x,0,seat.benchZ)
    for(const side of [-1,1]){
      for(const depth of [-1,1])R(table,[side*.76,.065,depth*.402],[side*.73,.865,depth*.373],.047,'#80998a')
      B(table,side*.73,.21,0,.077,.075,.83,'#a0b1a0',.015)
    }
    B(table,0,.83,0,1.71,.126,.91,'#a7845d',.049)
    B(table,0,.91,0,1.83,.12,1.03,'#ddbd88',.056)
    B(table,0,.981,.23,.88,.043,.52,'#626a70',.019)
    B(table,0,1.006,.16,.75,.015,.24,'#394a4c',.006)
    for(let row=0;row<3;row++)for(let col=0;col<9;col++)B(table,-.313+col*.078,1.017,.086+row*.070,.060,.009,.048,'#babdb2',.003)
    B(table,0,1.007,.37,.243,.010,.137,'#aeb4ac',.005)
    const lid=s.group(table,0,1.003,-.015);lid.rotation.x=-.18
    B(lid,0,.26,0,.87,.52,.047,'#45575b',.022)
    // Keep a distinct material in the static batch: one colleague's screen can
    // lose power independently of the other laptops and all human monitors.
    const display = art.screens[['code','notes','design'][i]].clone()
    laptops.set(seat.id, { material:display, wallpaper:display.map, screenOff:false })
    s.card(lid,0,.262,.026,.785,.425,display)
    B(table,-.627,1.094,-.20,.40,.16,.043,'#486c65',.014)
    s.card(table,-.627,1.096,-.175,.37,.120,aiPlate)
    if(i===1)mug(table,.626,.976,-.06,'#cd927c')
    else plant(table,.65,.975,-.13,.36,i+3)
    chair(seat.x,seat.z,seat.yaw,seat.id)
    hit('ai-seat',String(seat.id),seat.x,.68,seat.benchZ+.29,1.83,1.39,1.49)
  }
  // Coffee counter, glazed upper cabinets, espresso maker, water cooler and tiled splashback.
  const counter = s.group(g, 5.54, 0, -5.99)
  B(counter, 0, 0.54, 0, 5.75, 1.07, 0.98, '#6d9d8b', 0.053)
  B(counter, 0, 1.092, 0, 5.86, 0.13, 1.09, '#f6e6c8', 0.048)
  for (let i = 0; i < 6; i++) {
    const x = -2.35 + i * 0.94
    B(counter, x, 0.56, 0.503, 0.864, 0.88, 0.042, '#8db49b', 0.025)
    B(counter, x + 0.286, 0.77, 0.546, 0.124, 0.046, 0.059, P.brass, 0.018)
  }
  for (let i = 0; i < 2; i++) {
    B(counter, 1.05 + i * 0.97, 1.33, -0.29, 0.94, 0.36, 0.36, '#a4b89d', 0.037)
    B(
      counter,
      1.05 + i * 0.97,
      1.33,
      -0.095,
      0.77,
      0.25,
      0.036,
      '#d5d8b8',
      0.017,
    )
    B(counter, 1.35 + i * 0.97, 1.33, -0.065, 0.04, 0.11, 0.035, P.brass, 0.012)
  }
  const espresso = s.group(counter, -1.62, 1.16, 0.025)
  B(espresso, 0, 0.3, 0, 0.77, 0.6, 0.57, '#548c7c', 0.075)
  B(espresso, 0, 0.32, 0.277, 0.606, 0.312, 0.032, '#505e50', 0.015)
  B(espresso, 0, 0.05, 0.34, 0.77, 0.085, 0.31, '#80a08c', 0.025)
  B(espresso, 0, 0.452, 0.33, 0.45, 0.095, 0.15, P.cream, 0.029)
  C(espresso, 0, 0.37, 0.37, 0.039, 0.045, 0.1, P.coal)
  mug(espresso, 0, 0.091, 0.375, P.cream)
  for (const dx of [-0.2, 0.22])
    O(espresso, dx, 0.514, 0.292, 0.072, 0.072, 0.035, P.brass)
  for (let i = 0; i < 3; i++)
    mug(counter, -0.68 + i * 0.29, 1.163, 0.11, i % 2 ? P.cream : P.peach)
  B(counter, 0.84, 1.165, 0.019, 0.84, 0.036, 0.54, '#83998a', 0.015)
  B(counter, 0.84, 1.189, 0.02, 0.63, 0.019, 0.37, '#637d70', 0.008)
  R(counter, [0.85, 1.18, -0.245], [0.85, 1.52, -0.245], 0.026, P.coal)
  R(counter, [0.85, 1.52, -0.245], [0.85, 1.52, 0.008], 0.027, P.coal)
  plant(counter, 2.34, 1.162, -0.09, 0.52, 4)
  const water = s.group(g, 8.63, 0, -4.44)
  B(water, 0, 0.56, 0, 0.66, 1.12, 0.59, P.cream, 0.072)
  B(water, 0, 0.68, 0.29, 0.42, 0.31, 0.037, '#a8b9a1')
  C(water, 0, 1.41, 0, 0.248, 0.208, 0.53, '#abcac2')
  C(water, 0, 1.7, 0, 0.217, 0.247, 0.065, '#b9d3c7')
  hit('coffee', 'coffee', 5.62, 0.82, -5.91, 5.89, 1.8, 1.48)
  const dining = s.group(g, 5.61, 0, -2.66)
  for (const dx of [-0.84, 0.84])
    for (const dz of [-0.42, 0.42])
      R(dining, [dx, 0.06, dz], [dx * 0.85, 0.9, dz * 0.8], 0.06, P.wood)
  B(dining, 0, 0.935, 0, 2.35, 0.14, 1.35, '#d5a66e', 0.066)
  for (const dx of [-0.6, 0.6])
    for (const dz of [-1, 1])
      stool(
        dining,
        dx,
        dz * 0.98,
        dz === 1 ? P.pale : P.peach,
        dz === 1 ? 0 : Math.PI,
      )
  B(dining, 0, 1.012, 0, 0.51, 0.023, 1.31, '#8eaa91', 0.009)
  plant(dining, 0, 1.027, 0, 0.52, 4)
  mug(dining, -0.76, 1.006, 0.31, P.cream)
  mug(dining, 0.76, 1.006, -0.24, P.teal)
  hit('lunch', 'lunch', 5.61, 0.59, -2.66, 2.56, 1.23, 2.26)
  // Woven lounge rug and rounded sofa with individual piping, cushions and turned feet.
  const rug = s.canvas(420, 580, (c) => {
    c.fillStyle = '#a9775a'
    c.fillRect(0, 0, 420, 580)
    c.fillStyle = '#dda780'
    c.fillRect(9, 10, 402, 560)
    c.strokeStyle = '#edca98'
    c.lineWidth = 7
    c.strokeRect(21, 23, 378, 534)
    for (const y of [43, 59, 510, 526]) {
      c.fillStyle = y % 2 ? '#b9785a' : '#efc497'
      c.fillRect(24, y, 372, 6)
    }
    for (let i = 0; i < 4; i++) {
      c.strokeStyle = ['#e4b88c', '#edc597', '#c88f6d', '#e9bd8f'][i]
      c.lineWidth = 5
      c.beginPath()
      c.moveTo(52 + i * 12, 325)
      c.bezierCurveTo(
        52 + i * 12,
        85 + i * 13,
        368 - i * 12,
        85 + i * 13,
        368 - i * 12,
        325,
      )
      c.stroke()
    }
    for (let y = 36; y < 552; y += 7) {
      c.strokeStyle = '#f3d4a628'
      c.lineWidth = 1
      c.beginPath()
      c.moveTo(26, y)
      c.lineTo(394, y)
      c.stroke()
    }
  })
  const carpet = s.card(g, 6.23, 0.018, 1.94, 4.81, 5.4, rug)
  carpet.rotation.x = -Math.PI / 2
  function sofa(
    x: number,
    z: number,
    angle: number,
    count: number,
    color: string,
  ) {
    const a = s.group(g, x, 0, z, angle),
      width = count * 0.83 + 0.32
    for (const dx of [-1, 1])
      for (const dz of [-1, 1])
        C(
          a,
          dx * (width / 2 - 0.19),
          0.155,
          dz * 0.36,
          0.063,
          0.049,
          0.27,
          P.wood,
        )
    B(a, 0, 0.405, 0, width, 0.39, 1.09, color, 0.14)
    B(a, 0, 0.83, -0.438, width, 0.83, 0.258, color, 0.117)
    for (let i = 0; i < count; i++) {
      const xx = (i - (count - 1) / 2) * 0.83
      B(a, xx, 0.626, 0.07, 0.81, 0.22, 0.77, color, 0.098)
      const back = B(a, xx, 0.91, -0.31, 0.811, 0.58, 0.205, color, 0.095)
      back.rotation.x = -0.11
      O(a, xx, 0.95, -0.196, 0.046, 0.046, 0.026, '#507f6e')
    }
    for (const dx of [-1, 1])
      B(
        a,
        dx * (width / 2 - 0.084),
        0.7,
        0.038,
        0.205,
        0.435,
        1.01,
        color,
        0.09,
      )
    const cushion = B(
      a,
      -width * 0.23,
      0.82,
      -0.055,
      0.4,
      0.37,
      0.125,
      count === 1 ? '#f5ce91' : '#efb18b',
      0.058,
    )
    cushion.rotation.z = 0.22
  }
  sofa(8.08, 1.59, -Math.PI / 2, 3, '#5a9685')
  sofa(6.05, 0.24, 0.29, 1, '#cc896b')
  const coffeeTable = s.group(g, 5.5, 0, 2.04)
  for (const dx of [-0.55, 0.55])
    for (const dz of [-0.257, 0.257])
      R(coffeeTable, [dx, 0.042, dz], [dx * 0.8, 0.455, dz * 0.8], 0.04, P.wood)
  B(coffeeTable, 0, 0.482, 0, 1.7, 0.123, 0.9, '#c59766', 0.061)
  B(
    coffeeTable,
    -0.36,
    0.572,
    0.01,
    0.55,
    0.069,
    0.38,
    P.forest,
    0.021,
  ).rotation.y = 0.12
  B(
    coffeeTable,
    -0.31,
    0.625,
    0.006,
    0.46,
    0.042,
    0.32,
    P.peach,
    0.015,
  ).rotation.y = 0.25
  C(coffeeTable, 0.35, 0.56, 0.04, 0.151, 0.151, 0.026, '#e4c087')
  mug(coffeeTable, 0.35, 0.578, 0.04, P.cream)
  plant(g, 7.69, 0, 4.57, 1.43, 4, true)
  hit('lounge', 'lounge', 6.72, 0.6, 1.65, 4.2, 1.45, 3.64)
  const readingLamp = s.group(g, 8.22, 0, -0.46)
  C(readingLamp, 0, 0.07, 0, 0.29, 0.32, 0.12, P.forest)
  R(readingLamp, [0, 0.1, 0], [0, 1.75, 0], 0.041, P.brass)
  C(readingLamp, 0, 1.76, 0, 0.2, 0.41, 0.46, '#f3ce92', 28)
  const flip = s.group(g, -7.15, 0, 5.55, 0.3)
  R(flip, [-0.45, 0.04, 0.17], [-0.27, 1.74, 0], 0.037, P.wood)
  R(flip, [0.45, 0.04, 0.17], [0.27, 1.74, 0], 0.037, P.wood)
  R(flip, [0, 0.04, -0.48], [0, 1.58, 0], 0.04, P.wood)
  B(flip, 0, 1.27, 0, 0.95, 1.08, 0.06, P.wood, 0.022)
  B(flip, 0, 1.28, 0.041, 0.86, 0.98, 0.026, P.snow, 0.011)
  for (let i = 0; i < 3; i++) {
    B(
      flip,
      -0.21 + i * 0.21,
      1.18 + i * 0.062,
      0.061,
      0.13,
      0.26 + i * 0.11,
      0.015,
      [P.teal, P.brass, P.coral][i],
      0.006,
    )
  }
  B(flip, 0, 1.62, 0.067, 0.54, 0.048, 0.016, P.forest, 0)
  B(flip, 0, 1.82, 0, 0.56, 0.074, 0.11, P.coal, 0.022)
  const meeting = s.group(g, -4.32, 0, 5.5)
  C(meeting, 0, 0.13, 0, 0.35, 0.45, 0.17, P.forest)
  C(meeting, 0, 0.48, 0, 0.102, 0.133, 0.64, P.forest)
  const table = C(meeting, 0, 0.861, 0, 0.79, 0.79, 0.132, P.honey, 36)
  table.scale.x = 1.27
  stool(meeting, -0.14, 0.98, P.teal, 0)
  stool(meeting, 0.84, -0.52, P.pale, 2.25)
  B(meeting, -0.27, 0.951, 0, 0.49, 0.04, 0.37, P.peach, 0.016).rotation.y =
    -0.26
  mug(meeting, 0.28, 0.927, 0.04, P.cream)
  hit('meeting', 'meeting', -4.32, 0.6, 5.52, 2.32, 1.22, 1.87)
  // Brass direction plate is embedded in the entrance mat.
  const mat = s.canvas(430, 140, (c) => {
    c.fillStyle = '#507e6b'
    c.fillRect(0, 0, 430, 140)
    c.strokeStyle = '#a8b998'
    c.lineWidth = 4
    c.strokeRect(10, 10, 410, 120)
    c.fillStyle = '#f1dfaf'
    c.textAlign = 'center'
    c.font = 'bold 60px Arial'
    c.fillText('EXIT  →', 215, 92)
  })
  const runner = s.card(g, 1.74, 0.022, 6.18, 2.35, 0.79, mat)
  runner.rotation.x = -Math.PI / 2
  // A freestanding enamel station sign makes an actual threshold visible from across the room.
  const gate = s.group(g, 1.74, 0, 6.38)
  for (const x of [-1.17, 1.17]) {
    C(gate, x, 0.082, 0, 0.127, 0.155, 0.16, P.forest)
    C(gate, x, 1.22, 0, 0.043, 0.052, 2.29, P.brass)
    C(gate, x, 2.33, 0, 0.08, 0.08, 0.099, P.forest)
  }
  B(gate, 0, 2.385, 0.002, 2.57, 0.46, 0.157, '#3b715f', 0.077)
  const sign = s.canvas(640, 100, (c) => {
    c.fillStyle = '#326d57'
    c.fillRect(0, 0, 640, 100)
    c.fillStyle = '#fac278'
    c.fillRect(13, 13, 74, 74)
    c.strokeStyle = '#356c56'
    c.lineCap = 'round'
    c.lineWidth = 9
    c.beginPath()
    c.moveTo(29, 52)
    c.lineTo(65, 52)
    c.moveTo(49, 36)
    c.lineTo(65, 52)
    c.lineTo(49, 68)
    c.stroke()
    c.fillStyle = '#fff3d3'
    c.font = 'bold 53px Arial'
    c.fillText('OFF  DUTY', 108, 69)
    c.fillStyle = '#edab78'
    c.fillRect(445, 25, 4, 50)
    c.fillStyle = '#fff1ca'
    c.font = 'bold 32px Arial'
    c.fillText('下班口', 478, 63)
  })
  s.card(gate, 0, 2.386, 0.087, 2.43, 0.37, sign)
  // Keep the opening pickable for real people standing beneath the sign.
  hit('exit','exit',1.74,2.385,6.38,2.57,.46,.18)
  hit('exit','exit',1.74,.045,6.18,2.35,.08,.79)
  for(const dx of [-1.17,1.17])hit('exit','exit',1.74+dx,1.17,6.38,.13,2.34,.13)
  // Analog station clock above the dining side.
  const clock = s.group(g, 7.12, 2.71, -6.68-extra)
  const face = C(clock, 0, 0, 0, 0.38, 0.38, 0.096, P.forest, 36)
  face.rotation.x = Math.PI / 2
  const disc = C(clock, 0, 0, 0.058, 0.319, 0.319, 0.032, P.cream, 36)
  disc.rotation.x = Math.PI / 2
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6,
      tick = B(
        clock,
        Math.sin(angle) * 0.262,
        Math.cos(angle) * 0.262,
        0.084,
        0.019,
        0.052,
        0.015,
        P.forest,
        0,
      )
    tick.rotation.z = -angle
  }
  R(clock, [0, 0, 0.104], [-0.139, 0.121, 0.104], 0.014, P.ink)
  R(clock, [0, 0, 0.104], [0.151, 0.174, 0.104], 0.01, P.coral)
  const extension=buildExtension(s,g,scene,hit)
  const updateSigns=wayfinder(s,g,'office',hit)
  s.batch(g)
  let revision = 0
  const requestedPower=Array<boolean>(seats.length).fill(true)
  const unplugged=Array<boolean>(seats.length).fill(false)
  const sleepingScreen=s.canvas(160,90,c=>{
    c.fillStyle='#263532';c.fillRect(0,0,160,90)
    c.fillStyle='#b48853';c.fillRect(146,79,5,3)
  })
  let lightMode: 'day' | 'dusk' | 'night' | undefined
  function dress(seat: number, decor: Record<string, unknown> = {}, role = '') {
    if (!props[seat]) return
    const p = props[seat],
      key = JSON.stringify([decor, role])
    if (p.userData.key === key) return
    revision++
    p.userData.key = key
    p.clear()
    const style = String(
      decor.screen ??
        (/设计|design/i.test(role)
          ? 'design'
          : /程序|开发|code/i.test(role)
            ? 'code'
            : screenModes[seat % 4]),
    )
    p.userData.screen = style
    refreshPower(seat)
    if (decor.ornament === 'cactus') {
      plant(p, 0, 0, 0, 0.38, 1)
    }
    if (decor.ornament === 'duck') {
      O(p, 0, 0.102, 0, 0.26, 0.19, 0.25, '#e3b859')
      O(p, 0.026, 0.214, 0.034, 0.16, 0.15, 0.16, '#e8bd59')
      O(p, 0.04, 0.203, 0.119, 0.084, 0.044, 0.066, P.coral)
      O(p, 0.081, 0.234, 0.087, 0.023, 0.023, 0.023, P.coal)
    }
    if (decor.pet === 'cat') {
      const cat = s.group(p, 0.27, 0, -0.12, -0.4)
      O(cat, 0, 0.155, 0, 0.25, 0.3, 0.25, P.peach)
      O(cat, 0, 0.322, 0.034, 0.236, 0.205, 0.214, P.peach)
      for (const dx of [-1, 1]) {
        const ear = C(cat, dx * 0.075, 0.425, 0.031, 0, 0.062, 0.13, P.peach, 3)
        ear.rotation.z = -dx * 0.18
        O(cat, dx * 0.052, 0.332, 0.13, 0.023, 0.026, 0.023, P.ink)
      }
      const tail = O(cat, 0.124, 0.142, -0.061, 0.075, 0.25, 0.082, P.honey)
      tail.rotation.z = -0.42
    }
  }
  function refreshPower(seat: number) {
    if (!screens[seat]) return
    const style = props[seat].userData.screen || screenModes[seat % 4]
    const material = !requestedPower[seat]?s.material('#4c5550'):unplugged[seat]?sleepingScreen:art.screens[style]||art.screens.notes
    if (screens[seat].material !== material) {
      screens[seat].material = material
      revision++
    }
  }
  function powered(seat:number,on:boolean){
    if(!screens[seat])return
    requestedPower[seat]=on;refreshPower(seat)
  }
  function disrupt(seat:number,off:boolean){
    const laptop=laptops.get(seat)
    if(laptop){
      if(laptop.screenOff===off)return
      laptop.screenOff=off
      laptop.material.map=off?sleepingScreen.map:laptop.wallpaper
      laptop.material.needsUpdate=true
      revision++
      return
    }
    if(!screens[seat]||unplugged[seat]===off)return
    unplugged[seat]=off;revision++;refreshPower(seat)
  }
  function lighting(mode: 'day' | 'dusk' | 'night') {
    if (lightMode === mode) return
    lightMode = mode
    revision++
    art.window.map = art.windowMaps[mode]
    floorMat.color.set(
      mode === 'night' ? '#929eb1' : mode === 'dusk' ? '#f1c7a9' : '#ffffff',
    )
    rug.color.set(
      mode === 'night' ? '#a1a6b2' : mode === 'dusk' ? '#f1d1b6' : '#ffffff',
    )
  }
  return {
    updateSigns,
    extension,
    tick:extension.tick,
    get revision() { return revision+extension.revision },
    colliders,
    dress,
    powered,
    disrupt,
    monitorPower:()=>requestedPower.map((on,i)=>on&&!unplugged[i]?'1':'0').join(''),
    aiMonitorPower:()=>AI_SEATS.map(s=>laptops.get(s.id)?.screenOff?'0':'1').join(''),
    screenOffSeats:()=>[...unplugged.flatMap((off,i)=>off?[i]:[]),...AI_SEATS.filter(s=>laptops.get(s.id)?.screenOff).map(s=>s.id)].join(','),
    lighting,
    bounds: roomBounds,
    dispose() {
      for(const laptop of laptops.values())laptop.material.dispose()
      pickGeometry.dispose()
      pickMaterial.dispose()
    },
  }
}
