import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const out=path.resolve('output/playwright/world-cache')
await mkdir(out,{recursive:true})
const server=await createServer({configFile:false,logLevel:'error',server:{host:'127.0.0.1',port:0,hmr:false}})
await server.listen()
let browser
try {
  browser=await chromium.launch({channel:'msedge',chromiumSandbox:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
  const page=await browser.newPage({viewport:{width:850,height:500},deviceScaleFactor:1})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',message=>{if(/shader error|VALIDATE_STATUS.*false/i.test(message.text())) errors.push(message.text())})
  await page.route('**/cache-fixture',route=>route.fulfill({contentType:'text/html',body:'<meta charset=utf-8><style>*{box-sizing:border-box}body{margin:0;background:#faf2da}#office{position:relative;width:100vw;height:100vh}</style><div id="office"></div>'}))
  await page.goto('http://127.0.0.1:'+server.httpServer.address().port+'/cache-fixture')
  await page.evaluate(async()=>{
    Object.defineProperty(window,'devicePixelRatio',{value:.76})
    const {createOffice}=await import('/src/world/index.ts')
    window.targetBinds=0
    const bind=WebGL2RenderingContext.prototype.bindFramebuffer
    WebGL2RenderingContext.prototype.bindFramebuffer=function(target,fb){
      if(fb && (target===this.FRAMEBUFFER||target===this.DRAW_FRAMEBUFFER)) window.targetBinds++
      return bind.call(this,target,fb)
    }
    window.actions=[]
    window.done=0
    window.room=createOffice(document.querySelector('#office'),{onSelect(){},onMove(x,z,action){window.actions.push(action)},onDeparted(){window.done++}})
    window.people=Array.from({length:12},(_,i)=>({id:'cache'+i,name:'试演'+i,seat:i,shift:'working',action:['type','read','mouse'][i%3]}))
    room.setPeople(people,'cache0')
  })
  const canvas=page.locator('#office canvas')
  await page.waitForFunction(()=>document.querySelector('canvas')?.dataset.staticCache==='color-depth'&&document.querySelector('canvas')?.dataset.actors==='12')
  const rec=[]
  async function capture(name) {
    const png=await canvas.screenshot({path:path.join(out,name+'.png')})
    return page.evaluate(async(data)=>{
      const bitmap=await createImageBitmap(await (await fetch('data:image/png;base64,'+data)).blob())
      const c=new OffscreenCanvas(80,48),ctx=c.getContext('2d')
      ctx.drawImage(bitmap,0,0,80,48);bitmap.close()
      return Array.from(ctx.getImageData(0,0,80,48).data)
    },png.toString('base64'))
  }
  const delta=(a,b)=>a.reduce((sum,x,i)=>sum+Math.abs(x-b[i]),0)/a.length
  async function refresh(name,act) {
    const count=await page.evaluate(()=>targetBinds)
    await act()
    await page.waitForFunction(before=>targetBinds>before,count,{timeout:8000})
    rec.push(name)
    return capture(name)
  }
  const day=await capture('day')
  const near=await refresh('zoom',()=>page.evaluate(()=>room.zoom(1)))
  assert.ok(delta(day,near)>1,'放大后静态办公室应移动')
  const reset=await refresh('reset',()=>page.evaluate(()=>room.resetView()))
  assert.ok(delta(day,reset)<delta(day,near),'镜头复位应恢复原办公室构图')
  const night=await refresh('night',()=>page.evaluate(()=>room.setTime('night')))
  assert.ok(delta(day,night)>3,'夜间灯光应改变间接光和台灯')
  await refresh('decor',()=>page.evaluate(()=>{
    people[0]={...people[0],decor:{pet:'cat',ornament:'duck',screen:'sunset'}}
    room.setPeople(people,'cache0')
  }))
  await refresh('resize',()=>page.setViewportSize({width:690,height:460}))
  assert.equal((await canvas.boundingBox()).width,690)
  await page.evaluate(()=>room.command('leave'))
  await page.waitForFunction(()=>done===1,null,{timeout:90000})
  await page.waitForFunction(()=>document.querySelector('canvas').dataset.actors==='11')
  const poses=await page.evaluate(()=>[...new Set(actions)])
  for(const action of ['pack','escape','cheer','off']) assert.ok(poses.includes(action),action)
  await capture('departure')
  assert.deepEqual(errors,[])
  const report={browser:browser.version(),cache:'color-depth',actorsBefore:12,actorsAfter:11,refresh:rec,zoomDelta:delta(day,near),resetDelta:delta(day,reset),nightDelta:delta(day,night),poses,errors}
  await writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report))
  await page.evaluate(()=>room.dispose())
} finally {await browser?.close();await server.close()}
