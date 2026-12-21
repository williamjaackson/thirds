import test from 'node:test'
import assert from 'node:assert/strict'
import { initialRound, finishRound } from '../solver.js'

const A = 1,
  B = 2,
  C = 4
const live = (rent = 90000) => ({ rent, ...initialRound(rent), round: 1 })
function submit(h, votes) {
  h.votes = votes
  finishRound(h)
}
function checkRent(h) {
  assert.equal(
    h.prices.reduce((a, b) => a + b, 0),
    h.rent,
  )
  assert.ok(h.prices.every((n) => Number.isSafeInteger(n) && n >= 0))
}

test('equal start, deterministic spare cents, no action until everyone votes', () => {
  assert.deepEqual(initialRound(87500).prices, [29167, 29167, 29166])
  assert.deepEqual(initialRound(10000).prices, [3334, 3333, 3333])
  assert.equal(initialRound(90000).round, 0)
  for (const rent of [-1, 0, 1.5, NaN, '900', 100000000]) assert.throws(() => initialRound(rent))
  const h = live()
  for (const votes of [
    [A, B, 0],
    [A, 0, A],
    [A, 9, C],
    [1.5, B, C],
    [A, B],
  ]) {
    submit(h, votes)
    assert.equal(h.round, 1)
    assert.deepEqual(h.prices, [30000, 30000, 30000])
    assert.equal(h.result, null)
  }
})

test('all 343 possible ballots achieve a valid match exactly when one exists', () => {
  for (let i = 1; i <= 7; i++)
    for (let j = 1; j <= 7; j++)
      for (let k = 1; k <= 7; k++) {
        const h = live()
        const votes = [i, j, k]
        // For three nonempty ballots, every pair must cover >=2 rooms and
        // all three ballots together must cover all rooms (Hall's condition).
        const feasible = (i | j | k) === 7 && [i | j, j | k, k | i].every((m) => (m & (m - 1)) !== 0)
        submit(h, votes)
        assert.equal(Boolean(h.result), feasible)
        checkRent(h)
        if (h.result) {
          const { assignment, prices } = h.result
          assert.deepEqual([...assignment].sort(), [0, 1, 2])
          assert.ok(assignment.every((r, p) => votes[p] & (1 << r)))
          assert.deepEqual(prices, [30000, 30000, 30000])
          assert.deepEqual(h.votes, votes)
          const frozen = structuredClone(h)
          finishRound(h)
          assert.deepEqual(h, frozen)
        } else {
          assert.equal(h.round, 2)
          assert.deepEqual(h.previous, [30000, 30000, 30000])
          assert.deepEqual(h.trail, [h.previous])
          assert.notDeepEqual(h.prices, h.previous)
          assert.deepEqual(h.votes, [0, 0, 0])
        }
      }
})

test('popular rooms cost more, flexible picks avoid overcharging uncontested rooms', () => {
  for (const [votes, prices] of [
    [
      [A, A, B],
      [34500, 30000, 25500],
    ],
    [
      [A, A, A | B],
      [34500, 30000, 25500],
    ],
    [
      [A, A, A],
      [34500, 27750, 27750],
    ],
    [
      [A, A, B | C],
      [34500, 27750, 27750],
    ],
    [
      [A, B, A | B],
      [32250, 32250, 25500],
    ],
    [
      [A | B, A | B, A | B],
      [32250, 32250, 25500],
    ],
  ]) {
    const h = live()
    submit(h, votes)
    assert.deepEqual(h.prices, prices)
  }
})

test('a reversal narrows the transfer, and the match uses those exact revised prices', () => {
  const h = live()
  submit(h, [A, A, B])
  const peak = h.prices[0]
  submit(h, [C, C, B])
  assert.ok(h.prices[0] > 30000 && h.prices[0] < peak)
  const current = [...h.prices]
  submit(h, [A | B, A, C])
  assert.deepEqual(h.result, { assignment: [1, 0, 2], prices: current })
  assert.equal(h.round, 3)
})

test('near a tie, avoid cycling back and forth on opposite sides of a cent', () => {
  const h = live()
  h.step = 1
  h.prices = [32175, 29663, 28162]
  submit(h, [C, A, C])
  assert.deepEqual(h.prices, [32175, 29662, 28163])
  submit(h, [B, A, B])
  assert.equal(h.prices[1] - h.prices[2], 1500)
  checkRent(h)
  submit(h, [B | C, A, B | C])
  assert.ok(h.result)
})

test('clamps to available rent, handles a free room, and limits history', () => {
  const h = live()
  h.prices = [45000, 44999, 1]
  submit(h, [A, A, B])
  assert.deepEqual(h.prices, [45001, 44999, 0])
  submit(h, [A, A, B])
  assert.ok(h.prices[0] > 45001)
  for (let i = 0; i < 100; i++) {
    submit(h, [A, A, A])
    checkRent(h)
  }
  assert.deepEqual(h.prices, [90000, 0, 0])
  assert.equal(h.trail.length, 24)
  assert.deepEqual(h.previous, h.prices)
  assert.equal(h.result, null)
})

test('integer-cent conservation for small and large rents throughout sustained conflicts', () => {
  const ballots = [
    [A, A, B],
    [B, B, C],
    [C, C, A],
    [A | C, A | C, A | C],
    [B, B, B],
    [A, B, A | B],
    [C, C, C],
  ]
  let seed = 1
  for (const rent of [3, 4, 11, 99, 900, 10001, 87500, 90000, 99999999]) {
    const h = live(rent)
    for (let i = 0; i < 1000; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const old = h.prices.slice()
      submit(h, ballots[seed % ballots.length])
      assert.deepEqual(h.previous, old)
      assert.equal(h.result, null)
      checkRent(h)
    }
  }
})
