import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, PointerEvent, Ref } from 'react'
import { Pause, Play } from 'lucide-react'
import type { EditorClip, VideoEdit } from '@clipped/shared/types'
import { clamp, editTime, outputLength, pointAt } from './edit-model'
import type { Crop } from './edit-model'

export type PreviewControls = { seek: (ms: number) => void; pause: () => void }

function readArrowKey(event: KeyboardEvent) {
  let step = 0.01
  if (event.shiftKey) step = 0.05
  let moveX = 0
  let moveY = 0

  if (event.key === 'ArrowLeft') moveX = -step
  else if (event.key === 'ArrowRight') moveX = step
  else if (event.key === 'ArrowUp') moveY = -step
  else if (event.key === 'ArrowDown') moveY = step
  return { moveX, moveY }
}

function CropOverlay({
  crop,
  onChange,
  disabled,
}: {
  crop: Crop
  onChange: (next: Crop) => void
  disabled: boolean
}) {
  const [draft, setDraft] = useState<Crop>()
  const drag = useRef<{
    original: Crop
    next: Crop
    resizing: boolean
    x: number
    y: number
    width: number
    height: number
  }>(null)
  const viewport = useRef<HTMLDivElement>(null)
  function start(event: PointerEvent<HTMLButtonElement>, resizing: boolean) {
    const bounds = viewport.current?.getBoundingClientRect()
    if (!bounds || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      original: crop,
      next: crop,
      resizing,
      x: event.clientX,
      y: event.clientY,
      width: bounds.width,
      height: bounds.height,
    }
  }
  function update(event: PointerEvent<HTMLButtonElement>) {
    const move = drag.current
    if (!move) return
    const { original, width, height } = move
    const dx = (event.clientX - move.x) / width
    const dy = (event.clientY - move.y) / height
    move.next = move.resizing
      ? {
          ...original,
          width: clamp(original.width + dx, 0.02, 1 - original.x),
          height: clamp(original.height + dy, 0.02, 1 - original.y),
        }
      : {
          ...original,
          x: clamp(original.x + dx, 0, 1 - original.width),
          y: clamp(original.y + dy, 0, 1 - original.height),
        }
    setDraft(move.next)
  }
  function finish(commit: boolean) {
    const move = drag.current
    drag.current = null
    setDraft(undefined)
    if (commit && move && move.original !== move.next) onChange(move.next)
  }
  function moveCrop(event: KeyboardEvent<HTMLButtonElement>) {
    const { moveX: dx, moveY: dy } = readArrowKey(event)
    if (!dx && !dy) return
    event.preventDefault()
    onChange({
      ...crop,
      x: clamp(crop.x + dx, 0, 1 - crop.width),
      y: clamp(crop.y + dy, 0, 1 - crop.height),
    })
  }
  function resizeCrop(event: KeyboardEvent<HTMLButtonElement>) {
    const { moveX: dx, moveY: dy } = readArrowKey(event)
    if (!dx && !dy) return
    event.preventDefault()
    onChange({
      ...crop,
      width: clamp(crop.width + dx, 0.02, 1 - crop.x),
      height: clamp(crop.height + dy, 0.02, 1 - crop.y),
    })
  }
  const area = draft ?? crop
  return (
    <div className="editor-crop-overlay" ref={viewport}>
      <div
        className="editor-crop-box"
        style={{
          left: `${area.x * 100}%`,
          top: `${area.y * 100}%`,
          width: `${area.width * 100}%`,
          height: `${area.height * 100}%`,
        }}
      >
        <button
          className="editor-crop-move"
          aria-label="Move crop area"
          type="button"
          disabled={disabled}
          onPointerDown={(event) => start(event, false)}
          onPointerMove={update}
          onPointerUp={() => finish(true)}
          onPointerCancel={() => finish(false)}
          onKeyDown={moveCrop}
        />
        <button
          className="editor-crop-resize"
          aria-label="Resize crop area"
          type="button"
          disabled={disabled}
          onPointerDown={(event) => start(event, true)}
          onPointerMove={update}
          onPointerUp={() => finish(true)}
          onPointerCancel={() => finish(false)}
          onKeyDown={resizeCrop}
        />
      </div>
    </div>
  )
}

export function EditorPreview({
  clip,
  edit,
  source,
  controls,
  disabled,
  onTime,
  onCrop,
}: {
  clip: EditorClip
  edit: VideoEdit
  source: string
  controls: Ref<PreviewControls>
  disabled: boolean
  onTime: (timeMs: number) => void
  onCrop: (crop: Crop) => void
}) {
  const player = useRef<HTMLVideoElement>(null)
  const track = useRef<HTMLAudioElement>(null)
  const current = useRef(0)
  const active = useRef(0)
  const [error, setError] = useState('')
  const [audioError, setAudioError] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [available, setAvailable] = useState(false)
  const total = outputLength(edit.segments)
  const ratio = clip.sourceWidth / clip.sourceHeight
  const audio = edit.audio

  function syncAudio(ms: number, continuePlayback: boolean) {
    const external = track.current
    if (!external || !audio) return
    const time = (ms - audio.startMs) / 1000
    if (time < 0 || external.readyState < 1 || time >= external.duration) {
      external.pause()
      return
    }
    if (Math.abs(external.currentTime - time) > 0.18 || !continuePlayback) external.currentTime = time
    external.volume = clamp(audio.volume, 0, 1)
    if (continuePlayback && external.paused) void external.play().catch(() => setAudioError(true))
    if (!continuePlayback) external.pause()
  }

  function setSegment(index: number, sourceMs: number) {
    const video = player.current
    active.current = index
    if (!video || video.readyState < 1) return
    if (Math.abs(video.currentTime - sourceMs / 1000) > 0.001) video.currentTime = sourceMs / 1000
    video.muted = edit.muteOriginal || Boolean(audio?.replace) || edit.segments[index].muted
  }

  function seek(ms: number) {
    const next = clamp(ms, 0, total)
    const point = pointAt(edit.segments, next)
    current.current = next
    setSegment(point.index, point.sourceMs)
    onTime(next)
    syncAudio(next, playing)
  }

  function pause() {
    player.current?.pause()
    track.current?.pause()
    setPlaying(false)
  }

  useImperativeHandle(controls, () => ({ seek, pause }))
  const updatePlayback = useEffectEvent(() => {
    const video = player.current
    const segment = edit.segments[active.current]
    if (!video || !segment || video.seeking) return
    const sourceMs = video.currentTime * 1000
    const offset = outputLength(edit.segments.slice(0, active.current))
    if (sourceMs >= segment.endMs - 12 || video.ended) {
      const next = edit.segments[active.current + 1]
      if (!next) {
        current.current = total
        onTime(total)
        pause()
        return
      }
      const nextTime = offset + segment.endMs - segment.startMs
      current.current = nextTime
      onTime(nextTime)
      setSegment(active.current + 1, next.startMs)
      if (video.paused)
        void video.play().catch(() => {
          setError('The preview could not continue.')
          pause()
        })
    } else {
      current.current = Math.round(
        offset + clamp(sourceMs, segment.startMs, segment.endMs) - segment.startMs,
      )
      onTime(current.current)
    }
    syncAudio(current.current, true)
  })

  useEffect(() => {
    if (!playing) return
    let frame: number
    function step() {
      updatePlayback()
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const syncEdit = useEffectEvent(() => {
    seek(current.current)
  })
  useEffect(() => {
    syncEdit()
  }, [edit])

  async function play() {
    if (!player.current) return
    setError('')
    setAudioError(false)
    if (current.current >= total - 12) seek(0)
    syncAudio(current.current, true)
    try {
      await player.current.play()
      setPlaying(true)
    } catch {
      pause()
      setError('The preview could not play. Try again.')
    }
  }

  return (
    <section className="editor-preview" aria-label="Preview">
      <div className="editor-preview-stage">
        <div className="editor-preview-picture" style={{ '--source-ratio': ratio } as CSSProperties}>
          <video
            ref={player}
            src={source}
            aria-label={clip.title + ' preview'}
            preload="metadata"
            playsInline
            onLoadedMetadata={() => {
              setAvailable(true)
              seek(current.current)
            }}
            onError={() => {
              setError('The original preview could not load.')
              setAvailable(false)
              pause()
            }}
          />
          {edit.crop && <CropOverlay crop={edit.crop} disabled={disabled} onChange={onCrop} />}
        </div>
      </div>
      {audio && (
        <audio
          key={audio.assetId}
          ref={track}
          onError={() => setAudioError(true)}
          src={`/api/videos/${clip.id}/audio/${audio.assetId}`}
          preload="metadata"
          aria-hidden="true"
        />
      )}
      <div className="editor-preview-tools">
        <button
          type="button"
          className="button"
          disabled={!available}
          onClick={() => {
            if (playing) pause()
            else void play()
          }}
        >
          {playing ? (
            <>
              <Pause size={17} aria-hidden="true" /> Pause preview
            </>
          ) : (
            <>
              <Play size={17} aria-hidden="true" /> Play preview
            </>
          )}
        </button>
        <p className="hint">
          Source &middot; {clip.sourceWidth} × {clip.sourceHeight} &middot;{' '}
          {editTime(clip.sourceDurationMs)}
        </p>
      </div>
      {error && <p role="alert">{error}</p>}
      {audio && audioError && (
        <p className="hint" role="status">
          The added audio could not play in this browser.
        </p>
      )}
    </section>
  )
}
