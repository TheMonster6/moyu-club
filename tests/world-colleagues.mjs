import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { WebSocketServer } from 'ws';
import { createServer } from 'vite';
import { Vector3, OrthographicCamera } from 'three';
import { AI_SEATS, entranceForSeat, sampleOfficeBots } from '../shared/ai-office.mjs';
import { applyPrank, reactionAt, SCREEN_OFF_MS } from '../shared/prank-rules.mjs';
const output = path.resolve(process.env.MOYU_WORLD_EVIDENCE || 'output/playwright/ai-colleagues-world');
await mkdir(output, { recursive: true });
const software = process.argv.includes('--software'), suffix = software ? '-software' : '';
const playOnly = process.argv.includes('--ai-play-only');
const html = '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><style>*{box-sizing:border-box}body{margin:0}#stage{height:100vh;position:relative}</style><div id="stage"></div>';
const source = await createServer({
    configFile: false, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false },
    plugins: [{
            name: 'colleague-review-deps',
            configureServer(server) { server.middlewares.use((req, res, next) => { if (req.url !== '/colleague-review')
                return next(); res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(html); }); },
            resolveId(id) { if (id === '/colleague-deps.js')
                return '\0colleague-deps'; },
            load(id) { if (id === '\0colleague-deps')
                return 'export * as T from "three";export {Studio} from "/src/world/model.ts";export {makeAvatar} from "/src/world/avatar.ts";export {createOffice} from "/src/world/index.ts";export * as nav from "/src/world/navigation.ts";export {breakNavigation} from "/src/world/breakrooms.ts";export {entranceForSeat,sampleOfficeBots,AI_SEATS} from "/shared/ai-office.mjs";'; },
        }],
});
await source.listen();
const base = 'http://127.0.0.1:' + source.httpServer.address().port;
// Isolate the world controller from account and room setup, but relay its
// actual published packets through a WebSocket between independent Edge clients.
const bridge = new WebSocketServer({ host: '127.0.0.1', port: 0 });
await once(bridge, 'listening');
const bus = 'ws://127.0.0.1:' + bridge.address().port;
bridge.on('connection', ws => ws.on('message', msg => {
    for (const peer of bridge.clients)
        if (peer !== ws && peer.readyState === 1)
            peer.send(msg.toString());
}));
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge', headless: !process.argv.includes('--headed'), ...(software ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : {}) });
const errors = [], report = { browser: browser.version(), transport: playOnly ? 'single Edge renderer; controlled snapshots and play events' : 'local WebSocket pose relay with two independent Edge contexts', software, errors };
const people = [
    { id: 'human-0', kind: 'human', name: '云禾', role: '设计师', seat: 0, space: 'office', shift: 'idle', action: 'idle', allowPlay: true, appearance: { outfit: 'varsity', shirt: '#598576' } },
    { id: 'human-1', kind: 'human', name: '阿遥', role: '运营', seat: 1, space: 'office', shift: 'idle', action: 'idle', allowPlay: true, appearance: { outfit: 'sundress', hair: 'bun', shirt: '#c28873' } },
    ...sampleOfficeBots('world-review', 0).map(p => ({ ...p, name: p.nickname, status: '笔记本工作' })),
];
function screenPoint(x, y, z, focus={x:0,y:1.33,z:-5.75}, zoom=1) {
    const w = 1140, h = 680, r = w / h, span = Math.max(23.2, 33.2 / r);
    const cam = new OrthographicCamera(-span * r / 2, span * r / 2, span / 2, -span / 2, .1, 150);
    cam.position.set(focus.x+16.8,focus.y+22.2,focus.z+27.8);
    cam.lookAt(focus.x,focus.y,focus.z);
    cam.zoom=zoom;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const p = new Vector3(x, y, z).project(cam);
    return [(p.x * .5 + .5) * w, (.5 - p.y * .5) * h];
}
async function client(self) {
    const context = await browser.newContext({ viewport: { width: 1140, height: 680 }, locale: 'zh-CN' });
    const page = await context.newPage();
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') {
        errors.push(m.text());
        console.error(m.text());
    } });
    await page.goto(base + '/colleague-review');
    const epoch = Date.UTC(2026, 11, 2, 3, 0);
    await page.clock.install({ time: epoch });
    await page.clock.pauseAt(epoch + 3000);
    await page.evaluate(async ({ self, people, bus }) => {
        window.people = people;
        window.moves = [];
        window.observed = [];
        window.hits = [];
        const { createOffice } = await import('/colleague-deps.js');
        const sock = new WebSocket(bus);
        await new Promise((resolve, reject) => { sock.onopen = resolve; sock.onerror = () => reject(Error('WebSocket failed at ' + bus + ' from ' + location.href)); });
        window.sock = sock;
        function consume(event) {
            const p = people.find(v => v.id === event.id);
            if (event.type === 'seat')
                p.seat = event.seat;
            else {
                p.pose = { x: event.x, z: event.z, angle: event.angle, action: event.action };
                p.action = event.action;
                observed.push(event);
            }
            room.setPeople(people, self);
        }
        sock.onmessage = e => consume(JSON.parse(e.data));
        window.room = createOffice(document.getElementById('stage'), {
            onSelect(hit) {
                hits.push(hit);
                if (hit.kind !== 'seat')
                    return;
                const seat = Number(hit.id), owner = people.find(p => p.seat === seat);
                if (owner && owner.id !== self)
                    return;
                if (!owner) {
                    const e = { type: 'seat', id: self, seat };
                    consume(e);
                    sock.send(JSON.stringify(e));
                }
                room.command('seat', hit.id);
            },
            onMove(x, z, action, angle) { const packet = { type: 'pose', id: self, x, z, action, angle }; moves.push(packet); sock.send(JSON.stringify(packet)); },
            onDeparted() { },
            onPrank(id) { hits.push({ kind: 'prank', id }); },
        }, 'office');
        room.setPeople(people, self);
    }, { self, people, bus });
    return page;
}
try {
    const actor = await client('human-0'), watcher = playOnly ? null : await client('human-1');
    const advance = async (ms) => { await actor.clock.runFor(ms); await watcher.clock.runFor(ms); };
    const capture = async (p, name) => {
        const before = await p.evaluate(() => room.renderedFrames());
        await p.screenshot({ path: path.join(output, name + suffix + '.png'), timeout: 45000 });
        assert.equal(await p.evaluate(() => room.renderedFrames()), before);
    };
    if (!playOnly) {
    await advance(2180);
    assert.deepEqual(await actor.locator('canvas').evaluate(c => [c.dataset.actors, c.dataset.aiActors, c.dataset.totalActors]), ['2', '3', '5']);
    assert.deepEqual(await actor.evaluate(() => [room.actorPosition('human-0'), room.actorPosition('human-1')]), [entranceForSeat(0), entranceForSeat(1)]);
    const entry = entranceForSeat(1);
    await actor.mouse.click(...screenPoint(entry.x, 1.02, entry.z));
    await advance(360);
    assert.deepEqual(await actor.evaluate(() => hits.at(-1)), { kind: 'person', id: 'human-1' });
    const ai = people.find(p => p.kind === 'ai');
    assert.equal(await actor.evaluate(id => room.nearbyTarget(id, 99), ai.id), ai.id);
    assert.equal(await actor.evaluate(() => room.nearbyTarget()), 'human-1');
    const firstAI = await actor.locator('[data-kind="ai"]').first().boundingBox();
    await actor.mouse.click(firstAI.x + firstAI.width / 2, firstAI.y + firstAI.height / 2);
    await advance(360);
    assert.deepEqual(await actor.evaluate(() => hits.at(-1)), { kind: 'ai', id: ai.id });
    await capture(actor, 'office-five-actors');
    await actor.evaluate(() => { room.command('focus', '13'); room.zoom(1); });
    await advance(96);
    await capture(actor, 'window-laptop-desks');
    await actor.evaluate(() => { room.command('focusPerson', 'human-0'); room.zoom(1); });
    await advance(96);
    await capture(actor, 'two-new-arrivals');
    await actor.evaluate(() => room.resetView());
    await advance(96);
    async function clickSeat(id) {
        const { x, benchZ, sign } = await actor.evaluate(async (id) => (await import('/colleague-deps.js')).nav.seats[id], id);
        const [mx, my] = screenPoint(x - .86, .82, benchZ + sign * .73);
        await actor.mouse.move(mx, my);
        assert.match(await actor.getByRole('tooltip').innerText(), new RegExp('工位 ' + String(id + 1).padStart(2, '0')));
        await actor.mouse.click(mx, my);
        assert.equal(await actor.evaluate(() => hits.at(-1).id), String(id));
    }
    await clickSeat(0);
    const stages = new Set();
    for (let i = 0; i < 90; i++) {
        await advance(125);
        const behavior = await watcher.locator('[data-person-id="human-0"]').getAttribute('data-action');
        if (['gripChair', 'chairTurn', 'sit', 'type'].includes(behavior) && !stages.has(behavior)) {
            stages.add(behavior);
            await watcher.evaluate(() => { room.resetView(); room.command('focus', '0'); room.zoom(1); room.zoom(1); room.zoom(1); });
            await watcher.clock.runFor(behavior === 'type' ? 288 : 64);
            await capture(watcher, 'peer-' + behavior);
        }
        if (behavior === 'type')
            break;
    }
    assert.deepEqual([...stages], ['gripChair', 'chairTurn', 'sit', 'type']);
    const member = watcher.locator('[data-person-id="human-0"]');
    assert.equal(await member.getAttribute('data-at-seat'), 'true');
    const before = await actor.evaluate(() => moves.length);
    await clickSeat(0);
    await advance(500);
    assert.deepEqual(await actor.evaluate(n => moves.slice(n).filter(p => p.action !== 'type'), before), []);
    await clickSeat(2);
    for (let i = 0; i < 75; i++) {
        await advance(125);
        if (await actor.evaluate(() => { const p = moves.at(-1); return p.action === 'type' && Math.abs(p.x + 3.9) < .01; }))
            break;
    }
    const end = await actor.evaluate(() => moves.at(-1));
    assert.equal(end.action, 'type');
    assert.ok(Math.abs(end.x + 3.9) < .01);
    assert.deepEqual(await actor.evaluate(() => room.actorPosition('human-0')), await actor.evaluate(async () => { const s = (await import('/colleague-deps.js')).nav.seats[2]; return { x: s.x, z: s.z }; }));
    assert.equal(await watcher.evaluate(() => observed.at(-1).action), 'type');
    report.seatStages = [...stages];
    report.repeatedSeatStayedSeated = true;
    report.acknowledgedNewSeat = 2;
    report.navigation = await actor.evaluate(async () => {
        const { T, Studio, makeAvatar, nav, breakNavigation, entranceForSeat, AI_SEATS, sampleOfficeBots } = await import('/colleague-deps.js');
        const present = new Set();
        let positions = 0, spawns = 0;
        for (const space of ['office', 'pantry', 'arcade']) {
            const map = space === 'office' ? nav : breakNavigation[space];
            for (let i = 0; i < nav.worldSeats.length; i++) {
                if (!map.openPoint(entranceForSeat(i)))
                    throw Error('blocked spawn ' + space + i);
                for (let j = 0; j < i; j++) {
                    const a = entranceForSeat(i), b = entranceForSeat(j);
                    if (Math.hypot(a.x - b.x, a.z - b.z) < .76)
                        throw Error('overlapping entry');
                }
                spawns++;
            }
        }
        for (let ms = 0; ms < 420000; ms += 95)
            for (const bot of sampleOfficeBots('world-review', ms)) {
                const map = bot.space === 'office' ? nav : breakNavigation[bot.space], p = bot.pose;
                const insideDoor = (bot.hr?.hidden || bot.hr?.door) && Math.abs(p.x-1.75)<.03 && p.z<-12.1 && p.z>=-14.17;
                if (!map.openPoint(p) && !insideDoor) {
                    const s = AI_SEATS[bot.seat - 24], dx = s.approach.x - s.x, dz = s.approach.z - s.z;
                    const u = ((p.x - s.x) * dx + (p.z - s.z) * dz) / (dx * dx + dz * dz);
                    if (bot.space !== 'office' || u < -.002 || u > 1.002 || Math.hypot(p.x - s.x - u * dx, p.z - s.z - u * dz) > .002)
                        throw Error('AI routes through furniture');
                }
                present.add(bot.space);
                positions++;
            }
        const studio = new Studio(), avatar = makeAvatar(studio, new T.Scene(), { id: 'typing-check', name: '动作采样', seat: 2 });
        const l = [], r = [], v = new T.Vector3();
        for (let i = 0; i < 180; i++) {
            avatar.tick('type', 1 / 60, i / 60, true);
            if (i > 48) {
                l.push(avatar.anchor('leftHand', v).y);
                r.push(avatar.anchor('hand', v).y);
            }
        }
        const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
        const lm = avg(l), rm = avg(r), corr = l.reduce((s, x, i) => s + (x - lm) * (r[i] - rm), 0) / Math.sqrt(l.reduce((s, x) => s + (x - lm) ** 2, 0) * r.reduce((s, x) => s + (x - rm) ** 2, 0));
        avatar.dispose();
        studio.dispose();
        if (corr > -.75 || Math.max(...l) - Math.min(...l) < .045 || Math.max(...r) - Math.min(...r) < .045)
            throw Error('hands do not alternate');
        return { spawns, positions, visited: [...present], typingHeightLeft: Math.max(...l) - Math.min(...l), typingHeightRight: Math.max(...r) - Math.min(...r), correlation: corr };
    });
    for (const space of ['pantry', 'arcade']) {
        let group, selected;
        for (let t = 0; t < 420000; t += 250) {
            group = sampleOfficeBots('world-review', t);
            selected = group.find(b => b.space === space && b.pose.action === (space === 'pantry' ? 'drink' : 'game'));
            if (selected)
                break;
        }
        assert.ok(selected);
        await watcher.evaluate(async ({ space, group, id }) => {
            room.dispose();
            const { createOffice } = await import('/colleague-deps.js');
            window.room = createOffice(document.querySelector('#stage'), { onSelect: h => hits.push(h), onMove() { }, onDeparted() { } }, space);
            room.setPeople(group.map(b => ({ ...b, name: b.nickname, status: b.activity === 'game' ? '玩街机' : '喝咖啡' })), null);
            room.command('focusPerson', id);
            room.zoom(1);
        }, { space, group, id: selected.id });
        await watcher.clock.runFor(2180);
        assert.equal(await watcher.locator('canvas').getAttribute('data-actors'), '0');
        assert.equal(await watcher.locator('[data-kind="ai"]').count(), group.filter(b => b.space === space).length);
        await capture(watcher, 'ai-' + space);
    }
    await watcher.evaluate(async () => {
        room.dispose();
        const { createOffice, sampleOfficeBots, nav } = await import('/colleague-deps.js');
        window.room = createOffice(document.querySelector('#stage'), { onSelect() { }, onMove() { }, onDeparted() { } }, 'office');
        const desks = nav.seats.map(s => ({ id: 'full-' + s.id, kind: 'human', name: '试演 ' + (s.id + 1), seat: s.id, space: 'office', shift: 'working', action: 'type', pose: { x: s.x, z: s.z, angle: s.yaw, action: 'type' } }));
        room.setPeople([...desks, ...sampleOfficeBots('world-review', 0).map(bot => ({ ...bot, name: bot.nickname }))], null);
    });
    await watcher.clock.runFor(2180);
    report.fullCapacity = await watcher.locator('canvas').evaluate(c => ({ humans: Number(c.dataset.actors), ai: Number(c.dataset.aiActors), total: Number(c.dataset.totalActors) }));
    assert.deepEqual(report.fullCapacity, { humans: 24, ai: 3, total: 27 });
    await capture(watcher, 'office-24-humans-3-ai');
    }
    report.aiPlay = await checkAiPlay(actor,capture);
    assert.deepEqual(errors, []);
    await writeFile(path.join(output, (playOnly?'report-ai-play':'report') + suffix + '.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
}

finally {
    await browser.close();
    for (const ws of bridge.clients)
        ws.terminate();
    bridge.close();
    await source.close();
}


async function checkAiPlay(page,capture){
    const ai = sampleOfficeBots('world-review',0)[2];
    const desk = AI_SEATS[2];
    const id = ai.id;
    const sender = {id:'real-player',kind:'human',name:'试玩同事',seat:0,space:'office',x:desk.x+.63,z:desk.z+.16,angle:-1.7,action:'idle',allowPlay:true};
    const observer = {id:'room-observer',kind:'human',name:'旁观同事',seat:5,space:'office',x:desk.x-.91,z:desk.z+.28,angle:1.67,action:'idle',allowPlay:true,screenOff:true};
    const roster = [sender,observer,...sampleOfficeBots('world-review',0).map(bot=>({...bot,name:bot.nickname,status:'笔记本工作'}))];
    await page.evaluate(async ({roster,playerId,seat})=>{
        sock.onmessage=null;sock.close();room.dispose();
        const {createOffice}=await import('/colleague-deps.js');
        window.roster=roster;window.reads=[];window.intents=[];window.published=[];
        window.room=createOffice(document.querySelector('#stage'),{
            onSelect(hit){reads.push(hit)},onPrank(id){intents.push(id)},
            onMove(x,z,action){published.push({x,z,action})},onDeparted(){},
        });
        room.setPeople(roster,playerId);room.command('focus',String(seat));
        for(let i=0;i<4;i++)room.zoom(1);
    },{roster,playerId:sender.id,seat:desk.id});
    const update=changes=>page.evaluate(({changes,id,player})=>{
        window.roster=roster.map(p=>p.id===id?{...p,...changes}:p);
        room.setPeople(roster,player);
    },{changes,id,player:sender.id});
    const power=()=>page.locator('canvas').evaluate(c=>({
        human:c.dataset.monitorPower,laptop:c.dataset.aiMonitorPower,off:c.dataset.screenOffSeats
    }));
    const send=(kind,key,phrase)=>page.evaluate(packet=>{
        room.playPrank(packet);room.playPrank(packet);
    },{id:key,kind,combo:2,from:sender.id,to:id,phrase});
    const target=page.locator('[data-person-id="'+id+'"]');
    await page.clock.runFor(380);
    assert.equal(await page.evaluate(()=>room.nearbyTarget()),id);
    await page.locator('canvas').focus();await page.keyboard.press('j');
    assert.deepEqual(await page.evaluate(()=>intents),[id]);
    async function pressName(double){
        const box=await target.boundingBox();
        assert.ok(box);
        const x=box.x+box.width/2,y=box.y+box.height/2;
        if(double)await page.mouse.dblclick(x,y);else await page.mouse.click(x,y);
        await page.clock.runFor(368);
    }
    await pressName(false);
    assert.deepEqual(await page.evaluate(()=>reads),[{kind:'ai',id}]);
    await pressName(true);
    assert.deepEqual(await page.evaluate(()=>intents),[id,id]);
    assert.equal(await page.evaluate(()=>reads.length),1,'double click does not open the read-only card');
    await update({playPrefs:{allowPlay:false}});
    assert.equal(await page.evaluate(id=>room.nearbyTarget(id,99),id),null);
    await pressName(true);
    assert.equal(await page.evaluate(()=>intents.length),2,'disabled target cannot receive a double-click request');
    await send('sticky','blocked-sticky');await page.clock.runFor(250);
    assert.equal(await page.locator('[data-prank-kind]').count(),0);
    await update({playPrefs:{allowPlay:true}});
    await send('tap','ai-tap');await page.clock.runFor(288);
    await update({reactionLevel:'startled'});
    assert.equal(await target.getAttribute('data-reaction'),'startled');
    await capture(page,'ai-tap-close');
    await page.clock.runFor(1700);
    await send('argue','ai-argue','我还要改一行');
    await page.clock.runFor(460);
    const discussion=page.locator('[data-prank-kind="argue"]:visible');
    assert.equal(await discussion.count(),3);
    const rectangles=await discussion.evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,top:r.top,right:r.right,bottom:r.bottom}}));
    for(let i=0;i<rectangles.length;i++)for(let j=0;j<i;j++){
        const a=rectangles[i],b=rectangles[j];
        assert.ok(a.left>=b.right||a.right<=b.left||a.bottom<=b.top||a.top>=b.bottom,'AI argument bubbles remain separate');
    }
    await capture(page,'ai-argue-close');
    await page.clock.runFor(2700);
    for(const kind of ['paper','tomato','sticky','squeak','tea']){
        // Give the earlier physical toy time to leave the sender's hand.
        // The tea close-up should show the cup itself as well as the reply.
        if(kind==='tea'){
          const beside={x:desk.x+1.45,z:desk.z+.38};
          // Let the actual controlled actor step aside. The original crowded
          // positions above remain the argument-bubble regression fixture.
          await page.mouse.click(...screenPoint(beside.x,.01,beside.z,{x:desk.x,y:.7,z:desk.z},1.45*1.18**4));
          await page.clock.runFor(2300);
          const position=await page.evaluate(id=>room.actorPosition(id),sender.id);
          assert.ok(Math.hypot(position.x-beside.x,position.z-beside.z)<.25);
        }
        await send(kind,'ai-'+kind);
        await page.clock.runFor(800);
        const labels=page.locator('[data-prank-kind="'+kind+'"]:visible');
        assert.ok(await labels.count());
        if(kind==='tea'){
          await update({reactionLevel:'calm'});await page.clock.runFor(100);
          assert.ok(!(await labels.allInnerTexts()).join('').includes('💢'));
          await capture(page,'ai-tea-close');
        }
    }
    await page.clock.runFor(3200);
    assert.equal(await target.getAttribute('data-action'),'type','cosmetic reactions keep the scheduled action');
    await page.evaluate(ai=>{room.setPeople(roster,ai);room.command('happyRun','lounge')},id);
    const before=await page.evaluate(id=>({point:room.actorPosition(id),sent:published.length}),id);
    await page.clock.runFor(430);
    assert.deepEqual(await page.evaluate(id=>({point:room.actorPosition(id),sent:published.length}),id),before,'AI never becomes the controlled avatar');
    await page.evaluate(player=>room.setPeople(roster,player),sender.id);

    // Read an actual laptop pixel patch while the owner is in a different
    // space; the camera, plaque and all ordinary desks stay identical.
    const w=1140,h=680,ratio=w/h,span=Math.max(23.2,33.2/ratio);
    const cam=new OrthographicCamera(-span*ratio/2,span*ratio/2,span/2,-span/2,.1,150);
    cam.position.set(desk.x+16.8,.7+22.2,desk.z+27.8);cam.lookAt(desk.x,.7,desk.z);
    cam.zoom=1.45*1.18**4;cam.updateProjectionMatrix();cam.updateMatrixWorld();
    const point=new Vector3(desk.x-.16,1.30,desk.benchZ-.04).project(cam);
    const clip={x:Math.round((point.x*.5+.5)*w)-3,y:Math.round((.5-point.y*.5)*h)-3,width:7,height:7};
    const pixels=()=>page.screenshot({clip,timeout:45000});
    await update({space:'pantry'});await page.clock.runFor(96);
    const original=await pixels(),baseline=await power();
    await capture(page,'ai-laptop-powered-baseline');
    assert.equal(baseline.laptop,'111');assert.equal(baseline.human,'111110111111111111111111');
    await update({space:'office'});await page.clock.runFor(96);
    const now=await page.evaluate(()=>Date.now()),reaction=applyPrank(null,'unplug',now);
    assert.equal(reaction.screenUntil-now,SCREEN_OFF_MS);
    const refresh=async()=>{
      const view=reactionAt(reaction,await page.evaluate(()=>Date.now()));
      await update({screenOff:view.screenOff,reactionLevel:view.level});
      await page.clock.runFor(32);
    };
    await refresh();await send('unplug','ai-unplug');await page.clock.runFor(520);
    assert.deepEqual(await power(),{human:baseline.human,laptop:'110',off:'5,'+ai.seat});
    await capture(page,'ai-laptop-unplugged');
    await update({space:'pantry'});await page.clock.runFor(64);
    assert.ok(!(await pixels()).equals(original),'the real dedicated laptop pixels go dark');
    await capture(page,'ai-laptop-dark-away');
    assert.equal(await page.evaluate(id=>room.actorPosition(id),id),null);
    await page.clock.fastForward(4030);await refresh();
    assert.equal((await power()).laptop,'110','remains dark when AI is away');
    await page.clock.fastForward(520);await refresh();
    assert.deepEqual(await power(),baseline);
    assert.deepEqual(await pixels(),original,'the AI laptop wallpaper is restored');
    await capture(page,'ai-laptop-restored');
    await update({space:'office',reactionLevel:'calm'});
    await page.clock.runFor(80);
    assert.equal(await target.getAttribute('data-action'),'type');
    return {j:true,doubleClick:true,singleClickReadOnly:true,disabledIgnored:true,protectedController:true,effects:['tap','paper','tomato','argue','sticky','squeak','tea','unplug'],laptopSeat:ai.seat,darkMs:SCREEN_OFF_MS,humanPowerUnchanged:true,laptopPixelsRestored:true};
}
