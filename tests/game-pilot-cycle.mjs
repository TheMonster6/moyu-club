import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'

// Use the live product timer. Only the random choice is fixed to cover a round trip deterministically.
const scratch = await temporaryOffice('pilot-cycle'),
  app = makeServer({ directory: scratch.directory })
const { port } = await app.listen(0),
  origin = 'http://127.0.0.1:' + port
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
const errors = [],
  sequence = []
page.on('pageerror', (e) => errors.push(e.message))
let token
async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(origin + '/api' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const result = await res.json()
  assert.ok(res.ok, result.error)
  return result
}
async function waitFor(space, actions, timeout) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    const { user } = await api('/me')
    if (user.space === space && actions.includes(user.pose?.action)) {
      sequence.push({
        elapsedMs: Date.now() - epoch,
        space,
        action: user.pose.action,
      })
      return
    }
    await new Promise((r) => setTimeout(r, 350))
  }
  throw Error('未看到 ' + space + ' / ' + actions.join(','))
}
const epoch = Date.now()
try {
  const account = await api('/register', {
    username: 'autopilot-a',
    password: 'local-only-pilot',
    nickname: '小鱼试演',
  })
  token = account.token
  await api('/rooms', { name: '托管动画验收室' })
  await api(
    '/profile',
    {
      playPrefs: { pilotStyle: 'social' },
      appearance: { outfit: 'varsity', hair: 'crop', shirt: '#67a28d' },
    },
    'PATCH',
  )
  await page.goto(origin)
  await page.evaluate(
    (t) => localStorage.setItem('offwork.session.v1', t),
    token,
  )
  await page.reload()
  await page
    .locator('.scenefooter')
    .getByText(/实时已连接/)
    .waitFor()
  await page.getByRole('button', { name: '开始上班', exact: true }).click()
  await waitFor('office', ['type', 'read', 'mouse'], 25000)
  await page.evaluate(() => {
    Math.random = () => 0.97
  })
  await page.getByRole('button', { name: '角色托管', exact: true }).click()
  await waitFor('arcade', ['game'], 85000)
  await mkdir('output/playwright/moyu', { recursive: true })
  await page
    .locator('.scene')
    .screenshot({ path: 'output/playwright/moyu/pilot-playing.png' })
  await page.evaluate(() => {
    Math.random = () => 0.12
  })
  await waitFor('office', ['type', 'read', 'mouse'], 65000)
  await page.getByRole('button', { name: '我来接管', exact: true }).click()
  await page.getByRole('button', { name: '角色托管', exact: true }).waitFor()
  assert.equal((await api('/me')).user.playPrefs.autopilot, false)
  assert.deepEqual(errors, [])
  const report = {
    driver: browser.version(),
    realTime: true,
    controlledChoice: '0.97 for arcade, then 0.12 for office',
    sequence,
    errors,
  }
  await writeFile(
    'output/playwright/moyu/pilot-cycle.json',
    JSON.stringify(report, null, 2),
  )
  console.log(JSON.stringify(report))
} finally {
  await browser.close()
  await app.close()
  await scratch.dispose()
}
