import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {chromium} from 'playwright'
import {temporaryOffice} from './temp-office.mjs'
import {makeServer} from '../server/index.mjs'

const publicURL=process.env.MOYU_PREVIEW_URL
const fixture=publicURL?null:await temporaryOffice('ai-play-preview')
const server=fixture?makeServer({directory:fixture.directory,distribution:resolve(process.env.MOYU_DIST||'dist')}):null
const url=publicURL||('http://127.0.0.1:'+(await server.listen(0)).port+'/')
const out=resolve(process.env.MOYU_EVIDENCE||'output/playwright/auto-play')
await mkdir(out,{recursive:true})
const browser=await chromium.launch({channel:'msedge'})
try {
  const page=await browser.newPage({viewport:{width:1380,height:920},locale:'zh-CN'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  // Public smoke uses only the guest showroom; never write to the real account database.
  await page.route('**/api/**',r=>r.request().method()==='GET'?r.continue():r.abort())
  await page.goto(url)
  const dock=page.locator('.play-dock'),targets=dock.getByLabel('互动对象')
  await page.locator('.world canvas[data-ai-actors="3"]').waitFor()
  assert.ok(await dock.getByLabel('允许被逗').isChecked())
  const ai=targets.locator('optgroup[label="AI 同事"] option:enabled')
  assert.equal(await ai.count(),3)
  const id=await ai.nth(2).getAttribute('value')
  assert.ok(id.startsWith('ai:showroom:'))
  await targets.selectOption(id)
  await dock.locator('.play-move-paper').click()
  const label=page.locator('.world [data-person-id="'+id+'"]')
  await label.getByText(/愣了一下/).waitFor()
  await page.reload()
  await targets.selectOption(id)
  await dock.getByLabel('目标反应').getByText('愣了一下').waitFor()
  await label.getByText(/愣了一下/).waitFor()
  await page.locator('.scene').screenshot({path:join(out,'preview-ai.png')})
  assert.deepEqual(errors,[])
  const report={at:new Date().toISOString(),entry:url,browser:browser.version(),targetCount:3,checked:true,previewReactionRestored:true,errors}
  await writeFile(join(out,'preview.json'),JSON.stringify(report,null,2))
  console.log(JSON.stringify(report))
}finally {await browser.close();await server?.close();await fixture?.dispose()}
