import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename, resolve } from 'node:path';
import { performance, monitorEventLoopDelay } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { makeServer } from '../server/index.mjs';
import { openDatabase } from '../server/db.mjs';
import { moderation } from '../server/moderate.mjs';

const sleep = ms=>new Promise(resolveSleep=>setTimeout(resolveSleep,ms));
async function until(condition, ms=3000) {
  const end=performance.now()+ms;
  while(!condition()) {
    if(performance.now()>end) assert.fail('Timed out waiting for office event');
    await sleep(10);
  }
}
async function fixture(t) {
  const directory=await mkdtemp(join(tmpdir(),'offwork-server-test-'));
  let app,base;
  async function start(){
    app=makeServer({directory});
    const {port}=await app.listen(0,'127.0.0.1');
    base='http://127.0.0.1:'+port;
  }
  await start();
  t.after(async()=>{
    await app.close();
    if(dirname(resolve(directory))!==resolve(tmpdir())||!basename(directory).startsWith('offwork-server-test-')) throw new Error('Unexpected test directory');
    await rm(directory,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  });
  async function req(method,path,token,body,expected=200){
    const response=await fetch(base+'/api'+path,{method,
      headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},
      body:body===undefined?undefined:JSON.stringify(body)});
    const result=await response.json();
    assert.equal(response.status,expected,method+' '+path+' '+JSON.stringify(result).slice(0,250));
    return result;
  }
  function register(username){return req('POST','/register',null,{username,password:'test-fiction-only-41',nickname:username});}
  async function connect(token) {
    const socket=new WebSocket(base.replace('http:','ws:')+'/ws');
    const events=[];
    const closed=new Promise(r=>socket.once('close',r));
    socket.on('message',bytes=>events.push(JSON.parse(bytes)));
    await new Promise((r,j)=>{socket.once('open',r);socket.once('error',j);});
    socket.send(JSON.stringify({type:'auth',token}));
    await until(()=>events.some(e=>e.type==='snapshot'));
    return {socket,events,closed};
  }
  return {directory,req,register,connect,restart:async()=>{await app.close();await start();}};
}

test('身份、工位、状态隐私、双客户端重连及工位保存',async t=>{
  const {req,register,connect,restart}=await fixture(t);
  assert.deepEqual(await req('GET','/health'),{ok:true,app:'off-work-run'});
  await req('GET','/me','missing',undefined,401);
  const a=await register('alice'), b=await register('bobby');
  await req('POST','/register',null,{username:'Alice',password:'test-fiction-only-41'},409);
  await req('POST','/login',null,{username:'alice',password:'incorrect-pass'},401);
  const {room}=await req('POST','/rooms',a.token,{name:'测试办公室'});
  await req('POST','/rooms/join',b.token,{code:room.code.toLowerCase()});
  const aw=await connect(a.token), bw=await connect(b.token);
  await until(()=>aw.events.some(e=>e.type==='member'&&e.user.id===b.user.id&&e.user.online));
  assert.deepEqual(bw.events[0].members.map(x=>x.seat),[0,1]);
  await req('POST','/room/seat',b.token,{seat:0},409);
  await req('POST','/room/seat',b.token,{seat:5});
  await req('PATCH','/profile',a.token,{signature:'收工见',job:'产品设计师',appearance:{hair:'bob'},decoration:{pet:'cat'},schedule:{end:'18:00'}});
  await req('PATCH','/status',a.token,{name:'我的私人心情',text:'私人记录',emoji:'🍵',visibility:'private',action:'coffee',duration:1});
  const colleague=(await req('GET','/room',b.token)).members.find(u=>u.id===a.user.id);
  assert.equal(colleague.status,null);
  assert.ok(!('schedule' in colleague));
  assert.equal(colleague.decoration.pet,'cat');
  aw.socket.send(JSON.stringify({type:'pose',x:2,z:3,angle:1.2,action:'coffee',id:b.user.id}));
  await until(()=>bw.events.some(e=>e.type==='pose'&&e.id===a.user.id));
  assert.equal(bw.events.findLast(e=>e.type==='pose').action,'idle');
  const aw2=await connect(a.token);
  assert.equal(await aw.closed,4002);
  assert.equal(aw2.events[0].members.find(u=>u.id===a.user.id).pose.x,2);
  await req('PATCH','/profile',a.token,{schedule:{end:19}},400);
  await req('POST','/shift',a.token,{mode:'working'});
  await req('POST','/shift',a.token,{mode:'off',desk:{pet:'cat',screen:'asleep'}});
  await req('POST','/shift',a.token,{mode:'off'});
  const history=(await req('GET','/history',a.token)).items;
  assert.equal(history.length,2);assert.equal(history[0].desk.screen,'asleep');
  await req('PATCH','/room',b.token,{theme:'night'},403);
  await req('PATCH','/room',a.token,{theme:'night'});
  const logged=await req('POST','/login',null,{username:'alice',password:'test-fiction-only-41'});
  assert.equal(await aw2.closed,4001);
  await req('GET','/me',a.token,undefined,401);
  await until(()=>bw.events.some(e=>e.type==='member'&&e.user.id===a.user.id&&!e.user.online));
  await restart();
  const restored=await req('GET','/room',logged.token);
  assert.equal(restored.room.theme,'night');
  assert.equal(restored.members.find(u=>u.id===a.user.id).pose.x,2);
  assert.equal(restored.members.find(u=>u.id===a.user.id).status.name,'我的私人心情');
  assert.equal(restored.members.find(u=>u.id===a.user.id).shift,'off');
  assert.equal(restored.members.find(u=>u.id===b.user.id).seat,5);
  await req('PATCH','/status',logged.token,{name:'今天开心',action:'wave',visibility:'room'});
  assert.equal((await req('GET','/room',b.token)).members.find(u=>u.id===a.user.id).pose.action,'idle');
  await req('POST','/logout',logged.token,{});
  await req('GET','/me',logged.token,undefined,401);
});

test('静默邀请、换房后的消息可读、管理员本机处理举报和反馈',async t=>{
  const {req,register,connect,directory}=await fixture(t);
  const [a,b]=await Promise.all(['mint','sage'].map(register));
  const {room}=await req('POST','/rooms',a.token,{name:'旧房间'});
  await req('POST','/rooms/join',b.token,{code:room.code});
  const [aw,bw]=await Promise.all([a,b].map(u=>connect(u.token)));
  const first=(await req('POST','/invites',a.token,{kind:'coffee',to:b.user.id})).item;
  await req('POST','/invites/'+first.id,b.token,{decision:'ignored'});
  await until(()=>bw.events.some(e=>e.type==='invite'&&e.item.state==='ignored'));
  assert.equal(aw.events.some(e=>e.type==='invite'&&e.item.state==='ignored'),false);
  assert.equal((await req('GET','/invites',a.token)).items[0].state,'pending');
  const next=(await req('POST','/invites',a.token,{kind:'coffee',to:b.user.id})).item;
  assert.notEqual(next.id,first.id);
  const p=(await req('POST','/posts',b.token,{text:'测试举报操作',category:'日常分享'})).item;
  await req('POST','/reports',a.token,{type:'post',id:p.id,reason:'内测'});
  await req('POST','/feedback',b.token,{text:'测试反馈'});
  const admin=openDatabase(directory);
  try {
    assert.equal(moderation(admin,'feedback')[0].text,'测试反馈');
    const [report]=moderation(admin,'reports');
    assert.equal(report.content,'测试举报操作');
    const decision=moderation(admin,'remove',report.id);
    assert.equal(decision.action,'remove');
    assert.deepEqual(moderation(admin,'remove',report.id),decision);
    assert.deepEqual(moderation(admin,'reports'),[]);
  } finally { admin.close(); }
  assert.deepEqual((await req('GET','/posts',a.token)).items,[]);
  const notice=(await req('POST','/messages',a.token,{to:b.user.id,text:'新办公室见'})).item;
  await req('POST','/rooms',a.token,{name:'新房间'});
  assert.equal(await aw.closed,4003);
  const snapshot=await req('GET','/room',b.token);
  assert.equal(snapshot.room.owner,b.user.id);
  assert.equal(snapshot.unread,1);
  assert.deepEqual((await req('GET','/messages?peer='+a.user.id,b.token)).items,[notice]);
  await req('POST','/messages/read',b.token,{peer:a.user.id});
  assert.equal((await req('GET','/room',b.token)).unread,0);
  await req('POST','/messages',b.token,{to:a.user.id,text:'跨房间新消息'},404);
});

test('私聊群聊、邀请同意、午餐、治理和跨房间隔离',async t=>{
  const {req,register,connect}=await fixture(t);
  const [a,b,c,d]=await Promise.all(['alpha','bravo','charlie','delta'].map(register));
  const {room}=await req('POST','/rooms',a.token,{name:'清晨'});
  for(const u of [b,c]) await req('POST','/rooms/join',u.token,{code:room.code});
  await req('POST','/rooms',d.token,{name:'晚风'});
  const [aw,bw,cw,dw]=await Promise.all([a,b,c,d].map(u=>connect(u.token)));
  const dm=(await req('POST','/messages',a.token,{to:b.user.id,text:'午休一起吗？'})).item;
  const group=(await req('POST','/messages',a.token,{text:'大家早'})).item;
  await until(()=>[aw,bw,cw].every(w=>w.events.some(e=>e.type==='message'&&e.item.id===group.id)));
  assert.equal(cw.events.filter(e=>e.type==='message'&&e.item.id===dm.id).length,0);
  assert.equal(dw.events.filter(e=>e.type==='message').length,0);
  assert.deepEqual((await req('GET','/messages?peer='+a.user.id,b.token)).items,[dm]);
  await req('GET','/messages?peer='+a.user.id,d.token,undefined,404);
  const unread=(await req('GET','/messages/unread',b.token)).items;
  assert.deepEqual(unread.map(i=>[i.peer,i.count]),[[null,1],[a.user.id,1]]);
  await req('POST','/messages/read',b.token,{peer:a.user.id,through:dm.id});
  assert.equal((await req('GET','/room',b.token)).unread,1);
  const invite=(await req('POST','/invites',a.token,{to:b.user.id,kind:'lunch'})).item;
  await req('POST','/invites/'+invite.id,c.token,{decision:'accepted'},404);
  const accepted=(await req('POST','/invites/'+invite.id,b.token,{decision:'accepted'})).item;
  assert.equal(accepted.state,'accepted');
  assert.equal((await req('GET','/me',b.token)).user.shift,'idle');
  await req('POST','/invites',a.token,{to:d.user.id,kind:'wave'},404);
  const food=(await req('POST','/foods',a.token,{name:'面馆',price:18,description:'葱油拌面'})).item;
  assert.equal((await req('POST','/foods/'+food.id+'/vote',b.token,{})).item.votes,1);
  assert.equal((await req('POST','/foods/'+food.id+'/reviews',b.token,{rating:5,text:'有锅气'})).item.rating,5);
  assert.equal((await req('GET','/foods/random',a.token)).item.id,food.id);
  await req('POST','/foods/'+food.id+'/vote',d.token,{},404);
  await req('POST','/foods',a.token,{name:'坏图',image:'data:text/html;base64,PHNjcmlwdD4='},400);
  const post=(await req('POST','/posts',a.token,{category:'趣事',text:'咖啡拉了个猫猫头'})).item;
  const comment=(await req('POST','/posts/'+post.id+'/comments',b.token,{text:'想看'})).item.comments[0];
  assert.equal((await req('POST','/posts/'+post.id+'/like',b.token,{})).item.likes,1);
  await req('POST','/reports',b.token,{type:'post',id:post.id,reason:'请检查内容'});
  await req('DELETE','/comments/'+comment.id,a.token,undefined,403);
  await req('DELETE','/comments/'+comment.id,b.token);
  await req('DELETE','/posts/'+post.id,d.token,undefined,404);
  await req('DELETE','/posts/'+post.id,b.token,undefined,403);
  await req('POST','/blocks',b.token,{userId:a.user.id});
  assert.deepEqual((await req('GET','/posts',b.token)).items,[]);
  assert.deepEqual((await req('GET','/foods',b.token)).items,[]);
  assert.deepEqual((await req('GET','/messages/unread',b.token)).items,[]);
  await req('POST','/messages',a.token,{to:b.user.id,text:'测试'},403);
  await req('DELETE','/blocks/'+a.user.id,b.token);
  assert.equal((await req('GET','/posts',b.token)).items.length,1);
  await req('DELETE','/posts/'+post.id,a.token);
  await req('POST','/feedback',b.token,{text:'想要薄荷色的桌灯'});
  assert.equal((await req('GET','/messages',d.token)).items.length,0);
});

test('12 个独立测试账号在同屋持续广播移动与接收同步',async t=>{
  const {req,register,connect}=await fixture(t);
  const users=await Promise.all(Array.from({length:12},(_,i)=>register('load'+i)));
  const {room}=await req('POST','/rooms',users[0].token,{name:'十二人负载室'});
  await Promise.all(users.slice(1,12).map(u=>req('POST','/rooms/join',u.token,{code:room.code})));
  assert.equal(room.capacity,24); // Capacity limits are exercised separately with 25 accounts.
  const clients=await Promise.all(users.slice(0,12).map(u=>connect(u.token)));
  const initial=await req('GET','/room',users[0].token);
  assert.equal(initial.members.filter(u=>u.online).length,12);
  assert.equal(new Set(initial.members.map(u=>u.seat)).size,12);
  const samples=[], sent=new Map(), delivered=new Set(), cycles=40;
  const histogram=monitorEventLoopDelay({resolution:10});histogram.enable();
  for(const [i,c] of clients.entries()) c.socket.on('message',raw=>{
    const e=JSON.parse(raw);if(e.type!=='pose')return;
    const key=e.id+'|'+e.x;
    if(!sent.has(key))return;
    assert.ok(!delivered.has(i+'|'+key),'duplicate pose');
    delivered.add(i+'|'+key);samples.push(performance.now()-sent.get(key));
  });
  const start=performance.now();
  for(let step=0;step<cycles;step++){
    for(const [i,c] of clients.entries()){
      sent.set(users[i].user.id+'|'+step,performance.now());
      c.socket.send(JSON.stringify({type:'pose',x:step,z:i,angle:0,action:'walk'}));
    }
    await sleep(100);
  }
  const expected=cycles*12*11;
  await until(()=>samples.length>=expected);
  assert.equal(samples.length,expected);
  histogram.disable();samples.sort((a,b)=>a-b);
  t.diagnostic(JSON.stringify({accounts:12,transport:'127.0.0.1 websocket',targetHzPerUser:10,sentPoses:sent.size,
    delivered:samples.length,expected,durationMs:Math.round(performance.now()-start),medianMs:+samples[Math.floor(samples.length*.50)].toFixed(2),
    p95Ms:+samples[Math.floor(samples.length*.95)].toFixed(2),maxMs:+samples.at(-1).toFixed(2),eventLoopP95Ms:+(histogram.percentile(95)/1e6).toFixed(2)}));
});
