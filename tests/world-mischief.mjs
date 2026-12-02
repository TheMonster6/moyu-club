import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import {
  applyPrank,
  reactionAt,
  seatPoint,
  SCREEN_OFF_MS,
} from '../shared/prank-rules.mjs'

const output = path.resolve('output/playwright/mischief-world')
await mkdir(output, { recursive: true })
const source = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0 },
})
await source.listen()
const base = 'http://127.0.0.1:' + source.httpServer.address().port
const software = process.argv.includes('--software'),
  portraitsOnly = process.argv.includes('--portraits')
const suffix = software ? '-software' : ''
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  headless: !process.argv.includes('--headed'),
  ...(software
    ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }
    : {}),
})
const page = await browser.newPage({
  viewport: { width: 1140, height: 680 },
  locale: 'zh-CN',
})
const errors = [],
  report = {
    browser: browser.version(),
    software,
    clock: 'Playwright controlled browser time, actual WebGL renders',
    captures: [],
    errors,
  }
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text())
})
const fullClip = { x: 0, y: 0, width: 1140, height: 680 },
  portraitClip = { x: 366, y: 104, width: 422, height: 456 }
async function setup(space, people, self, focus = 'friend') {
  await page.evaluate(
    async ({ space, people, self, focus }) => {
      window.room?.dispose()
      window.people = people
      window.selfId = self
      window.moves = []
      window.departures = 0
      const { createOffice } = await import('/src/world/index.ts')
      window.room = createOffice(
        document.querySelector('#stage'),
        {
          onSelect() {},
          onMove(x, z, action) {
            moves.push({ x, z, action })
          },
          onDeparted() {
            window.departures++
          },
        },
        space,
      )
      room.setPeople(people, self)
      if (focus) {
        room.command('focusPerson', focus)
        room.zoom(1)
        room.zoom(1)
        room.zoom(1)
        room.zoom(1)
      }
    },
    { space, people, self, focus },
  )
  await page.clock.runFor(320)
}
async function patch(id, changes) {
  await page.evaluate(
    ({ id, changes }) => {
      people = people.map((p) => (p.id === id ? { ...p, ...changes } : p))
      room.setPeople(people, selfId)
    },
    { id, changes },
  )
}
async function play(kind, id = kind, phrase) {
  await page.evaluate(
    ({ kind, id, phrase }) => {
      const event = { kind, id, from: 'sender', to: 'friend', combo: 1, phrase }
      room.playPrank(event)
      room.playPrank(event)
    },
    { kind, id, phrase },
  )
}
async function snapshot(name, clip = fullClip) {
  const before = await page.evaluate(() => ({
    frame: room.renderedFrames(),
    time: performance.now(),
    feedback: [...document.querySelectorAll('[data-prank-kind]')]
      .filter((e) => e.getClientRects().length)
      .map((e) => ({
        kind: e.dataset.prankKind,
        person: e.dataset.prankPerson,
        text: e.textContent,
      })),
    monitorPower: document.querySelector('canvas').dataset.monitorPower,
  }))
  assert.ok(before.frame > 0)
  if (software)
    await page.evaluate(() =>
      document.querySelector('canvas').getContext('webgl2').finish(),
    )
  await page.screenshot({
    path: path.join(output, name + suffix + '.png'),
    clip,
    timeout: software ? 45000 : 10000,
  })
  assert.equal(
    await page.evaluate(() => room.renderedFrames()),
    before.frame,
    'same real frame remains on screen during capture',
  )
  report.captures.push({ name, ...before })
  return before
}
async function checkLevel(level, caption) {
  const label = page.locator('[data-person-id="friend"]')
  assert.equal(await label.getAttribute('data-reaction'), level)
  assert.ok((await label.innerText()).includes(caption))
}
try {
  await page.route('**/mischief-review', (r) =>
    r.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0}#stage{height:100vh;position:relative}</style><div id="stage"></div>',
    }),
  )
  await page.goto(base + '/mischief-review')
  const epoch = Date.UTC(2026, 11, 2, 2)
  await page.clock.install({ time: epoch })
  await page.clock.pauseAt(epoch + 3000)
  const friend = {
    id: 'friend',
    name: '阿栗',
    seat: 1,
    action: 'cheer',
    status: '心情不错',
    space: 'pantry',
    reactionLevel: 'calm',
    angle: 0.06,
    x: 0.9,
    z: 3.15,
    appearance: { outfit: 'varsity', hair: 'crop', shirt: '#648b77' },
  }
  const sender = {
    id: 'sender',
    name: '小桃',
    seat: 3,
    action: 'idle',
    space: 'pantry',
    reactionLevel: 'calm',
    angle: -2.1,
    x: 2.48,
    z: 4.38,
    appearance: { outfit: 'sundress', hair: 'bun', shirt: '#cb9681' },
  }
  await setup('pantry', [friend], 'friend')
  const phases = [
    ['startled', '愣了一下', 1],
    ['annoyed', '不爽了', 2],
    ['angry', '气鼓鼓', 4],
  ]
  for (const [level, text, points] of phases) {
    assert.equal(
      reactionAt({ points, at: epoch, screenUntil: 0 }, epoch).level,
      level,
    )
    await patch('friend', { reactionLevel: level })
    await page.clock.runFor(level === 'angry' ? 1040 : 520)
    await checkLevel(level, text)
    await snapshot('portrait-' + level, portraitClip)
  }
  // Four points naturally fall to two after 24 s. One cup then removes those two points.
  await page.clock.fastForward(24000)
  const remaining = reactionAt(
    { points: 4, at: epoch, screenUntil: 0 },
    epoch + 24000,
  )
  assert.equal(remaining.points, 2)
  await patch('friend', { reactionLevel: remaining.level })
  await page.evaluate((p) => {
    people = [...people, p]
    room.setPeople(people, selfId)
  }, sender)
  await page.clock.runFor(128)
  const cooled = applyPrank(
    { points: 4, at: epoch, screenUntil: 0 },
    'tea',
    epoch + 24000,
  )
  const teaLevel = reactionAt(cooled, epoch + 24000).level
  assert.equal(teaLevel, 'calm')
  await patch('friend', { reactionLevel: teaLevel })
  await play('tea', 'portrait-tea')
  await page.clock.runFor(1088)
  await checkLevel('calm', '心情不错')
  const milk = await snapshot('portrait-after-tea', portraitClip)
  assert.ok(
    milk.feedback.some((x) => x.kind === 'tea' && x.text.includes('奶茶')),
  )
  assert.ok(milk.feedback.every((x) => !x.text.includes('💢')))
  await page.clock.runFor(2200)
  await snapshot('portrait-original-cheer-restored', portraitClip)
  assert.equal(await page.evaluate(() => moves.at(-1).action), 'cheer')
  report.cooling = {
    before: 4,
    after24s: remaining.points,
    afterTea: cooled.points,
  }
  if (!portraitsOnly) {
    await checkMischief(friend, sender)
  }
  assert.deepEqual(errors, [])
  await writeFile(
    path.join(
      output,
      (portraitsOnly ? 'portraits' : 'report') + suffix + '.json',
    ),
    JSON.stringify(report, null, 2) + '\n',
  )
  console.log('PASS', report.captures.map((c) => c.name).join(', '))
} finally {
  await browser.close()
  await source.close()
}

async function checkMischief(friend, sender) {
  const standing = {
    ...friend,
    action: 'idle',
    status: '自由活动',
    angle: -2.66,
  }
  await setup('pantry', [standing, sender], 'sender')
  await play('sticky')
  await page.clock.runFor(750)
  await snapshot('sticky-attached')
  await play('squeak')
  await page.clock.runFor(530)
  const duck = await snapshot('squeak-duck')
  assert.ok(
    duck.feedback.some((e) => e.kind === 'squeak' && e.text.includes('吱')),
  )
  assert.ok(duck.feedback.every((e) => e.kind !== 'sticky'))
  await patch('friend', { allowPlay: false, reactionLevel: 'angry' })
  await page.clock.runFor(96)
  await checkLevel('calm', '自由活动')
  assert.equal(
    await page.locator('[data-prank-kind]').count(),
    0,
    'turning off play retires all received effects',
  )
  await play('sticky', 'late-sticky')
  await page.clock.runFor(64)
  assert.equal(await page.locator('[data-prank-kind]').count(), 0)
  await page.evaluate(() =>
    room.playPrank({
      kind: 'tea',
      id: 'quiet-sends',
      from: 'friend',
      to: 'sender',
      combo: 1,
    }),
  )
  await page.clock.runFor(800)
  assert.equal(
    await page
      .locator('[data-prank-kind="tea"][data-prank-person="sender"]')
      .count(),
    1,
    'quiet members may still offer items',
  )
  report.quiet = { incomingCleared: true, outgoingAllowed: true }
  const desk = seatPoint(0)
  const worker = {
    ...friend,
    seat: 0,
    space: 'office',
    shift: 'working',
    action: 'type',
    reactionLevel: 'calm',
    decor: { screen: 'design' },
    screenOff: false,
    ...desk,
    angle: Math.PI,
  }
  const guest = {
    ...sender,
    space: 'office',
    seat: 4,
    x: desk.x + 0.76,
    z: desk.z + 0.13,
    angle: -1.7,
  }
  await setup(
    'office',
    [{ ...worker, x: desk.x - 0.78, z: desk.z + 0.39, action: 'idle' }, guest],
    'sender',
    null,
  )
  await page.evaluate(() => {
    room.command('focus', '0')
    room.zoom(1)
    room.zoom(1)
    room.zoom(1)
  })
  await page.clock.runFor(160)
  const state = () =>
    page
      .locator('canvas')
      .evaluate((c) => ({
        power: c.dataset.monitorPower,
        temporary: c.dataset.screenOffSeats,
      }))
  assert.equal((await state()).power[0], '1')
  await snapshot('desk-powered-before')
  const monitorPatch = { x: 581, y: 222, width: 14, height: 9 }
  await patch('friend', { space: 'pantry', decor: { screen: 'sunset' } })
  await page.clock.runFor(96)
  const expectedSunset = await page.screenshot({ clip: monitorPatch })
  await patch('friend', { space: 'office', decor: { screen: 'design' } })
  await page.clock.runFor(96)
  const now = await page.evaluate(() => Date.now()),
    prank = applyPrank(null, 'unplug', now)
  assert.equal(prank.screenUntil - now, SCREEN_OFF_MS)
  const refresh = async () => {
    const view = reactionAt(prank, await page.evaluate(() => Date.now()))
    await patch('friend', {
      reactionLevel: view.level,
      screenOff: view.screenOff,
    })
    await page.clock.runFor(32)
  }
  await refresh()
  await play('unplug')
  await page.clock.runFor(470)
  assert.deepEqual(await state(), { power: '011111111111', temporary: '0' })
  await snapshot('desk-unplugged')
  await patch('friend', { space: 'pantry', decor: { screen: 'sunset' } })
  await page.clock.runFor(96)
  assert.equal(await page.evaluate(() => room.actorPosition('friend')), null)
  await snapshot('desk-owner-in-pantry-still-dark')
  assert.ok(
    !expectedSunset.equals(await page.screenshot({ clip: monitorPatch })),
    'the actual monitor stays dark while its owner is away',
  )
  const stableRebuild = await page
    .locator('canvas')
    .getAttribute('data-cache-rebuilds')
  for (let i = 0; i < 5; i++) {
    await patch('friend', { space: 'pantry', screenOff: true })
    await page.clock.runFor(32)
  }
  assert.equal(
    await page.locator('canvas').getAttribute('data-cache-rebuilds'),
    stableRebuild,
    'unchanged data does not rebuild a cached room',
  )
  // The owner is in another space. Advance the authoritative wall clock without
  // flooding the software rasterizer with redundant frames of the static desk.
  await page.clock.fastForward(3950)
  await refresh()
  assert.equal((await state()).power[0], '0')
  await page.clock.runFor(480)
  await refresh()
  assert.equal((await state()).power[0], '1')
  assert.equal((await state()).temporary, '')
  await snapshot('desk-restored-sunset')
  assert.ok(
    expectedSunset.equals(await page.screenshot({ clip: monitorPatch })),
    'restored panel pixels match the latest selected wallpaper',
  )
  await patch('friend', { screenOff: true })
  await patch('friend', { shift: 'off', action: 'off' })
  await patch('friend', { screenOff: false })
  await page.clock.runFor(80)
  assert.equal(
    (await state()).power[0],
    '0',
    'departed users keep their desk off after restoration',
  )
  await patch('friend', {
    seat: 6,
    shift: 'working',
    action: 'idle',
    screenOff: true,
  })
  await page.clock.runFor(64)
  assert.equal((await state()).power[0], '1')
  assert.equal((await state()).power[6], '0')
  await page.evaluate(() => {
    people = people.filter((p) => p.id !== 'friend')
    room.setPeople(people, selfId)
  })
  await page.clock.runFor(64)
  assert.equal((await state()).power[6], '1')
  assert.equal((await state()).temporary, '')
  await setup('office', [{ ...worker, reactionLevel: 'angry' }], 'friend', null)
  await page.evaluate(() => room.command('leave'))
  for (let i = 0; i < 15; i++) {
    await page.clock.runFor(1000)
    if (await page.evaluate(() => departures === 1)) break
  }
  assert.equal(await page.evaluate(() => departures), 1)
  const departure = await page.evaluate(() => [
    ...new Set(moves.map((x) => x.action)),
  ])
  assert.ok(
    departure.includes('pack') &&
      departure.includes('escape') &&
      departure.includes('off'),
  )
  await setup('pantry', [{ ...friend, reactionLevel: 'angry' }], 'friend')
  const start = await page.evaluate(() => room.actorPosition('friend'))
  await page.evaluate(() => room.command('happyRun', 'lounge'))
  await page.clock.runFor(480)
  const end = await page.evaluate(() => room.actorPosition('friend'))
  assert.ok(Math.hypot(start.x - end.x, start.z - end.z) > 0.4)
  await checkLevel('angry', '气鼓鼓')
  await page.evaluate(() => room.command('focusPerson', 'friend'))
  await page.clock.runFor(32)
  await snapshot('angry-still-mobile', portraitClip)
  report.screen = {
    blackoutSeconds: SCREEN_OFF_MS / 1000,
    activeRestored: true,
    ownerInPantry: true,
    latestWallpaperPixelMatch: true,
    departedStillOff: true,
    releasedSeatReset: true,
  }
  report.departure = departure
}
