import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { temporaryOffice } from './temp-office.mjs'
import path from 'node:path'
import { chromium } from 'playwright'
import WebSocket from 'ws'
import { makeServer } from '../server/index.mjs'

const scratch = await temporaryOffice('world')
const dir = scratch.directory
const output = path.resolve('output/playwright')
await mkdir(output, { recursive: true })
let server = makeServer({ directory: dir })
const { port } = await server.listen(0)
const base = 'http://127.0.0.1:' + port
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || 'msedge',
  headless: true,
})
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  locale: 'zh-CN',
})
page.setDefaultTimeout(25000)
const issues = [],
  sockets = [],
  summary = {
    browser: browser.version(),
    results: [],
    frames: {},
    errors: issues,
  }
page.on('pageerror', (error) => issues.push(error.message))
let observedPoses = 0
page.on('websocket', (socket) =>
  socket.on('framereceived', ({ payload }) => {
    if (typeof payload === 'string' && payload.includes('"type":"pose"'))
      observedPoses++
  }),
)
const button = (name) => page.getByRole('button', { name, exact: true })
const shot = (name) =>
  page.screenshot({ path: path.join(output, name + '.png') })
async function api(route, body, token, method = body ? 'POST' : 'GET') {
  const res = await fetch(base + '/api' + route, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  if (!res.ok) throw Error(route + ' ' + data.error)
  return data
}
async function waitPose(token, test, label, timeout = 45000) {
  const until = Date.now() + timeout
  while (Date.now() < until) {
    const data = await api('/me', null, token)
    if (test(data.user)) return data.user
    await new Promise((r) => setTimeout(r, 220))
  }
  throw Error('未观察到动作 ' + label)
}
async function actorCount(n) {
  await page.waitForFunction(
    (n) =>
      Number(document.querySelector('.world canvas')?.dataset.actors) === n,
    n,
    { timeout: 55000 },
  )
}
async function perf() {
  return page.locator('.world canvas').evaluate((canvas) => ({
    ...canvas.dataset,
    width: canvas.width,
    height: canvas.height,
  }))
}
let phase = '访客预览'
try {
  await page.goto(base)
  await actorCount(3)
  await shot('office-preview')
  summary.frames.preview = await perf()
  if (process.env.VISUAL_ONLY) {
    console.log(JSON.stringify(summary.frames))
    process.exitCode = 0
  } else {
    await page.getByTitle('黄昏', { exact: true }).click()
    await shot('office-dusk')
    await page.getByTitle('夜晚', { exact: true }).click()
    await shot('office-night')
    await page.getByTitle('日间', { exact: true }).click()
    const img = page.locator('img.runner')
    assert.ok(await img.evaluate((e) => e.complete && e.naturalWidth > 0))
    await page.setViewportSize({ width: 390, height: 844 })
    await shot('office-mobile')
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    )
    await page.setViewportSize({ width: 1440, height: 900 })
    summary.results.push('访客预览、三个时段、手机宽度与车票插画')
    phase = '12 个真实账号同场'
    const names = [
      '南枝',
      '小海',
      '阿澄',
      '芥末',
      '木棉',
      '小秋',
      '桔子',
      '白桃',
      '芽芽',
      '米粒',
      '阿岚',
      '山竹',
    ]
    const users = []
    for (const [i, nickname] of names.entries()) {
      const account = await api('/register', {
        username: 'worlduser' + i,
        password: 'room-test-only',
        nickname,
      })
      users.push(account)
    }
    const owner = users[0],
      { room } = await api('/rooms', { name: '松果编辑部' }, owner.token)
    for (const [i, u] of users.slice(1).entries()) {
      await api('/rooms/join', { code: room.code }, u.token)
      await api(
        '/profile',
        {
          avatar: names[i + 1].slice(-1),
          job: ['设计师', '程序员', '运营'][i % 3],
        },
        u.token,
        'PATCH',
      )
      await api('/shift', { mode: 'working' }, u.token)
      const socket = new WebSocket(base.replace('http:', 'ws:') + '/ws')
      sockets.push(socket)
      await new Promise((resolve, reject) => {
        socket.on('open', () =>
          socket.send(JSON.stringify({ type: 'auth', token: u.token })),
        )
        socket.once('message', (data) =>
          JSON.parse(data).type === 'snapshot'
            ? resolve()
            : reject(Error('联机快照缺失')),
        )
        socket.once('error', reject)
      })
    }
    await button('加入办公室').click()
    await page.getByLabel('用户名').fill('worlduser0')
    await page.getByLabel('密码').fill('room-test-only')
    const login = page.waitForResponse((r) => r.url() === base + '/api/login')
    await button('登录办公室').click()
    const token = (await (await login).json()).token
    await actorCount(12)
    await shot('office-twelve')
    summary.frames.twelve = await perf()
    const initialPoses = observedPoses
    const renderSample = page.evaluate(
      () =>
        new Promise((resolve) => {
          const intervals = []
          const start = performance.now()
          let last = start
          function tick(now) {
            intervals.push(now - last)
            last = now
            if (now - start < 4200) return requestAnimationFrame(tick)
            const sorted = intervals.slice(1).sort((a, b) => a - b)
            resolve({
              frames: sorted.length,
              p50Ms: +sorted[Math.floor(sorted.length * 0.5)].toFixed(2),
              p95Ms: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2),
            })
          }
          requestAnimationFrame(tick)
        }),
    )
    for (let step = 0; step < 40; step++) {
      sockets.forEach((socket, i) =>
        socket.send(
          JSON.stringify({
            type: 'pose',
            x: -8 + i * 0.63 + step * 0.032,
            z: 4.21,
            angle: Math.PI / 2,
            action: 'walk',
          }),
        ),
      )
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const sample = await renderSample
    await page.waitForTimeout(200)
    const delivered = observedPoses - initialPoses
    assert.equal(delivered, 440)
    summary.frames.moving = {
      ...sample,
      delivered,
      clients: 12,
      activeSenders: 11,
      ...(await perf()),
    }
    summary.results.push(
      '浏览器登录 + 11 个独立 WebSocket，12 个真实账号角色同屏',
    )
    phase = '工位、上下班与状态'
    await button('开始上班').click()
    await waitPose(
      token,
      (u) =>
        u.shift === 'working' &&
        ['type', 'read', 'mouse'].includes(u.pose?.action),
      '进入工位',
    )
    await button('咖啡角').click()
    await waitPose(token, (u) => u.pose?.action === 'drink', '前往咖啡角')
    await button('我的工位').click()
    await waitPose(
      token,
      (u) => ['type', 'read', 'mouse'].includes(u.pose?.action),
      '返回工位',
    )
    await page.getByTitle('自定义状态').click()
    await page.getByLabel('状态名称').fill('午后读书')
    await page.getByLabel('想说的话').fill('在办公室读一本新书')
    await button('保存状态').click()
    assert.equal((await api('/me', null, token)).user.status.name, '午后读书')
    await page.locator('.account').click()
    await button('装扮工位').click()
    await page.getByLabel('桌面摆件').selectOption('duck')
    await page.getByLabel('工位伙伴').selectOption('cat')
    await button('保存工位').click()
    await waitPose(
      token,
      (u) => u.decoration.pet === 'cat' && u.decoration.ornament === 'duck',
      '装扮',
    )
    await page.reload()
    await actorCount(12)
    assert.equal((await api('/me', null, token)).user.status.name, '午后读书')
    await button('自愿加班').click()
    await waitPose(
      token,
      (u) => u.shift === 'overtime' && u.pose?.action === 'sigh',
      '加班',
    )
    await button('立刻下班').click()
    await waitPose(token, (u) => u.pose?.action === 'escape', '下班中途刷新')
    await page.reload()
    await page
      .getByRole('dialog', { name: /下班车票已盖章|周五下班快乐/ })
      .waitFor({ timeout: 65000 })
    await shot('office-departed')
    assert.equal((await api('/me', null, token)).user.shift, 'off')
    const journal = await api('/history', null, token)
    assert.equal(journal.departures, 1)
    assert.equal(journal.items[0].desk.ornament, 'duck')
    await button('收好车票').click()
    await button('重新进场').click()
    await waitPose(
      token,
      (u) =>
        u.shift === 'working' &&
        ['type', 'mouse', 'read'].includes(u.pose?.action),
      '重新进场',
    )
    summary.results.push(
      '开工入座、咖啡角、返岗、自定义状态、工位装扮、加班、下班途中刷新后续跑、单次盖章与重新进场',
    )
    phase = '断线重连'
    await server.close()
    await page
      .locator('.scenefooter')
      .getByText(/连接中断|正在重连/)
      .waitFor()
    server = makeServer({ directory: dir })
    await server.listen(port)
    await page
      .locator('.scenefooter')
      .getByText(/实时已连接/)
      .waitFor()
    await actorCount(1)
    assert.equal((await api('/room', null, token)).members.length, 12)
    assert.equal((await api('/me', null, token)).user.decoration.pet, 'cat')
    summary.results.push(
      '真实停服后自动重连，12 份成员资料恢复，离线角色正确隐藏',
    )
    assert.deepEqual(issues, [])
    await shot('office-reconnected')
    console.log(JSON.stringify(summary, null, 2))
  }
} catch (e) {
  console.error('FAIL', phase, e.message)
  await shot('browser-failure').catch(() => {})
  throw e
} finally {
  for (const s of sockets) s.terminate()
  await browser.close()
  await server.close()
  await scratch.dispose()
  await writeFile(
    path.join(output, 'world-test.json'),
    JSON.stringify(summary, null, 2),
  )
}
