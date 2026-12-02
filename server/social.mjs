import { randomInt } from 'node:crypto'
/* ◇2 · 6f6e7374 */
import { choice, imageSource, integer, reject, str } from './validate.mjs'

const noteFields = 'id,sender AS "from",recipient AS "to",text,at'
const inviteFields = 'id,sender AS "from",recipient AS "to",kind,state,at'
const dayFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const day = () => dayFormat.format(new Date())
export function social(db, o) {
  function visible(row, id) {
    return id === row.id || !o.pairBlocked(row.id, id)
  }
  function requireTarget(row, to) {
    const target = o.member(row, to)
    if (!visible(row, target.id)) reject(403, '该同事当前无法互动')
    return target.id
  }
  function historyPeer(row, peer) {
    if (typeof peer !== 'string' || !peer || peer === row.id)
      reject(400, '私聊对象无效')
    if (!visible(row, peer)) reject(403, '目前无法查看这个会话')
    if (o.getUser(peer)?.room === row.room) return peer
    const history = db.get(
      `SELECT 1 FROM messages WHERE room=? AND
      ((sender=? AND recipient=?) OR (sender=? AND recipient=?)) LIMIT 1`,
      row.room,
      row.id,
      peer,
      peer,
      row.id,
    )
    if (!history) reject(404, '找不到当前房间的私聊')
    return peer
  }
  function refresh(row, scope) {
    o.roomSend(row.room, { type: 'refresh', scope })
  }
  function food(row, id) {
    const item = db.get(
      'SELECT id,sender AS "from", name,description,price,image,at FROM foods WHERE id=? AND room=?',
      id,
      row.room,
    )
    if (!item || !visible(row, item.from)) reject(404, '找不到这条美食推荐')
    const votes = db.get(
      'SELECT COUNT(*) AS n,COALESCE(MAX(user=?),0) AS mine FROM food_votes WHERE food=? AND day=?',
      row.id,
      id,
      day(),
    )
    const reviews = db
      .all(
        'SELECT id,sender AS "from",rating,text,at FROM reviews WHERE food=? ORDER BY id',
        id,
      )
      .filter((r) => visible(row, r.from))
    return {
      ...item,
      votes: votes.n,
      voted: Boolean(votes.mine),
      reviews,
      rating: reviews.length
        ? reviews.reduce((n, r) => n + r.rating, 0) / reviews.length
        : 0,
    }
  }
  function post(row, id) {
    const item = db.get(
      'SELECT id,sender AS "from",category,text,at FROM posts WHERE id=? AND room=?',
      id,
      row.room,
    )
    if (!item || !visible(row, item.from)) reject(404, '找不到这篇帖子')
    const likes = db.get(
      'SELECT COUNT(*) AS n,COALESCE(MAX(user=?),0) AS mine FROM likes WHERE post=?',
      row.id,
      id,
    )
    const comments = db
      .all(
        'SELECT id,sender AS "from",text,at FROM comments WHERE post=? ORDER BY id',
        id,
      )
      .filter((c) => visible(row, c.from))
    return { ...item, likes: likes.n, liked: Boolean(likes.mine), comments }
  }
  function listIds(table, row, before) {
    return db
      .all(
        'SELECT id FROM ' +
          table +
          ` t WHERE room=? AND id<? AND NOT EXISTS
      (SELECT 1 FROM blocks WHERE (user=? AND blocked=t.sender) OR (blocked=? AND user=t.sender))
      ORDER BY id DESC LIMIT 50`,
        row.room,
        before,
        row.id,
        row.id,
      )
      .map((r) => r.id)
  }
  function toggle(remove, add, args) {
    db.atomic(() => {
      if (!db.run(remove, ...args).changes) db.run(add, ...args)
    })
  }
  function route(method, path, body, row, query) {
    const now = Date.now()
    let match
    let before = Number.MAX_SAFE_INTEGER
    if (query.has('before'))
      before = integer(
        Number(query.get('before')),
        1,
        Number.MAX_SAFE_INTEGER,
        '分页位置',
      )
    if (path === '/messages/unread' && method === 'GET')
      return { items: o.unreadItems(row) }
    if (path === '/messages' && method === 'GET') {
      const peer = query.get('peer') || null
      if (peer) historyPeer(row, peer)
      const filter = peer
        ? '((sender=? AND recipient=?) OR (sender=? AND recipient=?))'
        : 'recipient IS NULL'
      const args = peer ? [row.id, peer, peer, row.id] : []
      const items = db
        .all(
          `SELECT ${noteFields} FROM messages m WHERE room=? AND id<? AND ${filter} AND NOT EXISTS
        (SELECT 1 FROM blocks WHERE (user=? AND blocked=m.sender) OR (blocked=? AND user=m.sender))
        ORDER BY id DESC LIMIT 100`,
          row.room,
          before,
          ...args,
          row.id,
          row.id,
        )
        .reverse()
      return {
        items,
        unread: o.unreadItems(row).find((c) => c.peer === peer)?.count ?? 0,
      }
    }
    if (path === '/messages' && method === 'POST') {
      const to = body.to == null ? null : requireTarget(row, body.to)
      const data = str(body.text, 2000, '消息', 1)
      const id = db.run(
        'INSERT INTO messages(room,sender,recipient,text,at) VALUES(?,?,?,?,?)',
        row.room,
        row.id,
        to,
        data,
        now,
      ).lastInsertRowid
      const item = db.get(
        'SELECT ' + noteFields + ' FROM messages WHERE id=?',
        id,
      )
      o.roomSend(
        row.room,
        { type: 'message', item },
        (uid) =>
          (!to || uid === row.id || uid === to) && !o.pairBlocked(uid, row.id),
      )
      return { item }
    }
    if (path === '/messages/read' && method === 'POST') {
      const peer = body.peer == null ? '' : historyPeer(row, body.peer)
      const max =
        body.through == null
          ? Number.MAX_SAFE_INTEGER
          : integer(body.through, 0, Number.MAX_SAFE_INTEGER, '消息位置')
      const current = peer
        ? db.get(
            'SELECT MAX(id) AS id FROM messages WHERE room=? AND sender=? AND recipient=? AND id<=?',
            row.room,
            peer,
            row.id,
            max,
          )
        : db.get(
            'SELECT MAX(id) AS id FROM messages WHERE room=? AND recipient IS NULL AND id<=?',
            row.room,
            max,
          )
      if (current.id)
        db.run(
          `INSERT INTO reads(room,user,peer,last_id) VALUES(?,?,?,?) ON CONFLICT(room,user,peer)
        DO UPDATE SET last_id=MAX(last_id,excluded.last_id)`,
          row.room,
          row.id,
          peer,
          current.id,
        )
      return {
        ok: true,
        unread: o.unreadItems(row).reduce((sum, c) => sum + c.count, 0),
      }
    }
    if (path === '/invites' && method === 'GET')
      return { items: o.inviteList(row) }
    if (path === '/invites' && method === 'POST') {
      const to = requireTarget(row, body.to)
      const kind = choice(
        body.kind,
        ['coffee', 'lunch', 'leave', 'wave'],
        '邀请类型',
      )
      let id = db.get(
        "SELECT id FROM invites WHERE room=? AND sender=? AND recipient=? AND kind=? AND state='pending'",
        row.room,
        row.id,
        to,
        kind,
      )?.id
      if (!id)
        id = db.run(
          'INSERT INTO invites(room,sender,recipient,kind,at) VALUES(?,?,?,?,?)',
          row.room,
          row.id,
          to,
          kind,
          now,
        ).lastInsertRowid
      const item = db.get(
        'SELECT ' + inviteFields + ' FROM invites WHERE id=?',
        id,
      )
      o.roomSend(
        row.room,
        { type: 'invite', item },
        (uid) => uid === row.id || uid === to,
      )
      return { item }
    }
    if ((match = /^\/invites\/(\d+)$/.exec(path)) && method === 'POST') {
      const id = match[1]
      const decision = choice(
        body.decision,
        ['accepted', 'declined', 'ignored'],
        '处理方式',
      )
      const existing = db.get(
        'SELECT * FROM invites WHERE id=? AND room=? AND recipient=?',
        id,
        row.room,
        row.id,
      )
      if (!existing || !visible(row, existing.sender))
        reject(404, '找不到待处理邀请')
      if (existing.state !== decision && existing.state !== 'pending')
        reject(409, '邀请已处理')
      db.run('UPDATE invites SET state=? WHERE id=?', decision, id)
      const item = db.get(
        'SELECT ' + inviteFields + ' FROM invites WHERE id=?',
        id,
      )
      o.roomSend(
        row.room,
        { type: 'invite', item },
        (uid) =>
          uid === item.to || (decision !== 'ignored' && uid === item.from),
      )
      return { item }
    }
    if (path === '/foods' && method === 'GET')
      return { items: listIds('foods', row, before).map((id) => food(row, id)) }
    if (path === '/foods/random' && method === 'GET') {
      const ids = db.all(
        `SELECT id FROM foods f WHERE room=? AND NOT EXISTS
        (SELECT 1 FROM blocks WHERE (user=? AND blocked=f.sender) OR (blocked=? AND user=f.sender))`,
        row.room,
        row.id,
        row.id,
      )
      if (!ids.length) reject(404, '先添加一家餐厅吧')
      return { item: food(row, ids[randomInt(ids.length)].id) }
    }
    if (path === '/foods' && method === 'POST') {
      const name = str(body.name, 80, '餐厅或美食名', 1)
      const description = str(body.description ?? '', 640, '美食描述')
      const price = body.price ?? 0
      if (
        typeof price !== 'number' ||
        !Number.isFinite(price) ||
        price < 0 ||
        price > 100000
      )
        reject(400, '人均价格无效')
      const id = db.run(
        'INSERT INTO foods(room,sender,name,description,price,image,at) VALUES(?,?,?,?,?,?,?)',
        row.room,
        row.id,
        name,
        description,
        price,
        imageSource(body.image),
        now,
      ).lastInsertRowid
      refresh(row, 'foods')
      return { item: food(row, id) }
    }
    if (
      (match = /^\/foods\/(\d+)\/(vote|reviews)$/.exec(path)) &&
      method === 'POST'
    ) {
      const [, id, action] = match
      food(row, id)
      if (action === 'vote')
        toggle(
          'DELETE FROM food_votes WHERE food=? AND user=? AND day=?',
          'INSERT INTO food_votes(food,user,day) VALUES(?,?,?)',
          [id, row.id, day()],
        )
      else
        db.run(
          'INSERT INTO reviews(food,sender,rating,text,at) VALUES(?,?,?,?,?)',
          id,
          row.id,
          integer(body.rating, 1, 5, '评分'),
          str(body.text ?? '', 480, '点评'),
          now,
        )
      refresh(row, 'foods')
      return { item: food(row, id) }
    }
    if (path === '/posts' && method === 'GET')
      return { items: listIds('posts', row, before).map((id) => post(row, id)) }
    if (path === '/posts' && method === 'POST') {
      const category = str(body.category ?? '日常分享', 24, '分类', 1)
      const id = db.run(
        'INSERT INTO posts(room,sender,category,text,at) VALUES(?,?,?,?,?)',
        row.room,
        row.id,
        category,
        str(body.text, 3000, '帖子内容', 1),
        now,
      ).lastInsertRowid
      refresh(row, 'posts')
      return { item: post(row, id) }
    }
    if (
      (match = /^\/posts\/(\d+)\/(like|comments)$/.exec(path)) &&
      method === 'POST'
    ) {
      const [, id, action] = match
      post(row, id)
      if (action === 'like')
        toggle(
          'DELETE FROM likes WHERE post=? AND user=?',
          'INSERT INTO likes(post,user) VALUES(?,?)',
          [id, row.id],
        )
      else
        db.run(
          'INSERT INTO comments(post,sender,text,at) VALUES(?,?,?,?)',
          id,
          row.id,
          str(body.text, 800, '评论', 1),
          now,
        )
      refresh(row, 'posts')
      return { item: post(row, id) }
    }
    if (
      (match = /^\/(comments|posts)\/(\d+)$/.exec(path)) &&
      method === 'DELETE'
    ) {
      const [, table, id] = match
      const record =
        table === 'posts'
          ? db.get(
              'SELECT sender FROM posts WHERE id=? AND room=?',
              id,
              row.room,
            )
          : db.get(
              'SELECT c.sender FROM comments c JOIN posts p ON c.post=p.id WHERE c.id=? AND p.room=?',
              id,
              row.room,
            )
      if (!record) reject(404, '这条内容不存在')
      if (record.sender !== row.id) reject(403, '只能删除自己发布的内容')
      db.run('DELETE FROM ' + table + ' WHERE id=?', id)
      refresh(row, 'posts')
      return { ok: true }
    }
    if (path === '/reports' && method === 'POST') {
      const type = choice(body.type, ['post', 'comment'], '举报对象')
      const id = integer(
        Number(body.id),
        1,
        Number.MAX_SAFE_INTEGER,
        '内容编号',
      )
      const target =
        type === 'post'
          ? db.get('SELECT id FROM posts WHERE id=? AND room=?', id, row.room)
          : db.get(
              'SELECT c.id FROM comments c JOIN posts p ON c.post=p.id WHERE c.id=? AND p.room=?',
              id,
              row.room,
            )
      if (!target) reject(404, '这条内容不存在')
      db.run(
        'INSERT OR IGNORE INTO reports(room,reporter,type,target,reason,at) VALUES(?,?,?,?,?,?)',
        row.room,
        row.id,
        type,
        id,
        str(body.reason ?? '不当内容', 300, '举报原因', 1),
        now,
      )
      return { ok: true }
    }
    if (path === '/blocks' && method === 'GET')
      return {
        items: db
          .all('SELECT blocked FROM blocks WHERE user=?', row.id)
          .map((r) => r.blocked),
      }
    if (path === '/blocks' && method === 'POST') {
      const target = o.member(row, body.userId)
      db.run(
        'INSERT OR IGNORE INTO blocks(user,blocked) VALUES(?,?)',
        row.id,
        target.id,
      )
      o.roomSend(
        row.room,
        { type: 'refresh', scope: 'blocks' },
        (id) => id === row.id || id === target.id,
      )
      return { ok: true }
    }
    if ((match = /^\/blocks\/([^/]+)$/.exec(path)) && method === 'DELETE') {
      db.run('DELETE FROM blocks WHERE user=? AND blocked=?', row.id, match[1])
      o.roomSend(
        row.room,
        { type: 'refresh', scope: 'blocks' },
        (id) => id === row.id || id === match[1],
      )
      return { ok: true }
    }
    if (path === '/feedback' && method === 'POST') {
      db.run(
        'INSERT INTO feedback(user,text,at) VALUES(?,?,?)',
        row.id,
        str(body.text, 1500, '反馈', 1),
        now,
      )
      return { ok: true }
    }
    return undefined
  }
  return route
}
