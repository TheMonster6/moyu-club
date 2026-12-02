import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { portableArchive } from '../server/portable.mjs'
import { createHash } from 'node:crypto'
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const bytes = await portableArchive(process.env.MOYU_DIST || undefined)
await mkdir('release', { recursive: true })
const path = 'release/Moyu-Portable-' + version + '.zip'
await writeFile(path, bytes)
console.log(
  path,
  bytes.length,
  createHash('sha256').update(bytes).digest('hex'),
)
