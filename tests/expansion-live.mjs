import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { makeServer } from '../server/index.mjs'
import { sampleOfficeBots } from '../shared/ai-office.mjs'
import { temporaryOffice } from './temp-office.mjs'

const dist = resolve(process.env.MOYU_DIST || 'dist')
const out = resolve(process.env.MOYU_EVIDENCE || 'output/playwright/expansion')
await mkdir(out, { recursive: true })
const scratch = await temporaryOffice('extension-browser')
const epoch = Date.now()
let storyTime = 0
const server = makeServer({
  directory: scratch.directory,
  distribution: dist,
  botClock: () => epoch + storyTime,
})
const base = 'http://127.0.0.1:' + (await server.listen(0, '127.0.0.1')).port
const checks = [],
  errors = [],
  clients = []
const record = (s) => {
  checks.push(s)
  console.log('PASS', s)
}
async function wait(fn, what, timeout = 35000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await fn()) return
    await delay(120)
  }
  throw Error(what)
}
async function api(token, path, body) {
  const response = await fetch(base + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await response.json()
  assert.ok(response.ok, path + ' ' + JSON.stringify(result).slice(0, 120))
  return result
}
const button = (p, name) => p.getByRole('button', { name, exact: true })
const auth = (n, nickname) =>
  api(null, '/register', { username: 'extension_' + n, password: 'local-office-tests', nickname })
async function client(user) {
  const browser = await chromium.launch({
    channel: 'msedge',
    headless: true,
    args: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  })
  const ctx = await browser.newContext({
    viewport: { width: 1380, height: 920 },
    locale: 'zh-CN',
    serviceWorkers: 'block',
  })
  const page = await ctx.newPage(),
    c = { browser, page, user }
  clients.push(c)
  page.setDefaultTimeout(30000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().includes('/api/'))
      console.error('HTTP', r.status(), new URL(r.url()).pathname)
  })
  await page.goto(base)
  await page.locator('.join').click()
  const form=page.getByRole('dialog')
  await form.getByLabel('用户名').fill(user.user.username)
  await form.getByLabel('密码').fill('local-office-tests')
  const login=page.waitForResponse(r=>r.url()===base+'/api/login'&&r.request().method()==='POST')
  await form.getByRole('button',{name:'登录办公室',exact:true}).click()
  const session=await (await login).json()
  assert.ok(session.room?.id&&session.user.id===user.user.id)
  user.token=session.token
  await page.locator('.scenefooter').getByText('实时已连接', { exact: false }).waitFor()
  await page.waitForFunction(
    () => document.querySelector('.world canvas')?.dataset.aiActors === '3',
  )
  return page
}
const openPanel = (p, name) =>
  p
    .getByRole('navigation', { name: '办公区设施' })
    .getByRole('button', { name, exact: true })
    .click()
const world = (p) => p.locator('.world canvas')
const info = (p) => world(p).evaluate((el) => JSON.parse(el.dataset.extension || '{}'))
const action = (p, id) =>
  p.locator('.world [data-person-id="' + id + '"]').getAttribute('data-action')
async function snap(p, name) {
  await p.locator('.world').scrollIntoViewIfNeeded()
  await p.screenshot({ path: join(out, name + '.png'), animations: 'allow' })
}
let passed = false
try {
  const [one, two, three] = await Promise.all([auth(1, '青禾'), auth(2, '向晚'), auth(3, '木木')])
  const { room } = await api(one.token, '/rooms', { name: '午后编辑部' })
  for (const u of [two, three]) await api(u.token, '/rooms/join', { code: room.code })
  const a = await client(one),
    b = await client(two)
  const roomState = () => api(one.token, '/room')
  await a.waitForFunction(() => document.querySelector('.world canvas').dataset.actors === '2')
  await snap(a, 'office')
  for (const p of [a, b]) await openPanel(p, '双人跑步机')
  await Promise.all([button(a, '上一号机').click(), button(b, '上二号机').click()])
  await Promise.all([
    a.getByLabel('跑步机1速度').selectOption('9'),
    b.getByLabel('跑步机2速度').selectOption('4'),
  ])
  await wait(
    async () => (await Promise.all([a, b].map(info))).every((s) => String(s.speeds) === '9,4'),
    '两台速度同步',
  )
  await wait(
    async () =>
      (
        await Promise.all([
          action(a, one.user.id),
          action(a, two.user.id),
          action(b, one.user.id),
          action(b, two.user.id),
        ])
      ).every((s) => s === 'treadmill'),
    '两端可见两名跑步角色',
  )
  await a.getByLabel('跑步时说句话').fill('慢一点，一起跑。')
  await a.getByTitle('发送跑步聊天').click()
  await b.locator('.run-messages').getByText('慢一点，一起跑。', { exact: false }).waitFor()
  await snap(a, 'treadmills')
  record('双端可见两名跑步角色，9/4 km/h 独立调速，群聊抵达另一台跑步机')
  await button(a, '下机').click()
  await wait(async () => {
    const s = (await roomState()).amenities
    return !s.mills[0] && s.mills[1]?.speed === 4
  }, '仅一号跑步机释放')
  await openPanel(a, '台球桌')
  await button(a, '加入球桌').click()
  await button(a, '击球').waitFor()
  await button(a, '击球').click()
  await wait(async () => (await roomState()).amenities.pool.serial === 1, '单人开球')
  await openPanel(b, '台球桌')
  await button(b, '加入球桌').click()
  await wait(async () => (await roomState()).amenities.pool.players.every(Boolean), '双人上桌')
  assert.equal(await button(b, '击球').isDisabled(), true)
  await button(a, '击球').click()
  await wait(async () => {
    const s = (await roomState()).amenities.pool
    return s.serial === 2 && s.players[s.turn] === two.user.id
  }, '同事轮流出杆')
  const before = (await roomState()).amenities.pool
  await snap(a, 'billiards')
  await button(a, '离开球桌').click()
  const c = await client(three)
  await openPanel(c, '台球桌')
  await button(c, '加入球桌').click()
  await wait(
    async () => (await roomState()).amenities.pool.players.includes(three.user.id),
    '第三位同事接手空位',
  )
  const after = (await roomState()).amenities.pool
  assert.deepEqual(after.balls, before.balls)
  assert.equal(after.serial, 2)
  assert.equal(after.players[after.turn], two.user.id)
  await wait(async () => await button(b, '击球').isEnabled(), '下一位可实际出杆')
  await button(b, '击球').click()
  await wait(async () => (await roomState()).amenities.pool.serial === 3, '另一位实际完成出杆')
  await clients[2].browser.close()
  await wait(
    async () => !(await roomState()).amenities.pool.players.includes(three.user.id),
    '断开释放球位',
  )
  record('单人开球、双人轮流、第三人原盘接手，断线释放位置')
  await openPanel(a, '前台与取件')
  await openPanel(b, '前台与取件')
  await button(a, '帮忙取附件').click()
  await button(a, '去门口递文件').waitFor()
  await wait(async () => await button(b, '帮忙取附件').isDisabled(), '他人看见附件已被领取')
  await button(a, '去门口递文件').click()
  await wait(async () => (await roomState()).amenities.delivery.done === 0, '附件抵达')
  const deliveryDoor = (await roomState()).amenities.door
  assert.equal(deliveryDoor.by, one.user.id)
  await openPanel(a, '老板办公室')
  await wait(async () => {
    const s = await info(a)
    return Date.now() > deliveryDoor.at + 4100 && s.doorAngle === 0 && !s.interiorVisible
  }, '交件后门关闭')
  await button(a, '走过去敲门').click()
  await wait(
    async () => (await roomState()).amenities.door.at > deliveryDoor.at,
    '新一次敲门已获接受',
  )
  await wait(async () => {
    const s = await info(a)
    return s.light === '应门' && s.interiorVisible && Math.abs(s.doorAngle) > 0.4
  }, '敲门灯和门扇动作')
  await snap(a, 'boss-open')
  await wait(async () => {
    const s = await info(a)
    return s.light === '空闲' && !s.interiorVisible && s.doorAngle === 0
  }, '关门和灯复位')
  await snap(a, 'boss-closed')
  record('可选择帮忙取件与递交，其他人看见占用，敲门、门扇和灯同步复位')
  const hrId = (await roomState()).bots.find((bot) => bot.hr).id
  const stages = [
    '接前台电话',
    '整理打印件',
    '糟了，附件还在打印机！',
    '敲老板的门',
    '在老板办公室',
    '出来又多了一摞',
    '怎么比刚才还多？',
  ]
  await openPanel(a, '前台与取件')
  for (const stage of stages) {
    let t = storyTime
    for (; t < 130000; t += 150) {
      if (sampleOfficeBots(room.id, t)[0].hr.stage === stage) break
    }
    assert.ok(t < 130000, stage)
    storyTime = t + 200
    await a.locator('.facility-card').getByText(stage, { exact: true }).waitFor()
    await b.locator('.facility-card').getByText(stage, { exact: true }).waitFor()
    if (stage === '接前台电话') await snap(a, 'hr-phone')
    if (stage === '在老板办公室') {
      await wait(async () => {
        const s = await info(a)
        return !s.interiorVisible && s.light === '会客'
      }, 'HR 会客关门')
      assert.equal(await a.locator('.world [data-person-id="' + hrId + '"]').isVisible(), false)
    }
    if (stage === '怎么比刚才还多？') {
      await openPanel(a, '老板办公室')
      await delay(400)
      await snap(a, 'hr-files')
    }
  }
  record('同一服务端 HR 日程，两端同步接电话、取件、折返、敲门、会客与多抱一摞文件出来')
  await a.setViewportSize({ width: 390, height: 844 })
  await openPanel(a, '双人跑步机')
  assert.equal(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
  await a.locator('.facility-card').scrollIntoViewIfNeeded()
  await a.screenshot({path:join(out,'mobile.png')})
  record('390px 视口可打开设施控件，页面无横向溢出')
  assert.deepEqual(errors, [])
  passed = true
} catch (e) {
  for (const [i, c] of clients.entries())
    if (!c.page.isClosed()) {
      await c.page
        .screenshot({ path: join(out, 'failure-' + i + '.png'), timeout: 3500 })
        .catch(() => {})
      console.error(
        'client',
        i,
        await c.page.locator('.facility-card').allTextContents(),
        await c.page.locator('.scenefooter').allTextContents(),
        await info(c.page).catch(() => ({})),
      )
    }
  throw e
} finally {
  await writeFile(
    join(out, 'multiplayer.json'),
    JSON.stringify({ passed, checks, errors }, null, 2) + '\n',
  )
  for (const c of clients) await c.browser.close()
  await server.close()
  await scratch.dispose()
}
