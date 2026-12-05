import { expect, it } from 'vitest'
import { pointAt, splitParts, outputLength, presetCrop } from './edit-model'

const segments = [
  { startMs: 500, endMs: 1500, muted: false },
  { startMs: 2500, endMs: 3500, muted: true },
]

it('skips removed footage when seeking across a cut', () => {
  const point = pointAt(segments, 1100)
  expect(point.sourceMs).toBe(2600)
})

it('keeps the running time when splitting a segment', () => {
  const split = splitParts(segments, 1200, 50)!
  const duration = outputLength(split.before) + outputLength(split.after)
  expect(duration).toBe(outputLength(segments))
})

it('does not leave a fragment shorter than the minimum', () => {
  expect(splitParts(segments, 20, 50)).toBeNull()
})

it('centers a square crop on a wide picture', () => {
  const crop = presetCrop(1, 2)
  expect(crop.x).toBe(0.25)
  expect(crop.width).toBe(0.5)
})
