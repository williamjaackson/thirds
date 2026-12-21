import { randomInt } from 'node:crypto'

const rooms = [0, 1, 2]
const assignments = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
]

// Keep the early changes readable, then refine to individual cents as needed.
function stepSize(target) {
  const unit = target >= 2000 ? 100 : target >= 400 ? 50 : target >= 100 ? 10 : 1
  return Math.max(1, Math.round(target / unit) * unit)
}

export function initialRound(rent) {
  if (!Number.isSafeInteger(rent) || rent < 3 || rent > 99999999) throw RangeError('Invalid rent')
  return {
    round: 0,
    prices: rooms.map((i) => Math.floor(rent / 3) + (i < rent % 3 ? 1 : 0)),
    previous: null,
    trail: [],
    votes: [0, 0, 0],
    result: null,
    step: stepSize(rent / 20),
    direction: [0, 0, 0],
  }
}

// For three people a failure to match means either two or more people
// insist on the same single room, or everyone is choosing from two rooms.
// Treat a tie as flexibility, so A, A, A/B increases only A, leaving B alone.
function demand(votes) {
  const picked = votes[0] | votes[1] | votes[2]
  const forced = rooms.find((i) => votes.filter((v) => v === 1 << i).length >= 2)
  const empty = rooms.filter((i) => !(picked & (1 << i)))
  if (forced === undefined) return rooms.map((i) => (empty.includes(i) ? -2 : 1))
  if (empty.length === 1) return rooms.map((i) => (i === forced ? 2 : i === empty[0] ? -2 : 0))
  return rooms.map((i) => (i === forced ? 2 : -1))
}

// Split one transfer evenly across two rooms. If one room hits zero,
// take the remainder from the other room. Rotate which side gets odd cents.
function portion(indices, amount, prices, round) {
  if (indices.length === 1) return [amount]
  const first = Math.floor((amount + (round % 2)) / 2)
  const n = Math.min(prices[indices[0]], Math.max(first, amount - prices[indices[1]]))
  return [n, amount - n]
}

function change(prices, direction, step, round) {
  const up = rooms.filter((i) => direction[i] > 0)
  let down = rooms.filter((i) => direction[i] < 0)
  if (down.every((i) => !prices[i])) {
    // If the unwanted room is already free, there may still be rent
    // available to transfer from the neutral room to the contested room.
    down = rooms.filter((i) => direction[i] === 0 && prices[i] > 0)
  }
  const amount = Math.min(
    step,
    down.reduce((sum, i) => sum + prices[i], 0),
  )
  if (!amount) return prices.slice()
  const next = prices.slice()
  const decrease = portion(down, amount, prices, round)
  const increase = portion(up, amount, [amount, amount, amount], round)
  down.forEach((i, k) => (next[i] -= decrease[k]))
  up.forEach((i, k) => (next[i] += increase[k]))
  return next
}

export function finishRound(h) {
  if (h.result || h.round < 1) return
  if (!rooms.every((i) => Number.isInteger(h.votes[i]) && h.votes[i] >= 1 && h.votes[i] <= 7)) return
  const matches = assignments.filter((p) => p.every((r, i) => h.votes[i] & (1 << r)))
  if (matches.length) {
    h.result = { assignment: matches[randomInt(matches.length)].slice(), prices: h.prices.slice() }
    return
  }

  const direction = demand(h.votes)
  const reversed = direction.some((d, i) => d * h.direction[i] < 0)
  let step = reversed ? stepSize(h.step / 2) : h.step
  const visited = (p) => h.trail.some((old) => old.every((x, i) => p[i] === x))
  let next = change(h.prices, direction, step, h.round)
  while (step > 1 && visited(next)) {
    step = stepSize(step / 2)
    next = change(h.prices, direction, step, h.round)
  }
  // A one-cent transfer changes the gap between two rooms by *two*
  // cents. If that skips a tie, shift one cent via the third room.
  if (step === 1 && visited(next)) {
    const alternatives = []
    for (const from of rooms)
      for (const to of rooms) {
        if (!h.prices[from] || direction[from] >= direction[to]) continue
        const p = h.prices.slice()
        p[from]--
        p[to]++
        if (!visited(p)) alternatives.push(p)
      }
    if (alternatives.length) next = alternatives[h.round % alternatives.length]
  }

  h.step = step
  h.direction = direction
  h.previous = h.prices
  h.trail = [...h.trail.slice(-23), h.previous]
  h.prices = next
  h.votes = [0, 0, 0]
  h.round++
}
