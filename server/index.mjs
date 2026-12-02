import { createServer } from 'node:http'
/* ○1 · 84 104 101 77 */
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { WebSocket, WebSocketServer } from 'ws'
import { openDatabase } from './db.mjs'
import { office } from './office.mjs'
import { officeBots } from './bots.mjs'
import { makeAmenities } from './amenities.mjs'
import { social } from './social.mjs'
import { readBody, reject } from './validate.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webm': 'video/webm',
}
function originAllowed(req) {
  if (!req.headers.origin) return true
  try {
    return new URL(req.headers.origin).host === req.headers.host
  } catch {
    return false
  }
}
function json(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(JSON.stringify(data))
}
async function serveFiles(req, res, path, distribution) {
  if (!['GET', 'HEAD'].includes(req.method)) reject(405, '方法无效')
  let pathname
  try {
    pathname = decodeURIComponent(path)
  } catch {
    reject(400, '路径编码错误')
  }
  if (
    pathname.includes('\\') ||
    pathname.includes('\0') ||
    pathname.includes(':')
  )
    reject(404, '找不到文件')
  let location = resolve(distribution, '.' + pathname)
  if (location !== distribution && !location.startsWith(distribution + sep))
    reject(404, '找不到文件')
  if (!extname(location)) location = join(distribution, 'index.html')
  const details = await stat(location).catch(() => null)
  if (!details?.isFile()) reject(404, '找不到文件')
  res.writeHead(200, {
    'Content-Type': mime[extname(location)] ?? 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': details.size,
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy':
      'camera=(), microphone=(), geolocation=(), display-capture=()',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'Cache-Control': location.includes(sep + 'assets' + sep)
      ? 'public,max-age=31536000,immutable'
      : 'no-cache',
  })
  if (req.method === 'HEAD') res.end()
  else
    createReadStream(location)
      .on('error', () => res.destroy())
      .pipe(res)
}

export function makeServer(options = {}) {
  const db = openDatabase(
    options.directory ?? process.env.DATA_DIR ?? join(root, 'data'),
  )
  const distribution = resolve(options.distribution ?? join(root, 'dist'))
  let portable
  async function download(req, res) {
    if (req.method !== 'HEAD' && req.method !== 'GET') reject(405, '方法无效')
    portable ??= import('./portable.mjs')
      .then((module) => module.portableArchive(distribution))
      .catch((error) => {
        portable = undefined
        if (error.code === 'ENOENT')
          reject(503, '便携包资源尚未准备好，请稍后再试')
        throw error
      })
    const archive = await portable
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="moyu-portable.zip"',
      'Content-Length': archive.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    })
    res.end(req.method === 'HEAD' ? undefined : archive)
  }
  const peers = new Map(),
    positions = new Map(),
    dirty = new Set(),
    rate = new Map()
  let revision = 0
  function stampRoom(roomId) {
    revision = Math.max(revision+1,Math.floor((performance.timeOrigin+performance.now())*1000))
    return { roomId, roomRevision:revision }
  }
  const bots = officeBots(db,(room,changed,recipients)=>{
    const event = {type:'bots',bots:changed,...stampRoom(room)}
    if (!changed.some(row => row.reaction)) {
      for (const peer of recipients) live.send(peer,event)
      return
    }
    const bySpace = new Map()
    for (const peer of recipients) {
      if (!bySpace.has(peer.space)) {
        const visible = changed.map(row => {
          if (!row.reaction || row.space === peer.space) return row
          const {reaction,...movement} = row
          return movement
        })
        bySpace.set(peer.space,{...event,bots:visible})
      }
      live.send(peer,bySpace.get(peer.space))
    }
  },options.botClock,{
    random:options.botRandom,
    players:(...args)=>o.botPlayers(...args),
    throw:(...args)=>o.botThrow(...args),
  })
  const live = {
    stampRoom,
    botSnapshot: bots.snapshot,
    botTarget: bots.target,
    facilitySnapshot:room=>amenities.snapshot(room),
    leaveFacilities:(room,id)=>amenities.leave(room,id),
    botReceived:bots.received,
    cancelBotReplies(id){bots.cancel(peers.get(id)?.room,id)},
    peers,
    positions,
    send(peer, event) {
      const socket = peer.socket
      if (socket.readyState !== WebSocket.OPEN) return
      if (socket.bufferedAmount > 512 * 1024) {
        socket.close(1013, 'Connection busy')
        return
      }
      const timed =
        event.type === 'play' ||
        event.type === 'member' ||
        event.type === 'snapshot' ||
        event.type === 'bots' || event.type==='amenities'
      socket.send(
        JSON.stringify(timed ? { ...event, serverNow: Date.now() } : event),
      )
    },
    forget(id) {
      const peer=peers.get(id);if(peer)amenities.leave(peer.room,id)
      bots.cancel(peers.get(id)?.room,id)
      dirty.delete(id)
      positions.delete(id)
    },
    drop(id, code, reason) {
      const peer = peers.get(id)
      if (!peer) return
      disconnect(peer)
      peer.socket.close(code, reason)
    },
  }
  const o = office(db, live),
    socialRoute = social(db, o)
  const amenities=makeAmenities(db,live,o.roomSend)
  function save(id) {
    if (dirty.delete(id) && positions.has(id))
      db.run(
        'UPDATE users SET pose=? WHERE id=?',
        JSON.stringify(positions.get(id)),
        id,
      )
  }
  function disconnect(peer) {
    if (peers.get(peer.uid) !== peer) return
    save(peer.uid)
    live.forget(peer.uid)
    peers.delete(peer.uid)
    bots.leave(peer)
    o.notifyMember(peer.uid)
  }
  function throttle(key, max, ms) {
    const now = Date.now()
    let window = rate.get(key)
    if (!window || now >= window.end) {
      window = { count: 0, end: now + ms }
      rate.set(key, window)
    }
    if (++window.count > max) reject(429, '操作过于频繁，请稍后再试')
  }
  const http = createServer(async (req, res) => {
    res.setHeader('X-Moyu-Author', 'TheMonster666')
    try {
      const url = new URL(req.url, 'http://office.local')
      if (url.pathname === '/downloads/moyu-portable.zip')
        return await download(req, res)
      if (!url.pathname.startsWith('/api/'))
        return await serveFiles(req, res, url.pathname, distribution)
      const path = url.pathname.slice(4),
        method = req.method
      if (path === '/health' && method === 'GET')
        return json(res, 200, { ok: true, app: 'off-work-run' })
      if (!originAllowed(req)) reject(403, '请求来源无效')
      const body = ['GET', 'HEAD'].includes(method) ? {} : await readBody(req)
      if (method === 'POST' && ['/register', '/login'].includes(path)) {
        const ip = req.socket.remoteAddress ?? 'local'
        throttle('account:' + ip, 60, 60_000)
        if (path === '/login')
          throttle(
            'login:' +
              ip +
              ':' +
              String(body.username).toLowerCase().slice(0, 64),
            15,
            60_000,
          )
        return json(res, 200, await o.account(path, body))
      }
      const token = /^Bearer ([a-f0-9]{64})$/i.exec(
        req.headers.authorization ?? '',
      )?.[1]
      const row = o.authenticate(token)
      if (!row) reject(401, '登录已失效，请重新登录')
      if (!['GET', 'HEAD'].includes(method))
        throttle('write:' + row.id, 160, 60_000)
      const data =
        (method==='POST'&&path==='/amenities'?amenities.act(row,body):undefined) ??
        o.route(method, path, body, row) ??
        socialRoute(method, path, body, row, url.searchParams)
      if (data === undefined) reject(404, '接口不存在')
      const timed = path === '/room' || path === '/me' || path === '/play'
      json(res, 200, timed ? { ...data, serverNow: Date.now() } : data)
    } catch (e) {
      if (!e.status)
        console.error('office request failed', e.code ?? e.name, e.message)
      if (!res.headersSent && !res.destroyed)
        json(res, e.status ?? 500, {
          error: e.status ? e.message : '服务暂时不可用',
        })
    }
  })
  http.requestTimeout = 30_000
  http.headersTimeout = 15_000
  const ws = new WebSocketServer({
    noServer: true,
    maxPayload: 4096,
    perMessageDeflate: false,
  })
  http.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws' || !originAllowed(req)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    ws.handleUpgrade(req, socket, head, (s) => ws.emit('connection', s, req))
  })
  ws.on('connection', (socket) => {
    let peer = null
    const timeout = setTimeout(
      () => socket.close(4001, 'Authentication required'),
      5000,
    )
    socket.on('error', () => {
      /* close handles cleanup after transport failure */
    })
    socket.on('pong', () => {
      if (peer) peer.alive = true
    })
    socket.on('close', () => {
      clearTimeout(timeout)
      if (peer) disconnect(peer)
    })
    socket.on('message', (bytes, binary) => {
      if (binary || socket.readyState !== WebSocket.OPEN) {
        socket.close(1003, 'Use JSON')
        return
      }
      let msg
      try {
        msg = JSON.parse(bytes.toString())
      } catch {
        socket.close(1007, 'Invalid JSON')
        return
      }
      if (!msg || typeof msg !== 'object') {
        socket.close(1007, 'Invalid message')
        return
      }
      if (!peer) {
        const row = msg.type === 'auth' ? o.authenticate(msg.token) : null
        if (!row) {
          socket.close(4001, 'Invalid session')
          return
        }
        if (!row.room) {
          socket.close(4003, 'Office required')
          return
        }
        clearTimeout(timeout)
        live.drop(row.id, 4002, 'Connected elsewhere')
        peer = {
          uid: row.id,
          room: row.room,
          space: row.space,
          spaceVersion: row.space_version,
          requireSpace: row.space !== 'office',
          token: msg.token,
          socket,
          alive: true,
          lastPose: -Infinity,
          received: 0,
          window: Date.now(),
        }
        peers.set(row.id, peer)
        bots.join(peer)
        live.send(peer, { type: 'snapshot', ...o.snapshot(row) })
        o.notifyMember(row.id)
        return
      }
      if (peers.get(peer.uid) !== peer) return
      const now = Date.now()
      if (now - peer.window >= 1000) {
        peer.window = now
        peer.received = 0
      }
      if (++peer.received > 100) {
        socket.close(1008, 'Too many messages')
        return
      }
      if (msg.type !== 'pose' || now - peer.lastPose < 42) return
      if (
        msg.space === undefined ? peer.requireSpace : msg.space !== peer.space
      )
        return
      if (
        msg.spaceVersion !== undefined &&
        msg.spaceVersion !== peer.spaceVersion
      )
        return
      const { x, z, angle, action } = msg
      if (
        ![x, z, angle].every(
          (v) =>
            typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 10000,
        ) ||
        typeof action !== 'string' ||
        !action.length ||
        action.length > 40
      )
        return
      peer.lastPose = now
      const user = o.getUser(peer.uid)
      const status = JSON.parse(user.status ?? 'null')
      const privateAction =
        status?.visibility === 'private' && status.action === action
      const pose = { x, z, angle, action }
      positions.set(
        peer.uid,
        privateAction ? { ...pose, privateAction: true } : pose,
      )
      dirty.add(peer.uid)
      amenities.moved(peer,pose)
      if(['pack','escape','off'].includes(action))bots.cancel(peer.room,peer.uid)
      else bots.playerMoved(peer,pose)
      const remoteAction = privateAction ? 'idle' : action
      o.roomSend(
        peer.room,
        {
          type: 'pose',
          id: peer.uid,
          space: peer.space,
          spaceVersion: peer.spaceVersion,
          ...pose,
          action: remoteAction,
        },
        (id) => id !== peer.uid && peers.get(id)?.space === peer.space,
      )
    })
  })
  const flush = setInterval(() => {
    if (dirty.size)
      db.atomic(() => {
        for (const id of dirty) save(id)
      })
    const now = Date.now()
    for (const [key, w] of rate) if (w.end <= now) rate.delete(key)
    amenities.expire(now)
    if (db.get('SELECT 1 FROM ai_reactions WHERE expires<=? LIMIT 1', now))
      db.run('DELETE FROM ai_reactions WHERE expires<=?', now)
    if(db.get('SELECT 1 FROM ai_play_rest WHERE expires<=? LIMIT 1',now))
      db.run('DELETE FROM ai_play_rest WHERE expires<=?',now)
    const expired = db.all(
      "SELECT id FROM users WHERE status IS NOT NULL AND json_extract(status,'$.expiresAt')<=?",
      now,
    )
    for (const row of expired) {
      db.run('UPDATE users SET status=NULL WHERE id=?', row.id)
      o.notifyMember(row.id)
    }
  }, 2000).unref()
  const heartbeat = setInterval(() => {
    for (const peer of peers.values()) {
      if (!o.authenticate(peer.token)) {
        live.drop(peer.uid, 4001, 'Expired')
        continue
      }
      if (!peer.alive) {
        peer.socket.terminate()
        continue
      }
      peer.alive = false
      peer.socket.ping()
    }
  }, 25_000).unref()
  let closing
  return {
    http,
    listen(
      port = Number(process.env.PORT ?? 4174),
      host = process.env.HOST ?? '127.0.0.1',
    ) {
      return new Promise((resolveListen, rejectListen) => {
        http.once('error', rejectListen)
        http.listen(port, host, () => {
          http.off('error', rejectListen)
          resolveListen(http.address())
        })
      })
    },
    close() {
      if (closing) return closing
      clearInterval(flush)
      clearInterval(heartbeat)
      for (const peer of [...peers.values()]) disconnect(peer)
      for (const socket of ws.clients) socket.terminate()
      ws.close()
      closing = new Promise((resolveClose) => http.close(resolveClose)).finally(
        () => db.close(),
      )
      http.closeIdleConnections()
      return closing
    },
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const app = makeServer()
  const addr = await app.listen()
  console.log(`Office server listening at http://${addr.address}:${addr.port}`)
  const shutdown = () => app.close().then(() => process.exit(0))
  for (const event of ['SIGINT', 'SIGTERM']) process.once(event, shutdown)
  if (process.send) {
    process.on('message', (message) => {
      if (message?.type === 'shutdown') shutdown()
    })
    process.once('disconnect', shutdown)
  }
}
