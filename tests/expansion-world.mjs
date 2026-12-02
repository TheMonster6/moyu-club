import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const out = resolve(process.env.MOYU_EVIDENCE || 'output/playwright/expansion')
await mkdir(out, { recursive: true })
const vite = await createServer({
  configFile: false,
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
})
vite.middlewares.use('/geometry-check', (_req, res) => {
  res.setHeader('Content-Type', 'text/html')
  res.end('<!doctype html><meta charset="utf-8"><div id="world"></div>')
})
await vite.listen()
let browser
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage(),
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + vite.httpServer.address().port + '/geometry-check')
  const result = await page.evaluate(async () => {
    const T = await import('/node_modules/three/build/three.module.js')
    const { Studio } = await import('/src/world/model.ts'),
      { buildExtension } = await import('/src/world/extension.ts')
    const { SEATS, AISLE_X, BOSS, POINTS } = await import('/shared/office-layout.mjs')
    const { AI_SEATS, entranceForSeat } = await import('/shared/ai-office.mjs'),
      { hrItinerary } = await import('/shared/hr-story.mjs')
    const { newAmenities } = await import('/shared/amenities.mjs'),
      nav = await import('/src/world/navigation.ts')
    const routeErrors = []
    const check = (valid, message) => {
      if (!valid && routeErrors.length < 16) routeErrors.push(message)
    }
    for (const seat of [...SEATS, ...AI_SEATS]) {
      const start = entranceForSeat(seat.id),
        path = nav.route(start, seat.approach),
        end = path.at(-1)
      check(nav.openPoint(start), '入口 ' + seat.id)
      check(
        end && Math.hypot(end.x - seat.approach.x, end.z - seat.approach.z) < 0.03,
        '走到工位 ' + seat.id,
      )
    }
    for (const [name, point] of Object.entries(POINTS)) {
      const end = nav.route(POINTS.reception, point).at(-1)
      check(
        nav.openPoint(point) && end && Math.hypot(end.x - point.x, end.z - point.z) < 0.03,
        '设施 ' + name,
      )
    }
    let aisleSamples = 0,
      hrSamples = 0
    for (let z = POINTS.boss.z; z <= POINTS.reception.z; z += 0.1)
      for (const dx of [-0.62, 0, 0.62]) {
        aisleSamples++
        check(nav.openPoint({ x: AISLE_X + dx, z }), '通道 ' + dx + '/' + z.toFixed(1))
      }
    for (const step of hrItinerary(AI_SEATS[0], true)) {
      if (!['walk', 'carry'].includes(step.action) || step.door) continue
      const dist = Math.hypot(step.from.x - step.to.x, step.from.z - step.to.z)
      for (let i = 0; i <= Math.ceil(dist / 0.07); i++) {
        const f = i / Math.max(1, Math.ceil(dist / 0.07))
        const pt = {
          x: step.from.x + (step.to.x - step.from.x) * f,
          z: step.from.z + (step.to.z - step.from.z) * f,
        }
        if (Math.hypot(pt.x - AI_SEATS[0].x, pt.z - AI_SEATS[0].z) < 0.59) continue
        hrSamples++
        check(nav.openPoint(pt), step.stage + ' ' + JSON.stringify(pt))
      }
    }
    const renderer = new T.WebGLRenderer({ antialias: false })
    const width = 240,
      height = 180
    renderer.setSize(width, height)
    const target = new T.WebGLRenderTarget(width, height)
    renderer.setRenderTarget(target)
    const s = new Studio(),
      scene = new T.Scene(),
      root = s.group(scene)
    const extension = buildExtension(s, root, scene, () => {})
    s.batch(root)
    const light = new T.HemisphereLight(0xffffff, 0xc4c4bb, 2)
    light.layers.enable(1)
    scene.add(light)
    const probe = new T.Mesh(
      new T.BoxGeometry(0.48, 0.7, 0.48),
      new T.MeshBasicMaterial({ color: 0xff00ff }),
    )
    probe.position.set(BOSS.doorX, 1.24, BOSS.front - 0.95)
    scene.add(probe)
    const cam = new T.OrthographicCamera(-3.65, 3.65, 2.74, -2.74, 0.1, 55)
    cam.layers.enable(1)
    const focus = probe.position.clone()
    const buffers = [new Uint8Array(width * height * 4), new Uint8Array(width * height * 4)]
    function diff(azimuth, elevation) {
      const angle = (azimuth * Math.PI) / 180,
        el = (elevation * Math.PI) / 180
      cam.position
        .copy(focus)
        .add(
          new T.Vector3(
            Math.sin(angle) * Math.cos(el),
            Math.sin(el),
            Math.cos(angle) * Math.cos(el),
          ).multiplyScalar(15),
        )
      cam.lookAt(focus)
      cam.updateMatrixWorld()
      for (let n = 0; n < 2; n++) {
        probe.visible = n === 1
        renderer.render(scene, cam)
        renderer.readRenderTargetPixels(target, 0, 0, width, height, buffers[n])
      }
      let pixels = 0
      for (let i = 0; i < buffers[0].length; i += 4)
        if (
          buffers[0][i] !== buffers[1][i] ||
          buffers[0][i + 1] !== buffers[1][i + 1] ||
          buffers[0][i + 2] !== buffers[1][i + 2]
        )
          pixels++
      return { azimuth, elevation, pixels }
    }
    extension.update(newAmenities(), 0)
    extension.tick(0)
    const closed = []
    for (const elevation of [4, 42, 76])
      for (let azimuth = 0; azimuth < 360; azimuth += 45) closed.push(diff(azimuth, elevation))
    closed.push(diff(0, 89.9))
    extension.update(newAmenities(), 0, { door: true, hidden: false })
    for (let i = 0; i < 40; i++) extension.tick(i / 60)
    const open = diff(0, 4)
    target.dispose()
    renderer.dispose()
    probe.geometry.dispose()
    probe.material.dispose()
    s.dispose()
    return {
      seats: SEATS.length + AI_SEATS.length,
      facilities: Object.keys(POINTS).length,
      aisleSamples,
      hrSamples,
      routeErrors,
      closed,
      open,
    }
  })
  await writeFile(join(out, 'geometry.json'), JSON.stringify({ ...result, errors }, null, 2) + '\n')
  assert.deepEqual(errors, [])
  assert.deepEqual(result.routeErrors, [])
  assert.ok(
    result.closed.every((view) => view.pixels === 0),
    JSON.stringify(result.closed.filter((x) => x.pixels)),
  )
  assert.ok(result.open.pixels > 70, '开门阳性对照需要看见测试物')
  console.log(
    JSON.stringify({
      seats: result.seats,
      facilities: result.facilities,
      aisleSamples: result.aisleSamples,
      hrSamples: result.hrSamples,
      closedViews: result.closed.length,
      openPixels: result.open.pixels,
    }),
  )
} finally {
  await browser?.close()
  await vite.close()
}
