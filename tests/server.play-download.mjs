import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, rmdir } from 'node:fs/promises'
import { join, dirname, resolve, sep } from 'node:path'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { unzipSync, strFromU8 } from 'fflate'
import { makeServer } from '../server/index.mjs'
import { temporaryOffice } from './temp-office.mjs'

test('便携包下载失败可重试，成功后 GET 和 HEAD 使用同一份构建', async t => {
  const temp = await temporaryOffice('portable-http')
  const dist = await mkdtemp(join(tmpdir(), 'office-download-dist-'))
  const publicFiles = [
    'index.html','icon.ico','runner.webp','icon-192.png','icon-512.png','manifest.webmanifest','sw.js','THIRD-PARTY.txt',
  ]
  const assets = join(dist, 'assets'), bundle = join(assets, 'demo.js')
  const app = makeServer({directory:temp.directory, distribution:dist})
  t.after(async () => {
    await app.close()
    await temp.dispose()
    for (const name of [...publicFiles, 'private-note.txt']) await rm(join(dist,name),{force:true})
    await rm(bundle,{force:true})
    await rmdir(assets)
    await rmdir(dist)
  })
  await mkdir(assets)
  const {port} = await app.listen(0,'127.0.0.1')
  const base = 'http://127.0.0.1:' + port
  const url = base + '/downloads/moyu-portable.zip'
  assert.equal((await fetch(url)).status,503)
  for (const name of publicFiles) await writeFile(join(dist,name),name)
  await writeFile(bundle,'export default "fixture A"')
  await writeFile(join(dist,'private-note.txt'),'excluded fixture')
  const manifest = await fetch(base+'/manifest.webmanifest')
  assert.equal(manifest.headers.get('content-type'),'application/manifest+json')
  const [head,get] = await Promise.all([fetch(url,{method:'HEAD'}),fetch(url)])
  assert.equal(head.status,200)
  assert.equal(head.headers.get('content-type'),'application/zip')
  assert.match(get.headers.get('content-disposition'),/attachment; filename="moyu-portable.zip"/)
  assert.equal((await head.arrayBuffer()).byteLength,0)
  const bytes = Buffer.from(await get.arrayBuffer())
  assert.equal(Number(head.headers.get('content-length')),bytes.length)
  const members = unzipSync(bytes)
  assert.equal(strFromU8(members['dist/assets/demo.js']),'export default "fixture A"')
  assert.ok(members['server/play.mjs'])
  assert.ok(members['shared/prank-rules.mjs'])
  assert.ok(!Object.keys(members).some(name=>/office\.sqlite|private-note|^data\//.test(name)))
  await smokeUnpacked(members)
  await writeFile(bundle,'export default "fixture B"')
  assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()),bytes)
  assert.equal((await fetch(url,{method:'POST'})).status,405)
})

// Resolve runtime imports from the archive in an independent process outside this workspace.
async function smokeUnpacked(members) {
  const directory = await mkdtemp(join(tmpdir(),'moyu-unpacked-server-'))
  const data = await temporaryOffice('unpacked-data')
  const directories = new Set(), files = []
  try {
    for (const [name, content] of Object.entries(members)) {
      const target = resolve(directory,name)
      assert.ok(target.startsWith(directory+sep))
      const parent = dirname(target)
      await mkdir(parent,{recursive:true})
      for (let d=parent; d!==directory; d=dirname(d)) directories.add(d)
      await writeFile(target,content)
      files.push(target)
    }
    const smoke = `
      import assert from 'node:assert/strict';
      import {makeServer} from './server/index.mjs';
      import {applyPrank} from './shared/prank-rules.mjs';
      const app=makeServer();
      try {
        const {port}=await app.listen(0,'127.0.0.1');
        const url='http://127.0.0.1:'+port;
        const res=await fetch(url+'/api/register',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({username:'archive-player',password:'isolated-package-test'})});
        assert.equal(res.status,200);
        assert.equal((await res.json()).user.reaction.points,0);
        assert.equal(applyPrank(null,'unplug',100).screenUntil,5100);
        assert.equal((await fetch(url+'/downloads/moyu-portable.zip',{method:'HEAD'})).status,200);
      } finally {await app.close()}
    `
    execFileSync(process.execPath,['--input-type=module','-e',smoke],{
      cwd:directory, env:{...process.env,NODE_PATH:'',DATA_DIR:data.directory},
      windowsHide:true, stdio:'pipe', timeout:15000,
    })
  } finally {
    await data.dispose()
    for (const file of files) await rm(file,{force:true})
    for (const d of [...directories].sort((a,b)=>b.length-a.length)) await rmdir(d)
    await rmdir(directory)
  }
}
