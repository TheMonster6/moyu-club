import test from 'node:test'
import assert from 'node:assert/strict'
import { temporaryOffice } from './temp-office.mjs'
import { makeServer } from '../server/index.mjs'

test('关闭私人手账后仍可上下班，再次开启只记录新车票', async (t) => {
  const scratch = await temporaryOffice('journal')
  const server = makeServer({ directory: scratch.directory })
  const { port } = await server.listen(0)
  t.after(async () => {
    await server.close()
    await scratch.dispose()
  })
  let token = ''
  const api = async (method, route, body) => {
    const res = await fetch('http://127.0.0.1:' + port + '/api' + route, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    })
    const result = await res.json()
    assert.ok(res.ok, JSON.stringify(result))
    return result
  }
  token = (
    await api('POST', '/register', {
      username: 'journaltest',
      password: 'local-test-only',
    })
  ).token
  await api('POST', '/rooms', { name: '私人手账内测' })
  await api('PATCH', '/profile', {
    schedule: { start: '09:00', end: '17:30', journal: false },
  })
  await api('POST', '/shift', { mode: 'working' })
  await api('POST', '/shift', { mode: 'off' })
  assert.equal((await api('GET', '/me')).user.shift, 'off')
  assert.deepEqual(await api('GET', '/history'), {
    items: [],
    departures: 0,
    titles: ['办公室新朋友'],
  })
  await api('PATCH', '/profile', {
    schedule: { journal: true, start: '09:00', end: '17:30' },
  })
  await api('POST', '/shift', { mode: 'working' })
  await api('POST', '/shift', { mode: 'off' })
  await api('POST', '/shift', { mode: 'off' })
  const history = await api('GET', '/history')
  assert.equal(history.items.length, 2)
  assert.equal(history.departures, 1)
  assert.deepEqual(history.titles, ['办公室新朋友', '快乐下班人'])
  await api('PATCH', '/profile', { appearance: { title: '快乐下班人' } })
  await assert.rejects(
    api('PATCH', '/profile', { appearance: { title: '出口领航员' } }),
    /尚未解锁/,
  )
})
