import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir, mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { createServer } from 'vite'

// Isolated component harness. Transport and multiplayer checks use the real
// host and SQLite in separate integration tests.
const component = `
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {PlayDock} from '@play-dock'
const members=[
  {id:'me',nickname:'我',space:'office',online:true},
  {id:'tea',nickname:'小茶',space:'office',online:true,playPrefs:{allowPlay:true}},
  {id:'tree',nickname:'阿树',space:'office',online:true,playPrefs:{allowPlay:true}},
  {id:'quiet',nickname:'小静',space:'office',online:true,playPrefs:{allowPlay:false}},
  {id:'off',nickname:'已下线',space:'office',online:false,playPrefs:{allowPlay:true}},
  {id:'arc',nickname:'可乐',space:'arcade',kind:'ai'}
]
window.playLog=[]
function Harness(){
  const [space,onSpace]=useState('office'),[target,onTarget]=useState('')
  const [prefs,setPrefs]=useState({allowPlay:false,autopilot:false,phrases:{}})
  const [labels,setLabels]=useState({})
  const [combo,setCombo]=useState(0)
  return <PlayDock space={space} selfId="me" members={members} targetId={target} onTarget={onTarget}
    prefs={prefs} labels={labels} canEditLabels={!location.search.includes('visitor')} preview
    onSpace={onSpace} combo={combo} pilotStatus="正在自己的工位码字"
    onPrefs={patch=>{window.playLog.push(patch);setPrefs(p=>({...p,...patch,phrases:{...p.phrases,...patch.phrases}}))}}
    onLabels={patch=>{window.playLog.push(patch);setLabels(l=>({...l,...patch}))}}
    onTakeover={()=>setPrefs(p=>({...p,autopilot:false}))}
    onPlay={(kind,id)=>{window.playLog.push([kind,id]);setCombo(c=>c+1)}}
    onActivity={kind=>window.playLog.push(kind)}
    onStatus={()=>window.playLog.push('status')}/>
}
createRoot(document.querySelector('#app')).render(<Harness/>)
`
const cache = path.resolve('.cache')
await mkdir(cache,{recursive:true})
const fixture = await mkdtemp(path.join(cache,'play-panel-fixture-'))
await writeFile(path.join(fixture,'fixture.tsx'),component)
await writeFile(path.join(fixture,'index.html'),'<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>*{box-sizing:border-box}body{background:#f3f4e9;color:#294638;font:14px system-ui;margin:12px}#app{max-width:720px;margin:0 auto}</style><div id="app"></div><script type="module" src="/fixture.tsx"></script>')
const server = await createServer({
  root:fixture, cacheDir:path.join(cache,'vite-play-dock'),
  configFile:false, logLevel:'error', esbuild:{jsx:'automatic'},
  resolve:{alias:{'@play-dock':path.resolve('src/play/index.tsx')}},
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd()]}},
})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge',chromiumSandbox:true})
  const page=await browser.newPage({viewport:{width:800,height:700},locale:'zh-CN'})
  page.setDefaultTimeout(8000)
  const errors=[]
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)})
  page.on('console',message=>{if(message.type()==='error')console.error(message.text())})
  page.on('requestfailed',request=>console.error('Request failed:',request.url(),request.failure()?.errorText))
  const url='http://127.0.0.1:'+server.httpServer.address().port+'/'
  await page.goto(url)
  const button=(label,scope=page)=>scope.getByRole('button',{name:label,exact:true})
  const target=page.getByLabel('互动对象')
  await target.waitFor()
  assert.equal(await target.inputValue(),'tea')
  assert.equal(await target.locator('option[value=quiet]').isDisabled(),true)
  assert.equal(await target.locator('option[value=off]').count(),0)
  await target.selectOption('tree')
  await page.locator('.play-move-tap').click({clickCount:2})
  await page.getByText('2 连击',{exact:true}).waitFor()
  await button('丢纸团').click()
  await button('扔番茄').click()
  await button('拌嘴').click()
  assert.deepEqual(await page.evaluate(()=>window.playLog.slice(-5)),[
    ['tap','tree'],['tap','tree'],['paper','tree'],['tomato','tree'],['argue','tree'],
  ])
  await button('茶水间').click()
  assert.equal(await target.isDisabled(),true)
  assert.equal(await page.locator('.play-move-tap').isDisabled(),true)
  await button('游戏休息区').click()
  assert.equal(await target.inputValue(),'arc')
  assert.match(await target.locator('option[value=arc]').innerText(),/AI/)
  assert.equal(await page.locator('.play-reaction .play-ai-label').innerText(),'AI')
  await button('玩街机').click()
  await button('举手跑').click()
  await button('自定义状态').click()
  assert.deepEqual(await page.evaluate(()=>window.playLog.slice(-3)),['game','happyRun','status'])
  await button('角色托管').click()
  await page.getByText('正在自己的工位码字').waitFor()
  const style=page.getByRole('combobox',{name:'托管风格'})
  assert.equal(await style.inputValue(),'balanced')
  await style.selectOption('social')
  assert.deepEqual(await page.evaluate(()=>window.playLog.at(-1)),{pilotStyle:'social'})
  await button('我来接管').click()
  assert.equal(await button('角色托管').getAttribute('aria-pressed'),'false')
  assert.equal(await style.inputValue(),'social')
  await page.getByLabel('允许被逗').check()
  await button('空间与文字').click()
  let d=page.getByRole('dialog',{name:'自定义办公室文字'})
  await d.getByLabel('游戏休息区',{exact:true}).fill('街机角')
  await d.getByLabel('拌嘴',{exact:true}).fill('斗嘴')
  await d.getByLabel('我的下班车票',{exact:true}).fill('自由通行证')
  await d.getByLabel('顶部茶水间入口',{exact:true}).fill('闲聊')
  await button('保存修改',d).click()
  await button('街机角').waitFor()
  await button('斗嘴').waitFor()
  assert.deepEqual(await page.evaluate(()=>window.playLog.at(-1)),{arcade:'街机角',argue:'斗嘴',pass:'自由通行证',boardNav:'闲聊'})
  await button('动作短语').click()
  d=page.getByRole('dialog',{name:'我的动作短语'})
  await d.getByLabel('斗嘴',{exact:true}).fill('￥％！')
  await button('保存修改',d).click()
  assert.deepEqual(await page.evaluate(()=>window.playLog.at(-1)),{phrases:{argue:'￥％！'}})
  await button('动作短语').click()
  assert.equal(await d.getByLabel('斗嘴',{exact:true}).inputValue(),'￥％！')
  await page.keyboard.press('Escape')
  await d.waitFor({state:'hidden'})
  await page.setViewportSize({width:390,height:740})
  await button('办公室').click()
  await page.locator('.play-move-tap').waitFor()
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
  if(process.env.PLAY_DOCK_EVIDENCE_DIR) {
    await mkdir(process.env.PLAY_DOCK_EVIDENCE_DIR,{recursive:true})
    await page.locator('.play-dock').screenshot({path:path.join(process.env.PLAY_DOCK_EVIDENCE_DIR,'play-dock-narrow.png')})
  }
  await page.goto(url+'?visitor')
  await target.waitFor()
  assert.equal(await button('空间与文字').count(),0)
  assert.deepEqual(errors,[])
  console.log('通过：三空间切换、同意/在场目标、普通连击和三个互动动作、自定义标签短语、托管与手动接管、非房主限制、390px 布局。')
} finally {
  await browser?.close();await server.close()
  for(const name of ['fixture.tsx','index.html']) await unlink(path.join(fixture,name))
  await rmdir(fixture)
}
