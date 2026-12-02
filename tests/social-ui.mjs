import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readdir, unlink, rmdir, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { makeServer } from '../server/index.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const distribution = process.env.SOCIAL_DIST || join(root,'dist')
await stat(join(distribution, 'index.html')).catch(() => { throw Error('请先运行 npm run build') })
const scratch = await mkdtemp(join(tmpdir(), 'off-work-social-'))
const service = makeServer({directory:scratch,distribution})
const {port} = await service.listen(0)
const origin = 'http://127.0.0.1:' + port
const evidence = process.env.SOCIAL_EVIDENCE || join(root,'output/playwright')
if (evidence) await mkdir(evidence,{recursive:true})
const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || 'msedge'})
const errors = []
const receivedPoses = new WeakMap()
async function api(path, token, body) {
  const response = await fetch(origin+'/api'+path,{method:body===undefined?'GET':'POST',
    headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},
    ...(body===undefined?{}:{body:JSON.stringify(body)})})
  const result = await response.json()
  if (!response.ok) throw Error(path+' '+result.error)
  return result
}
async function client() {
  const ctx = await browser.newContext({locale:'zh-CN',viewport:{width:1280,height:820}})
  const page = await ctx.newPage()
  const poses=[]
  receivedPoses.set(page,poses)
  page.on('websocket',socket=>socket.on('framereceived',frame=>{
    const event=JSON.parse(frame.payload.toString())
    if(event.type==='pose') poses.push({id:event.id,action:event.action,at:performance.now()})
  }))
  page.setDefaultTimeout(15000)
  page.on('pageerror', e=>errors.push(e.message))
  await page.goto(origin)
  return page
}
const button = (scope,name) => scope.getByRole('button',{name,exact:true})
async function tab(page,title) {
  if(!await page.locator('.drawer').isVisible()) await page.locator('.rightnav').getByTitle('消息通知').click()
  await page.locator('.drawerTabs').getByTitle(title,{exact:true}).click()
  return page.getByRole('dialog',{name:title,exact:true})
}
async function person(page,name) {
  const panel = await tab(page,'办公室成员')
  await panel.locator('.ow-person-top').filter({hasText:name}).click()
  return panel
}
async function shot(page,file) {
  if (evidence) {
    await page.locator('.toast').waitFor({state:'hidden'})
    await page.locator('.drawer').screenshot({path:join(evidence,'social-'+file+'.png')})
  }
}
async function checkComposer(page) {
  const [drawer,composer] = await Promise.all([page.locator('.drawer').boundingBox(),page.locator('.ow-composer').boundingBox()])
  assert.ok(drawer && composer)
  assert.ok(Math.abs(drawer.y+drawer.height-composer.y-composer.height)<4,'消息输入区应贴近抽屉底部')
}
const text = (scope,value) => scope.getByText(value,{exact:true})
async function until(condition, description, timeout=12000) {
  const stop = Date.now()+timeout
  while(Date.now()<stop) {
    if(await condition()) return
    await new Promise(r=>setTimeout(r,100))
  }
  throw Error(description)
}
async function jointDeparture(lan,lin,a,b) {
  await lin.setViewportSize({width:1280,height:820})
  for(const page of [lan,lin]) {
    if(await page.locator('.drawer').isVisible()) await page.getByTitle('关闭面板').click()
  }
  await Promise.all([lan,lin].map(page=>button(page,'开始上班').click({timeout:30000})))
  const participants = async ()=>(await api('/room',a.token)).members.filter(member=>member.id===a.user.id||member.id===b.user.id)
  await until(async()=>(await participants()).every(member=>member.shift==='working'&&member.pose?.action==='type'),'两人未到达工位开始工作',65000)
  const desk = (await participants()).find(member=>member.id===b.user.id).pose
  const roster = await person(lan,'小林')
  const notify = await tab(lin,'消息通知')
  const request = notify.locator('.ow-card').filter({hasText:'邀请你一起下班'})
  await button(roster,'邀约 · 一起下班').click()
  await button(request,'婉拒').click()
  await text(notify,'已婉拒邀约').waitFor()
  const refused = (await participants()).find(member=>member.id===b.user.id)
  assert.equal(refused.shift,'working')
  assert.deepEqual([refused.pose.x,refused.pose.z,refused.pose.action],[desk.x,desk.z,desk.action],'拒绝后收件人的角色须仍在原工位工作')
  assert.equal((await api('/history',b.token)).items.filter(entry=>entry.mode==='off').length,0)
  await button(roster,'邀约 · 一起下班').click()
  const consentTime = performance.now()
  await button(request,'接受').click()
  await Promise.all([lan,lin].map(page=>page.locator('.stamp').waitFor({state:'visible',timeout:90000})))
  const seenByPartner=(page,id)=>receivedPoses.get(page).filter(pose=>pose.at>=consentTime&&pose.id===id&&pose.action==='escape')
  const firstRun=seenByPartner(lin,a.user.id),secondRun=seenByPartner(lan,b.user.id)
  assert.ok(firstRun.length>1&&secondRun.length>1,'每个客户端都必须收到对方的奔跑位置')
  const overlap = Math.min(firstRun.at(-1).at,secondRun.at(-1).at)-Math.max(firstRun[0].at,secondRun[0].at)
  assert.ok(overlap>0,'两位同事的离场奔跑时间应当重叠')
  for(const token of [a.token,b.token]) {
    const snap=await api('/room',token)
    assert.equal(snap.members.filter(member=>member.shift==='off').length,2,'两个客户端的房间快照须均包含两名离场成员')
    const {items}=await api('/history',token)
    assert.equal(items.filter(entry=>entry.mode==='off').length,1)
  }
  if(evidence) {
    const frames=await Promise.all([lan,lin].map(async page=>{
      await page.locator('.toast').waitFor({state:'hidden'})
      const name=await page.locator('button.account b').innerText()
      const capture=await page.screenshot()
      return {name,capture:capture.toString('base64')}
    }))
    const contact=await browser.newPage({viewport:{width:1440,height:496},deviceScaleFactor:1})
    await contact.setContent('<style>*{box-sizing:border-box}body{display:flex;gap:8px;padding:8px;margin:0;background:#e8ece2;color:#244d41;font:600 13px system-ui;}figure{margin:0;flex:1;min-width:0}img{display:block;width:100%;height:auto}figcaption{margin:0 0 5px}</style>')
    await contact.evaluate(frames=>{
      for(const [index,frame] of frames.entries()){
        const figure=document.createElement('figure'),img=document.createElement('img'),caption=document.createElement('figcaption')
        caption.textContent='独立客户端 '+(index+1)+' · '+frame.name
        img.src='data:image/png;base64,'+frame.capture
        figure.append(caption,img);document.body.append(figure)
      }
    },frames)
    await contact.locator('img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())))
    await contact.screenshot({path:join(evidence,'social-paired-departure.png')})
    await contact.close()
  }
  console.log('通过：婉拒后留在原工位；接受后双向 WS 所见奔跑重叠 '+Math.round(overlap)+' ms，双方盖章、房间快照和历史一致。')
}
try {
  const [lan,lin] = await Promise.all([client(),client()])
  const register = async (page,username,nickname) => {
    await button(page,'加入办公室').click()
    const dialog = page.getByRole('dialog')
    await button(dialog,'注册').click()
    await dialog.getByLabel('用户名').fill(username)
    await dialog.getByLabel('昵称').fill(nickname)
    await dialog.getByLabel('密码').fill('test-only-social-1')
    const done = page.waitForResponse(r=>r.url()===origin+'/api/register')
    await button(dialog,'注册通行证').click()
    return (await done).json()
  }
  const [a,b] = await Promise.all([register(lan,'panel_lan','阿岚'),register(lin,'panel_lin','小林')])
  await lan.getByLabel('办公室名称').fill('松林放映室')
  const created = lan.waitForResponse(r=>r.url()===origin+'/api/rooms')
  await button(lan.getByRole('dialog'),'创建并进入').click()
  const {room} = await (await created).json()
  await button(lin.getByRole('dialog'),'邀请码加入').click()
  await lin.getByLabel('办公室邀请码').fill(room.code)
  await button(lin.getByRole('dialog'),'加入办公室').click()
  await Promise.all([lan,lin].map(page=>page.locator('.scenefooter').getByText(/实时已连接/).waitFor()))
  console.log('通过：独立浏览器会话界面注册、创建房间、邀请码加入。')
  let ac = await tab(lan,'办公室聊天')
  let inbox = await tab(lin,'消息通知')
  await ac.getByRole('textbox',{name:'消息内容'}).fill('一起准备午饭吧')
  await button(ac,'发送消息').click()
  await inbox.locator('.ow-inbox-row').filter({hasText:'一起准备午饭吧'}).click()
  let bc = lin.getByRole('dialog',{name:'办公室聊天'})
  await text(bc,'一起准备午饭吧').waitFor()
  await until(async()=>(await api('/messages/unread',b.token)).items.length===0,'群聊已读未同步')
  await ac.getByLabel('聊天频道').selectOption(b.user.id)
  await ac.getByRole('textbox',{name:'消息内容'}).fill('这条是私信')
  await button(ac,'发送消息').click()
  inbox = await tab(lin,'消息通知')
  await inbox.locator('.ow-inbox-row').filter({hasText:'这条是私信'}).click()
  await text(bc,'这条是私信').waitFor()
  await checkComposer(lin)
  await bc.getByTitle('插入 ☕').click()
  await button(bc,'发送消息').click()
  await ac.locator('.ow-bubble').filter({hasText:'☕'}).waitFor()
  await lin.reload()
  await lin.locator('.scenefooter').getByText(/实时已连接/).waitFor()
  bc = await tab(lin,'办公室聊天')
  await bc.getByLabel('聊天频道').selectOption(a.user.id)
  await text(bc,'这条是私信').waitFor()
  await shot(lin,'chat')
  console.log('通过：群聊、私聊、表情、未读通道、刷新恢复。')
  let roster = await person(lan,'小林')
  await button(roster,'邀约 · 喝咖啡').click()
  inbox = await tab(lin,'消息通知')
  await button(inbox,'接受').click()
  await inbox.waitFor({state:'hidden'})
  assert.ok((await api('/invites',b.token)).items.some(i=>i.kind==='coffee'&&i.state==='accepted'))
  await button(roster,'邀约 · 一起下班').click()
  inbox=await tab(lin,'消息通知')
  await button(inbox,'婉拒').click()
  await text(inbox,'已婉拒邀约').waitFor()
  await button(roster,'邀约 · 喝咖啡').click()
  await button(inbox,'忽略').click()
  await text(inbox,'已忽略，对方不会收到回应').waitFor()
  const senderRows=(await api('/invites',a.token)).items
  assert.ok(senderRows.some(i=>i.kind==='coffee'&&i.state==='pending'))
  assert.ok(senderRows.every(i=>i.state!=='ignored'))
  console.log('通过：真实邀请的接受、婉拒与静默忽略。')
  let la = await tab(lan,'今天吃什么')
  let lb = await tab(lin,'今天吃什么')
  await button(la,'推荐美食').click()
  await la.getByLabel('餐厅或美食名称').fill('青叶食堂')
  await la.getByLabel('推荐理由').fill('豆腐煲配米饭，走路五分钟。')
  await la.getByLabel('人均价格（元）').fill('28.5')
  await la.getByLabel('美食照片').setInputFiles({name:'photo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAAT0lEQVR4nM3OQQEAIBCAMCSxWQxiRv9XQJZg69xNicRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjMRIjL8D0wPqwgHwXVrBPgAAAABJRU5ErkJggg==','base64')})
  await la.getByAltText('待发布的美食照片').waitFor()
  await button(la,'发布推荐').click()
  const card=lb.locator('.ow-food').filter({hasText:'青叶食堂'})
  await button(card,'想吃 · 0').click()
  await button(card,'已投 · 1').waitFor()
  await button(card,'点评 0').click()
  await card.getByLabel('评分').selectOption('4')
  await card.getByLabel('你的点评').fill('午休来吃刚好。')
  await button(card,'发表点评').click()
  await text(card,'午休来吃刚好。').waitFor()
  await button(la,'抽一家').click()
  await la.locator('.ow-lunch-ticket').getByText('青叶食堂').waitFor()
  await button(la,'午餐组队').click()
  await la.getByRole('checkbox',{name:'小林'}).check()
  await button(la,'发送邀请 · 1').click()
  await text(la,'午餐邀请已发出').waitFor()
  assert.ok((await api('/invites',b.token)).items.some(i=>i.kind==='lunch'&&i.state==='pending'))
  console.log('通过：图片推荐、人均价格、评分点评、投票、抽签及组队。')
  let ba=await tab(lan,'打工人茶水间'), bb=await tab(lin,'打工人茶水间')
  await button(ba,'发帖子').click()
  await ba.getByLabel('选择话题').selectOption('日常分享')
  await ba.getByLabel('帖子内容').fill('窗边的薄荷长新叶了。')
  await button(ba,'发布帖子').click()
  let publication=bb.locator('.ow-post').filter({hasText:'窗边的薄荷长新叶了。'})
  await button(publication,'点赞 0').click()
  await button(publication,'已赞 1').waitFor()
  await button(publication,'评论 0').click()
  await publication.getByLabel('写评论').fill('明天我来浇水。')
  await button(publication,'发表').click()
  await text(publication,'明天我来浇水。').waitFor()
  await publication.getByLabel('帖子选项').click()
  await button(publication,'举报').click()
  await publication.getByLabel('举报原因').selectOption('其他不当内容')
  await button(publication,'提交举报').click()
  await text(publication,'举报已收到').waitFor()
  await shot(lin,'board')
  await publication.getByLabel('评论选项').click()
  await button(publication,'删除我的评论').click()
  await button(publication,'确认删除').click()
  await text(publication,'明天我来浇水。').waitFor({state:'hidden'})
  await publication.getByLabel('帖子选项').click()
  await button(publication,'屏蔽此人').click()
  await publication.waitFor({state:'hidden'})
  roster=await tab(lin,'办公室成员')
  await button(roster,'屏蔽管理').click()
  await button(roster,'解除屏蔽').click()
  bb=await tab(lin,'打工人茶水间')
  await bb.getByText('窗边的薄荷长新叶了。',{exact:true}).waitFor()
  await ba.getByLabel('帖子选项').click()
  await button(ba,'删除我的帖子').click()
  await button(ba,'确认删除').click()
  await bb.getByText('窗边的薄荷长新叶了。',{exact:true}).waitFor({state:'hidden'})
  console.log('通过：发帖、跨客户端点赞、评论、删除、举报、屏蔽与解除。')
  await lin.setViewportSize({width:390,height:740})
  bc = await tab(lin,'办公室聊天')
  await bc.getByLabel('聊天频道').selectOption(a.user.id)
  await text(bc,'这条是私信').waitFor()
  await checkComposer(lin)
  await shot(lin,'chat-narrow')
  console.log('通过：宽屏、390px 窄屏输入框均贴合抽屉底部。')
  await jointDeparture(lan,lin,a,b)
  assert.deepEqual(errors,[])
  console.log('通过：两个独立浏览器上下文均无未处理 JavaScript 错误。')
} finally {
  await browser.close()
  await service.close()
  for(const entry of await readdir(scratch,{withFileTypes:true})) if(entry.isFile()) await unlink(join(scratch,entry.name))
  await rmdir(scratch)
}
