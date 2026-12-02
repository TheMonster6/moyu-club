import { zipSync, strToU8 } from 'fflate'
/* ○3 · 101 114 54 54 54 */
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const modules = [
  'index',
  'db',
  'bots',
  'amenities',
  'validate',
  'office',
  'social',
  'play',
  'moderate',
  'portable',
]
const publicFiles = [
  'index.html',
  'icon.ico',
  'runner.webp',
  'icon-192.png',
  'icon-512.png',
  'manifest.webmanifest',
  'sw.js',
  'THIRD-PARTY.txt',
]

/** Only built game assets and these runtime modules can enter a player download. */
export async function portableArchive(distribution = join(root, 'dist')) {
  const files = Object.create(null)
  files['AUTHOR.txt'] = strToU8('摸鱼万岁 · 工位俱乐部\n© 2026 TheMonster666\n原创内容未经授权禁止商用。第三方内容遵循各自许可。\n1003084850@qq.com\n')
  async function include(path, name) {
    files[name] = new Uint8Array(await readFile(path))
  }
  for (const file of publicFiles)
    await include(join(distribution, file), 'dist/' + file)
  for (const item of await readdir(join(distribution, 'assets'), {
    withFileTypes: true,
  })) {
    if (
      item.isFile() &&
      /^[\w.-]+\.(?:js|css|png|webp|woff2?)$/i.test(item.name)
    )
      await include(
        join(distribution, 'assets', item.name),
        'dist/assets/' + item.name,
      )
  }
  for (const mod of modules)
    await include(join(root, 'server', mod + '.mjs'), 'server/' + mod + '.mjs')
  await include(
    join(root, 'shared', 'prank-rules.mjs'),
    'shared/prank-rules.mjs',
  )
  await include(join(root,'shared','ai-office.mjs'),'shared/ai-office.mjs')
  await include(join(root,'shared','bot-social.mjs'),'shared/bot-social.mjs')
  for(const file of ['office-layout','hr-story','amenities','billiards'])await include(join(root,'shared',file+'.mjs'),'shared/'+file+'.mjs')
  const wsFiles = ['package.json', 'LICENSE', 'index.js', 'wrapper.mjs']
  for (const file of await readdir(join(root, 'node_modules', 'ws', 'lib'), {
    withFileTypes: true,
  })) {
    if (file.isFile() && /^[\w-]+\.js$/.test(file.name))
      wsFiles.push('lib/' + file.name)
  }
  for (const [pkg, paths] of [
    ['ws', wsFiles],
    [
      'fflate',
      ['package.json', 'LICENSE', 'esm/index.mjs', 'lib/node-worker.cjs'],
    ],
  ]) {
    for (const file of paths) {
      const path = 'node_modules/' + pkg + '/' + file
      await include(join(root, path), path)
    }
  }
  const launcher =
    '@echo off\r\nchcp 65001 >nul\r\ncd /d "%~dp0"\r\nwhere node >nul 2>nul || (echo 请先安装 Node.js 22.16 或更新版本，然后重新打开。 & pause & exit /b 1)\r\nnode start.mjs\r\nif errorlevel 1 pause\r\n'
  files['启动摸鱼万岁.cmd'] = strToU8(launcher)
  files['start.mjs'] = strToU8(`import {makeServer} from './server/index.mjs'
const app=makeServer()
const address=await app.listen(Number(process.env.PORT||4174),process.env.HOST||'127.0.0.1')
console.log('摸鱼万岁已启动，请在浏览器打开 http://'+address.address+':'+address.port)
for (const event of ['SIGINT','SIGTERM']) process.once(event,()=>app.close().then(()=>process.exit(0)))
`)
  files['开始游戏.txt'] = strToU8(
    '摸鱼万岁 · 网页便携版\n\n需要 Node.js 22.16 或更新版本。解压全部文件，在 Windows 双击“启动摸鱼万岁.cmd”，或在此目录运行 node start.mjs。按终端显示的地址打开浏览器。\n\n本机版的注册、消息与游戏设定保存在 data/office.sqlite。要使用原有账号与同事同玩，请直接访问大家约定的同一服务器地址。\n\n共享部署：设置 HOST 为内网 IP，PORT 为需要的端口，DATA_DIR 为专用数据目录，然后运行 node start.mjs。公网请使用 HTTPS 反向代理，并将网站、/api 与 /ws 转发至同一服务。稳定的 HTTPS 地址可在浏览器内安装为桌面应用。\n',
  )
  return Buffer.from(zipSync(files, { level: 5, mtime: new Date(2020, 0, 1) }))
}
