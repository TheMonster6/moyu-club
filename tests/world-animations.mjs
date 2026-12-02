import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const output = path.resolve('output/playwright')
await mkdir(output, { recursive: true })
const scenes = [
  ['idle', '待机', '呼吸与转头'],
  ['walk', '行走', '脚掌交替落地'],
  ['run', '奔跑', '加大步幅并弯肘'],
  ['sit', '坐下', '屈髋屈膝落座'],
  ['stand', '起身', '前倾并伸直双腿'],
  ['type', '敲键盘', '双手交替敲击'],
  ['mouse', '操作鼠标', '右臂侧伸滑动'],
  ['read', '阅读文件', '双手持纸低头读'],
  ['yawn', '打哈欠', '仰头抬手掩口'],
  ['stretch', '伸懒腰', '双臂舒展仰头'],
  ['nap', '趴桌休息', '前伏于桌面'],
  ['drink', '喝咖啡', '举杯靠近嘴边'],
  ['phone', '看手机', '垂眼双手持机'],
  ['chat', '聊天', '点头随手势交谈'],
  ['wave', '挥手', '单手侧举左右摆动'],
  ['cheer', '开心庆祝', '双手举起跳跃'],
  ['sigh', '苦恼叹气', '低头扶额'],
  ['escape', '下班快跑', '拎包冲向出口'],
]
const template =
  '<!DOCTYPE html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:13px system-ui,"Microsoft YaHei",sans-serif;color:#315545;background:#f7f0df}.tiles{position:absolute;inset:0;display:grid;grid-template-columns:repeat(6,1fr);grid-template-rows:repeat(3,1fr);pointer-events:none}.tile{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;border:1px solid #cec5a8;padding-bottom:9px}.tile strong{font-size:14px}.tile small{font-size:11px;color:#746d59;margin-top:2px}canvas{display:block}#world{position:relative;height:100vh}</style>'
const source = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [
    {
      name: 'world-animation-review',
      resolveId(id) {
        if (id === '/animation-deps.js') return '\0office-animation-review'
      },
      load(id) {
        if (id === '\0office-animation-review')
          return 'export * as T from "three";export {Studio} from "/src/world/model.ts";export {makeAvatar} from "/src/world/avatar.ts";export {createOffice} from "/src/world/index.ts";export * as nav from "/src/world/navigation.ts";'
      },
    },
  ],
})
await source.listen()
const base = 'http://127.0.0.1:' + source.httpServer.address().port
const software = process.argv.includes('--software')
let browser
try {
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
    headless: !process.argv.includes('--headed'),
    ...(software
      ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
      : {}),
  })
  const page = await browser.newPage({
    viewport: { width: 1320, height: 750 },
    locale: 'zh-CN',
  })
  await page.route('**/animation-review', (r) =>
    r.fulfill({ contentType: 'text/html; charset=utf-8', body: template }),
  )
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + '/animation-review')
  await page.evaluate(async (scenes) => {
    const { T, Studio, makeAvatar } = await import('/animation-deps.js')
    const renderer = new T.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    const W = 220,
      H = 250
    renderer.setSize(W * 6, H * 3)
    renderer.setScissorTest(true)
    document.body.appendChild(renderer.domElement)
    const tiles = document.createElement('div')
    tiles.className = 'tiles'
    document.body.appendChild(tiles)
    for (const [i, [action, title, caption]] of scenes.entries()) {
      const studio = new Studio(),
        scene = new T.Scene()
      scene.add(new T.HemisphereLight('#edf4ff', '#b6ac96', 1.68))
      const sun = new T.DirectionalLight('#fff2dd', 2.4)
      sun.position.set(-3, 6, 4)
      scene.add(sun)
      const person = {
        id: 'review',
        name: '动作试演',
        seat: 0,
        appearance: {
          outfit: 'hoodie',
          shirt: '#739b89',
          hair: 'bob',
          hairColor: '#574538',
        },
      }
      const avatar = makeAvatar(studio, scene, person)
      const atDesk = ['sit', 'stand', 'type', 'mouse', 'read', 'nap'].includes(
        action,
      )
      if (atDesk) {
        studio.box(scene, 0, 0.51, 0, 0.66, 0.13, 0.61, '#80a58c')
        studio.cyl(scene, 0, 0.25, 0, 0.071, 0.13, 0.44, '#526d60')
        studio.box(scene, 0, 0.84, -0.31, 0.62, 0.45, 0.11, '#80a58c')
        if (['type', 'mouse', 'nap'].includes(action)) {
          studio.box(scene, 0, 0.91, 0.72, 1.07, 0.1, 0.72, '#cd9e6c')
          for (const x of [-0.45, 0.45])
            studio.box(scene, x, 0.44, 0.82, 0.065, 0.88, 0.07, '#668474')
          studio.box(scene, -0.068, 0.978, 0.515, 0.6, 0.036, 0.205, '#656d5c')
          for (let y = 0; y < 3; y++)
            for (let x = 0; x < 7; x++)
              studio.box(
                scene,
                -0.318 + x * 0.082,
                1.0,
                0.45 + y * 0.06,
                0.062,
                0.01,
                0.039,
                '#d4d1b3',
                0,
              )
          studio.oval(scene, 0.363, 0.995, 0.507, 0.113, 0.07, 0.164, '#e9dfc9')
        }
      }
      if (action === 'stand') avatar.tick('sit', 1, 0, true)
      const frames = action === 'stand' ? 4 : 48,
        t0 = action === 'walk' ? 0.33 : action === 'run' ? 2.2 : 0.84
      for (let f = 0; f < frames; f++)
        avatar.tick(action, 1 / 30, t0 + f / 30, atDesk && action !== 'stand')
      const cam = new T.OrthographicCamera(-1.06, 1.06, 1.2, -1.2, 0.1, 10)
      cam.position.set(2.07, 1.96, 3.43)
      cam.lookAt(0, 0.66, 0)
      renderer.setViewport((i % 6) * W, (2 - Math.floor(i / 6)) * H, W, H)
      renderer.setScissor((i % 6) * W, (2 - Math.floor(i / 6)) * H, W, H)
      renderer.render(scene, cam)
      const tile = document.createElement('div')
      tile.className = 'tile'
      const name = document.createElement('strong'),
        note = document.createElement('small')
      name.textContent = title
      note.textContent = caption
      tile.append(name, note)
      tiles.appendChild(tile)
      avatar.dispose()
      studio.dispose()
    }
  }, scenes)
  const suffix = software ? '-software' : ''
  await page.screenshot({
    path: path.join(output, 'animation-poses' + suffix + '.png'),
  })
  await page.setViewportSize({ width: 1020, height: 600 })
  await page.reload()
  const nav = await page.evaluate(async () => {
    const { createOffice, nav } = await import('/animation-deps.js')
    const host = document.createElement('div')
    host.id = 'world'
    document.body.appendChild(host)
    const peers = Array.from({ length: 12 }, (_, i) => ({
      id: 'test-' + i,
      name: '试演 ' + String(i + 1).padStart(2, '0'),
      seat: i,
      shift: i === 0 ? 'idle' : 'working',
      action: i === 0 ? 'idle' : ['type', 'read', 'mouse'][i % 3],
    }))
    const record = { moves: [], ended: 0 }
    const room = createOffice(host, {
      onMove: (x, z, action, angle) => {
        record.moves.push({ x, z, action, angle })
      },
      onSelect: () => {},
      onDeparted: () => {
        record.ended++
      },
    })
    room.setPeople(peers, peers[0].id)
    window.fixture = { room, peers, record }
    const issues = []
    let paths = 0
    for (const seat of nav.seats)
      for (const end of [
        nav.exitPoint,
        ...Object.values(nav.facilities),
        ...nav.seats.map((s) => s.approach),
      ]) {
        const pts = nav.route(seat.approach, end)
        paths++
        let previous = seat.approach
        for (const to of pts) {
          const n = Math.ceil(
            Math.hypot(to.x - previous.x, to.z - previous.z) / 0.06,
          )
          for (let i = 0; i <= n; i++) {
            const f = n ? i / n : 0
            if (
              !nav.openPoint({
                x: previous.x + (to.x - previous.x) * f,
                z: previous.z + (to.z - previous.z) * f,
              })
            ) {
              issues.push('path crossed obstacle ' + seat.id)
              break
            }
          }
          previous = to
        }
        if (
          !pts.length ||
          Math.hypot(previous.x - end.x, previous.z - end.z) > 0.35
        )
          issues.push('unreachable ' + seat.id)
      }
    return { paths, issues, seat: nav.seats[0], exit: nav.exitPoint }
  })
  assert.deepEqual(nav.issues, [])
  await page.waitForFunction(() => fixture.record.moves.length > 0)
  const first = await page.evaluate(() => fixture.record.moves[0])
  assert.equal(first.x, nav.exit.x)
  assert.equal(first.z, nav.exit.z)
  await page.evaluate(() => fixture.room.command('enter'))
  await page.waitForFunction(
    () => fixture.record.moves.at(-1)?.action === 'type',
    null,
    { timeout: 40000 },
  )
  await page.waitForTimeout(2500)
  const sample = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const times = [],
          canvas = document.querySelector('canvas'),
          gl = canvas.getContext('webgl2'),
          debug = gl.getExtension('WEBGL_debug_renderer_info')
        let frame = -1
        let start = 0,
          prev = 0
        function observe(t) {
          const drawn = fixture.room.renderedFrames()
          if (drawn === frame) {
            requestAnimationFrame(observe)
            return
          }
          frame = drawn
          if (prev) times.push(t - prev)
          else start = t
          prev = t
          if (t - start < 6500) {
            requestAnimationFrame(observe)
            return
          }
          const sorted = [...times].sort((a, b) => a - b),
            p = (q) => +sorted[Math.floor((sorted.length - 1) * q)].toFixed(1)
          resolve({
            vendor: debug
              ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL)
              : gl.getParameter(gl.VENDOR),
            renderer: debug
              ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)
              : gl.getParameter(gl.RENDERER),
            samples: times.length,
            meanFps: +((times.length / (t - start)) * 1000).toFixed(1),
            p50ms: p(0.5),
            p95ms: p(0.95),
            width: canvas.width,
            height: canvas.height,
            cssWidth: canvas.clientWidth,
            cssHeight: canvas.clientHeight,
            ...canvas.dataset,
          })
        }
        requestAnimationFrame(observe)
      }),
  )
  assert.equal(sample.actors, '12')
  console.log('Frame sample', sample)
  await page.screenshot({
    path: path.join(output, 'animation-room-twelve' + suffix + '.png'),
  })
  await page.evaluate(() => {
    fixture.room.setTime('night')
    fixture.room.command('leave')
  })
  await page.waitForFunction(
    () => fixture.record.moves.at(-1)?.action === 'escape',
    null,
    { timeout: 15000 },
  )
  await page.mouse.click(540, 445)
  await page.evaluate(() => fixture.room.command('work'))
  await page
    .getByText('下班快乐！', { exact: true })
    .waitFor({ state: 'visible', timeout: 35000 })
  await page.screenshot({
    path: path.join(output, 'animation-exit' + suffix + '.png'),
  })
  await page.waitForFunction(() => fixture.record.ended === 1, null, {
    timeout: 12000,
  })
  const departure = await page.evaluate(() => ({
    ended: fixture.record.ended,
    moves: fixture.record.moves,
  }))
  assert.deepEqual(
    [...new Set(departure.moves.map((p) => p.action))],
    [
      'idle',
      'walk',
      'sit',
      'type',
      'pack',
      'wave',
      'stand',
      'escape',
      'cheer',
      'off',
    ],
  )
  await page.evaluate(() => {
    const { room, peers } = fixture
    room.setPeople(
      peers.map((p, i) =>
        i === 0 ? { ...p, shift: 'off', action: 'off' } : p,
      ),
      peers[0].id,
    )
    room.command('enter')
  })
  await page.waitForFunction(
    () => fixture.record.moves.at(-1)?.action === 'type',
    null,
    { timeout: 40000 },
  )
  const resumed = await page.evaluate(() => fixture.record.moves.at(-1))
  assert.equal(resumed.x, nav.seat.x)
  assert.equal(resumed.z, nav.seat.z)
  assert.deepEqual(errors, [])
  const report = {
    browser: browser.version(),
    forcedSoftware: software,
    syntheticRenderActors: 12,
    routeChecks: nav.paths,
    poses: scenes,
    frameSample: sample,
    first,
    actions: [...new Set(departure.moves.map((p) => p.action))],
    exitCallbacks: departure.ended,
    resumed,
    errors,
  }
  await writeFile(
    path.join(output, 'animation-report' + suffix + '.json'),
    JSON.stringify(report, null, 2) + '\n',
  )
  await page.evaluate(() => fixture.room.dispose())
  console.log('Animation and movement checks passed.')
} finally {
  await browser?.close()
  await source.close()
}
