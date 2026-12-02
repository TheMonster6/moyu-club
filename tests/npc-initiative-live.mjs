import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
import { sampleOfficeBots } from '../shared/ai-office.mjs'

const temp = await temporaryOffice('npc-initiative')
const out = resolve(
  process.env.MOYU_EVIDENCE || 'output/playwright/npc-initiative',
)
await mkdir(out, { recursive: true })
const epoch = Date.now()
let travel = 0,
  travelStarted = null
const botClock = () =>
  epoch + travel + (travelStarted === null ? 0 : Date.now() - travelStarted)
const service = makeServer({
  directory: temp.directory,
  distribution: resolve(process.env.MOYU_DIST || 'dist'),
  botClock,
  botRandom: () => 0,
})
const { port } = await service.listen(0, '127.0.0.1'),
  base = 'http://127.0.0.1:' + port
const pages = [],
  browsers = [],
  checks = [],
  errors = []
async function api(route, body, token, method = 'POST') {
  const res = await fetch(base + '/api' + route, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  assert.ok(res.ok, route + ' ' + data.error)
  return data
}
async function wait(check, message, ms = 18000) {
  const end = Date.now() + ms
  while (!(await check())) {
    assert.ok(Date.now() < end, message)
    await delay(50)
  }
}
async function attach(account) {
  const browser = await chromium.launch({ channel: 'msedge' })
  browsers.push(browser)
  const page = await browser.newPage({ viewport: { width: 1320, height: 900 } })
  const events = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('websocket', (ws) =>
    ws.on('framereceived', (frame) => {
      const e = JSON.parse(frame.payload.toString())
      if (e.type === 'play' || e.type === 'bots') events.push(e)
    }),
  )
  await page.goto(base)
  await page.evaluate(
    (t) => localStorage.setItem('offwork.session.v1', t),
    account.token,
  )
  await page.reload()
  await page
    .locator('.scenefooter')
    .getByText(/实时已连接/)
    .waitFor()
  const p = { page, account, events, dock: page.locator('.play-dock') }
  pages.push(p)
  return p
}
async function approach(p, id) {
  await p.dock.getByLabel('互动对象').selectOption(id)
  await p.dock.getByTitle('走到同事身边').click()
  await wait(async () => {
    const { user } = await api('/me', null, p.account.token, 'GET')
    return user.pose?.action === 'chat'
  }, '未到指定同事身边')
}
async function hit(p, kind) {
  await delay(400)
  const resp = p.page.waitForResponse((r) => r.url() === base + '/api/play')
  await p.dock.locator('.play-move-' + kind).click()
  const r = await resp
  assert.equal(r.status(), 200)
  return (await r.json()).item
}
const npcEvents = (p) =>
  p.events
    .filter((e) => e.type === 'play' && e.item.initiative)
    .map((e) => e.item)
async function observed(id, reason) {
  await wait(
    () =>
      pages.every((p) =>
        npcEvents(p).some((e) => e.from === id && e.initiative === reason),
      ),
    reason + ' 两端未收到',
  )
  const first = npcEvents(pages[0]).find(
    (e) => e.from === id && e.initiative === reason,
  )
  for (const p of pages)
    assert.equal(npcEvents(p).filter((e) => e.id === first.id).length, 1)
  return first
}
try {
  const account = async (nick, i) =>
    api('/register', {
      username: 'npc-social-' + i,
      password: 'isolated-npc-test',
      nickname: nick,
    })
  const alice = await account('云朵', 1),
    ben = await account('花生', 2)
  const { room } = await api('/rooms', { name: '午后纸团实验室' }, alice.token)
  await api('/rooms/join', { code: room.code }, ben.token)
  const a = await attach(alice),
    b = await attach(ben)
  const [first, second] = sampleOfficeBots(room.id, 0)
  // First player is the passerby's later target. Only the second is eligible for a retort.
  await Promise.all([approach(a, first.id), approach(b, first.id)])
  for (let i = 0; i < 4; i++) await hit(a, 'tap')
  await hit(a, 'tea')
  await delay(2900)
  assert.equal(npcEvents(a).length, 0)
  assert.equal(npcEvents(b).length, 0)
  checks.push('生气后在还手前收到奶茶，两端均无还手事件')
  await hit(a, 'tap')
  await hit(a, 'tap')
  await hit(b, 'tap')
  const reply = await observed(first.id, 'retort')
  assert.equal(reply.to, ben.user.id)
  assert.equal(reply.kind, 'tap')
  await b.page
    .locator('.world [data-prank-person="' + ben.user.id + '"]')
    .filter({ hasText: '💢' })
    .waitFor()
  await b.page.locator('.scene').screenshot({ path: join(out, 'reply.png') })
  await hit(b, 'tap')
  await delay(2800)
  assert.equal(npcEvents(a).filter((e) => e.initiative === 'retort').length, 1)
  checks.push('两位玩家先后挑逗，只回最近的花生一下；同一轮生气没有再回')
  await approach(a, second.id)
  // Jump past idle work only. The encounter, projectile, cooldowns and all subsequent movement run in real time.
  for (travel = 60000; travel < 95000; travel += 100) {
    if (sampleOfficeBots(room.id, travel)[1].pose.action === 'walk') break
  }
  assert.ok(travel < 95000)
  travelStarted = Date.now()
  const paper = await observed(second.id, 'passing')
  assert.equal(paper.kind, 'paper')
  assert.equal(paper.to, alice.user.id)
  await a.page
    .locator('.world [data-prank-person="' + alice.user.id + '"]')
    .filter({ hasText: '💢' })
    .waitFor()
  await a.page.locator('.scene').screenshot({ path: join(out, 'paper.png') })
  await wait(
    () =>
      a.events.some(
        (e) =>
          e.type === 'bots' &&
          e.bots.some(
            (bot) =>
              bot.id === second.id &&
              bot.space === 'arcade' &&
              bot.pose.action === 'game',
          ),
      ),
    '丢完纸团后没有继续到机台',
    35000,
  )
  assert.equal(npcEvents(a).length, 2)
  checks.push(
    '路过丢一枚纸团后继续原行程，到游戏厅操作机台；受保护的玩家没有被接力整蛊',
  )
  const guest = await browsers[0].newPage({
    viewport: { width: 1320, height: 900 },
  })
  guest.on('pageerror', (e) => errors.push(e.message))
  await guest.goto(base)
  const dock = guest.locator('.play-dock')
  await dock.getByLabel('互动对象').selectOption('ai:showroom:14')
  await dock.getByTitle('走到同事身边').click()
  // A fourth accepted tap at close range makes the local showroom actor angry.
  const demoLevel = (level) =>
    dock.locator('.play-reaction[data-level="' + level + '"]')
  for (let i = 0; i < 28 && !(await demoLevel('angry').count()); i++) {
    await dock.locator('.play-move-tap').click()
    await delay(390)
  }
  await demoLevel('angry').waitFor()
  await guest
    .locator('.sidecard.mood[data-reaction-level="startled"]')
    .waitFor()
  await guest
    .locator('.world [data-prank-person="ai:showroom:14"]')
    .filter({ hasText: '这下扯平啦' })
    .waitFor()
  checks.push('未登录试玩也使用同一套还手规则，玩家本人的心情卡收到反应')
  assert.deepEqual(errors, [])
  const report = {
    browser: browsers[0].version(),
    checks,
    received: pages.map((p) =>
      npcEvents(p).map((e) => ({
        id: e.id,
        kind: e.kind,
        initiative: e.initiative,
      })),
    ),
    controlled:
      '固定路过抽签并跳过前段码字等待，互动延迟和去机台的行走使用真实时间',
    errors,
  }
  await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(checks))
} finally {
  for (const browser of browsers) await browser.close()
  await service.close()
  await temp.dispose()
}
