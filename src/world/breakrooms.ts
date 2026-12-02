import * as T from 'three'
import { entranceForSeat } from '../../shared/ai-office.mjs'
import { Studio } from './model'
import {
  createNavigation,
  exitPoint,
  type Obstacle,
  type Point,
} from './navigation'

export type SpaceId = 'office' | 'pantry' | 'arcade'
type BreakSpace = Exclude<SpaceId, 'office'>
const bounds = { left: -7.53, right: 7.53, back: -6.75, front: 6.75 }
const cabinetX = [-5.66, -3.92, -2.18, -0.44]
const teaTables = [-0.5, 2.6]
const portalBases = [{ x: 3.95, z: 5.72, w: 0.45, d: 0.44 }]
const pantryObstacles: Obstacle[] = [
  { x: 0.95, z: -4.57, w: 10.0, d: 1.39 },
  { x: 3.65, z: -6.07, w: 5.72, d: 0.78 },
  { x: -6.68, z: 0.98, w: 1.05, d: 5.56 },
  ...teaTables.map((z) => ({ x: -4.98, z, w: 1.49, d: 1.35 })),
  ...teaTables.map((z) => ({ x: -3.85, z, w: 0.6, d: 0.69 })),
  { x: -0.55, z: -0.2, w: 2.44, d: 1.43 },
  { x: 5.43, z: 1.88, w: 1.25, d: 3.17 },
  { x: 3.79, z: 1.81, w: 1.18, d: 0.84 },
  { x: -6.53, z: 5.27, w: 0.78, d: 0.77 },
  { x: 6.71, z: -4.41, w: 0.67, d: 0.71 },
  ...portalBases,
  { x: -5.8, z: -5.52, w: 1.39, d: 0.68 },
  { x: -5.21, z: 4.92, w: 1.08, d: 0.61 },
]
const arcadeObstacles: Obstacle[] = [
  ...cabinetX.map((x) => ({ x, z: -4.51, w: 1.51, d: 1.73 })),
  { x: 4.49, z: -4.48, w: 2.44, d: 1.86 },
  { x: -4.66, z: -0.53, w: 3.66, d: 0.79 },
  { x: 5.55, z: 2.06, w: 1.18, d: 2.82 },
  { x: 3.94, z: 2.14, w: 1.12, d: 0.84 },
  { x: 6.74, z: -0.59, w: 0.71, d: 0.73 },
  ...portalBases,
  { x: -0.12, z: 0.78, w: 2.49, d: 1.43 },
  { x: 1.84, z: -5.06, w: 0.76, d: 0.75 },
]
export const breakFacilities: Record<BreakSpace, Record<string, Point>> = {
  pantry: {
    coffee: { x: 2.34, z: -3.51 },
    lunch: { x: -4.79, z: 1.08 },
    board: { x: -3.47, z: -3.5 },
    lounge: { x: 4.37, z: 3.46 },
    exit: exitPoint,
  },
  arcade: {
    game: { x: -2.18, z: -3.4 },
    ...Object.fromEntries(
      cabinetX.map((x, i) => ['game:' + i, { x, z: -3.4 }]),
    ),
    'game:claw': { x: 4.49, z: -3.27 },
    'game:air': { x: -0.12, z: 1.82 },
    'game:dance': { x: -4.66, z: 1.85 },
    lounge: { x: 4.34, z: 3.65 },
    exit: exitPoint,
  },
}
export const breakNavigation = {
  pantry: createNavigation(pantryObstacles, bounds),
  arcade: createNavigation(arcadeObstacles, bounds),
}
export function spawnPoint(seat: number) {
  return entranceForSeat(seat)
}
function letter(
  s: Studio,
  title: string,
  sub: string,
  background: string,
  foreground: string,
) {
  return s.canvas(640, 200, (c) =>
    paintLetter(c, title, sub, background, foreground),
  )
}
function paintLetter(
  c: CanvasRenderingContext2D,
  title: string,
  sub: string,
  background: string,
  foreground: string,
) {
  c.fillStyle = background
  c.fillRect(0, 0, 640, 200)
  c.strokeStyle = foreground
  c.lineWidth = 3
  c.strokeRect(12, 12, 616, 176)
  c.fillStyle = foreground
  c.textAlign = 'center'
  c.font = 'bold 75px "Microsoft YaHei", sans-serif'
  c.fillText(title, 320, 106, 576)
  c.font = 'bold 26px Arial'
  c.fillText(sub, 320, 155, 577)
}
type AddHit = (
  kind: string,
  id: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
) => void
export function wayfinder(
  s: Studio,
  parent: T.Group,
  space: SpaceId,
  hit: AddHit,
) {
  const x = 3.95,
    z = 5.72,
    p = s.group(parent, x, 0, z, -0.08)
  s.cyl(p, 0, 0.08, 0, 0.2, 0.24, 0.16, '#82674f')
  s.cyl(p, 0, 0.91, 0, 0.047, 0.059, 1.66, '#a88857')
  const list = (['office', 'pantry', 'arcade'] as SpaceId[]).filter(
    (v) => v !== space,
  )
  const signs = {
    office: ['办公区', 'STUDIO', '#497762'],
    pantry: ['茶水间', 'CAFE', '#ab6a4b'],
    arcade: ['游戏厅', 'ARCADE', '#685687'],
  } as const
  const cards = list.map((v, i) => {
    const y = 1.7 - i * 0.44,
      [title, sub, tone] = signs[v]
    s.box(p, 0.11, y, 0, 1.76, 0.41, 0.12, tone, 0.055)
    const graphic = letter(s, title + '  ›', sub, tone, '#fff3ce')
    s.card(p, 0.11, y, 0.066, 1.65, 0.344, graphic)
    hit('portal', v, x + 0.11, y, z, 1.82, 0.42, 0.19)
    return { v, title: String(title), graphic, sub, tone }
  })
  return (names: Record<string, string | undefined>) => {
    let changed = false
    for (const card of cards) {
      const title = names[card.v]?.trim() || signs[card.v][0]
      if (title === card.title) continue
      const texture = card.graphic.map!,
        c = (texture.image as HTMLCanvasElement).getContext('2d')!
      paintLetter(c, title + '  ›', card.sub, card.tone, '#fff3ce')
      texture.needsUpdate = true
      card.title = title
      changed = true
    }
    return changed
  }
}
export function buildBreakRoom(s: Studio, scene: T.Scene, space: BreakSpace) {
  const pantry = space === 'pantry',
    g = s.group(scene),
    B = s.box.bind(s),
    O = s.oval.bind(s),
    C = s.cyl.bind(s),
    R = s.rod.bind(s)
  const colliders: T.Mesh[] = [],
    pickGeometry = new T.BoxGeometry(1, 1, 1),
    pickMaterial = new T.MeshBasicMaterial({ visible: false })
  const screenAnimations: ((time: number) => void)[] = []
  const hit: AddHit = (kind, id, x, y, z, w, h, d) => {
    const mesh = new T.Mesh(pickGeometry, pickMaterial)
    mesh.position.set(x, y, z)
    mesh.scale.set(w, h, d)
    mesh.userData.hit = { kind, id }
    scene.add(mesh)
    colliders.push(mesh)
  }
  function plant(
    x: number,
    z: number,
    size: number,
    p: T.Object3D = g,
    base = 0,
  ) {
    const a = s.group(p, x, base, z)
    a.scale.setScalar(size)
    C(a, 0, 0.23, 0, 0.31, 0.22, 0.46, pantry ? '#a96f52' : '#9082a0')
    C(a, 0, 0.47, 0, 0.32, 0.32, 0.065, pantry ? '#d89a6f' : '#b297b1')
    for (let i = 0; i < 9; i++) {
      const ang = i * 2.4,
        dx = Math.cos(ang) * (0.2 + (i % 3) * 0.1),
        dz = Math.sin(ang) * (0.2 + (i % 3) * 0.1),
        dy = 0.79 + (i % 4) * 0.14
      R(a, [0, 0.48, 0], [dx * 0.74, dy, dz * 0.74], 0.014, '#6c8b65')
      const leaf = O(
        a,
        dx * 0.78,
        dy + 0.085,
        dz * 0.78,
        0.21,
        0.46,
        0.081,
        ['#528568', '#709473', '#91a66d'][i % 3],
      )
      leaf.rotation.order = 'YXZ'
      leaf.rotation.y = Math.PI / 2 - ang
      leaf.rotation.x = 0.72
    }
  }
  function poster(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    material: T.Material,
    yaw = 0,
  ) {
    const frame = s.group(g, x, y, z, yaw)
    B(
      frame,
      0,
      0,
      0,
      w + 0.13,
      h + 0.13,
      0.09,
      pantry ? '#ad815a' : '#786486',
      0.04,
    )
    s.card(frame, 0, 0, 0.054, w, h, material)
  }
  function cup(
    p: T.Object3D,
    x: number,
    y: number,
    z: number,
    color: string,
    scale = 1,
  ) {
    const a = s.group(p, x, y, z)
    a.scale.setScalar(scale)
    C(a, 0, 0.112, 0, 0.115, 0.088, 0.21, color)
    C(a, 0, 0.219, 0, 0.094, 0.094, 0.009, '#72543d')
    s.ring(a, 0.117, 0.126, 0, 0.061, 0.016, color)
  }
  const tile = s.canvas(1536, 1376, (c) => {
    c.fillStyle = pantry ? '#d5bba0' : '#3e3c5a'
    c.fillRect(0, 0, 1536, 1376)
    const nx = pantry ? 22 : 24,
      ny = pantry ? 20 : 22,
      w = 1536 / nx,
      h = 1376 / ny
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        c.fillStyle = pantry
          ? (i + j) % 2
            ? '#eed4af'
            : '#f6e5c5'
          : ['#55516f', '#514d69', '#58516c'][(i + j) % 3]
        c.fillRect(i * w + 1, j * h + 1, w - 2, h - 2)
        if (pantry && (i + j) % 4 === 0) {
          c.fillStyle = '#bfa988'
          c.beginPath()
          c.moveTo(i * w + w * 0.5, j * h + 3)
          c.lineTo(i * w + w * 0.62, j * h + h * 0.16)
          c.lineTo(i * w + w * 0.5, j * h + h * 0.28)
          c.lineTo(i * w + w * 0.38, j * h + h * 0.16)
          c.fill()
        }
        if (!pantry && (i * 5 + j) % 7 === 0) {
          c.fillStyle = i % 2 ? '#a699bf' : '#82a4aa'
          c.fillRect(i * w + 22, j * h + 20, 4, 14)
          c.fillRect(i * w + 17, j * h + 25, 14, 4)
        }
      }
    if (!pantry) {
      c.strokeStyle = '#b785a8'
      c.lineWidth = 5
      c.strokeRect(55, 54, 1426, 1268)
      c.strokeStyle = '#8faeae'
      c.lineWidth = 2
      c.strokeRect(67, 66, 1402, 1244)
    }
  })
  B(g, 0, -0.4, 0, 15.77, 0.46, 14.4, pantry ? '#a5805e' : '#524763', 0.16)
  B(g, 0, -0.18, 0, 15.82, 0.22, 14.43, pantry ? '#bf9872' : '#88719d', 0.085)
  B(g, 0, -0.061, 0, 15.68, 0.13, 14.28, pantry ? '#e2c398' : '#736381', 0.06)
  const floor = s.card(g, 0, 0.009, 0, 15.48, 14.1, tile)
  floor.rotation.x = -Math.PI / 2
  hit('floor', 'floor', 0, -0.091, 0, 15.48, 0.19, 14.1)
  B(g, 0, 1.71, -6.99, 15.61, 3.56, 0.23, pantry ? '#d9c5a5' : '#514965', 0.04)
  B(g, -7.71, 1.6, 0, 0.24, 3.36, 14.1, pantry ? '#dfcba9' : '#59506d', 0.04)
  for (const [y, h] of [
    [0.36, 0.72],
    [0.79, 0.09],
    [3.39, 0.115],
  ]) {
    B(
      g,
      0,
      y,
      -6.84,
      15.59,
      h,
      0.14,
      pantry ? (y < 1 ? '#8fa68c' : '#bc966c') : y < 1 ? '#77708b' : '#ae91b3',
      0.018,
    )
    if (y < 3.39)
      B(g, -7.56, y, 0, 0.145, h, 14.04, pantry ? '#8fa68c' : '#77708b', 0.018)
  }
  if (pantry) {
    // A café counter with a striped fabric awning, steam wands and a glass pastry case.
    const bar = s.group(g, 0.95, 0, -4.57)
    B(bar, 0, 0.54, 0, 9.98, 1.08, 1.32, '#779383', 0.085)
    B(bar, 0, 1.102, 0, 10.12, 0.13, 1.46, '#ead1a9', 0.06)
    for (let i = 0; i < 23; i++)
      B(
        bar,
        -4.72 + i * 0.429,
        0.57,
        0.675,
        0.068,
        0.84,
        0.055,
        '#95aa8f',
        0.018,
      )
    B(bar, 0, 0.16, 0.706, 9.7, 0.076, 0.065, '#c9a06b', 0.015)
    for (let i = 0; i < 15; i++) {
      const awning = s.group(g, -4.21 + i * 0.72, 3.18, -6.29)
      awning.rotation.x = 0.14
      B(awning, 0, 0, 0, 0.72, 0.08, 1.12, i % 2 ? '#eed8ad' : '#ba785b', 0.015)
      B(
        awning,
        0,
        -0.12,
        0.53,
        0.72,
        0.25,
        0.084,
        i % 2 ? '#eed8ad' : '#ba785b',
        0.039,
      )
    }
    poster(
      0.86,
      3.0,
      -5.66,
      3.53,
      0.65,
      letter(s, '茶水间', 'SLOW BREW COFFEE', '#476a55', '#f8e7b7'),
    )
    const menu = s.canvas(390, 330, (c) => {
      c.fillStyle = '#405b4d'
      c.fillRect(0, 0, 390, 330)
      c.fillStyle = '#fff1c6'
      c.font = 'bold 50px Arial'
      c.fillText('TODAY', 24, 64)
      ;['拿铁    01', '茉莉茶  02', '可颂    03'].forEach((v, i) => {
        c.font = '34px Microsoft YaHei'
        c.fillText(v, 24, 136 + i * 65)
        c.fillRect(24, 151 + i * 65, 334, 2)
      })
    })
    poster(-3.22, 2.1, -6.77, 1.99, 1.72, menu)
    const coffee = s.group(bar, 1.49, 1.168, -0.02)
    B(coffee, 0, 0.49, -0.08, 1.47, 0.95, 0.79, '#527c68', 0.1)
    B(coffee, 0, 0.47, 0.311, 1.23, 0.5, 0.055, '#344e44', 0.022)
    B(coffee, 0, 0.08, 0.47, 1.49, 0.115, 0.49, '#9aaf91', 0.035)
    B(coffee, 0, 0.73, 0.38, 1.22, 0.15, 0.17, '#e4cea5', 0.038)
    for (const side of [-1, 1]) {
      C(coffee, side * 0.31, 0.59, 0.44, 0.061, 0.067, 0.16, '#5c6556')
      cup(coffee, side * 0.31, 0.14, 0.46, '#f5e3c1')
      O(coffee, side * 0.51, 0.83, 0.323, 0.103, 0.103, 0.041, '#d9ad6c')
    }
    const caseBox = s.group(bar, -2.66, 1.16, 0)
    B(caseBox, 0, 0.12, 0, 2.46, 0.22, 1.06, '#ad7c5b', 0.06)
    B(caseBox, 0, 0.81, 0, 2.44, 0.09, 1.02, '#e7d6b4', 0.038)
    for (const dx of [-1.15, 1.15])
      for (const dz of [-0.446, 0.446])
        R(caseBox, [dx, 0.22, dz], [dx, 0.8, dz], 0.027, '#b69c72')
    B(caseBox, 0, 0.46, 0, 2.34, 0.044, 0.92, '#b1bdab', 0.019)
    for (let i = 0; i < 9; i++) {
      const x = -0.83 + (i % 3) * 0.82,
        y = i < 6 ? 0.3 : 0.55,
        z = i < 3 ? 0.24 : -0.17
      const bun = O(
        caseBox,
        x,
        y,
        z,
        0.49,
        0.19,
        0.27,
        ['#d79752', '#bc7d45', '#e2ae61'][i % 3],
      )
      bun.rotation.y = 0.22
      for (let k = 0; k < 3; k++)
        O(
          caseBox,
          x - 0.108 + k * 0.108,
          y + 0.089,
          z,
          0.025,
          0.014,
          0.088,
          '#f2c78b',
        )
    }
    for (let i = 0; i < 4; i++)
      cup(bar, -0.66 + i * 0.34, 1.171, 0.04, i % 2 ? '#e6a38a' : '#f5e5be')
    for (const y of [1.62, 2.27]) {
      B(g, 4.68, y, -6.51, 3.66, 0.094, 0.51, '#b78d5e', 0.025)
      for (let i = 0; i < 7; i++) {
        const x = 3.24 + i * 0.46
        C(
          g,
          x,
          y + 0.23,
          -6.52,
          0.143,
          0.13,
          0.36,
          ['#ba8867', '#a3ad8b', '#dcc49b'][i % 3],
        )
        C(g, x, y + 0.42, -6.52, 0.148, 0.146, 0.067, '#a18054')
      }
    }
    hit('coffee', 'coffee', 2.29, 1.09, -4.57, 5.6, 2.12, 1.55)
    hit('board', 'board', -2.96, 1.04, -4.57, 3.87, 2.0, 1.62)
    const cityPanels = [0, 1, 2].map((i) =>
      s.canvas(570, 590, (c) => {
        c.translate(-i * 570, 0)
        const sky = c.createLinearGradient(0, 0, 0, 590)
        sky.addColorStop(0, '#accdbb')
        sky.addColorStop(1, '#e8d4a6')
        c.fillStyle = sky
        c.fillRect(0, 0, 1710, 590)
        c.fillStyle = '#fae2ae'
        c.beginPath()
        c.arc(966, 145, 61, 0, Math.PI * 2)
        c.fill()
        for (let i = 0; i < 25; i++) {
          const y = 284 + ((i * 41) % 160)
          c.fillStyle = i % 2 ? '#95b29b' : '#a6bba1'
          c.fillRect(i * 70 - 21, y, 76, 310)
          c.fillStyle = '#d5d7af'
          for (let j = 0; j < 3; j++)
            for (let k = 0; k < 3; k++)
              c.fillRect(i * 70 - 10 + j * 16, y + 19 + k * 29, 7, 12)
        }
        for (let j = 0; j < 18; j++) {
          c.fillStyle = j % 2 ? '#7f9e7e' : '#97ab86'
          c.beginPath()
          c.ellipse(
            j * 102,
            528,
            j % 2 ? 76 : 69,
            44 + ((j * 11) % 34),
            0,
            0,
            Math.PI * 2,
          )
          c.fill()
        }
        c.fillStyle = '#799b7d'
        c.fillRect(0, 532, 1710, 80)
      }),
    )
    for (const [i, z] of [-2.74, 0.15, 3.04].entries()) {
      poster(-7.525, 2.05, z, 2.24, 1.75, cityPanels[2 - i], Math.PI / 2)
      B(g, -7.45, 2.05, z, 0.113, 1.76, 0.067, '#f3e1b9', 0.014)
      B(g, -7.45, 2.25, z, 0.115, 0.065, 2.25, '#f3e1b9', 0.012)
    }
    // Banquette, marble pedestal tables and bentwood chairs.
    B(g, -6.68, 0.47, 0.98, 1.03, 0.44, 5.56, '#80987e', 0.14)
    B(g, -7.09, 0.93, 0.98, 0.22, 0.89, 5.55, '#9aad87', 0.11)
    for (let i = 0; i < 7; i++)
      B(g, -6.59, 0.69, -1.36 + i * 0.78, 0.79, 0.145, 0.73, '#a4b38e', 0.06)
    for (const z of teaTables) {
      C(g, -4.98, 0.12, z, 0.32, 0.44, 0.15, '#657866')
      C(g, -4.98, 0.54, z, 0.084, 0.11, 0.79, '#91a087')
      C(g, -4.98, 0.95, z, 0.75, 0.72, 0.12, '#ead7b4', 40)
      cup(g, -4.83, 1.01, z + 0.13, '#de9777')
      plant(-5.22, z - 0.16, 0.44, g, 1.01)
      const chair = s.group(g, -3.85, 0, z, Math.PI / 2)
      B(chair, 0, 0.54, 0, 0.59, 0.13, 0.6, '#cd9f68', 0.064)
      B(chair, 0, 0.91, -0.245, 0.56, 0.31, 0.102, '#d4aa71', 0.043)
      for (const x of [-0.2, 0.2])
        for (const q of [-0.18, 0.18])
          R(chair, [x * 1.14, 0.04, q * 1.12], [x, 0.51, q], 0.036, '#99724e')
      hit('lunch', 'lunch', -5.4, 0.62, z, 3.34, 1.25, 1.61)
    }
    const island = s.group(g, -0.55, 0, -0.2)
    B(island, 0, 0.49, 0, 2.32, 0.92, 1.32, '#ac7d59', 0.064)
    B(island, 0, 0.99, 0, 2.44, 0.12, 1.43, '#d9b682', 0.056)
    B(island, 0, 1.057, 0, 0.57, 0.018, 1.33, '#79947f', 0.006)
    plant(-0.09, 0, 0.68, island, 1.08)
    B(island, 0, 0.57, 0.671, 1.31, 0.47, 0.035, '#6f8b73', 0.016)
    s.card(
      island,
      0,
      0.57,
      0.693,
      1.21,
      0.39,
      letter(s, '今日茶点', 'DAILY SPECIAL', '#6a856b', '#fff0c8'),
    )
    for (let i = 0; i < 3; i++) {
      C(island, 0.75, 1.079 + i * 0.027, 0.13, 0.2, 0.2, 0.025, '#e9dcc6')
      cup(island, -0.78, 1.06 + i * 0.113, -0.125, '#ead7b5', 0.88)
    }
    const sofa = s.group(g, 5.43, 0, 1.88, -Math.PI / 2)
    B(sofa, 0, 0.4, 0, 3.13, 0.54, 1.17, '#ce9479', 0.17)
    B(sofa, 0, 0.91, -0.48, 3.14, 0.81, 0.25, '#d59e7e', 0.11)
    for (const x of [-0.97, 0, 0.97])
      B(sofa, x, 0.66, 0.065, 0.91, 0.19, 0.82, '#e4b28d', 0.086)
    for (const x of [-1.47, 1.47])
      B(sofa, x, 0.72, 0, 0.19, 0.43, 1.13, '#d3997b', 0.08)
    C(g, 3.79, 0.36, 1.81, 0.17, 0.32, 0.63, '#ad855e')
    B(g, 3.79, 0.72, 1.81, 1.18, 0.11, 0.84, '#dcc199', 0.05)
    cup(g, 3.69, 0.78, 1.82, '#8da995')
    hit('lounge', 'lounge', 5.13, 0.69, 1.88, 2.52, 1.46, 3.22)
    plant(-6.53, 5.27, 1.37)
    plant(6.71, -4.41, 1.23)
    const rack = s.group(g, -5.8, 0, -5.52)
    for (const side of [-1, 1])
      for (const z of [-0.27, 0.27])
        B(rack, side * 0.62, 1.06, z, 0.065, 2.11, 0.065, '#a67c58', 0.016)
    for (const y of [0.2, 0.76, 1.37, 1.99])
      B(rack, 0, y, 0, 1.38, 0.078, 0.67, '#ccaa78', 0.029)
    for (let i = 0; i < 9; i++) {
      const x = -0.39 + (i % 3) * 0.39,
        y = i < 3 ? 0.36 : i < 6 ? 0.93 : 1.52
      if (i < 6) {
        const loaf = O(
          rack,
          x,
          y,
          0,
          0.36,
          0.22,
          0.43,
          i % 2 ? '#cf975a' : '#bd884e',
        )
        loaf.rotation.z = 0.1
      } else {
        C(
          rack,
          x,
          y + 0.052,
          0,
          0.114,
          0.125,
          0.32,
          ['#99af86', '#cb9272', '#e0bf8c'][i % 3],
        )
        C(rack, x, y + 0.225, 0, 0.127, 0.127, 0.032, '#b78e62')
      }
    }
    const cart = s.group(g, -5.21, 0, 4.92, 0.12)
    for (const x of [-0.42, 0.42])
      for (const z of [-0.21, 0.21]) {
        O(cart, x, 0.105, z, 0.1, 0.18, 0.13, '#656557')
        R(cart, [x, 0.15, z], [x, 0.92, z], 0.028, '#a69567')
      }
    for (const y of [0.29, 0.82])
      B(cart, 0, y, 0, 1.04, 0.083, 0.6, '#a2b298', 0.034)
    C(cart, -0.24, 1.02, 0, 0.14, 0.17, 0.31, '#b37c59')
    C(cart, -0.24, 1.19, 0, 0.112, 0.16, 0.063, '#cb9368')
    s.ring(cart, -0.06, 1.02, 0, 0.088, 0.022, '#b37c59')
    for (let i = 0; i < 2; i++)
      cup(cart, 0.15 + i * 0.2, 0.87, -0.03, i ? '#edc785' : '#f2e2be', 0.77)
  } else {
    const purple = '#655575',
      mint = '#80c8bc',
      pink = '#e99aad',
      yellow = '#f0c875'
    const signage = letter(
      s,
      '摸鱼游戏厅',
      'PIXEL BREAK  /  INSERT JOY',
      '#433e66',
      '#f4bf96',
    )
    poster(-2.81, 2.86, -6.78, 6.23, 0.89, signage)
    for (const y of [0.93, 1.1])
      B(g, 0, y, -6.76, 15.27, 0.047, 0.061, y < 1 ? mint : pink, 0.012)
    for (const y of [0.99, 1.15])
      B(g, -7.47, y, 0, 0.061, 0.047, 13.93, y < 1 ? mint : pink, 0.013)
    const gameColors = [mint, pink, yellow, '#a0a5db'],
      gameNames = ['CLOUD HOP', 'COIN RUSH', 'STAR LOOP', 'NIGHT GRID']
    const screenArt = (i: number) =>
      s.canvas(192, 144, (c) => {
        c.fillStyle = ['#566d91', '#574e70', '#394c6d', '#535278'][i]
        c.fillRect(0, 0, 192, 144)
        for (let j = 0; j < 29; j++) {
          c.fillStyle = j % 3 === 0 ? yellow : '#a8b6cf'
          c.fillRect((j * 79 + 11) % 192, (j * 31 + 9) % 105, 3, 3)
        }
        c.fillStyle = '#243a53'
        for (let j = 0; j < 8; j++)
          c.fillRect(j * 28, 93 + ((j * 17) % 22), 28, 60)
        if (i === 0) {
          c.fillStyle = '#a9cdcb'
          for (let j = 0; j < 4; j++)
            c.fillRect(11 + j * 49, 99 - j * 14, 31, 6)
          c.fillStyle = '#ffe4b5'
          c.fillRect(69, 51, 23, 21)
          c.fillRect(71, 39, 5, 13)
          c.fillRect(83, 39, 5, 13)
        } else if (i === 1) {
          for (let j = 0; j < 8; j++) {
            c.fillStyle = yellow
            c.fillRect(13 + j * 22, 75 - Math.sin(j * 0.7) * 24, 8, 12)
          }
          c.fillStyle = pink
          c.fillRect(71, 98, 16, 14)
        } else if (i === 2) {
          c.strokeStyle = mint
          c.lineWidth = 4
          c.beginPath()
          c.ellipse(93, 70, 59, 32, -0.3, 0, Math.PI * 2)
          c.stroke()
          c.fillStyle = yellow
          c.fillRect(131, 33, 12, 12)
        } else {
          c.strokeStyle = pink
          c.lineWidth = 3
          for (let j = 0; j < 7; j++) {
            c.beginPath()
            c.moveTo(96, 65)
            c.lineTo(j * 34, 143)
            c.stroke()
          }
          c.fillStyle = mint
          c.fillRect(83, 95, 23, 12)
        }
        c.fillStyle = '#d4ceeb'
        c.fillRect(9, 9, 39, 3)
        c.fillRect(158, 9, 22, 3)
      })
    cabinetX.forEach((x, i) => {
      const a = s.group(g, x, 0, -4.51),
        col = gameColors[i]
      B(a, 0, 0.22, 0, 1.44, 0.4, 1.48, '#483f59', 0.09)
      B(a, 0, 0.85, -0.09, 1.4, 1.15, 1.2, purple, 0.077)
      B(a, 0, 0.67, 0.541, 0.81, 0.59, 0.048, '#453a51', 0.024)
      B(a, 0.17, 0.7, 0.571, 0.14, 0.21, 0.042, '#a59ab0', 0.015)
      B(a, 0.17, 0.72, 0.596, 0.075, 0.035, 0.012, '#514961', 0.003)
      for (const dx of [-0.69, 0.69]) {
        B(a, dx, 1.11, -0.13, 0.103, 2.05, 1.36, col, 0.045)
        B(a, dx, 2.19, -0.29, 0.105, 0.86, 0.88, col, 0.044)
      }
      B(a, 0, 1.35, 0.42, 1.47, 0.16, 0.76, '#695a73', 0.065)
      B(a, 0, 2.01, -0.11, 1.34, 1.17, 0.69, '#393449', 0.065)
      const screen = s.card(a, 0, 1.99, 0.247, 1.02, 0.74, screenArt(i))
      screen.rotation.x = -0.085
      // Separate pixel sprite remains live while the cabinet housing is baked into the low-end cache.
      const spriteMat = s.canvas(32, 22, (c) => {
        c.clearRect(0, 0, 32, 22)
        c.fillStyle = i % 2 ? '#ffe498' : '#e8c3cb'
        c.fillRect(8, 6, 17, 11)
        c.fillRect(13, 3, 9, 4)
        c.fillRect(4, 8, 5, 7)
        c.fillRect(1, 5, 4, 5)
        c.fillRect(1, 14, 4, 5)
        c.fillStyle = '#384e67'
        c.fillRect(20, 7, 3, 3)
      })
      spriteMat.transparent = true
      spriteMat.depthWrite = false
      const fish = s.card(scene, x, 2.0, -4.51 + 0.306, 0.2, 0.14, spriteMat)
      fish.layers.set(1)
      screenAnimations.push((time) => {
        fish.position.x = x + Math.sin(time * 1.42 + i * 1.79) * 0.29
        fish.position.y = 2 + 0.09 * Math.sin(time * 2.4 + i)
        fish.scale.x = 0.2 * (Math.cos(time * 1.42 + i * 1.79) >= 0 ? 1 : -1)
      })
      B(a, 0, 2.68, -0.045, 1.52, 0.38, 1.03, purple, 0.055)
      s.card(
        a,
        0,
        2.68,
        0.482,
        1.34,
        0.285,
        letter(s, gameNames[i], 'PIXEL BREAK', purple, col),
      )
      const sticker = s.canvas(144, 210, (c) => {
        c.fillStyle = col
        c.fillRect(0, 0, 144, 210)
        c.fillStyle = '#645574'
        c.beginPath()
        c.moveTo(0, 137)
        c.lineTo(144, 46)
        c.lineTo(144, 92)
        c.lineTo(0, 183)
        c.fill()
        c.fillStyle = '#efcdab'
        c.fillRect(29, 94, 69, 26)
        c.fillRect(55, 81, 32, 15)
        c.fillRect(18, 90, 17, 14)
        c.fillRect(18, 111, 17, 14)
        c.fillStyle = '#5a4c69'
        c.fillRect(80, 98, 6, 6)
        c.font = 'bold 14px monospace'
        c.fillText('PXL / 0' + (i + 1), 13, 186)
      })
      s.card(a, 0.748, 1.15, -0.14, 0.87, 1.32, sticker, Math.PI / 2)
      C(a, -0.37, 1.47, 0.55, 0.045, 0.06, 0.14, '#423b4d')
      O(a, -0.37, 1.58, 0.55, 0.135, 0.135, 0.135, col)
      for (const j of [0, 1, 2])
        C(
          a,
          0.09 + j * 0.157,
          1.446,
          0.56 - (j % 2) * 0.09,
          0.06,
          0.065,
          0.052,
          gameColors[(j + i) % 4],
        )
      hit('game', String(i), x, 1.34, -4.51, 1.58, 2.72, 1.79)
    })
    // Prize crane with open sightlines, a suspended claw and individual plush faces.
    const claw = s.group(g, 4.49, 0, -4.48)
    B(claw, 0, 0.48, 0, 2.39, 0.93, 1.81, '#ba7892', 0.13)
    B(claw, 0, 0.943, 0, 2.43, 0.115, 1.84, '#ecd1a9', 0.05)
    B(claw, 0, 2.84, 0, 2.47, 0.34, 1.86, '#b77d9e', 0.11)
    B(claw, 0, 1.87, -0.858, 2.25, 1.76, 0.1, '#afa1bd', 0.045)
    for (const x of [-1.11, 1.11])
      for (const z of [-0.79, 0.79])
        B(claw, x, 1.87, z, 0.093, 1.79, 0.091, mint, 0.025)
    for (let i = 0; i < 9; i++) {
      const x = -0.74 + (i % 3) * 0.68,
        y = 1.16 + (i % 2) * 0.1,
        z = -0.37 + Math.floor(i / 3) * 0.35,
        col = gameColors[i % 4]
      O(claw, x, y, z, 0.43, 0.39, 0.36, col)
      O(claw, x - 0.12, y + 0.19, z, 0.134, 0.155, 0.114, col)
      O(claw, x + 0.12, y + 0.19, z, 0.134, 0.155, 0.114, col)
      for (const d of [-1, 1])
        O(
          claw,
          x + d * 0.075,
          y + 0.03,
          z + 0.168,
          0.029,
          0.036,
          0.014,
          '#504866',
        )
    }
    R(claw, [0.19, 2.68, 0.13], [0.19, 2.16, 0.13], 0.024, '#74657d')
    O(claw, 0.19, 2.13, 0.13, 0.21, 0.16, 0.2, yellow)
    for (const dx of [-1, 1]) {
      R(
        claw,
        [0.19, 2.11, 0.13],
        [0.19 + dx * 0.2, 1.95, 0.13],
        0.029,
        '#d1d0bf',
      )
      R(
        claw,
        [0.19 + dx * 0.2, 1.95, 0.13],
        [0.19 + dx * 0.13, 1.83, 0.13],
        0.028,
        '#d1d0bf',
      )
    }
    s.card(
      claw,
      0,
      2.84,
      0.939,
      2.12,
      0.233,
      letter(s, '星星捕手', 'LUCKY CLAW', '#765f81', '#f8d39d'),
    )
    B(claw, 0, 0.55, 0.92, 0.83, 0.37, 0.061, '#725b77', 0.037)
    hit('game', 'claw', 4.49, 1.49, -4.48, 2.49, 3.02, 1.87)
    // Rhythm stage: individual illuminated arrows, rail and score monitor.
    const dance = s.group(g, -4.66, 0, 1.87)
    B(dance, 0, 0.057, 0, 3.46, 0.11, 3.45, '#776687', 0.047)
    const arrows = ['↖', '↑', '↗', '←', '◆', '→', '↙', '↓', '↘']
    for (let i = 0; i < 9; i++) {
      const x = ((i % 3) - 1) * 1.05,
        z = (Math.floor(i / 3) - 1) * 1.05,
        mat = s.canvas(112, 112, (c) => {
          c.fillStyle = i % 2 ? '#81b5b2' : '#c295af'
          c.fillRect(0, 0, 112, 112)
          c.lineWidth = 4
          c.strokeStyle = '#e1cee0'
          c.strokeRect(6, 6, 100, 100)
          c.fillStyle = '#f5e2c2'
          c.textAlign = 'center'
          c.font = 'bold 67px Arial'
          c.fillText(arrows[i], 56, 80)
        })
      const key = s.card(dance, x, 0.121, z, 0.99, 0.99, mat)
      key.rotation.x = -Math.PI / 2
    }
    const tower = s.group(g, -4.66, 0, -0.53)
    B(tower, 0, 0.42, 0, 3.52, 0.83, 0.69, '#655979', 0.07)
    for (const x of [-1.36, 1.36]) {
      B(tower, x, 1.23, 0, 0.6, 1.61, 0.61, '#786789', 0.052)
      for (const y of [0.79, 1.48]) {
        const cone = C(tower, x, y, 0.319, 0.22, 0.22, 0.057, '#453f59')
        cone.rotation.x = Math.PI / 2
        s.ring(tower, x, y, 0.361, 0.182, 0.027, mint)
      }
    }
    B(tower, 0, 1.61, 0, 2.07, 1.38, 0.43, '#524866', 0.084)
    s.card(tower, 0, 1.64, 0.226, 1.81, 1.06, screenArt(3))
    B(tower, 0, 2.35, -0.01, 2.2, 0.25, 0.6, pink, 0.043)
    hit('game', 'dance', -4.66, 1.19, -0.55, 3.65, 2.48, 0.85)
    hit('game', 'dance', -4.66, 0.1, 1.87, 3.47, 0.23, 3.47)
    const hockey = s.group(g, -0.12, 0, 0.78)
    for (const x of [-0.98, 0.98])
      for (const z of [-0.45, 0.45])
        B(hockey, x, 0.44, z, 0.16, 0.85, 0.19, '#625571', 0.046)
    B(hockey, 0, 0.91, 0, 2.49, 0.34, 1.43, '#a37e9b', 0.11)
    B(hockey, 0, 1.081, 0, 2.34, 0.055, 1.27, '#a9c9bd', 0.025)
    const rink = s.canvas(450, 240, (c) => {
      c.fillStyle = '#bdd8c9'
      c.fillRect(0, 0, 450, 240)
      c.strokeStyle = '#6d9390'
      c.lineWidth = 5
      c.strokeRect(7, 7, 436, 226)
      c.beginPath()
      c.moveTo(225, 8)
      c.lineTo(225, 232)
      c.stroke()
      for (const [x, r] of [
        [14, 44],
        [225, 42],
        [436, 44],
      ]) {
        c.beginPath()
        c.arc(x, 120, r, 0, Math.PI * 2)
        c.stroke()
      }
    })
    const ice = s.card(hockey, 0, 1.111, 0, 2.25, 1.17, rink)
    ice.rotation.x = -Math.PI / 2
    for (const side of [-1, 1]) {
      B(hockey, side * 1.18, 1.13, 0, 0.1, 0.13, 1.28, '#a67e9a', 0.036)
      C(
        hockey,
        side * 0.66,
        1.142,
        side * 0.19,
        0.119,
        0.132,
        0.055,
        side === 1 ? pink : purple,
      )
      C(
        hockey,
        side * 0.66,
        1.209,
        side * 0.19,
        0.062,
        0.079,
        0.098,
        side === 1 ? pink : purple,
      )
    }
    C(hockey, 0.16, 1.141, -0.09, 0.071, 0.071, 0.041, yellow)
    hit('game', 'air', -0.12, 0.64, 0.78, 2.53, 1.29, 1.47)
    const coins = s.group(g, 1.84, 0, -5.06)
    B(coins, 0, 0.81, 0, 0.76, 1.59, 0.74, '#bda16a', 0.061)
    B(coins, 0, 1.33, 0.38, 0.57, 0.36, 0.033, '#675774', 0.015)
    s.card(
      coins,
      0,
      1.33,
      0.402,
      0.52,
      0.3,
      letter(s, '代币', 'CHANGE', '#745d7a', '#f2d093'),
    )
    B(coins, 0, 0.8, 0.385, 0.34, 0.16, 0.041, '#736481', 0.015)
    B(coins, 0, 0.42, 0.39, 0.41, 0.23, 0.045, '#61556e', 0.025)
    const bench = s.group(g, 5.55, 0, 2.06, -Math.PI / 2)
    B(bench, 0, 0.44, 0, 2.82, 0.52, 1.08, '#89769e', 0.15)
    B(bench, 0, 0.92, -0.41, 2.83, 0.6, 0.29, '#9987ab', 0.11)
    for (const x of [-0.67, 0.67])
      B(bench, x, 0.687, 0.058, 1.27, 0.17, 0.77, '#c6a4b5', 0.075)
    B(g, 3.94, 0.49, 2.14, 1.12, 0.87, 0.84, '#665978', 0.085)
    B(g, 3.94, 0.98, 2.14, 1.22, 0.13, 0.9, mint, 0.05)
    hit('lounge', 'lounge', 4.87, 0.65, 2.11, 2.84, 1.44, 3.11)
    for (let i = 0; i < 3; i++)
      poster(
        -7.49,
        1.96,
        -3.72 + i * 2.75,
        1.58,
        1.78,
        screenArt(i),
        Math.PI / 2,
      )
    plant(6.74, -0.59, 1.16)
  }
  const mat = s.card(
    g,
    exitPoint.x,
    0.032,
    exitPoint.z,
    2.35,
    0.79,
    letter(
      s,
      'EXIT  →',
      'STUDIO HALL',
      pantry ? '#58846c' : '#746484',
      '#f7dfae',
    ),
  )
  mat.rotation.x = -Math.PI / 2
  hit('exit', 'exit', exitPoint.x, 0.065, exitPoint.z, 2.4, 0.1, 0.85)
  const updateSigns = wayfinder(s, g, space, hit)
  s.batch(g)
  let revision = 0,
    light = ''
  return {
    updateSigns,
    colliders,
    bounds,
    get revision() {
      return revision
    },
    dress(_seat: number, _decor?: Record<string, unknown>, _role?: string) {},
    powered(_seat: number, _on: boolean) {},
    lighting(mode: 'day' | 'dusk' | 'night') {
      if (light === mode) return
      light = mode
      tile.color.set(
        mode === 'night' ? '#a1a4c3' : mode === 'dusk' ? '#efcdb6' : '#ffffff',
      )
      revision++
    },
    tick(time: number) {
      for (const animate of screenAnimations) animate(time)
    },
    dispose() {
      pickGeometry.dispose()
      pickMaterial.dispose()
    },
  }
}
