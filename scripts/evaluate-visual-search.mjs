import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const path = process.argv[2]
assert.ok(path, 'Usage: node scripts/evaluate-visual-search.mjs <predictions.jsonl>')
const calibrate = process.argv[3] === '--calibrate'
assert.ok(process.argv.length === 3 || (calibrate && process.argv.length === 4), 'Expected an optional --calibrate flag')
const data = (await readFile(path, 'utf8')).trim()
const splitByVehicle = new Map()
const all = data.split(/\r?\n/).filter(Boolean).map((line, i) => {
  const row = JSON.parse(line)
  assert.ok(typeof row.vehicleId === 'string' && row.vehicleId.trim(), `Invalid vehicleId on row ${i + 1}`)
  assert.ok(['train', 'eval'].includes(row.split), `Invalid split on row ${i + 1}`)
  const prior = splitByVehicle.get(row.vehicleId)
  assert.ok(!prior || prior === row.split, `Vehicle appears across splits on row ${i + 1}`)
  splitByVehicle.set(row.vehicleId, row.split)
  if (row.split === 'eval' || calibrate) {
    for (const field of ['expected', 'returned']) {
      assert.ok(Array.isArray(row[field]) && row[field].every(id => typeof id === 'string' && id), `Invalid ${field} on row ${i + 1}`)
      assert.equal(new Set(row[field]).size, row[field].length, `Duplicate IDs in ${field} on row ${i + 1}`)
    }
    if (calibrate) {
      assert.ok(Array.isArray(row.scores) && row.scores.length === row.returned.length &&
        row.scores.every((score, n) => Number.isFinite(score) && score >= -1 && score <= 1 &&
          (!n || score <= row.scores[n - 1])), `Invalid ranked scores on row ${i + 1}`)
    }
    assert.ok(Number.isFinite(row.latencyMs) && row.latencyMs >= 0, `Invalid latency on row ${i + 1}`)
  }
  return row
})
// Fit only on train. Maximize the mean of positive-query hit rate and negative-query rejection.
let minimumSimilarity
if (calibrate) {
  const training = all.filter(row => row.split === 'train')
  const positives = training.filter(row => row.expected.length).length
  const negatives = training.length - positives
  assert.ok(positives && negatives, 'Calibration requires positive and negative train queries')
  const cutoffs = new Map([[-1, { hits: 0, falseMatches: 0 }], [1, { hits: 0, falseMatches: 0 }]])
  for (const row of training) {
    const index = row.expected.length ? row.returned.findIndex(id => row.expected.includes(id)) : 0
    const score = row.scores[index]
    if (score === undefined) continue
    const delta = cutoffs.get(score) ?? { hits: 0, falseMatches: 0 }
    if (row.expected.length) delta.hits++
    else delta.falseMatches++
    cutoffs.set(score, delta)
  }
  let best = -Infinity
  let hits = 0
  let falseMatches = 0
  for (const [threshold, delta] of [...cutoffs].sort(([a], [b]) => b - a)) {
    hits += delta.hits
    falseMatches += delta.falseMatches
    const objective = hits * negatives - falseMatches * positives
    if (objective > best) {
      best = objective
      minimumSimilarity = threshold
    }
  }
}
const rows = all.filter(row => row.split === 'eval').map(row => calibrate
  ? { ...row, returned: row.returned.filter((_, i) => row.scores[i] >= minimumSimilarity) }
  : row)
assert.ok(rows.length > 0, 'No evaluation rows')
const positives = rows.filter(row => row.expected.length > 0)
const negatives = rows.filter(row => row.expected.length === 0)
const mean = values => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const recall = k => mean(positives.map(row => {
  const selected = new Set(row.returned.slice(0, k))
  return row.expected.filter(id => selected.has(id)).length / row.expected.length
}))
const ranks = positives.map(row => row.returned.findIndex(id => row.expected.includes(id)) + 1)
const latency = rows.map(row => row.latencyMs).sort((a, b) => a - b)
console.log(JSON.stringify({
  minimumSimilarity,
  evaluations: rows.length,
  positive: positives.length,
  negative: negatives.length,
  recallAt10: recall(10),
  recallAt24: recall(24),
  meanReciprocalRank: mean(ranks.map(rank => rank ? 1 / rank : 0)),
  returnedCandidateRateForNegativeQueries: mean(negatives.map(row => Number(row.returned.length > 0))),
  p95LatencyMs: latency[Math.ceil(latency.length * 0.95) - 1],
}, null, 2))
