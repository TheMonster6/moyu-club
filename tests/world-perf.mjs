import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {createServer} from 'vite'

const fullOffice=process.argv.includes('--full-office')
const humans=fullOffice?24:12
const withAI=fullOffice||process.argv.includes('--with-ai')
const args=process.argv.slice(2).filter(value=>!['--with-ai','--full-office'].includes(value))
const label=args[0]||(withAI?'office-with-ai':'baseline')
const revision=args[1]||'HEAD'
const original=label==='baseline'||label.startsWith('fixed-before')
const fixed=label.startsWith('fixed-')
assert.ok(/^[a-z0-9-]+$/.test(label))
const sourceRoot=path.resolve(process.env.MOYU_SOURCE_ROOT||'.')
const git=(...args)=>execFileSync('git',['-C',sourceRoot,...args],{maxBuffer:8*1024*1024})
const commit=git('rev-parse',revision).toString().trim()
const extras=['src/reaction-copy.ts','shared/prank-rules.mjs','shared/ai-office.mjs','shared/office-layout.mjs','shared/hr-story.mjs','shared/amenities.mjs','shared/billiards.mjs']
const files=original?git('ls-tree','-r','--name-only',commit,'src/world',...extras).toString().trim().split(/\r?\n/):
  (await readdir(path.join(sourceRoot,'src/world'),{recursive:true,withFileTypes:true})).filter(e=>e.isFile()).map(e=>path.relative(sourceRoot,path.join(e.parentPath,e.name)).replaceAll('\\','/')).sort()
const root=path.resolve('.cache/world-perf',label)
if(!original)files.push(...extras)
if(withAI)assert.ok(files.includes('shared/ai-office.mjs'),'The selected revision must include AI colleague support')
const out=path.join(sourceRoot,'output/playwright/world-perf')
await mkdir(out,{recursive:true})
const hash=createHash('sha256')
for(const file of files) {
  const bytes=original?git('show',commit+':'+file):await readFile(path.join(sourceRoot,file))
  hash.update(file+'\0').update(bytes)
  const target=path.join(root,file)
  await mkdir(path.dirname(target),{recursive:true})
  await writeFile(target,bytes)
}
const hashWorld=hash.digest('hex')
const template='<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font:13px system-ui,"Microsoft YaHei",sans-serif;color:#315545;background:#f7f0df}canvas{display:block}#world{position:relative;height:100vh}</style><div id="world"></div>'
await writeFile(path.join(root,'index.html'),template)
const server=await createServer({root,configFile:false,logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false},optimizeDeps:{include:['three','three/addons/geometries/RoundedBoxGeometry.js','three/addons/utils/BufferGeometryUtils.js']}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:1020,height:600},deviceScaleFactor:1,locale:'zh-CN'})
  if(fixed) await page.addInitScript(()=>Object.defineProperty(window,'devicePixelRatio',{value:0.76}))
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port)
  await page.evaluate(async ({withAI,humans})=>{
    const {createOffice}=await import('/src/world/index.ts')
    const peers=Array.from({length:humans},(_,i)=>({id:'test-'+i,name:'试演 '+String(i+1).padStart(2,'0'),seat:i,shift:'working',action:['type','read','mouse'][i%3]}))
    const room=createOffice(document.getElementById('world'),{onMove(){},onSelect(){},onDeparted(){}})
    const bots=withAI?(await import('/shared/ai-office.mjs')).sampleOfficeBots('perf-review',0).map(bot=>({...bot,name:bot.nickname})):[]
    room.setPeople([...peers,...bots],peers[0].id)
    window.room=room
  },{withAI,humans})
  await page.waitForFunction(({withAI,humans})=>{
    const data=document.querySelector('canvas')?.dataset
    return Number(data?.actors)===humans&&(!withAI||data.aiActors==='3'&&Number(data.totalActors)===humans+3)
  },{withAI,humans},{timeout:30000})
  const warmupMs=fixed?5000:2500
  await page.waitForTimeout(warmupMs)
  const perf=await page.evaluate(()=>new Promise(done=>{
    const gaps=[],canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2'),ext=gl.getExtension('WEBGL_debug_renderer_info')
    let last=-1,start=null,prev=null
    function step(t){
      const frame=room.renderedFrames()
      if(frame!==last){
        if(prev!==null)gaps.push(t-prev)
        else start=t
        last=frame;prev=t
      }
      if(prev-start<6500){requestAnimationFrame(step);return}
      const sorted=[...gaps].sort((a,b)=>a-b)
      const quantile=q=>+sorted[Math.floor((sorted.length-1)*q)].toFixed(2)
      done({renderer:gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),meanFps:+(1000*gaps.length/(prev-start)).toFixed(2),p50ms:quantile(.50),p95ms:quantile(.95),p99ms:quantile(.99),samples:gaps.length,durationMs:prev-start,buffer:[canvas.width,canvas.height],css:[canvas.clientWidth,canvas.clientHeight],dataset:{...canvas.dataset},intervals:gaps.map(x=>+x.toFixed(2))})
    }
    requestAnimationFrame(step)
  }))
  assert.match(perf.renderer,/swiftshader/i);assert.deepEqual(errors,[])
  if(fixed) assert.deepEqual(perf.buffer,[775,456])
  await page.screenshot({path:path.join(out,label+'.png')})
  const humanActors=Number(perf.dataset.actors),aiActors=Number(perf.dataset.aiActors||0)
  const actors=Number(perf.dataset.totalActors||humanActors+aiActors)
  assert.equal(humanActors,humans);assert.equal(aiActors,withAI?3:0);assert.equal(actors,humans+(withAI?3:0))
  const recipe=humans+' 名测试角色就座，动作 type/read/mouse，固定办公区镜头'+(withAI?'，另有 3 名 AI 处于日程起始的笔记本打字状态':'')
  const report={label,commit,hashWorld,browser:browser.version(),actors,humanActors,aiActors,withAI,devicePixelRatio:fixed?0.76:1,warmupMs,recipe,...perf,errors}
  await writeFile(path.join(out,label+'.json'),JSON.stringify(report,null,2)+'\n')
  const {intervals,...summary}=report;console.log(JSON.stringify(summary))
  if(fullOffice){
    assert.equal(perf.dataset.avatarDetail,'overview')
    await page.evaluate(()=>room.focusFacility('pool0'))
    await page.waitForFunction(()=>document.querySelector('canvas').dataset.avatarDetail==='full')
  }
  await page.evaluate(()=>room.dispose())
}finally{await browser?.close();await server.close()}
