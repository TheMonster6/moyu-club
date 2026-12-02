import { randomBytes, randomUUID } from 'node:crypto'
/* △3 · cjY2Ng== */
import {CAPACITY,adjacentSeat} from '../shared/office-layout.mjs'
import {
  entrancePose,
  patchPreferences,
  playActions,
  reactionSnapshot,
  preferences,
  roomLabels,
  spaces,
} from './play.mjs'
import {
  choice,
  digest,
  hashPassword,
  integer,
  object,
  reject,
  str,
  verifyPassword,
} from './validate.mjs'

export function office(db, live) {
  const getUser = (id) => db.get('SELECT * FROM users WHERE id=?', id)
  function getRoom(id) {
    if (!id) return null
    const room = db.get(
      'SELECT id,name,code,owner,theme,labels,? AS capacity FROM rooms WHERE id=?',
      CAPACITY,id,
    )
    return room ? { ...room, labels: JSON.parse(room.labels) } : null
  }
  const {play,botPlayers,botThrow} = playActions(db, live, member, pairBlocked, roomSend)
  function journalAwards(user) {
    const { departures } = db.get(
      "SELECT count(*) AS departures FROM shifts WHERE user=? AND mode='off'",
      user,
    )
    const titles = [
      [0, '办公室新朋友'],
      [1, '快乐下班人'],
      [5, '车票收藏家'],
      [20, '出口领航员'],
    ]
      .filter(([minimum]) => departures >= minimum)
      .map(([, title]) => title)
    return { departures, titles }
  }
  function authenticate(token) {
    if (typeof token !== 'string' || token.length !== 64) return null
    return db.get(
      'SELECT u.* FROM sessions s JOIN users u ON u.id=s.user WHERE s.digest=? AND s.expires>?',
      digest(token),
      Date.now(),
    )
  }
  function userView(row, viewerId) {
    const self = row.id === viewerId
    const status = JSON.parse(row.status || 'null')
    const canReadStatus =
      status &&
      (!status.expiresAt || status.expiresAt > Date.now()) &&
      (self || status.visibility === 'room')
    const saved = live.positions.get(row.id) ?? JSON.parse(row.pose || 'null')
    const pose = saved
      ? { x: saved.x, z: saved.z, angle: saved.angle, action: saved.action }
      : null
    // A private mood animation can reveal its meaning even when the bubble is hidden.
    const shownPose =
      !self &&
      (saved?.privateAction ||
        (status?.visibility === 'private' && pose?.action === status.action))
        ? { ...pose, action: 'idle' }
        : pose
    return {
      id: row.id,
      nickname: row.nickname,
      avatar: row.avatar,
      job: row.job,
      signature: row.signature,
      appearance: JSON.parse(row.appearance),
      decoration: JSON.parse(row.decoration),
      seat: row.seat,
      space: row.space,
      spaceVersion: row.space_version,
      playPrefs: preferences(row),
      reaction: reactionSnapshot(row),
      online: live.peers.has(row.id),
      shift: row.shift,
      status: canReadStatus ? status : null,
      pose: shownPose,
      ...(self
        ? { username: row.username, schedule: JSON.parse(row.schedule) }
        : {}),
    }
  }
  function notifyMember(id) {
    const row = getUser(id)
    if (row?.room) {
      const stamp = live.stampRoom(row.room)
      for (const peer of live.peers.values()) {
        if (peer.room === row.room)
          live.send(peer, { type: 'member', user: userView(row, peer.uid), ...stamp })
      }
    }
  }
  function roomSend(room, event, filter = () => true) {
    const payload = { ...event, ...live.stampRoom(room) }
    for (const peer of live.peers.values())
      if (peer.room === room && filter(peer.uid)) live.send(peer, payload)
  }
  function pairBlocked(a, b) {
    return Boolean(
      db.get(
        'SELECT 1 FROM blocks WHERE (user=? AND blocked=?) OR (user=? AND blocked=?)',
        a,
        b,
        b,
        a,
      ),
    )
  }
  function member(row, target, allowSelf = false) {
    if (
      typeof target !== 'string' ||
      !target ||
      !row.room ||
      (!allowSelf && target === row.id)
    )
      reject(400, '请选择其他同事')
    const found = getUser(target)
    if (!found || found.room !== row.room) reject(404, '同事不在此办公室')
    return found
  }
  function inviteList(row) {
    return db.all(
      `SELECT id,sender AS "from",recipient AS "to",kind,
      CASE WHEN sender=? AND state='ignored' THEN 'pending' ELSE state END AS state,at FROM invites
      WHERE room=? AND (sender=? OR recipient=?) AND NOT EXISTS
      (SELECT 1 FROM blocks WHERE (user=? AND blocked IN (sender,recipient)) OR (blocked=? AND user IN (sender,recipient)))
      ORDER BY id DESC LIMIT 200`,
      row.id,
      row.room,
      row.id,
      row.id,
      row.id,
      row.id,
    )
  }
  function unreadItems(row) {
    const items = db.all(
      `WITH visible AS (
        SELECT m.*, CASE WHEN recipient IS NULL THEN '' ELSE sender END AS channel FROM messages m
        WHERE room=? AND sender!=? AND (recipient IS NULL OR recipient=?) AND NOT EXISTS
          (SELECT 1 FROM blocks WHERE (user=? AND blocked=m.sender) OR (blocked=? AND user=m.sender))
      ), pending AS (
        SELECT v.* FROM visible v LEFT JOIN reads r ON r.room=v.room AND r.user=? AND r.peer=v.channel
        WHERE v.id>COALESCE(r.last_id,0)
      ), totals AS (SELECT channel,count(*) AS count,max(id) AS latest FROM pending GROUP BY channel)
      SELECT p.id,p.sender AS "from",p.recipient AS "to",p.text,p.at,t.count,t.channel
      FROM totals t JOIN pending p ON t.latest=p.id ORDER BY p.id DESC`,
      row.room,
      row.id,
      row.id,
      row.id,
      row.id,
      row.id,
    )
    return items.map(({ count, channel, ...latest }) => ({
      peer: channel || null,
      count,
      latest,
    }))
  }
  function snapshot(row) {
    const now = Date.now()
    const saved = db.all('SELECT seat,reaction FROM ai_reactions WHERE room=? AND expires>?',row.room,now)
    const bots = live.botSnapshot(row.room).map(bot => ({
      ...bot, reaction: reactionSnapshot(saved.find(r=>r.seat===bot.seat),now),
    }))
    const members = db
      .all('SELECT * FROM users WHERE room=? ORDER BY seat', row.room)
      .map((u) => userView(u, row.id))
    return {
      room: getRoom(row.room),
      members,
      bots,
      amenities:live.facilitySnapshot(row.room),
      ...live.stampRoom(row.room),
      unread: unreadItems(row).reduce((sum, c) => sum + c.count, 0),
      invites: inviteList(row),
    }
  }
  function issue(id) {
    const token = randomBytes(32).toString('hex')
    db.run(
      'INSERT OR REPLACE INTO sessions(user,digest,expires) VALUES(?,?,?)',
      id,
      digest(token),
      Date.now() + 30 * 86400000,
    )
    live.drop(id, 4001, 'Session replaced')
    const row = getUser(id)
    return { token, user: userView(row, id), room: getRoom(row.room) }
  }
  async function account(path, body) {
    const username = str(body.username, 40, '用户名', 3)
      .normalize('NFKC')
      .toLowerCase()
    const password = body.password
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      reject(400, '密码长度需为 8–128 位')
    if (path === '/register') {
      const nickname = str(body.nickname ?? username, 40, '昵称', 1)
      const hash = await hashPassword(password)
      const id = randomUUID()
      const inserted = db.run(
        'INSERT OR IGNORE INTO users(id,username,password,nickname) VALUES(?,?,?,?)',
        id,
        username,
        hash,
        nickname,
      )
      if (!inserted.changes) reject(409, '该用户名已被注册')
      return issue(id)
    }
    const existing = db.get(
      'SELECT id,password FROM users WHERE username=?',
      username,
    )
    const ok = await verifyPassword(
      password,
      existing?.password ?? '0'.repeat(32) + '.' + '0'.repeat(128),
    )
    if (!existing || !ok) reject(401, '用户名或密码错误')
    return issue(existing.id)
  }
  function place(row, room, seat) {
    const oldRoom = row.room
    if (oldRoom !== room.id) {
      db.atomic(() => {
        if (!db.get('SELECT 1 FROM users WHERE room=? LIMIT 1', room.id)) {
          db.run('UPDATE rooms SET owner=? WHERE id=?', row.id, room.id)
        }
        db.run(
          "UPDATE users SET room=?,seat=?,space='office',space_version=0,pose=NULL,status=NULL,reaction=NULL,shift=? WHERE id=?",
          room.id,
          seat,
          'idle',
          row.id,
        )
        if (oldRoom) {
          db.run(
            "UPDATE invites SET state='declined' WHERE room=? AND state='pending' AND (sender=? OR recipient=?)",
            oldRoom,
            row.id,
            row.id,
          )
          const successor = db.get(
            'SELECT id FROM users WHERE room=? ORDER BY seat LIMIT 1',
            oldRoom,
          )
          if (successor)
            db.run(
              'UPDATE rooms SET owner=? WHERE id=? AND owner=?',
              successor.id,
              oldRoom,
              row.id,
            )
        }
      })
      // Flush and discard old room network state before broadcasting the transfer.
      live.forget(row.id)
      live.drop(row.id, 4003, 'Office changed')
      if (oldRoom) roomSend(oldRoom, { type: 'left', id: row.id })
      notifyMember(row.id)
    }
    return { room: getRoom(room.id), user: userView(getUser(row.id), row.id) }
  }
  function requireRoom(row) {
    if (!row.room) reject(409, '请先创建或加入办公室')
  }
  function route(method, path, body, row) {
    const result = () => ({ user: userView(getUser(row.id), row.id) })
    if (method === 'GET' && path === '/me')
      return { user: userView(row, row.id), room: getRoom(row.room) }
    if (method === 'POST' && path === '/logout') {
      db.atomic(() => {
        db.run('DELETE FROM sessions WHERE user=?', row.id)
        db.run('UPDATE users SET reaction=NULL WHERE id=?', row.id)
      })
      if (!live.peers.has(row.id)) notifyMember(row.id)
      live.drop(row.id, 4001, 'Signed out')
      return { ok: true }
    }
    if (method === 'PATCH' && path === '/profile') {
      const fields = [
        ['nickname', 40, 1],
        ['avatar', 32, 0],
        ['job', 40, 1],
        ['signature', 200, 0],
      ]
      const entries = fields
        .filter(([key]) => key in body)
        .map(([key, max, min]) => [key, str(body[key], max, key, min)])
      for (const key of ['appearance', 'decoration', 'schedule'])
        if (key in body) {
          const value = body[key]
          const encoded = object(value)
          if (
            key === 'appearance' &&
            value.title &&
            value.title !== JSON.parse(row.appearance).title &&
            !journalAwards(row.id).titles.includes(value.title)
          )
            reject(400, '该称号尚未解锁')
          for (const [field, setting] of Object.entries(value)) {
            if (key === 'schedule' && field === 'journal') {
              if (typeof setting !== 'boolean') reject(400, '手账选项无效')
              continue
            }
            str(setting, 80, field)
            if (
              key === 'schedule' &&
              !/^([01]\d|2[0-3]):[0-5]\d$/.test(setting)
            )
              reject(400, '请使用 24 小时制时间')
            if (
              key === 'appearance' &&
              ['shirt', 'hairColor', 'skin'].includes(field) &&
              !/^#[0-9a-f]{6}$/i.test(setting)
            )
              reject(400, '请选择有效的角色颜色')
          }
          entries.push([key, encoded])
        }
      if ('playPrefs' in body)
        entries.push(['play_prefs', patchPreferences(row, body.playPrefs)])
      db.atomic(() => {
        if (body.playPrefs?.allowPlay === false)
          db.run('UPDATE users SET reaction=NULL WHERE id=?', row.id)
        for (const [field, value] of entries)
          db.run('UPDATE users SET ' + field + '=? WHERE id=?', value, row.id)
      })
      if(body.playPrefs?.allowPlay===false)live.cancelBotReplies(row.id)
      notifyMember(row.id)
      return result()
    }
    if (method === 'POST' && path === '/rooms') {
      const name = str(body.name, 60, '办公室名', 1)
      const id = randomUUID()
      const code = randomBytes(5).toString('hex').toUpperCase()
      db.run(
        'INSERT INTO rooms(id,name,code,owner) VALUES(?,?,?,?)',
        id,
        name,
        code,
        row.id,
      )
      return place(row, getRoom(id), 0)
    }
    if (method === 'POST' && path === '/rooms/join') {
      const code = str(body.code, 16, '邀请码', 1).toUpperCase()
      const room = db.get('SELECT * FROM rooms WHERE code=?', code)
      if (!room) reject(404, '办公室邀请码无效')
      const occupied = new Set(
        db
          .all('SELECT seat FROM users WHERE room=?', room.id)
          .map((u) => u.seat),
      )
      const seat = adjacentSeat(occupied)
      if (row.room !== room.id && seat === undefined)
        reject(409, '办公室的 24 个工位已满')
      return place(row, room, seat)
    }
    requireRoom(row)
    if (method === 'GET' && path === '/room') return snapshot(row)
    if (method === 'POST' && path === '/space') {
      const space = choice(body.space, spaces, '空间')
      if (space !== row.space) {
        db.run(
          'UPDATE users SET space=?,space_version=space_version+1,pose=? WHERE id=?',
          space,
          JSON.stringify(entrancePose(row.seat)),
          row.id,
        )
        live.forget(row.id)
        const peer = live.peers.get(row.id)
        if (peer) {
          peer.space = space
          peer.spaceVersion = row.space_version + 1
          peer.requireSpace = true
          peer.lastPose = -Infinity
        }
        notifyMember(row.id)
        if (peer)
          live.send(peer, { type: 'snapshot', ...snapshot(getUser(row.id)) })
      }
      return result()
    }
    if (method === 'POST' && path === '/play') return play(row, body)
    if (method === 'PATCH' && path === '/room') {
      const current = getRoom(row.room)
      if (current.owner !== row.id) reject(403, '只有房主可以修改办公室设置')
      if (body.theme === undefined && body.labels === undefined)
        reject(400, '请选择要更新的办公室设置')
      const labels =
        body.labels === undefined
          ? current.labels
          : roomLabels(current.labels, body.labels)
      db.run(
        'UPDATE rooms SET theme=?,labels=? WHERE id=?',
        body.theme === undefined
          ? current.theme
          : str(body.theme, 32, '主题', 1),
        JSON.stringify(labels),
        row.room,
      )
      roomSend(row.room, { type: 'refresh', scope: 'room' })
      return { room: getRoom(row.room) }
    }
    if (method === 'POST' && path === '/room/seat') {
      const seat = integer(body.seat, 0, CAPACITY-1, '工位号')
      if (seat === row.seat) return result()
      if (
        db.get(
          'SELECT 1 FROM users WHERE room=? AND seat=? AND id!=?',
          row.room,
          seat,
          row.id,
        )
      )
        reject(409, '该工位已被使用')
      db.run("UPDATE users SET seat=?,reaction=json_set(reaction,'$.screenUntil',0) WHERE id=?", seat, row.id)
      notifyMember(row.id)
      return result()
    }
    if (method === 'PATCH' && path === '/status') {
      const duration = integer(body.duration ?? 0, 0, 525600, '状态时长')
      const status = {
        name: str(body.name, 40, '状态名称', 1),
        text: str(body.text ?? '', 240, '状态文字'),
        emoji: str(body.emoji ?? '', 16, '表情'),
        visibility: choice(
          body.visibility ?? 'room',
          ['room', 'private'],
          '公开范围',
        ),
        duration,
        action: str(body.action ?? 'idle', 40, '动作', 1),
        expiresAt: duration ? Date.now() + duration * 60000 : null,
      }
      db.run(
        'UPDATE users SET status=? WHERE id=?',
        JSON.stringify(status),
        row.id,
      )
      notifyMember(row.id)
      return result()
    }
    if (method === 'POST' && path === '/shift') {
      const mode = choice(
        body.mode,
        ['working', 'overtime', 'off'],
        '上下班状态',
      )
      const desk = object(body.desk ?? JSON.parse(row.decoration))
      db.atomic(() => {
        db.run(
          "UPDATE users SET shift=?,reaction=CASE WHEN ?='off' THEN NULL ELSE reaction END WHERE id=?",
          mode,
          mode,
          row.id,
        )
        if (row.shift !== mode && JSON.parse(row.schedule).journal !== false)
          db.run(
            'INSERT INTO shifts(user,room,mode,desk,at) VALUES(?,?,?,?,?)',
            row.id,
            row.room,
            mode,
            desk,
            Date.now(),
          )
      })
      if(mode==='off'){live.cancelBotReplies(row.id);live.leaveFacilities(row.room,row.id)}
      notifyMember(row.id)
      return result()
    }
    if (method === 'GET' && path === '/history') {
      const items = db.all(
        'SELECT mode,at,desk FROM shifts WHERE user=? ORDER BY id DESC LIMIT 100',
        row.id,
      )
      return {
        items: items.map((s) => ({ ...s, desk: JSON.parse(s.desk) })),
        ...journalAwards(row.id),
      }
    }
    return undefined
  }
  return {
    account,
    botPlayers,
    botThrow,
    authenticate,
    getUser,
    getRoom,
    userView,
    notifyMember,
    roomSend,
    pairBlocked,
    member,
    inviteList,
    unreadItems,
    snapshot,
    route,
  }
}
