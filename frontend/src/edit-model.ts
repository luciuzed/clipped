import type { EditorClip, VideoEdit } from '@clipped/shared/types'

export type Segment = VideoEdit['segments'][number]
export type Crop = NonNullable<VideoEdit['crop']>

export const durationOf = (segment: Segment) => segment.endMs - segment.startMs
export const outputLength = (segments: Segment[]) =>
  segments.reduce((total, segment) => total + durationOf(segment), 0)
export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

export function defaultEdit(clip: EditorClip): VideoEdit {
  return {
    segments: [{ startMs: 0, endMs: clip.sourceDurationMs, muted: false }],
    crop: null,
    audio: null,
    muteOriginal: false,
  }
}

export function editTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0')
  const remainder = String(seconds % 60).padStart(2, '0')
  const tenths = Math.floor(Math.max(0, ms) / 100) % 10
  return `${hours ? hours + ':' : ''}${minutes}:${remainder}.${tenths}`
}

export function pointAt(segments: Segment[], timeMs: number) {
  let offset = 0
  for (const [index, segment] of segments.entries()) {
    const length = durationOf(segment)
    if (timeMs < offset + length || index === segments.length - 1) {
      return { index, offset, sourceMs: segment.startMs + clamp(timeMs - offset, 0, length) }
    }
    offset += length
  }
  return { index: 0, offset: 0, sourceMs: 0 }
}

export function splitParts(segments: Segment[], timeMs: number, minMs: number) {
  const { index, sourceMs } = pointAt(segments, timeMs)
  const current = segments[index]
  if (sourceMs - current.startMs < minMs || current.endMs - sourceMs < minMs) return null
  return {
    before: [...segments.slice(0, index), { ...current, endMs: sourceMs }],
    after: [{ ...current, startMs: sourceMs }, ...segments.slice(index + 1)],
  }
}

export function presetCrop(ratio: number, sourceRatio: number): Crop {
  const width = Math.min(1, ratio / sourceRatio)
  const height = Math.min(1, sourceRatio / ratio)
  return { x: (1 - width) / 2, y: (1 - height) / 2, width, height }
}

export function moveCrop(crop: Crop, moveX: number, moveY: number): Crop {
  return {
    ...crop,
    x: clamp(crop.x + moveX, 0, 1 - crop.width),
    y: clamp(crop.y + moveY, 0, 1 - crop.height),
  }
}

export function resizeCrop(crop: Crop, moveX: number, moveY: number): Crop {
  return {
    ...crop,
    width: clamp(crop.width + moveX, 0.02, 1 - crop.x),
    height: clamp(crop.height + moveY, 0.02, 1 - crop.y),
  }
}
