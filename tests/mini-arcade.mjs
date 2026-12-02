import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rmdir, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const cache=path.resolve('.cache'), output=path.resolve('output/playwright')
await Promise.all([mkdir(cache,{recursive:true}),mkdir(output,{recursive:true})])
const root=await mkdtemp(path.join(cache,'mini-arcade-test-'))
const harness=`
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import {MiniArcade,PlayDock} from '@dock'
import '@office-style'
const noop=()=>{}
function Harness(){
 const [space,setSpace]=useState('office'),[open,setOpen]=useState(false),[player,setPlayer]=useState('fish1')
 return <><PlayDock selfId={player} space={space} onSpace={setSpace} prefs={{}} members={[]}
   onPlay={noop} onPrefs={noop} onLabels={noop} onStatus={noop} onTakeover={noop}
   onActivity={a=>{document.querySelector('#activity').textContent=a}}
   onMiniGame={()=>setOpen(true)}/>
   <button onClick={()=>setPlayer('fish2')}>切换本机测试玩家</button><output id="activity"/>
   {open&&<MiniArcade playerKey={player} onClose={()=>setOpen(false)}/>}</>
}
createRoot(document.querySelector('#app')).render(<Harness/>)
`
await writeFile(path.join(root,'fixture.tsx'),harness)
await writeFile(path.join(root,'index.html'),'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><div id="app"></div><script type="module" src="/fixture.tsx"></script>')
const server=await createServer({root,configFile:false,logLevel:'error',cacheDir:path.join(cache,'mini-arcade-vite'),
  esbuild:{jsx:'automatic'},resolve:{alias:{'@dock':path.resolve('src/play/index.tsx'),'@office-style':path.resolve('src/style.css')}},
  server:{host:'127.0.0.1',port:0,hmr:false,fs:{allow:[process.cwd()]}}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',chromiumSandbox:true})
  const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:740},locale:'zh-CN'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true})
  await page.locator('.play-station-office').waitFor()
  assert.equal(await button('开一局').count(),0)
  await page.locator('.play-station-arcade').click()
  await button('玩街机').click()
  assert.equal(await page.locator('#activity').innerText(),'game')
  assert.equal(await page.getByRole('dialog').count(),0)
  await button('开一局').click()
  const d=page.getByRole('dialog',{name:'小鱼接星'})
  const board=d.locator('canvas')
  const lane=n=>page.getByRole('img',{name:'小鱼在第 '+n+' 条泳道，共 5 条泳道',exact:true})
  const score=()=>d.getByLabel('当前得分').innerText().then(Number)
  const best=()=>d.getByLabel('本机最佳分数').innerText().then(Number)
  await lane(3).waitFor()
  const started=Date.now()
  await page.keyboard.press('ArrowLeft')
  await lane(2).waitFor()
  await button('向右游',d).tap()
  await lane(3).waitFor()
  assert.equal(await best(),0)
  await page.waitForFunction(()=>Number(document.querySelector('[aria-label="当前得分"]').textContent)>0)
  const firstScore=await score()
  // Steer to the next falling star using its actual bright pixels, independent
  // of the game state. This catches score loops that only work by standing still.
  const falling=await page.waitForFunction(()=>{
    const c=document.querySelector('.mini-screen canvas'), ctx=c.getContext('2d')
    const {data}=ctx.getImageData(0,36,c.width,57)
    for(let y=56;y>=0;y--) for(let x=0;x<c.width;x++) {
      const i=(y*c.width+x)*4
      if(data[i]===255 && data[i+1]===241 && data[i+2]===154) {
        const lane=Math.round((x-26)/39)
        if(lane!==2) return {lane}
      }
    }
    return false
  },null,{timeout:5000})
  const next=(await falling.jsonValue()).lane
  for(let i=0;i<Math.abs(next-2);i++) await page.keyboard.press(next<2?'ArrowLeft':'ArrowRight')
  await lane(next+1).waitFor()
  await page.waitForFunction(old=>Number(document.querySelector('[aria-label="当前得分"]').textContent)>old,firstScore,{timeout:5500})
  await d.screenshot({path:path.join(output,'mini-arcade-playing.png')})
  assert.equal(await board.isVisible(),true)
  await d.getByRole('heading',{name:'时间到'}).waitFor({timeout:25000})
  assert.ok(Date.now()-started>=18500,'一局不应提前结束')
  const points=await score()
  assert.ok(points>=2)
  assert.equal(await best(),points)
  assert.equal(await d.getByLabel('剩余秒数').innerText(),'0')
  assert.equal(await button('向左游',d).isDisabled(),true)
  await d.screenshot({path:path.join(output,'mini-arcade-finished.png')})
  await button('再开一局',d).tap()
  await lane(3).waitFor()
  assert.equal(await score(),0);assert.equal(await best(),points)
  await page.keyboard.press('Escape')
  await d.waitFor({state:'hidden'})
  await button('开一局').click()
  assert.equal(await best(),points)
  await button('关闭',d).click()
  await button('切换本机测试玩家').click()
  await button('开一局').click()
  assert.equal(await best(),0,'每个玩家应保留自己的本机成绩')
  assert.deepEqual(errors,[])
  console.log(JSON.stringify({browser:browser.version(),roundSeconds:20,keyboard:true,touch:true,scored:points,finished:true,restarted:true,isolatedBest:true,pageErrors:errors}))
} finally {
  await browser?.close()
  await server.close()
  for(const name of ['fixture.tsx','index.html']) await unlink(path.join(root,name))
  await rmdir(root)
}
