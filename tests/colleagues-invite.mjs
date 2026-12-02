import assert from 'node:assert/strict'
import {mkdir,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {temporaryOffice} from './temp-office.mjs'
import {makeServer} from '../server/index.mjs'

const temp=await temporaryOffice('late-invite'),service=makeServer({directory:temp.directory,distribution:resolve(process.env.MOYU_DIST||'dist')})
const {port}=await service.listen(0)
const base='http://127.0.0.1:'+port
const out=resolve(process.env.MOYU_EVIDENCE||'output/playwright/colleagues')
const browser=await chromium.launch({channel:'msedge'})
const errors=[]
const context=()=>browser.newContext({viewport:{width:1360,height:920},locale:'zh-CN',permissions:['clipboard-read','clipboard-write']})
const button=(scope,name)=>scope.getByRole('button',{name,exact:true})
async function api(path,body,token,method='POST'){
  const r=await fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)})
  const data=await r.json(); assert.ok(r.ok,data.error); return data
}
async function pageFor(ctx){
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(18000);return p
}
function latch(){let open;const promise=new Promise(resolve=>open=resolve);return {open,promise}}
// Capture the response first; deliver its old contents only after WS has reported the arrival.
async function delayRead(page,name){
 const captured=latch(),release=latch(),done=latch()
 await page.route('**/api/'+name,async route=>{
   if(route.request().method()!=='GET')return route.continue()
   const response=await route.fetch()
   captured.open(await response.json())
   await release.promise
   try{await route.fulfill({response})}finally{done.open()}
 },{times:1})
 return {captured:captured.promise,release:release.open,done:done.promise}
}
let oldRoom,oldMe
try{
 await mkdir(out,{recursive:true})
 const host=await api('/register',{username:'invitehost',nickname:'小潮',password:'invite-fixture-password'})
 const {room}=await api('/rooms',{name:'迟到快照测试室'},host.token)
 const ctx=await context(),owner=await pageFor(ctx)
 await owner.goto(base)
 await owner.evaluate(t=>localStorage.setItem('offwork.session.v1',t),host.token)
 await owner.reload()
 await owner.locator('.world [data-person-id="'+host.user.id+'"]').waitFor()
 const timeOrigin=await owner.evaluate(()=>performance.timeOrigin)
 await button(owner,'邀请同事').click()
 await button(owner,'复制邀请链接').click()
 const link=await owner.evaluate(()=>navigator.clipboard.readText())
 assert.equal(new URL(link).searchParams.get('join'),room.code)
 await button(owner.getByRole('dialog'),'关闭').click()
 oldRoom=await delayRead(owner,'room')
 await api('/room',{theme:'dusk'},host.token,'PATCH')
 assert.equal((await oldRoom.captured).members.length,1)
 const guest=await pageFor(await context())
 await guest.goto(link)
 const auth=guest.getByRole('dialog')
 await button(auth,'注册').click()
 await auth.getByLabel('用户名').fill('arrivingguest')
 await auth.getByLabel('昵称').fill('小枝')
 await auth.getByLabel('密码').fill('invite-fixture-password')
 oldMe=await delayRead(guest,'me')
 const registered=guest.waitForResponse(r=>r.url()===base+'/api/register')
 await button(auth,'注册通行证').click()
 const {user}=await (await registered).json()
 assert.equal((await oldMe.captured).room,null)
 const join=guest.getByRole('dialog')
 assert.equal(await join.getByLabel('办公室邀请码').inputValue(),room.code)
 await button(join,'加入办公室').click()
 const avatar=owner.locator('.world [data-person-id="'+user.id+'"]')
 await avatar.waitFor()
 await guest.locator('.world [data-person-id="'+host.user.id+'"]').waitFor()
 oldRoom.release();oldMe.release();await Promise.all([oldRoom.done,oldMe.done])
 await owner.waitForTimeout(350)
 assert.ok(await avatar.isVisible())
 assert.ok(await guest.locator('.world [data-person-id="'+host.user.id+'"]').isVisible())
 await owner.locator('.memberrow').filter({hasText:'小枝'}).waitFor()
 assert.equal(await owner.evaluate(()=>performance.timeOrigin),timeOrigin)
 assert.equal(new URL(guest.url()).searchParams.has('join'),false)
 assert.deepEqual(errors,[])
 const report={passed:true,checks:['分享地址带本办公室邀请码','访客登录后预填并明确加入','房主未刷新即可看到新人','迟到的 /room 未抹掉已到达的真人','迟到的 /me 未将新成员退回预览'],errors}
 await writeFile(resolve(out,'invite-race.json'),JSON.stringify(report,null,2))
 console.log(JSON.stringify(report))
}finally{oldRoom?.release();oldMe?.release();await browser.close();await service.close();await temp.dispose()}
