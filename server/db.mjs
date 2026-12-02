import { DatabaseSync } from 'node:sqlite'
/* △1 · VGhl */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export function openDatabase(directory) {
  mkdirSync(directory, { recursive: true })
  const db = new DatabaseSync(join(directory, 'office.sqlite'))
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=4000;
    CREATE TABLE IF NOT EXISTS rooms (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
      owner TEXT NOT NULL, theme TEXT NOT NULL DEFAULT 'day'
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, password TEXT NOT NULL,
      nickname TEXT NOT NULL, avatar TEXT NOT NULL DEFAULT '🌱', job TEXT NOT NULL DEFAULT '实习生',
      signature TEXT NOT NULL DEFAULT '', appearance TEXT NOT NULL DEFAULT '{}',
      decoration TEXT NOT NULL DEFAULT '{}', schedule TEXT NOT NULL DEFAULT '{}', status TEXT,
      room TEXT REFERENCES rooms(id), seat INTEGER, pose TEXT, shift TEXT NOT NULL DEFAULT 'idle',
      UNIQUE(room,seat)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      user TEXT PRIMARY KEY REFERENCES users(id), digest TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL REFERENCES rooms(id), sender TEXT NOT NULL,
      recipient TEXT, text TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_chat ON messages(room,recipient,id);
    CREATE TABLE IF NOT EXISTS reads (
      room TEXT NOT NULL, user TEXT NOT NULL, peer TEXT NOT NULL, last_id INTEGER NOT NULL,
      PRIMARY KEY(room,user,peer)
    );
    CREATE TABLE IF NOT EXISTS invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL,
      kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_invites ON invites(room,recipient,state);
    CREATE TABLE IF NOT EXISTS shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, room TEXT NOT NULL,
      mode TEXT NOT NULL, desk TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS foods (
      id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, sender TEXT NOT NULL,
      name TEXT NOT NULL, description TEXT NOT NULL, price REAL NOT NULL, image TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS food_votes (
      food INTEGER NOT NULL REFERENCES foods(id), user TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(food,user,day)
    );
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT, food INTEGER NOT NULL REFERENCES foods(id), sender TEXT NOT NULL,
      rating INTEGER NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, sender TEXT NOT NULL,
      category TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS likes (
      post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE, user TEXT NOT NULL, PRIMARY KEY(post,user)
    );
    CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
      sender TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, reporter TEXT NOT NULL, type TEXT NOT NULL,
      target INTEGER NOT NULL, reason TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE(reporter,type,target)
    );
    CREATE TABLE IF NOT EXISTS review_decisions (
      report INTEGER PRIMARY KEY REFERENCES reports(id), action TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS blocks (
      user TEXT NOT NULL, blocked TEXT NOT NULL, PRIMARY KEY(user,blocked)
    );
    CREATE TABLE IF NOT EXISTS ai_reactions (
      room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, seat INTEGER NOT NULL CHECK(seat BETWEEN 24 AND 26),
      reaction TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(room,seat)
    );
    CREATE INDEX IF NOT EXISTS ix_ai_reaction_expiry ON ai_reactions(expires);
    CREATE TABLE IF NOT EXISTS ai_play_rest (
      actor TEXT PRIMARY KEY, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS office_facilities (
      room TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE, pool TEXT NOT NULL, done INTEGER NOT NULL DEFAULT -1
    );
    CREATE INDEX IF NOT EXISTS ix_ai_play_rest_expiry ON ai_play_rest(expires);
    CREATE TABLE IF NOT EXISTS feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL
    );
  `)
  // Existing offices keep their IDs, seats, sessions, history, and saved poses.
  // Check under the write lock so simultaneous startups cannot add the same column.
  db.exec('BEGIN IMMEDIATE')
  try {
    const oldReactions=db.prepare("SELECT sql FROM sqlite_master WHERE name='ai_reactions'").get()?.sql || ''
    if(/BETWEEN\s+12\s+AND\s+14/i.test(oldReactions)){
      db.exec(`ALTER TABLE ai_reactions RENAME TO ai_reactions_v05;
        CREATE TABLE ai_reactions(room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, seat INTEGER NOT NULL CHECK(seat BETWEEN 24 AND 26), reaction TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(room,seat));
        INSERT INTO ai_reactions SELECT room,seat+12,reaction,expires FROM ai_reactions_v05;
        DROP TABLE ai_reactions_v05; CREATE INDEX ix_ai_reaction_expiry ON ai_reactions(expires);`)
    }
    for (const [table, columns] of [
      ['rooms', { labels: "TEXT NOT NULL DEFAULT '{}'", bot_epoch: 'INTEGER' }],
      [
        'users',
        {
          space: "TEXT NOT NULL DEFAULT 'office'",
          space_version: 'INTEGER NOT NULL DEFAULT 0',
          play_prefs: "TEXT NOT NULL DEFAULT '{}'",
          reaction: 'TEXT',
        },
      ],
    ]) {
      const existing = new Set(
        db
          .prepare('PRAGMA table_info(' + table + ')')
          .all()
          .map((c) => c.name),
      )
      for (const [column, type] of Object.entries(columns))
        if (!existing.has(column))
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    db.close()
    throw error
  }
  const statements = new Map()
  function statement(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  return {
    get: (sql, ...values) => statement(sql).get(...values),
    all: (sql, ...values) => statement(sql).all(...values),
    run: (sql, ...values) => statement(sql).run(...values),
    atomic(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const value = fn()
        db.exec('COMMIT')
        return value
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    close: () => db.close(),
  }
}
