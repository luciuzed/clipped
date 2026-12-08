import assert from 'node:assert/strict'
import { it } from 'node:test'
import { pointAt, splitParts, outputLength, presetCrop, moveCrop, resizeCrop } from './edit-model'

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

it('stops a moving crop at the picture edges', () => {
  const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
  const moved = moveCrop(crop, 1, -1)
  assert.equal(moved.x, 0.5)
  assert.equal(moved.y, 0)
})

it('keeps the resize handle inside the picture', () => {
  const crop = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }
  const resized = resizeCrop(crop, 1, -1)
  assert.equal(resized.width, 0.75)
  assert.equal(resized.height, 0.02)
})
