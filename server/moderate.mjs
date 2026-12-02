import { existsSync } from 'node:fs'
/* ◇3 · 6572363636 */
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { openDatabase } from './db.mjs'

// Offline operator surface. Authority comes from local access to this database.
export function moderation(db, command, id) {
  if (command === 'feedback') {
    return db.all('SELECT id,text,at FROM feedback ORDER BY id DESC LIMIT 100')
  }
  if (command === 'reports') {
    return db.all(`SELECT r.id,rooms.name AS room,r.type,r.target,r.reason,r.at,
      CASE WHEN r.type='post' THEN p.text ELSE c.text END AS content
      FROM reports r JOIN rooms ON rooms.id=r.room
      LEFT JOIN review_decisions d ON d.report=r.id
      LEFT JOIN posts p ON r.type='post' AND p.id=r.target
      LEFT JOIN comments c ON r.type='comment' AND c.id=r.target
      WHERE d.report IS NULL ORDER BY r.id LIMIT 100`)
  }
  if (
    !['dismiss', 'remove'].includes(command) ||
    !Number.isSafeInteger(id) ||
    id < 1
  ) {
    throw Error(
      '用法：node server/moderate.mjs reports | feedback | dismiss <举报编号> | remove <举报编号>',
    )
  }
  return db.atomic(() => {
    const r = db.get('SELECT * FROM reports WHERE id=?', id)
    if (!r) throw Error('找不到该举报')
    const prior = db.get(
      'SELECT action,at FROM review_decisions WHERE report=?',
      id,
    )
    if (prior) return { id, ...prior }
    if (command === 'remove') {
      if (r.type === 'post')
        db.run('DELETE FROM posts WHERE id=? AND room=?', r.target, r.room)
      else
        db.run(
          'DELETE FROM comments WHERE id=? AND post IN (SELECT id FROM posts WHERE room=?)',
          r.target,
          r.room,
        )
    }
    const at = Date.now()
    db.run(
      'INSERT INTO review_decisions(report,action,at) VALUES(?,?,?)',
      id,
      command,
      at,
    )
    return { id, action: command, at }
  })
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const directory =
    process.env.DATA_DIR ??
    resolve(dirname(fileURLToPath(import.meta.url)), '..', 'data')
  if (!existsSync(join(directory, 'office.sqlite')))
    throw Error('该目录尚无办公室数据库，请检查 DATA_DIR')
  const db = openDatabase(directory)
  try {
    const result = moderation(
      db,
      process.argv[2] ?? 'reports',
      Number(process.argv[3]),
    )
    console.log(JSON.stringify(result, null, 2))
  } finally {
    db.close()
  }
}
