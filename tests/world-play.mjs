import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { OrthographicCamera, Vector3 } from 'three'

// Pin one real rendered reaction frame. A newly appended bubble has a DOM box
// before the first world tick, so waiting for Playwright "visible" alone races
// the 120 ms tap wind-up. The compositor and screenshot tooling keep running.
async function captureTap(page, file) {
  const receipt = await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const original = window.requestAnimationFrame,
          schedule = original.bind(window)
        let draw,
          held,
          paused = false,
          firstHit = null
        const event = {
          id: 'close-up-tap',
          from: 'self',
          to: 'friend',
          kind: 'tap',
          combo: 3,
        }
        room.playPrank(event)
        room.playPrank(event)
        const labels = document.querySelectorAll('[data-prank-person="friend"]')
        if (labels.length !== 1)
          return reject(Error('Expected one target bubble for the fresh tap'))
        const bubble = labels[0]
        function restore() {
          window.requestAnimationFrame = original
          paused = false
          if (held) {
            schedule(held)
            held = null
          }
        }
        window.resumeTapReview = restore
        const timeout = setTimeout(() => {
          restore()
          reject(Error('No rendered tap reaction was captured'))
        }, 8000)
        window.requestAnimationFrame = (callback) =>
          schedule((now) => {
            if (paused && callback === draw) {
              held = callback
              return
            }
            const before = room.renderedFrames()
            callback(now)
            if (
              paused ||
              room.renderedFrames() === before ||
              !bubble.isConnected
            )
              return
            if (
              bubble.style.display !== 'block' ||
              !bubble.style.transform ||
              bubble.style.opacity !== '1'
            )
              return
            if (firstHit === null) firstHit = now
            const hitAge = now - firstHit
            if (hitAge < 95 || hitAge > 420) return
            draw = callback
            paused = true
            clearTimeout(timeout)
            resolve({
              eventId: event.id,
              target: event.to,
              bubble: bubble.textContent,
              frame: room.renderedFrames(),
              msAfterFirstPaintedHit: Math.round(hitAge),
            })
          })
      }),
  )
  try {
    assert.match(receipt.bubble, /💢.*3/)
    await page.screenshot({ path: file })
    assert.equal(
      await page.evaluate(() => room.renderedFrames()),
      receipt.frame,
    )
    return receipt
  } finally {
    await page.evaluate(() => window.resumeTapReview())
  }
}

function screenPoint(space, x, y, z) {
  const w = 1140,
    h = 680,
    r = w / h,
    span = Math.max(
      space === 'office' ? 16.75 : 15.65,
      (space === 'office' ? 26.2 : 23) / r,
    )
  const cam = new OrthographicCamera(
    (-span * r) / 2,
    (span * r) / 2,
    span / 2,
    -span / 2,
    0.1,
    150,
  )
  cam.position.set(16.8, 23.53, 27.8)
  cam.lookAt(0, 1.33, 0)
  cam.updateMatrixWorld()
  const pt = new Vector3(x, y, z).project(cam)
  return [(pt.x * 0.5 + 0.5) * w, (0.5 - pt.y * 0.5) * h]
}

const output = path.resolve('output/playwright/world-play')
await mkdir(output, { recursive: true })
const source = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
})
await source.listen()
const base = 'http://127.0.0.1:' + source.httpServer.address().port
const html =
  '<!DOCTYPE html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0}#stage{height:100vh;position:relative}dialog{z-index:999}</style><div id="stage"></div>'
const software = process.argv.includes('--software'),
  suffix = software ? '-software' : ''
const tapOnly = process.argv.includes('--tap-only')
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  headless: !process.argv.includes('--headed'),
  ...(software
    ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
    : {}),
})
try {
  const page = await browser.newPage({
    viewport: { width: 1140, height: 680 },
    locale: 'zh-CN',
  })
  const errors = [],
    report = { spaces: [], pranks: [], errors }
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/play-review', (r) =>
    r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  )
  await page.goto(base + '/play-review')
  report.routes = await page.evaluate(async () => {
    const { breakFacilities, breakNavigation, spawnPoint } =
      await import('/src/world/breakrooms.ts')
    let count = 0
    for (const space of ['pantry', 'arcade']) {
      const nav = breakNavigation[space]
      for (let id = 0; id < 12; id++) {
        const initial = spawnPoint(id)
        if (!nav.openPoint(initial)) throw Error('blocked spawn ' + space + id)
        for (const [key, to] of Object.entries(breakFacilities[space])) {
          let prev = initial
          for (const point of nav.route(prev, to)) {
            const n = Math.ceil(
              Math.hypot(point.x - prev.x, point.z - prev.z) / 0.057,
            )
            for (let i = 0; i <= n; i++) {
              const f = n ? i / n : 0
              if (
                !nav.openPoint({
                  x: prev.x + (point.x - prev.x) * f,
                  z: prev.z + (point.z - prev.z) * f,
                })
              )
                throw Error('blocked segment ' + space + '/' + key)
            }
            prev = point
          }
          if (Math.hypot(prev.x - to.x, prev.z - to.z) > 0.24)
            throw Error('unreachable ' + space + '/' + key)
          count++
        }
      }
    }
    return count
  })
  for (const space of tapOnly ? [] : ['office', 'pantry', 'arcade']) {
    await page.evaluate(async (space) => {
      const { createOffice } = await import('/src/world/index.ts')
      window.room?.dispose()
      window.pranks = []
      window.poses = []
      window.selects = []
      window.people = [
        {
          id: 'self',
          name: '小桃 · 试演',
          seat: 0,
          space,
          x: 1.7,
          z: 3.42,
          allowPlay: false,
          action: 'idle',
          appearance: { outfit: 'varsity', shirt: '#496f64' },
        },
        {
          id: 'friend',
          name: '阿苏 · 试演',
          seat: 2,
          space,
          x: 2.57,
          z: 3.85,
          allowPlay: true,
          action: 'idle',
          appearance: { outfit: 'sundress', shirt: '#d49476', hair: 'bun' },
        },
        {
          id: 'closed',
          name: '暂不参与',
          seat: 1,
          space,
          x: 1.77,
          z: 3.49,
          allowPlay: false,
          action: 'idle',
        },
        {
          id: 'remote',
          name: '远处同事',
          seat: 4,
          space,
          x: -2.25,
          z: 4.41,
          allowPlay: true,
          action: 'idle',
        },
        {
          id: 'outside',
          name: '另一个空间',
          seat: 5,
          space: space === 'office' ? 'pantry' : 'office',
          x: 1.81,
          z: 3.49,
          allowPlay: true,
          action: 'idle',
        },
      ]
      window.room = createOffice(
        document.querySelector('#stage'),
        {
          onSelect: (h) => selects.push(h),
          onMove: (x, z, action) => poses.push({ x, z, action }),
          onDeparted: () => {},
          onPrank: (id) => pranks.push(id),
        },
        space,
      )
      room.setPeople(people, 'self')
    }, space)
    await page.waitForFunction(
      () => document.querySelector('canvas').dataset.actors === '4',
    )
    assert.deepEqual(
      await page.evaluate(() => [
        room.nearbyTarget(),
        room.nearbyTarget('closed'),
        room.nearbyTarget('remote'),
        room.nearbyTarget('remote', 8),
      ]),
      ['friend', null, null, 'remote'],
    )
    await page.locator('canvas').focus()
    await page.keyboard.press('j')
    assert.deepEqual(await page.evaluate(() => pranks), ['friend'])
    await page.evaluate(() => {
      const input = document.createElement('input')
      input.id = 'edit'
      document.body.appendChild(input)
      input.focus()
    })
    await page.keyboard.type('j')
    assert.equal(await page.locator('#edit').inputValue(), 'j')
    await page.evaluate(() => {
      document.querySelector('#edit').remove()
      const dialog = document.createElement('dialog')
      dialog.textContent = '设置'
      document.body.appendChild(dialog)
      dialog.showModal()
    })
    await page.keyboard.press('j')
    assert.equal(await page.evaluate(() => pranks.length), 1)
    await page.evaluate(() => document.querySelector('dialog').remove())
    const friend = page.getByRole('button', { name: '阿苏 · 试演' })
    const beforeClicks = await page.evaluate(() => [...selects])
    await friend.dblclick()
    assert.deepEqual(await page.evaluate(() => pranks), ['friend', 'friend'])
    assert.deepEqual(
      await page.evaluate(() => selects),
      beforeClicks,
      space + ' double-click does not open a profile',
    )
    await friend.click()
    await page.waitForFunction((n) => selects.length > n, beforeClicks.length)
    assert.equal(await page.evaluate(() => selects.at(-1).id), 'friend')
    await page.evaluate(() => {
      people = people.map((p) =>
        p.id === 'closed' ? { ...p, x: 0.87, z: 5.18 } : p,
      )
      room.setPeople(people, 'self')
    })
    await page.waitForTimeout(430)
    await page.screenshot({ path: path.join(output, space + suffix + '.png') })
    const stats = await page
      .locator('canvas')
      .evaluate((c) => ({ ...c.dataset, width: c.width, height: c.height }))
    report.spaces.push({ id: space, ...stats })
    await page.evaluate(() =>
      room.setLabels({
        office: '午后研究所',
        pantry: '拿铁站',
        arcade: '像素顶楼',
        coffee: '奶泡池',
        game: '旋钮俱乐部',
      }),
    )
    const portalDest = space === 'office' ? '拿铁站' : '午后研究所'
    const [portalX, portalY] = screenPoint(space, 4.06, 1.7, 5.72)
    await page.mouse.move(portalX, portalY)
    await page
      .getByRole('tooltip')
      .filter({ hasText: '前往' + portalDest })
      .waitFor()
    await page.mouse.click(portalX, portalY)
    assert.equal(
      await page.evaluate(() => selects.at(-1).label),
      '前往' + portalDest,
    )
    if (space !== 'office') {
      const pos = space === 'pantry' ? [2.3, 1.23, -4.52] : [-3.92, 1.53, -4.38]
      await page.mouse.move(...screenPoint(space, ...pos))
      await page
        .getByRole('tooltip')
        .filter({ hasText: space === 'pantry' ? '奶泡池' : '旋钮俱乐部' })
        .waitFor()
    }
    await page.evaluate(() => room.setLabels({}))
    await page.mouse.move(9, 9)
    if (space === 'arcade') {
      await page.evaluate(() => room.command('game', '1'))
      await page
        .waitForFunction(() => poses.at(-1)?.action === 'game', null, {
          timeout: 45000,
        })
        .catch(async (error) => {
          throw Error(
            error.message +
              ' ' +
              JSON.stringify(
                await page.evaluate(() => ({
                  hidden: document.hidden,
                  latest: poses.slice(-3),
                  canvas: document.querySelector('canvas').dataset,
                })),
              ),
          )
        })
      await page.screenshot({
        path: path.join(output, 'arcade-playing' + suffix + '.png'),
      })
      await page.evaluate(() => room.setPeople([], null))
      await page.waitForTimeout(200)
      const frame1 = await page.locator('canvas').screenshot(),
        cache1 = await page
          .locator('canvas')
          .getAttribute('data-cache-rebuilds')
      await page.waitForTimeout(480)
      const frame2 = await page.locator('canvas').screenshot(),
        cache2 = await page
          .locator('canvas')
          .getAttribute('data-cache-rebuilds')
      assert.ok(
        !frame1.equals(frame2),
        'cabinet thumbnails change with an empty room',
      )
      if (software) {
        assert.equal(
          cache1,
          cache2,
          'animated thumbnails do not invalidate the static cache',
        )
        assert.ok(Number(cache1) > 0)
      }
      await page.evaluate(() => room.setPeople(people, 'self'))
      report.liveGameScreens = true
    }
    await page.evaluate(() => room.command('happyRun'))
    await page.waitForFunction(() => poses.at(-1)?.action === 'happyRun')
    await page.evaluate(() => room.command('roam'))
    await page.waitForFunction(() => poses.at(-1)?.action === 'walk')
    await page.evaluate(() => room.command('idle'))
  }
  await page.evaluate(async () => {
    window.room?.dispose()
    window.people = [
      {
        id: 'self',
        name: '小桃',
        seat: 0,
        space: 'pantry',
        allowPlay: true,
        x: 0.6,
        z: 2.6,
        action: 'idle',
        appearance: { outfit: 'varsity', shirt: '#53866d' },
      },
      {
        id: 'friend',
        name: '阿苏',
        seat: 2,
        space: 'pantry',
        allowPlay: true,
        x: 1.75,
        z: 2.45,
        action: 'idle',
        appearance: { outfit: 'sundress', shirt: '#ca8e78', hair: 'bun' },
      },
    ]
    const { createOffice } = await import('/src/world/index.ts')
    window.room = createOffice(
      document.querySelector('#stage'),
      { onSelect: () => {}, onMove: () => {}, onDeparted: () => {} },
      'pantry',
    )
    room.setPeople(people, 'self')
  })
  await page.evaluate(() =>
    room.playPrank({
      id: 'wide-preview',
      kind: 'tap',
      from: 'self',
      to: 'friend',
      combo: 2,
    }),
  )
  await page
    .locator('[data-prank-person="friend"]')
    .waitFor({ state: 'visible' })
  await page.waitForTimeout(180)
  if (!tapOnly)
    await page.screenshot({
      path: path.join(output, 'tap-wide' + suffix + '.png'),
    })
  await page
    .locator('[data-prank-person="friend"]')
    .waitFor({ state: 'detached' })
  await page.evaluate(() => {
    room.command('focusPerson', 'friend')
    room.zoom(1)
    room.zoom(1)
    room.zoom(1)
  })
  for (const kind of tapOnly ? ['tap'] : ['tap', 'paper', 'tomato', 'argue']) {
    if (kind === 'tap') {
      const receipt = await captureTap(
        page,
        path.join(output, 'tap-reaction' + suffix + '.png'),
      )
      await writeFile(
        path.join(output, 'tap-capture' + suffix + '.json'),
        JSON.stringify(receipt, null, 2) + '\n',
      )
      await page
        .locator('[data-prank-person="friend"]')
        .waitFor({ state: 'detached' })
      report.pranks.push(kind)
      continue
    }
    await page.evaluate((type) => {
      const e = {
        id: type,
        kind: type,
        from: 'self',
        to: 'friend',
        combo: 3,
        phrase: type === 'argue' ? '咖啡归我啦！' : '',
      }
      room.playPrank(e)
      room.playPrank(e)
    }, kind)
    const target = page.locator('[data-prank-person="friend"]')
    if (kind === 'paper' || kind === 'tomato') {
      await page.waitForTimeout(180)
      await page.screenshot({
        path: path.join(output, kind + '-in-flight' + suffix + '.png'),
      })
    }
    await target.waitFor({ state: 'visible' })
    assert.equal(await target.count(), 1)
    if (kind === 'argue') await page.waitForTimeout(340)
    await page.screenshot({
      path: path.join(output, kind + '-reaction' + suffix + '.png'),
    })
    if (kind === 'argue') {
      assert.equal(await page.locator('[data-prank-person="self"]').count(), 2)
      await page.getByText('咖啡归我啦！').waitFor()
    }
    await target.waitFor({ state: 'detached' })
    report.pranks.push(kind)
  }
  if (!tapOnly) {
    await page.evaluate(() => {
      room.setPeople(
        people.filter((p) => p.id === 'self'),
        'self',
      )
      room.command('happyRun', 'lounge')
    })
    await page.waitForTimeout(360)
    await page.evaluate(() => room.command('focusPerson', 'self'))
    await page.screenshot({
      path: path.join(output, 'happy-run' + suffix + '.png'),
    })
  }
  await page.evaluate(() => room.dispose())
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(report, null, 2))
  if (!tapOnly)
    await writeFile(
      path.join(output, 'report' + suffix + '.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
} finally {
  await browser.close()
  await source.close()
}
