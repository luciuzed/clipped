import { useEffect, useState } from 'react'
import { Clapperboard } from 'lucide-react'
import type { Segment } from './edit-model'
import { clamp, durationOf, editTime, outputLength } from './edit-model'

type Sample = { timeMs: number; src: string }

function useStripFrames(source: string, durationMs: number) {
  const [result, setResult] = useState<{ source: string; frames: Sample[] }>()
  useEffect(() => {
    const video = document.createElement('video')
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context || durationMs <= 0) return
    const frames: Sample[] = []
    const sampleCount = 8
    const sampleTime = (index: number) =>
      Math.min(durationMs - 1, ((index + 0.5) * durationMs) / sampleCount)
    const onLoad = () => {
      canvas.width = 120
      canvas.height = Math.max(1, Math.round((120 * video.videoHeight) / video.videoWidth))
      video.currentTime = sampleTime(0) / 1000
    }
    const onSeek = () => {
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      frames.push({ timeMs: sampleTime(frames.length), src: canvas.toDataURL('image/jpeg', 0.68) })
      if (frames.length < sampleCount) video.currentTime = sampleTime(frames.length) / 1000
      else setResult({ source, frames: [...frames] })
    }
    video.muted = true
    video.preload = 'auto'
    video.addEventListener('loadeddata', onLoad, { once: true })
    video.addEventListener('seeked', onSeek)
    video.src = source
    return () => {
      video.removeEventListener('loadeddata', onLoad)
      video.removeEventListener('seeked', onSeek)
      video.removeAttribute('src')
      video.load()
    }
  }, [source, durationMs])
  return result?.source === source ? result.frames : []
}

function frameAt(frames: Sample[], time: number) {
  return frames.find(
    (frame, index) =>
      !frames[index + 1] || Math.abs(frame.timeMs - time) <= Math.abs(frames[index + 1].timeMs - time),
  )
}

export function EditorTimeline({
  source,
  sourceDurationMs,
  segments,
  selected,
  playhead,
  disabled,
  onSelect,
  onSeek,
}: {
  source: string
  sourceDurationMs: number
  segments: Segment[]
  selected: number
  playhead: number
  disabled: boolean
  onSelect: (index: number) => void
  onSeek: (timeMs: number) => void
}) {
  const [zoom, setZoom] = useState(100)
  const samples = useStripFrames(source, sourceDurationMs)
  const total = outputLength(segments)
  return (
    <section className="editor-timeline" aria-label="Video timeline">
      <header className="editor-timeline-head">
        <h2>Timeline</h2>
        <p className="editor-time" aria-label="Preview time">
          {editTime(playhead)} <span className="hint">/ {editTime(total)}</span>
        </p>
        <label className="editor-zoom">
          Timeline zoom
          <select value={zoom} onChange={(event) => setZoom(Number(event.target.value))}>
            <option value={100}>100%</option>
            <option value={150}>150%</option>
            <option value={200}>200%</option>
            <option value={300}>300%</option>
          </select>
        </label>
      </header>
      <div className="editor-track-scroll">
        <div className="editor-track" style={{ width: `${zoom}%` }}>
          <div className="editor-segment-strip">
            {segments.map((segment, index) => {
              const frame = frameAt(samples, (segment.startMs + segment.endMs) / 2)
              return (
                <button
                  type="button"
                  className="editor-segment"
                  key={index}
                  style={{ flexGrow: durationOf(segment) }}
                  aria-pressed={index === selected}
                  disabled={disabled}
                  aria-label={`Select segment ${index + 1}`}
                  title={`Segment ${index + 1}, ${editTime(segment.startMs)} to ${editTime(segment.endMs)}`}
                  onClick={() => onSelect(index)}
                >
                  {frame ? (
                    <img src={frame.src} width="120" height="68" alt="" />
                  ) : (
                    <Clapperboard size={18} aria-hidden="true" />
                  )}
                  <span>{index + 1}</span>
                </button>
              )
            })}
            <span
              className="editor-playhead"
              aria-hidden="true"
              style={{ left: `${clamp((playhead / total) * 100, 0, 100)}%` }}
            />
          </div>
          <input
            className="editor-range editor-playhead-range"
            aria-label="Playhead"
            type="range"
            min={0}
            max={total}
            step={1}
            value={clamp(playhead, 0, total)}
            onChange={(event) => onSeek(Number(event.target.value))}
          />
        </div>
      </div>
    </section>
  )
}
