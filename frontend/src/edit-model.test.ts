import assert from 'node:assert/strict'
import { it } from 'node:test'
import { pointAt, splitParts, outputLength, presetCrop } from './edit-model'

const segments = [
  { startMs: 500, endMs: 1500, muted: false },
  { startMs: 2500, endMs: 3500, muted: true },
]

it('skips removed footage when seeking across a cut', () => {
  const point = pointAt(segments, 1100)
  assert.equal(point.sourceMs, 2600)
})

it('keeps the running time when splitting a segment', () => {
  const split = splitParts(segments, 1200, 50)!
  const duration = outputLength(split.before) + outputLength(split.after)
  assert.equal(duration, outputLength(segments))
})

it('does not leave a fragment shorter than the minimum', () => {
  assert.equal(splitParts(segments, 20, 50), null)
})

it('centers a square crop on a wide picture', () => {
  const crop = presetCrop(1, 2)
  assert.equal(crop.x, 0.25)
  assert.equal(crop.width, 0.5)
})
