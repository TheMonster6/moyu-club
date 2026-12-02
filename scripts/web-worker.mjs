import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
const dist = process.env.MOYU_DIST || 'dist'
const files = [
  'index.html',
  'manifest.webmanifest',
  'runner.webp',
  'icon.ico',
  'icon-192.png',
  'icon-512.png',
]
for (const file of (await readdir(dist + '/assets')).sort())
  if (/\.(?:css|js|png|webp|woff2?)$/.test(file)) files.push('assets/' + file)
const fingerprint = createHash('sha256')
for (const file of files) fingerprint.update(await readFile(join(dist,file)))
const version = fingerprint.digest('hex').slice(0, 14)
await writeFile(
  dist + '/sw.js',
  `const scope = new URL(self.registration.scope)
const prefix = 'moyu:web-shell:' + encodeURIComponent(scope.pathname) + ':'
const key = prefix + ${JSON.stringify(version)}
const assets = new Set(${JSON.stringify(files)}.map(file => new URL(file, scope).href))
const index = new URL('index.html', scope)
self.addEventListener('install', event => {
  event.waitUntil(caches.open(key).then(cache => cache.addAll([...assets])))
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter(name => name.startsWith(prefix) && name !== key).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== scope.origin) return
  if (request.mode === 'navigate' && (url.pathname === scope.pathname || url.pathname === index.pathname)) {
    event.respondWith(fetch(request).catch(() => caches.open(key).then(cache => cache.match(index.href))))
    return
  }
  if (assets.has(url.href)) {
    event.respondWith(caches.open(key).then(async cache => (await cache.match(request)) || fetch(request)))
  }
})
`,
)
