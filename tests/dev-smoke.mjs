import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { temporaryOffice } from './temp-office.mjs'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { chromium } from 'playwright'

const reservation = createServer()
reservation.listen(0, '127.0.0.1')
await once(reservation, 'listening')
const port = reservation.address().port
await new Promise((resolve) => reservation.close(resolve))
const scratch = await temporaryOffice('vite')
const child = fork('scripts/dev.mjs', [], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: '0',
    VITE_PORT: String(port),
    DATA_DIR: scratch.directory,
  },
  silent: true,
})
const closed = once(child, 'exit')
const origin = 'http://127.0.0.1:' + port
let log = ''
for (const stream of [child.stdout, child.stderr])
  stream.on('data', (chunk) => (log += chunk))
let browser
try {
  const deadline = Date.now() + 30000
  while (true) {
    const health = await fetch(origin + '/api/health')
      .then((r) => r.json())
      .catch(() => null)
    if (health?.ok) break
    if (child.exitCode !== null || Date.now() > deadline)
      throw Error('Vite 未能启动：' + log)
    await new Promise((r) => setTimeout(r, 140))
  }
  browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || 'msedge',
  })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin)
  const result = await page.evaluate(async () => {
    const post = async (path, body, token = '') => {
      const res = await fetch('/api' + path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error)
      return data
    }
    const { token } = await post('/register', {
      username: 'dev-check',
      password: 'example-dev-test',
    })
    await post('/rooms', { name: '调试房间' }, token)
    return new Promise((resolve, reject) => {
      const ws = new WebSocket('ws://' + location.host + '/ws')
      const timer = setTimeout(() => {
        ws.close()
        reject(Error('缺少 WebSocket 快照'))
      }, 5000)
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }))
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'snapshot') {
          clearTimeout(timer)
          resolve(msg.members.length)
          ws.close()
        }
      }
    })
  })
  assert.equal(result, 1)
  assert.deepEqual(errors, [])
  console.log('Vite 正常启动，页面、同源 HTTP 注册建房与 WebSocket 快照通过。')
} finally {
  await browser?.close()
  if (child.connected) child.send({ type: 'shutdown' })
  await closed
  await scratch.dispose()
}
