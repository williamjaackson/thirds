import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID, createHash } from 'node:crypto'
import { readFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, extname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { initialRound, finishRound } from './solver.js'

const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.woff2', 'font/woff2'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
])
const assets = new Map()
const folder = new URL('./public/', import.meta.url)
for (const file of readdirSync(folder, { withFileTypes: true })) {
  const type = types.get(extname(file.name))
  if (!type || !file.isFile() || file.name.startsWith('.')) continue
  assets.set('/' + file.name, { type, body: readFileSync(new URL(file.name, folder)) })
}
assets.set('/', assets.get('/index.html'))

const digest = (x) => createHash('sha256').update(x).digest('hex')
const uuid = (x) =>
  typeof x === 'string' &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x)
function fail(status, message) {
  throw Object.assign(Error(message), { status })
}
function denied() {
  fail(
    403,
    'This link is invalid or already claimed. Try your personal link or open the invitation in the browser you joined with.',
  )
}
function names(a) {
  if (
    !Array.isArray(a) ||
    a.length !== 3 ||
    a.some((x) => typeof x !== 'string' || !x.trim() || x.length > 32 || /[\x00-\x1f]/.test(x))
  )
    fail(400, 'Give each person and room a name.')
  if (new Set(a.map((x) => x.trim().toLowerCase())).size !== 3)
    fail(400, 'Use different names for each housemate and each room.')
  return a.map((x) => x.trim())
}

const INTRO_MS = 3000
const POLL_MS = 3000
const AWAY_MS = 10000
const emptyFlags = () => [false, false, false]
const sameFlags = (a, b) => Array.isArray(b) && a.every((v, i) => v === b[i])

// Whitelist the fields returned to one seat. Never expose the household's vote array.
function view(h, me, now, invite = false) {
  const { people, rooms, rent, period, result, revision } = h
  const legacy = h.round === undefined
  const prices = legacy ? (result?.prices ?? initialRound(rent).prices) : h.prices
  return {
    people,
    rooms,
    rent,
    period,
    result,
    revision,
    me,
    invite,
    legacy,
    now,
    invitations: me === 0 && !legacy ? h.invites : [],
    joined: h.keys.map(Boolean),
    ready: h.ready ?? emptyFlags(),
    online: h.online ?? emptyFlags(),
    round: h.round ?? 0,
    opensAt: h.opensAt ?? 0,
    answered: legacy ? h.answers.map(Boolean) : h.votes.map(Boolean),
    own: invite || legacy ? 0 : h.votes[me],
    prices,
    previous: h.previous ?? null,
    trail: h.trail ?? [],
  }
}

// Heartbeats are ephemeral. Only transitions to/from online are persisted; after a
// process restart all participants must reconnect before a round can continue.
function openStore(file, code, now, notify) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file)
  db.exec(
    'PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS splits(id TEXT PRIMARY KEY, data TEXT NOT NULL)',
  )
  const get = db.prepare('SELECT data FROM splits WHERE id=?')
  const insert = db.prepare('INSERT INTO splits(id,data) VALUES(?,?)')
  const update = db.prepare('UPDATE splits SET data=? WHERE id=?')
  const presence = new Map()
  const cleanup = setInterval(() => {
    for (const [id, times] of presence) if (times.every((t) => t <= now())) presence.delete(id)
  }, AWAY_MS)
  cleanup.unref()

  function create(b, time) {
    if (code && b.code !== code) fail(403, 'Check your creation code.')
    const { rent, period } = b
    if (
      !Number.isSafeInteger(rent) ||
      rent < 3 ||
      rent > 99999999 ||
      !['week', 'fortnight', 'month'].includes(period)
    )
      fail(400, 'Enter a valid rent and period.')
    const id = randomUUID()
    const h = {
      people: names(b.people),
      rooms: names(b.rooms),
      rent,
      period,
      revision: 1,
      keys: [digest(b.token), null, null],
      invites: [null, randomUUID(), randomUUID()],
      ...initialRound(rent),
      ready: emptyFlags(),
      online: [true, false, false],
      opensAt: 0,
    }
    insert.run(id, JSON.stringify(h))
    presence.set(id, [time + AWAY_MS, -Infinity, -Infinity])
    return { id, state: view(h, 0, time) }
  }

  function handle(b, touch) {
    if (!b || !uuid(b.token)) fail(400, 'Invalid link.')
    const time = now()
    if (b.action === 'create') return create(b, time)
    if (!uuid(b.id)) denied()
    const row = get.get(b.id)
    if (!row) denied()
    const h = JSON.parse(row.data)
    let me = h.keys.indexOf(digest(b.token))
    const invited = h.invites.indexOf(b.token)
    if (me < 0 && invited < 0) denied()
    if (b.action === 'view' && invited >= 0) return { state: view(h, invited, time, true) }
    if (h.round === undefined || h.result) {
      if (me < 0) denied()
      return { state: view(h, me, time), locked: true }
    }
    let changed = false
    if (b.action === 'join') {
      if (
        invited < 0 ||
        !uuid(b.personal) ||
        h.keys.includes(digest(b.personal)) ||
        h.invites.includes(b.personal)
      )
        denied()
      me = invited
      h.keys[me] = digest(b.personal)
      h.invites[me] = null
      changed = true
    } else if (me < 0) denied()
    else if (b.action === 'ready') {
      if (typeof b.ready !== 'boolean') fail(400, 'Choose whether you are ready.')
    } else if (b.action === 'vote') {
      if (
        !Number.isSafeInteger(b.round) ||
        b.round < 1 ||
        !Number.isInteger(b.mask) ||
        b.mask < 1 ||
        b.mask > 7
      )
        fail(400, 'Choose at least one room for this round.')
    } else if (b.action !== 'view') fail(400, 'Unknown action.')

    const times = presence.get(b.id) ?? [-Infinity, -Infinity, -Infinity]
    // Expire old heartbeats before adding the current one, even if no other
    // request observed the gap. This prevents stale readiness or an expired timer.
    const connected = times.map((t) => t > time)
    if (!sameFlags(h.online, connected)) {
      changed = true
      h.online = connected
      if (!h.round) h.ready = h.ready.map((r, i) => r && connected[i])
      else h.opensAt = 0
    }
    if (touch) {
      times[me] = time + AWAY_MS
      presence.set(b.id, times)
      if (!h.online[me]) {
        h.online[me] = true
        changed = true
      }
    }

    const flags = {}
    const everyone = h.online.every(Boolean)
    if (b.action === 'ready') {
      if (h.round) flags.stale = true
      else if (h.ready[me] !== b.ready) {
        h.ready[me] = b.ready
        changed = true
        if (everyone && h.ready.every(Boolean)) h.round = 1
      }
    }
    if (h.round && everyone && !h.opensAt) {
      h.opensAt = time + INTRO_MS
      changed = true
    }
    if (b.action === 'vote') {
      if (b.round !== h.round || !everyone || time < h.opensAt) flags.stale = true
      else if (h.votes[me]) flags.locked = true
      else {
        h.votes[me] = b.mask
        changed = true
        if (h.votes.every(Boolean)) {
          finishRound(h)
          h.opensAt = h.result ? 0 : time + INTRO_MS
        }
      }
    }
    if (changed) {
      h.revision++
      update.run(JSON.stringify(h), b.id)
      if (h.result) presence.delete(b.id)
    }
    return { state: view(h, me, time), ...flags, changed }
  }
  return {
    close() {
      clearInterval(cleanup)
      db.close()
    },
    execute(b, touch = true) {
      db.exec('BEGIN IMMEDIATE')
      let out
      try {
        out = handle(b, touch)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
      const { changed, ...response } = out
      if (changed) notify(b.id)
      return response
    },
  }
}

// A revision change wakes all waiting devices for this household. Re-read the
// state separately for each token after waking, without extending its presence.
function liveUpdates() {
  const clients = new Map()
  return {
    notify(id) {
      for (const wake of clients.get(id) ?? []) wake()
    },
    wait(id, res) {
      return new Promise((resolve) => {
        const group = clients.get(id) ?? new Set()
        clients.set(id, group)
        function wake() {
          clearTimeout(timer)
          res.off('close', wake)
          group.delete(wake)
          if (!group.size) clients.delete(id)
          resolve()
        }
        const timer = setTimeout(wake, POLL_MS)
        group.add(wake)
        res.once('close', wake)
      })
    },
  }
}

export function makeServer({
  file = process.env.DB_FILE || './data/thirds.sqlite',
  code = process.env.CREATE_CODE || '',
  now = Date.now,
} = {}) {
  const live = liveUpdates()
  const store = openStore(file, code, now, live.notify)
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'",
    )
    function json(status, data) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    try {
      const path = req.url.split('?')[0]
      if (req.method === 'GET' && path === '/config') return json(200, { needsCode: Boolean(code) })
      if (['GET', 'HEAD'].includes(req.method) && assets.has(path)) {
        const { type, body } = assets.get(path)
        res.writeHead(200, { 'Content-Type': type })
        return res.end(req.method === 'HEAD' ? undefined : body)
      }
      if (req.method !== 'POST' || path !== '/api/split') return json(404, { error: 'Not found' })
      if (
        req.headers['content-type']?.split(';')[0] !== 'application/json' ||
        req.headers['sec-fetch-site'] === 'cross-site'
      )
        fail(403, 'Request refused.')
      const chunks = []
      let length = 0
      for await (const chunk of req) {
        length += chunk.length
        if (length > 4096) fail(413, 'Request too large.')
        chunks.push(chunk)
      }
      let body
      try {
        body = JSON.parse(Buffer.concat(chunks).toString())
      } catch {
        fail(400, 'Invalid request.')
      }
      let response = store.execute(body)
      const { state } = response
      if (
        body.action === 'view' &&
        body.wait === true &&
        !state.invite &&
        !state.result &&
        !state.legacy &&
        body.revision === state.revision &&
        (!body.online || sameFlags(state.online, body.online))
      ) {
        await live.wait(body.id, res)
        if (res.destroyed) return
        response = store.execute(body, false)
      }
      json(200, response)
    } catch (e) {
      if (!e.status) console.error('Split request failed', e.code || e.name)
      json(e.status || 500, { error: e.status ? e.message : 'Could not save right now. Please retry.' })
    }
  })
  server.on('close', () => store.close())
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 3000),
    host = process.env.HOST || '127.0.0.1'
  const server = makeServer()
  server.listen(port, host, () =>
    console.log('Thirds listening at http://' + host + ':' + server.address().port),
  )
  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => server.close())
}
