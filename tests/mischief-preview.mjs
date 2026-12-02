import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'

const temp = await temporaryOffice('preview-reactions')
const service = makeServer({
  directory: temp.directory,
  distribution: resolve(process.env.MOYU_DIST || 'dist'),
})
const { port } = await service.listen(0)
const browser = await chromium.launch({ channel: 'msedge' })
const out = 'output/playwright/mischief-preview'
await mkdir(out, { recursive: true })
const page = await browser.newPage({
  viewport: { width: 1390, height: 950 },
  locale: 'zh-CN',
})
const errors = [],
  transitions = []
page.on('pageerror', (e) => errors.push(e.message))
const level = (name) =>
  page.locator('.play-reaction[data-level="' + name + '"]')
const person = page.locator('.world button').filter({ hasText: '小满' })
const move = (kind) => page.locator('.play-move-' + kind).click()
const t0 = Date.now()
async function record(name) {
  await level(name).waitFor({ timeout: 16000 })
  transitions.push({
    level: name,
    elapsedMs: Date.now() - t0,
    text: await person.textContent(),
  })
}
try {
  await page.goto('http://127.0.0.1:' + port)
  await page.getByLabel('互动对象').selectOption('show-3')
  await person.getByText(/心情不错/).waitFor()
  await page.getByTitle('走到同事身边').click()
  // The selected colleague is initially across the office. Only the first in-range attempt can land.
  for (let i = 0; i < 16 && !(await level('startled').count()); i++) {
    await move('tap')
    await page.waitForTimeout(480)
  }
  await record('startled')
  await move('sticky')
  await record('annoyed')
  await page.waitForTimeout(420)
  await move('squeak')
  await page.waitForTimeout(420)
  await move('tap')
  await record('angry')
  await person.getByText(/气鼓鼓/).waitFor()
  assert.doesNotMatch(await person.textContent(), /心情不错/)
  await page.screenshot({ path: out + '/angry.png' })
  await page.reload()
  await page.getByLabel('互动对象').selectOption('show-3')
  await record('angry')
  // No clock mocking: a quiet 12 seconds should bring four points down to three.
  await record('annoyed')
  await page.getByTitle('走到同事身边').click()
  for (let i = 0; i < 16 && (await level('annoyed').count()); i++) {
    await move('tea')
    await page.waitForTimeout(480)
  }
  await record('startled')
  await move('tea')
  await record('calm')
  await person.getByText(/心情不错/).waitFor()
  await page.screenshot({ path: out + '/settled.png' })
  assert.deepEqual(errors, [])
  await writeFile(
    out + '/report.json',
    JSON.stringify(
      { browser: browser.version(), realTime: true, transitions, errors },
      null,
      2,
    ),
  )
  console.log(
    '试玩：混用道具、气鼓鼓、刷新恢复、自然降温、奶茶与恢复原心情均通过。',
  )
} finally {
  await browser.close()
  await service.close()
  await temp.dispose()
}
