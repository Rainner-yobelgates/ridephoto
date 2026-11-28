import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const path = process.argv[2]
assert.ok(path, 'Usage: node scripts/evaluate-visual-search.mjs <predictions.jsonl>')
const data = (await readFile(path, 'utf8')).trim()
const splitByVehicle = new Map()
const rows = data.split(/\r?\n/).filter(Boolean).map((line, i) => {
  const row = JSON.parse(line)
  assert.ok(typeof row.vehicleId === 'string' && row.vehicleId.trim(), `Invalid vehicleId on row ${i + 1}`)
  assert.ok(['train', 'eval'].includes(row.split), `Invalid split on row ${i + 1}`)
  const prior = splitByVehicle.get(row.vehicleId)
  assert.ok(!prior || prior === row.split, `Vehicle appears across splits on row ${i + 1}`)
  splitByVehicle.set(row.vehicleId, row.split)
  if (row.split === 'eval') {
    for (const field of ['expected', 'returned']) {
      assert.ok(Array.isArray(row[field]) && row[field].every(id => typeof id === 'string' && id), `Invalid ${field} on row ${i + 1}`)
      assert.equal(new Set(row[field]).size, row[field].length, `Duplicate IDs in ${field} on row ${i + 1}`)
    }
    assert.ok(Number.isFinite(row.latencyMs) && row.latencyMs >= 0, `Invalid latency on row ${i + 1}`)
  }
  return row
}).filter(row => row.split === 'eval')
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
  evaluations: rows.length,
  positive: positives.length,
  negative: negatives.length,
  recallAt10: recall(10),
  recallAt24: recall(24),
  meanReciprocalRank: mean(ranks.map(rank => rank ? 1 / rank : 0)),
  returnedCandidateRateForNegativeQueries: mean(negatives.map(row => Number(row.returned.length > 0))),
  p95LatencyMs: latency[Math.ceil(latency.length * 0.95) - 1],
}, null, 2))
