import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomUUID, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makeServer } from '../server.js'

async function session(t) {
  const dir = mkdtempSync(join(tmpdir(), 'thirds-test-'))
  const file = join(dir, 'test.sqlite')
  let time = 100000
  let server, url
  async function start() {
    server = makeServer({ file, code: 'example', now: () => time })
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    url = 'http://127.0.0.1:' + server.address().port
  }
  const stop = () => new Promise((r) => server.close(r))
  await start()
  t.after(async () => {
    await stop()
    rmSync(dir, { recursive: true, force: true })
  })
  const api = async (body, status = 200) => {
    const r = await fetch(url + '/api/split', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    assert.equal(r.status, status)
    return r.json()
  }
  const tokens = Array.from({ length: 3 }, () => randomUUID())
  const setup = {
    action: 'create',
    token: tokens[0],
    people: ['Alex', 'Jo', 'Sam'],
    rooms: ['Ensuite', 'Balcony', 'Small'],
    rent: 90000,
    period: 'week',
  }
  await api(setup, 403)
  const { id, state } = await api({ ...setup, code: 'example' })
  const call = (i, extra = {}, status) => api({ id, token: tokens[i], action: 'view', ...extra }, status)
  const claim = (i) => call(i, { action: 'join', token: state.invitations[i], personal: tokens[i] })
  const ready = (i, value = true) => call(i, { action: 'ready', ready: value })
  const vote = (i, round, mask, status) => call(i, { action: 'vote', round, mask }, status)
  const wait = (i, s) => call(i, { wait: true, revision: s.revision, online: s.online })
  async function begin() {
    await Promise.all([claim(1), claim(2)])
    await Promise.all([ready(0), ready(1), ready(2)])
    const s = (await call(0)).state
    assert.equal(s.round, 1)
    assert.equal(s.opensAt, s.now + 3000)
    time += 3000
  }
  return {
    url,
    file,
    setup,
    api,
    id,
    state,
    call,
    claim,
    ready,
    vote,
    wait,
    begin,
    advance: (ms) => {
      time += ms
    },
    restart: async () => {
      await stop()
      await start()
    },
  }
}

test('private invitations are single use, authenticated, and scoped to one seat', async (t) => {
  const { url, state, call, claim } = await session(t)
  assert.equal((await fetch(url + '/server.js')).status, 404)
  assert.equal((await fetch(url + '/config').then((r) => r.json())).needsCode, true)
  assert.equal(state.round, 0)
  assert.deepEqual(state.joined, [true, false, false])
  assert.deepEqual(state.online, [true, false, false])
  const token = state.invitations[1]
  await call(1, {}, 403)
  const preview = (await call(1, { token })).state
  assert.equal(preview.invite, true)
  assert.deepEqual(preview.online, [true, false, false])
  await call(1, { action: 'ready', token, ready: true }, 403)
  await call(1, { action: 'vote', token, round: 1, mask: 1 }, 403)
  await claim(1)
  await call(1, { token }, 403)
  await call(1, { action: 'join', token, personal: randomUUID() }, 403)
  const s = (await call(1)).state
  assert.deepEqual(s.invitations, [])
  assert.deepEqual(s.online, [true, true, false])
  assert.equal(s.own, 0)
  for (const field of ['keys', 'invites', 'answers', 'votes']) assert.equal(s[field], undefined)
})

test('live updates wake on ready and vote, enforce countdown and keep choices private', async (t) => {
  const { call, claim, ready, vote, wait, advance } = await session(t)
  await Promise.all([claim(1), claim(2)])
  await ready(0)
  await ready(0, false)
  const start = (await call(0)).state
  assert.deepEqual(start.ready, [false, false, false])
  const watch = wait(0, start)
  await ready(2)
  assert.deepEqual((await watch).state.ready, [false, false, true])
  await ready(1)
  const first = (await ready(0)).state
  assert.equal(first.round, 1)
  assert.equal(first.opensAt - first.now, 3000)
  assert.equal((await ready(1, false)).stale, true)
  advance(2999)
  assert.equal((await vote(0, 1, 1)).stale, true)
  advance(1)
  await vote(0, 1, 0, 400)
  await vote(0, 1, 8, 400)
  await vote(0, 1, 1.5, 400)
  const otherDevice = wait(2, first)
  const mine = (await vote(0, 1, 1)).state
  assert.equal(mine.own, 1)
  assert.equal((await vote(0, 1, 2)).locked, true)
  const other = (await otherDevice).state
  assert.equal(other.own, 0)
  assert.deepEqual(other.answered, [true, false, false])
  assert.equal(other.votes, undefined)
  assert.equal(other.revision, mine.revision)
})

test('simultaneous votes advance exactly once, preserving rent and locking an agreed split', async (t) => {
  const { begin, call, vote, advance, restart } = await session(t)
  await begin()
  await Promise.all([vote(0, 1, 1), vote(1, 1, 1), vote(2, 1, 2)])
  const next = (await call(1)).state
  assert.equal(next.round, 2)
  assert.equal(next.opensAt - next.now, 3000)
  assert.deepEqual(next.previous, [30000, 30000, 30000])
  assert.deepEqual(next.trail, [next.previous])
  assert.ok(next.prices[0] > 30000 && next.prices[2] < 30000)
  assert.equal(
    next.prices.reduce((a, b) => a + b, 0),
    90000,
  )
  assert.deepEqual(next.answered, [false, false, false])
  assert.equal((await vote(0, 1, 1)).stale, true)
  advance(3000)
  await Promise.all([vote(0, 2, 3), vote(1, 2, 1), vote(2, 2, 4)])
  const result = (await call(0)).state.result
  assert.deepEqual(result, { assignment: [1, 0, 2], prices: next.prices })
  assert.equal((await vote(0, 2, 2)).locked, true)
  await restart()
  for (const i of [0, 1, 2]) assert.deepEqual((await call(i)).state.result, result)
})

test('stale readiness expires, a disconnected round pauses, and votes survive reconnect and restart', async (t) => {
  const { call, ready, claim, vote, advance, restart } = await session(t)
  await claim(1)
  await claim(2)
  await ready(0)
  advance(10500)
  await ready(2)
  await ready(1)
  const lobby = (await call(0)).state
  assert.deepEqual(lobby.ready, [false, true, true])
  assert.equal(lobby.round, 0)
  await ready(0)
  advance(3000)
  await vote(0, 1, 1)
  await call(1)
  await call(2)
  advance(6000)
  await call(0)
  await call(1)
  advance(4500)
  const missing = await vote(1, 1, 2)
  assert.equal(missing.stale, true)
  assert.deepEqual(missing.state.online, [true, true, false])
  assert.equal(missing.state.opensAt, 0)
  assert.deepEqual(missing.state.answered, [true, false, false])
  const resume = (await call(2)).state
  assert.equal(resume.opensAt, resume.now + 3000)
  advance(3000)
  await vote(1, 1, 2)
  await restart()
  const first = (await call(0)).state
  assert.deepEqual(first.online, [true, false, false])
  assert.equal(first.own, 1)
  assert.equal(first.opensAt, 0)
  assert.equal((await call(1)).state.own, 2)
  await call(2)
  advance(3000)
  assert.deepEqual((await vote(2, 1, 4)).state.result.assignment, [0, 1, 2])
})

test('countdown target never picks a room or disqualifies a late housemate', async (t) => {
  const { call, vote, begin, advance } = await session(t)
  await begin()
  await vote(0, 1, 1)
  await vote(1, 1, 2)
  for (let i = 0; i < 6; i++) {
    advance(5000)
    for (const j of [0, 1, 2]) await call(j)
  }
  assert.deepEqual((await call(2)).state.answered, [true, true, false])
  assert.deepEqual((await vote(2, 1, 4)).state.result.assignment, [0, 1, 2])
})

test('legacy pricing records remain readable and unmodified', async (t) => {
  const { api, file, setup } = await session(t)
  const db = new DatabaseSync(file)
  t.after(() => db.close())
  for (const result of [null, { prices: [30000, 30000, 30000], assignment: [0, 1, 2], tolerance: 0 }]) {
    const id = randomUUID()
    const row = JSON.stringify({
      people: setup.people,
      rooms: setup.rooms,
      rent: setup.rent,
      period: setup.period,
      revision: 4,
      keys: [createHash('sha256').update(setup.token).digest('hex'), null, null],
      invites: [null, randomUUID(), randomUUID()],
      answers: [[29000, 32000, 29000], null, null],
      result,
    })
    db.prepare('INSERT INTO splits(id,data) VALUES(?,?)').run(id, row)
    const { state } = await api({ id, token: setup.token, action: 'view' })
    assert.ok(state.legacy)
    assert.equal(state.own, 0)
    assert.deepEqual(state.result, result)
    assert.equal((await api({ id, token: setup.token, action: 'ready', ready: true })).locked, true)
    assert.equal(db.prepare('SELECT data FROM splits WHERE id=?').get(id).data, row)
  }
})
