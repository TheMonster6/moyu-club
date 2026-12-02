import {spawnSync} from 'node:child_process'
import {existsSync, readFileSync} from 'node:fs'
import {resolve, join} from 'node:path'

const cache = resolve('.cache')
const env = {
  ...process.env,
  ELECTRON_BUILDER_CACHE:join(cache, 'builder'),
  ELECTRON_CACHE:join(cache, 'electron'),
  electron_config_cache:join(cache, 'electron'),
  npm_config_cache:join(cache, 'npm'),
  NODE_USE_ENV_PROXY:'1',
}
if (env.HTTPS_PROXY || env.HTTP_PROXY) env.ELECTRON_GET_USE_PROXY = '1'

function run(args) {
  const result = spawnSync(process.execPath, args, {stdio:'inherit', env, windowsHide:true})
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(['node_modules/typescript/bin/tsc', '--noEmit'])
run(['node_modules/vite/bin/vite.js', 'build'])
run(['scripts/web-worker.mjs'])
const args = ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--x64', '--publish', 'never']
const dist = resolve('node_modules/electron/dist')
const version = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version
if (existsSync(join(dist,'electron.exe')) && existsSync(join(dist,'version')) &&
    readFileSync(join(dist,'version'),'utf8').trim().replace(/^v/,'') === version) {
  args.push('--config.electronDist=' + dist)
}
run(args)

