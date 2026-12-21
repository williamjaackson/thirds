const $ = (selector) => document.querySelector(selector)
const ids = [0, 1, 2],
  letters = ['A', 'B', 'C'],
  rooms = ['Ensuite', 'Balcony', 'Small room']
const colors = ['#546bfa', '#fb8941', '#16a781']
const esc = (x) =>
  String(x)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const currency = new Intl.NumberFormat('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money = (n) => '$' + currency.format(n / 100).replace(/\.00$/, '')
const cents = (s) => (/^\d+(\.\d{0,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN)
const sum = (xs) => xs.reduce((a, b) => a + b, 0)

const tag = (i) => '<i class="tag c' + i + '">' + letters[i] + '</i>'
const base = new URL('./', location.href).href
const personal = (a) => base + '#' + a.id + '.' + a.token
const remember = (k, v) => {
  try {
    localStorage.setItem(k, v)
  } catch {}
}
const recall = (k) => {
  try {
    return localStorage.getItem(k) || ''
  } catch {
    return ''
  }
}
const key = (a) => 'thirds.' + base + a.id + '.' + a.token
const last = 'thirds.last.' + base
let state = null,
  auth = null,
  mask = 0,
  busy = false,
  offset = 0,
  needsCode = false

$('#help').onclick = () => $('#info').showModal()
$('.close').onclick = () => $('#info').close()
window.addEventListener('hashchange', () => location.reload())
async function api(data) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 8500)
  const r = await fetch('./api/split', {
    signal: controller.signal,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  }).finally(() => clearTimeout(timer))
  const obj = await r.json().catch(() => null)
  if (!r.ok || !obj?.state) throw Error(obj?.error || 'Could not connect. Please retry.')
  return obj
}
function newKey() {
  if (!crypto.randomUUID)
    throw Error('Open Thirds over HTTPS or on localhost to create or join a lobby.')
  return crypto.randomUUID()
}
function keep(a) {
  auth = a
  history.replaceState(null, '', personal(a))
  remember(last, personal(a))
}
function copyButton(label, value) {
  return (
    '<div class="copy"><button type="button" class="link" data-copy="' +
    esc(value) +
    '">' +
    esc(label) +
    '</button></div>'
  )
}
document.addEventListener('click', async (event) => {
  const share = event.target.closest('[data-invite]')
  if (share) {
    const i = Number(share.dataset.invite),
      t = state.invitations[i]
    if (!t) return
    try {
      await navigator.share({
        title: 'Thirds',
        text: state.people[i] + ', join our live rent split on Thirds. This invite is just for you.',
        url: personal({ id: auth.id, token: t }),
      })
    } catch (e) {
      if (e.name !== 'AbortError')
        $('#problem').textContent = 'Couldn’t open sharing. Tap Copy invite instead.'
    }
    return
  }
  const button = event.target.closest('[data-copy]')
  if (!button) return
  const value = button.dataset.copy,
    original = button.textContent
  try {
    await navigator.clipboard.writeText(value)
    button.textContent = 'Copied ✓'
    setTimeout(() => (button.textContent = original), 2000)
  } catch {
    const field = document.createElement(value.includes('\n') ? 'textarea' : 'input')
    field.value = value
    field.readOnly = true
    field.setAttribute('aria-label', 'Select to copy')
    button.replaceWith(field)
    field.select()
  }
})
async function run(fn) {
  if (busy) return
  busy = true
  $('#problem').textContent = ''
  const b = $('.primary')
  if (b) b.disabled = true
  if ($('#ready')) updateReady()
  try {
    await fn()
  } catch (e) {
    $('#problem').textContent = e.message
  } finally {
    busy = false
    if (b && b.id !== 'ready') b.disabled = false
    if ($('#ready')) updateReady()
    else tick()
  }
}

const coords = [
  [180, 28],
  [24, 298],
  [336, 298],
]
function pt(prices) {
  return [0, 1].map((j) => prices.reduce((s, x, i) => s + x * coords[i][j], 0) / sum(prices))
}
function triangle() {
  const label = (i) =>
    '<div class="label l' +
    i +
    '">' +
    tag(i) +
    ' <span id="room' +
    i +
    '"></span><strong id="price' +
    i +
    '"></strong></div>'
  const defs = coords
    .map(
      ([x, y], i) =>
        '<radialGradient id="g' +
        i +
        '" cx="' +
        x +
        '" cy="' +
        y +
        '" r="285" gradientUnits="userSpaceOnUse"><stop stop-color="' +
        colors[i] +
        '" stop-opacity=".5"/><stop offset="1" stop-color="' +
        colors[i] +
        '" stop-opacity="0"/></radialGradient>',
    )
    .join('')
  const paths = ids
    .map(
      (i) =>
        '<path d="M180 28L24 298H336Z" fill="url(#g' + i + ')" stroke="#173934" stroke-opacity=".22"/>',
    )
    .join('')
  let grid = ''
  for (const i of ids)
    for (let k = 1; k < 12; k++) {
      const to = (j) => coords[i].map((x, d) => x + ((coords[(i + j) % 3][d] - x) * k) / 12)
      grid += 'M' + to(1) + 'L' + to(2)
    }
  const circles = coords
    .map(
      ([x, y], i) =>
        '<circle cx="' +
        x +
        '" cy="' +
        y +
        '" r="7" fill="' +
        colors[i] +
        '" stroke="white" stroke-width="2"/>',
    )
    .join('')
  $('#triangle').innerHTML =
    label(0) +
    '<svg viewBox="0 0 360 324" role="img" aria-label="The dot shows the three displayed rents." class="' +
    'price-map' +
    '"><defs>' +
    defs +
    '</defs>' +
    paths +
    '<path d="' +
    grid +
    '" fill="none" stroke="#204f48" opacity=".2" stroke-width=".8"/>' +
    circles +
    '<g id="dot"></g></svg><div class="bottom">' +
    label(1) +
    label(2) +
    '</div>'
  const p = state.prices,
    n = state.rent
  for (const i of ids) {
    $('#room' + i).textContent = state.rooms[i]
    $('#price' + i).textContent = money(p[i])
  }
  const now = pt(p)
  const lines = coords
    .map((c, i) => {
      const end = now.map((v, j) => v + ((pt([1, 1, 1])[j] - c[j]) * 1.5 * p[i]) / n)
      return (
        '<path d="M' +
        now +
        'L' +
        end +
        '" stroke="' +
        colors[i] +
        '" stroke-width="2.5" stroke-dasharray="3 5" stroke-linecap="round"/>'
      )
    })
    .join('')
  const path = state.trail.map(pt)
  const trail = path.length
    ? '<polyline points="' +
      [...path, now].join(' ') +
      '" fill="none" stroke="#2d266e" stroke-width="3" stroke-linecap="round"/>' +
      path
        .map(
          ([x, y]) =>
            '<circle cx="' +
            x +
            '" cy="' +
            y +
            '" r="4" stroke="#393677" fill="white" stroke-width="2"/>',
        )
        .join('')
    : ''
  $('#dot').innerHTML =
    lines +
    trail +
    '<circle cx="' +
    now[0] +
    '" cy="' +
    now[1] +
    '" r="13" fill="#26234f" stroke="white" stroke-width="4"/>'
}
function setup() {
  const recent = recall(last)
  return (
    '<form id="setup">' +
    (recent.startsWith(base + '#')
      ? '<a class="return" href="' + esc(recent) + '">Reopen last split</a>'
      : '') +
    '<label for="amount">Total rent</label><div class="rent"><div class="amount"><span>$</span><input id="amount" type="number" inputmode="decimal" step=".01" min=".03" max="999999.99" required value="900"></div>' +
    '<div class="period"><select aria-label="Rent period" id="period"><option value="week">Weekly</option><option value="fortnight">Fortnightly</option><option value="month">Monthly</option></select><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6L8 11L13 6" fill="none" stroke="currentColor" stroke-width="1.7"/></svg></div></div>' +
    '<fieldset><legend>Housemates</legend><div class="three">' +
    ids
      .map(
        (i) =>
          '<input required maxlength="32" id="p' +
          i +
          '" placeholder="' +
          ['Your name', 'Mate 2', 'Mate 3'][i] +
          '" aria-label="' +
          ['Your name', 'Second housemate', 'Third housemate'][i] +
          '">',
      )
      .join('') +
    '</div></fieldset>' +
    '<fieldset><legend>Rooms</legend>' +
    rooms
      .map(
        (r, i) =>
          '<div class="room">' +
          tag(i) +
          '<input required maxlength="32" aria-label="Room ' +
          letters[i] +
          '" id="r' +
          i +
          '" value="' +
          r +
          '"></div>',
      )
      .join('') +
    '</fieldset>' +
    (needsCode
      ? '<label class="setup-code">Creation code<input type="password" id="code" required autocomplete="off"></label>'
      : '') +
    '<button class="primary">Create lobby</button></form>'
  )
}
function create(event) {
  event.preventDefault()
  run(async () => {
    const token = newKey()
    const { id, state: s } = await api({
      action: 'create',
      token,
      rent: cents($('#amount').value),
      period: $('#period').value,
      rooms: ids.map((i) => $('#r' + i).value),
      people: ids.map((i) => $('#p' + i).value),
      code: $('#code')?.value,
    })
    keep({ id, token })

    receive(s)
    window.scrollTo(0, 0)
  })
}
function join() {
  run(async () => {
    const personal = recall(key(auth)) || newKey()
    remember(key(auth), personal)
    const { state: s } = await api({ ...auth, action: 'join', personal }).catch(() =>
      api({ id: auth.id, token: personal, action: 'view' }),
    )
    keep({ id: auth.id, token: personal })
    receive(s)
    window.scrollTo(0, 0)
  })
}
function invitePanel() {
  if (state.me !== 0 || !state.invitations.some(Boolean)) return ''
  return (
    '<div class="invites">' +
    state.invitations
      .map((t, i) =>
        t
          ? '<div class="pair"><b>' +
            esc(state.people[i]) +
            '</b>' +
            '<div class="invite-actions">' +
            copyButton('Copy invite', personal({ id: auth.id, token: t })) +
            (navigator.share
              ? '<button class="share" data-invite="' +
                i +
                '" aria-label="Share invite for ' +
                esc(state.people[i]) +
                '"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14V3m-4 4 4-4 4 4M7 10H4v11h16V10h-3"/></svg></button>'
              : '') +
            '</div>' +
            '</div>'
          : '',
      )
      .join('') +
    '</div>'
  )
}
async function open() {
  if (!location.hash) {
    needsCode = (await (await fetch('./config')).json()).needsCode
    render()
    return
  }
  const [id, token] = location.hash.slice(1).split('.'),
    original = { id, token }
  const cached = recall(key(original))
  let a = original,
    response
  if (cached) {
    try {
      response = await api({ id, token: cached, action: 'view' })
      a = { id, token: cached }
    } catch {}
  }
  response ??= await api({ ...a, action: 'view' })
  if (response.state.invite) auth = a
  else keep(a)
  receive(response.state)
}
const icon = (i) => '<img class="miniroom" src="./room-' + letters[i].toLowerCase() + '.svg" alt="">'
function house() {
  return (
    '<div class="house" aria-hidden="true">' +
    ids.map((i) => '<div class="cutaway">' + icon(i) + tag(i) + '</div>').join('') +
    '</div>'
  )
}
function memberList() {
  return (
    '<div class="crew">' +
    state.people
      .map((name, i) => {
        const done = state.round ? state.answered[i] : state.ready[i]
        const label = !state.joined[i]
          ? 'Invited'
          : !state.online[i]
            ? 'Away'
            : done
              ? state.round
                ? 'Locked'
                : 'Ready'
              : state.round
                ? 'Choosing'
                : 'Online'
        return (
          '<div class="member ' +
          (state.online[i] ? 'online ' : '') +
          (done ? 'done' : '') +
          '"><b>' +
          esc(name) +
          (state.me === i ? ' (you)' : '') +
          '</b><small>' +
          label +
          '</small></div>'
        )
      })
      .join('') +
    '</div>'
  )
}
function ballot() {
  return (
    '<div class="clockrow"><h2>Round ' +
    state.round +
    '</h2><div id="clock"></div></div><progress max="25000" value="25000" aria-label="Time in round"></progress>' +
    '<div class="picks" role="group" aria-label="Choose your favourite room or select tied favourites">' +
    state.rooms
      .map((r, i) => {
        const diff = state.previous ? state.prices[i] - state.previous[i] : 0
        const delta = diff
          ? '<small class="delta">' + (diff < 0 ? '−' : '+') + money(Math.abs(diff)) + '</small>'
          : ''
        return (
          '<button type="button" class="choice c' +
          i +
          '" id="choice' +
          i +
          '" aria-pressed="false" disabled>' +
          tag(i) +
          '<b>' +
          esc(r) +
          '</b><span class="price">' +
          money(state.prices[i]) +
          delta +
          '</span><span class="check" aria-hidden="true"></span></button>'
        )
      })
      .join('') +
    '</div>' +
    '<button class="primary" id="lock" disabled>Lock in my pick</button><div id="crew">' +
    memberList() +
    '</div>'
  )
}
function result() {
  const { assignment, prices } = state.result
  const summary =
    assignment
      .map((j, i) => state.people[i] + ' · ' + state.rooms[j] + ' · ' + money(prices[j]))
      .join('\n') +
    '\nTotal ' +
    money(state.rent) +
    ' per ' +
    state.period
  return (
    '<h2>Your split</h2>' +
    assignment
      .map(
        (j, i) =>
          '<div class="assignment">' +
          icon(j) +
          '<span><b>' +
          esc(state.people[i]) +
          (i === state.me ? ' (you)' : '') +
          '</b><small>' +
          esc(state.rooms[j]) +
          '</small></span><strong>' +
          money(prices[j]) +
          '</strong></div>',
      )
      .join('') +
    '<div class="total"><b>Total per ' +
    state.period +
    '</b><strong>' +
    money(state.rent) +
    '</strong></div><div class="copyresult">' +
    copyButton('Copy split', summary) +
    '</div>'
  )
}
function panel() {
  if (!state) return setup()
  if (state.legacy && !state.result)
    return '<h2>Earlier split</h2><p>This split used an earlier pricing method. Start a new live split to play together.</p><a class="primary" href="./">Create a lobby</a>'
  if (state.invite)
    return (
      '<h2>' +
      money(state.rent) +
      ' / ' +
      state.period +
      '</h2><p>' +
      state.people
        .filter((_, i) => i !== state.me)
        .map(esc)
        .join(' &amp; ') +
      '</p><button class="primary" id="join">Join as ' +
      esc(state.people[state.me]) +
      '</button>'
    )
  let body
  if (state.result) body = result()
  else if (!state.round)
    body =
      '<h2>' +
      money(state.rent) +
      ' / ' +
      state.period +
      '</h2><div id="crew">' +
      memberList() +
      '</div><button type="button" class="primary" id="ready">I’m ready</button>' +
      '<div class="ready-info"><span id="ready-status" role="status"></span>' +
      '<button type="button" id="undo-ready" class="link" hidden>Undo</button></div>' +
      '<div id="invites">' +
      invitePanel() +
      '</div>'
  else body = ballot()
  return body + '<div class="personal">' + copyButton('Copy my private link', personal(auth)) + '</div>'
}
let disconnected = false,
  watching = false,
  phase = '',
  readyExpired = false

// Lobby controls change only on a server update or a user action. Replacing
// their contents during a press can interrupt a tap on touch devices.
function updateReady() {
  const button = $('#ready')
  if (!button) return
  const ready = state.ready[state.me]
  const undo = $('#undo-ready')
  const status = $('#ready-status')
  const label = disconnected ? 'Reconnecting…' : busy ? 'Saving…' : ready ? 'Ready ✓' : 'I’m ready'
  if (button.textContent !== label) button.textContent = label
  button.disabled = busy || ready || disconnected
  button.classList.toggle('set', ready)
  undo.hidden = !ready
  undo.disabled = busy || disconnected
  const count = state.ready.filter(Boolean).length
  const message = readyExpired && !ready ? 'Tap ready to rejoin' : count + ' of 3 ready'
  if (status.textContent !== message) status.textContent = message
}

function setReady(ready) {
  if (busy || disconnected || state.round || state.ready[state.me] === ready) return
  run(async () => {
    const { state: s } = await api({ ...auth, action: 'ready', ready })
    receive(s)
  })
}

function tick() {
  if (!state?.round || state.invite || state.result || state.legacy) return
  const start = state.opensAt,
    remaining = start - (Date.now() + offset),
    early = remaining > 0
  const paused = !start || !state.online.every(Boolean)
  const locked = !!state.own,
    wait = paused || disconnected || early
  const ms = Math.max(0, 25000 + remaining),
    seconds = Math.ceil(ms / 1000)
  const label = disconnected
    ? 'Reconnecting'
    : paused
      ? 'Paused'
      : early
        ? 'Starts in ' + Math.ceil(remaining / 1000)
        : ms
          ? '0:' + String(seconds).padStart(2, '0')
          : 'Extra time'
  const clock = $('#clock')
  if (clock.textContent !== label) clock.textContent = label
  clock.classList.toggle('urgent', !wait && seconds <= 5 && !locked)
  $('progress').value = paused ? 0 : Math.min(ms, 25000)
  const selection = state.own || mask
  for (const i of ids) {
    const button = $('#choice' + i)
    button.disabled = busy || wait || locked
    const pressed = String(!!(selection & (1 << i)))
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed)
  }
  const btn = $('#lock')
  btn.disabled = busy || wait || locked || !mask
  const multiple = (selection & (selection - 1)) !== 0
  const text = locked
    ? 'Locked in ✓'
    : busy
      ? 'Locking in…'
      : !selection
        ? 'Choose a room'
        : multiple
          ? 'Lock in tie'
          : 'Lock in my pick'
  if (btn.textContent !== text) btn.textContent = text
  btn.classList.toggle('set', locked)
  const status = paused ? 'Paused' : early ? 'Countdown' : locked ? 'Locked' : 'Choosing'
  if (status !== phase) {
    phase = status
    $('#announce').textContent = 'Round ' + state.round + '. ' + status
  }
}
function render() {
  const live = state?.round && !state.result
  const title = !state
    ? 'Split rent'
    : state.legacy && !state.result
      ? 'Saved split'
      : state.invite
        ? 'Join lobby'
        : live || state.result
          ? 'Room prices'
          : 'Lobby'
  const meta = live
    ? '<div class="meta"><span>' +
      esc(state.people[state.me]) +
      '</span><b>' +
      money(state.rent) +
      ' / ' +
      state.period +
      '</b></div>'
    : ''
  document.body.className = !state ? 'setup' : live ? 'playing' : state.result ? 'finished' : 'lobby'
  $('#main').innerHTML =
    '<section class="scene"><div class="intro"><h1>' +
    title +
    '</h1></div>' +
    (live || state?.result ? '<figure id="triangle"></figure>' : house()) +
    '</section><section class="controls"><div class="sheet">' +
    meta +
    '<div id="notice" role="status"></div>' +
    panel() +
    '<div id="problem" role="alert"></div></div></section>'
  if (live || state?.result) triangle()
  if (!state) $('#setup').onsubmit = create
  else if (state.legacy || state.result) return
  else if (state.invite) $('#join').onclick = join
  else if (!state.round) {
    $('#ready').onclick = () => setReady(true)
    $('#undo-ready').onclick = () => setReady(false)
    updateReady()
  } else {
    ids.forEach(
      (i) =>
        ($('#choice' + i).onclick = () => {
          mask ^= 1 << i
          tick()
        }),
    )
    $('#lock').onclick = () =>
      run(async () => {
        const { state: s, stale } = await api({ ...auth, action: 'vote', round: state.round, mask })
        receive(s)
        if (stale && !state.result) $('#notice').textContent = 'Round changed. Pick again.'
      })
  }
  tick()
}
function receive(s) {
  if (state && (s.revision < state.revision || (s.revision === state.revision && s.now < state.now)))
    return
  const change =
    !state || state.round !== s.round || state.invite !== s.invite || !!state.result !== !!s.result
  const old = state
  offset = s.now - Date.now()
  state = s
  disconnected = false
  if (change) {
    mask = 0
    phase = ''
    render()
    if (s.round || s.result) window.scrollTo(0, 0)
    if (s.result) $('#announce').textContent = 'Split found.'
  } else if (!s.result && !s.legacy && !s.invite) {
    if (!s.round && old.ready[s.me] !== s.ready[s.me]) {
      readyExpired = !s.ready[s.me] && !busy
    }
    if (old.revision !== s.revision) {
      $('#crew').innerHTML = memberList()
      if (!s.round && old.joined.join() !== s.joined.join()) $('#invites').innerHTML = invitePanel()
    }
    $('#notice').textContent = ''
    if (!s.round) updateReady()
    else tick()
  }
  if (!watching && !s.legacy && !s.result && !s.invite) watch()
}
async function watch() {
  watching = true
  while (state && !state.invite && !state.result && !state.legacy) {
    try {
      const { state: s } = await api({
        ...auth,
        action: 'view',
        wait: true,
        revision: state.revision,
        online: state.online,
      })
      receive(s)
    } catch {
      disconnected = true
      $('#notice').textContent = ''
      if (!state.round) updateReady()
      else tick()
      await new Promise((r) => setTimeout(r, 1200))
    }
  }
  watching = false
}
setInterval(tick, 150)
open().catch((e) => {
  $('#main').innerHTML =
    '<section class="wide"><p role="alert">' +
    esc(e.message) +
    '</p><button class="link" id="retry">Retry</button><a href="./">Home</a></section>'
  $('#retry').onclick = () => location.reload()
})
