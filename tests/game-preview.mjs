import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'
const scratch = await temporaryOffice('moyu-preview'),
  service = makeServer({ directory: scratch.directory })
const { port } = await service.listen(0),
  base = 'http://127.0.0.1:' + port
const out = 'output/playwright/moyu',
  browser = await chromium.launch({ channel: 'msedge' })
await mkdir(out, { recursive: true })
const page = await browser.newPage({
  viewport: { width: 1440, height: 990 },
  locale: 'zh-CN',
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const button = (name, scope = page) =>
  scope.getByRole('button', { name, exact: true })
const modal = () => page.getByRole('dialog')
const spaceTabs = () => page.getByRole('group', { name: '切换空间' })
const beforeScreenshot = async () => {
  await page.evaluate(() => scrollTo(0, 0))
  await page.locator('.world canvas').waitFor()
  await page.waitForTimeout(700)
}
try {
  await page.goto(base)
  assert.match(await page.title(), /摸鱼万岁/)
  await beforeScreenshot()
  await page.screenshot({ path: out + '/office-web.png' })
  await page.getByTitle('换装', { exact: true }).click()
  await modal().getByLabel('服装款式', { exact: true }).selectOption('sundress')
  await modal().getByLabel('昵称').fill('跳跳鱼')
  await button('保存角色', modal()).click()
  await button('自定义状态', page.locator('.play-dock')).click()
  await modal().getByLabel('状态名称').fill('等一份奶油面包')
  await modal().getByLabel('想说的话').fill('窗边见')
  await modal().getByLabel('对应动作').selectOption('read')
  await button('保存状态', modal()).click()
  await page
    .locator('.personal-mood')
    .getByText(/等一份奶油面包/)
    .waitFor()
  await page.reload()
  await page
    .locator('.world')
    .getByRole('button', { name: /跳跳鱼.*等一份奶油面包/ })
    .waitFor()
  await button('空间与文字').click()
  await modal().getByLabel('游戏休息区', { exact: true }).fill('像素鱼厅')
  await modal().getByLabel('我的状态', { exact: true }).fill('小鱼心情')
  await button('保存修改', modal()).click()
  await page.getByRole('heading', { name: '小鱼心情' }).waitFor()
  await button('茶水间', spaceTabs()).click()
  await page
    .locator('.livepill')
    .getByText(/茶水间/)
    .waitFor()
  await beforeScreenshot()
  await page.screenshot({ path: out + '/pantry-web.png' })
  await button('像素鱼厅', spaceTabs()).click()
  await page
    .locator('.livepill')
    .getByText(/像素鱼厅/)
    .waitFor()
  await beforeScreenshot()
  await page.screenshot({ path: out + '/arcade-web.png' })
  await page.getByRole('button', { name: '举手走', exact: true }).click()
  await page.getByRole('button', { name: '玩街机', exact: true }).click()
  await button('开一局').click()
  await page.getByRole('dialog', { name: /小鱼接星/ }).waitFor()
  await modal().screenshot({ path: out + '/mini-arcade.png' })
  await button('关闭', modal()).click()
  await page.getByRole('button', { name: '下载游戏', exact: true }).click()
  await modal()
    .getByRole('link', { name: /下载 ZIP/ })
    .waitFor()
  await modal().screenshot({ path: out + '/download.png' })
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await beforeScreenshot()
  await page.screenshot({ path: out + '/mobile-web.png' })
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  )
  assert.deepEqual(errors, [])
  await writeFile(
    out + '/preview-results.json',
    JSON.stringify(
      {
        browser: browser.version(),
        checks: [
          '三空间真实页面',
          '换装、昵称和自定义文字状态刷新保留',
          '空间与栏目自定义即时更新',
          '移动端无横向溢出',
          '网页便携版下载入口',
        ],
        errors,
      },
      null,
      2,
    ),
  )
  console.log('网页预览自定义、三空间、换装与窄屏验证通过')
} finally {
  await browser.close()
  await service.close()
  await scratch.dispose()
}
