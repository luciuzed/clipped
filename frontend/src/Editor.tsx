import { useId, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  Crop as CropIcon,
  Redo2,
  Scissors,
  SquareSplitHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import type { AudioAsset, EditorClip, VideoEdit } from '@clipped/shared/types'
import { ClipModal } from './clip-controls'
import { RequestError, request } from './client'
import { EditorPreview } from './EditorPreview'
import type { PreviewControls } from './EditorPreview'
import { EditorTimeline } from './EditorTimeline'
import {
  clamp,
  defaultEdit,
  durationOf,
  editTime,
  outputLength,
  pointAt,
  presetCrop,
  splitParts,
} from './edit-model'
import type { Crop, Segment } from './edit-model'
import './editor.css'

type History = { previous: VideoEdit[]; current: VideoEdit; next: VideoEdit[] }
const editorKey = (viewerId: string, id: string) => ['clip-editor', viewerId, id] as const
const endpoint = (id: string) => 'videos/' + encodeURIComponent(id) + '/editor'

function sameEdit(first: VideoEdit, second: VideoEdit) {
  const a = first.crop
  const b = second.crop
  const audioA = first.audio
  const audioB = second.audio
  const sameCrop =
    a === b || (a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
  const sameAudio =
    audioA === audioB ||
    (audioA &&
      audioB &&
      audioA.assetId === audioB.assetId &&
      audioA.startMs === audioB.startMs &&
      audioA.volume === audioB.volume &&
      audioA.replace === audioB.replace)
  return (
    sameCrop &&
    sameAudio &&
    first.muteOriginal === second.muteOriginal &&
    first.segments.length === second.segments.length &&
    first.segments.every((segment, index) => {
      const other = second.segments[index]
      return (
        segment.startMs === other.startMs &&
        segment.endMs === other.endMs &&
        segment.muted === other.muted
      )
    })
  )
}

function EditorWorkspace({ clip, viewerId }: { clip: EditorClip; viewerId: string }) {
  const queries = useQueryClient()
  const initial = useMemo(() => defaultEdit(clip), [clip])
  const [history, setHistory] = useState<History>()
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [playhead, setPlayhead] = useState(0)
  const [clipboard, setClipboard] = useState<Segment>()
  const [reverting, setReverting] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const controls = useRef<PreviewControls>(null)
  const trimGesture = useRef({ active: false, recorded: false })
  const original = clip.edit ?? initial
  const edit = history?.current ?? clip.pending ?? original
  const selected = Math.min(selectedIndex, edit.segments.length - 1)
  const segment = edit.segments[selected]
  const minimum = Math.min(50, clip.sourceDurationMs)
  const source = '/api/videos/' + clip.id + '/source'
  const queryKey = editorKey(viewerId, clip.id)
  const update = (next: EditorClip) => queries.setQueryData(queryKey, next)
  const save = useMutation({
    mutationFn: () => request<EditorClip>(endpoint(clip.id), 'PUT', edit),
    onSuccess: (next) => {
      update(next)
      setAnnouncement('Render queued.')
    },
  })
  const revert = useMutation({
    mutationFn: () => request<EditorClip>(endpoint(clip.id) + '/revert', 'POST'),
    onSuccess: (next) => {
      update(next)
      void queries.invalidateQueries({ queryKey: ['videos', viewerId] })
      setHistory(undefined)
      setSelectedIndex(0)
      setReverting(false)
      setAnnouncement('Original restored.')
    },
  })
  const locked = clip.status === 'rendering' || save.isPending || revert.isPending
  const dirty = !sameEdit(edit, original) || clip.status === 'failed'
  const split = splitParts(edit.segments, playhead, minimum)

  function commit(next: VideoEdit, record = true) {
    if (locked || sameEdit(next, edit)) return
    controls.current?.pause()
    const duration = outputLength(next.segments)
    if (next.audio && next.audio.startMs >= duration) {
      next = { ...next, audio: { ...next.audio, startMs: duration - 1 } }
    }
    setHistory((previous) => ({
      previous: record ? [...(previous?.previous ?? []).slice(-99), edit] : (previous?.previous ?? []),
      current: next,
      next: [],
    }))
    setAnnouncement('')
  }

  function select(index: number) {
    controls.current?.pause()
    setSelectedIndex(index)
    controls.current?.seek(outputLength(edit.segments.slice(0, index)))
  }

  function seek(ms: number) {
    controls.current?.pause()
    controls.current?.seek(ms)
    setSelectedIndex(pointAt(edit.segments, ms).index)
  }

  function updateSegment(next: Segment, record = true) {
    commit(
      { ...edit, segments: edit.segments.map((item, index) => (index === selected ? next : item)) },
      record,
    )
  }

  function trim(range: 'startMs' | 'endMs', value: number) {
    const gesture = trimGesture.current
    updateSegment({ ...segment, [range]: value }, !gesture.active || !gesture.recorded)
    if (gesture.active) gesture.recorded = true
  }

  function performSplit() {
    if (!split || edit.segments.length >= 100) return
    commit({ ...edit, segments: [...split.before, ...split.after] })
    setSelectedIndex(split.before.length)
    setAnnouncement('Segment split.')
  }

  function removeSegment(cut = false) {
    if (edit.segments.length <= 1) return
    if (cut) setClipboard(segment)
    commit({ ...edit, segments: edit.segments.filter((_item, index) => index !== selected) })
    setSelectedIndex(Math.min(selected, edit.segments.length - 2))
    setAnnouncement(cut ? 'Segment cut.' : 'Segment deleted.')
  }

  function pasteSegment() {
    if (!clipboard) return
    const { index, sourceMs } = pointAt(edit.segments, playhead)
    const current = edit.segments[index]
    const insertion = sourceMs - current.startMs < current.endMs - sourceMs ? index : index + 1
    const before = split?.before ?? edit.segments.slice(0, insertion)
    const after = split?.after ?? edit.segments.slice(insertion)
    const segments = [...before, clipboard, ...after]
    if (segments.length > 100) return
    commit({ ...edit, segments })
    setSelectedIndex(before.length)
    setAnnouncement('Segment pasted.')
  }

  function stepHistory(direction: 'undo' | 'redo') {
    if (!history) return
    controls.current?.pause()
    const { previous, current, next } = history
    if (direction === 'undo' && previous.length) {
      setHistory({
        previous: previous.slice(0, -1),
        current: previous[previous.length - 1],
        next: [current, ...next],
      })
    } else if (direction === 'redo' && next.length) {
      setHistory({ previous: [...previous, current], current: next[0], next: next.slice(1) })
    } else return
    setAnnouncement('')
  }

  function changeCrop(crop: Crop | null) {
    if (!crop) return commit({ ...edit, crop: null })
    const width = clamp(crop.width, 2 / clip.sourceWidth, 1)
    const height = clamp(crop.height, 2 / clip.sourceHeight, 1)
    commit({
      ...edit,
      crop: { width, height, x: clamp(crop.x, 0, 1 - width), y: clamp(crop.y, 0, 1 - height) },
    })
  }

  return (
    <section className="editor">
      <title>{`Edit ${clip.title} | Clipped`}</title>
      <Link className="group-back" to="/">
        <ArrowLeft size={17} aria-hidden="true" /> Back to library
      </Link>
      <header className="library-heading editor-heading">
        <div>
          <h1>Edit video</h1>
          <p className="hint">{clip.title}</p>
        </div>
        <div className="form-actions">
          {clip.edit && (
            <button
              className="button"
              type="button"
              disabled={locked}
              onClick={() => setReverting(true)}
            >
              Revert to original
            </button>
          )}
          <button
            type="button"
            className="button"
            disabled={locked || !dirty}
            onClick={() => save.mutate()}
          >
            {save.isPending ? 'Saving…' : 'Save edits'}
          </button>
        </div>
      </header>
      {clip.status === 'rendering' && (
        <div className="panel editor-render">
          <p role="status">Rendering edits… {clip.progress}%</p>
          <progress max={100} value={clip.progress} aria-label="Render progress" />
          <p className="hint">The current version stays available while your edits render.</p>
        </div>
      )}
      {clip.status === 'failed' && (
        <p role="alert">{clip.error ?? 'The render did not finish. Save again to retry.'}</p>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
      {clip.status === 'idle' && clip.edit && !dirty && (
        <p className="editor-saved" role="status">
          <Check size={15} aria-hidden="true" /> Version {clip.outputVersion} is ready.
        </p>
      )}
      <div className="editor-layout">
        <div className="editor-workspace">
          <EditorPreview
            clip={clip}
            edit={edit}
            source={source}
            controls={controls}
            disabled={locked}
            onTime={setPlayhead}
            onCrop={changeCrop}
          />
          <EditorTimeline
            source={source}
            sourceDurationMs={clip.sourceDurationMs}
            segments={edit.segments}
            playhead={playhead}
            selected={selected}
            disabled={locked}
            onSelect={select}
            onSeek={seek}
          />
          <div
            className="editor-toolbar editor-timeline-actions"
            role="group"
            aria-label="Timeline actions"
          >
            <button
              className="button"
              type="button"
              aria-label="Undo"
              title="Undo"
              disabled={locked || !history?.previous.length}
              onClick={() => stepHistory('undo')}
            >
              <Undo2 size={20} aria-hidden="true" />
            </button>
            <button
              className="button"
              type="button"
              aria-label="Redo"
              title="Redo"
              disabled={locked || !history?.next.length}
              onClick={() => stepHistory('redo')}
            >
              <Redo2 size={20} aria-hidden="true" />
            </button>
            <button
              className="button"
              type="button"
              aria-label="Split at playhead"
              title="Split at playhead"
              disabled={locked || !split || edit.segments.length >= 100}
              onClick={performSplit}
            >
              <SquareSplitHorizontal size={20} aria-hidden="true" />
            </button>
            <button
              className="button"
              type="button"
              aria-label="Cut segment"
              title="Cut segment"
              disabled={locked || edit.segments.length <= 1}
              onClick={() => removeSegment(true)}
            >
              <Scissors size={20} aria-hidden="true" />
            </button>
            <button
              className="button"
              type="button"
              aria-label="Paste segment"
              title="Paste segment"
              disabled={locked || !clipboard || edit.segments.length + (split ? 2 : 1) > 100}
              onClick={pasteSegment}
            >
              <ClipboardPaste size={20} aria-hidden="true" />
            </button>
            <button
              className="button"
              type="button"
              aria-label="Delete segment"
              title="Delete segment"
              disabled={locked || edit.segments.length <= 1}
              onClick={() => removeSegment()}
            >
              <Trash2 size={20} aria-hidden="true" />
            </button>
          </div>
          <p className="hint editor-announcement" role="status">
            {announcement}
          </p>
        </div>
        <aside className="editor-tools" aria-label="Editing tools">
          <section className="editor-tool-panel">
            <h2>Segment {selected + 1}</h2>
            <fieldset
              disabled={locked}
              onPointerDown={() => {
                trimGesture.current = { active: true, recorded: false }
              }}
              onPointerUp={() => {
                trimGesture.current.active = false
              }}
              onPointerCancel={() => {
                trimGesture.current.active = false
              }}
              onKeyDown={() => {
                trimGesture.current.active = false
              }}
            >
              <label className="editor-slider">
                <span>
                  Trim start <span className="hint">{editTime(segment.startMs)}</span>
                </span>
                <input
                  className="editor-range"
                  type="range"
                  min={0}
                  max={segment.endMs - minimum}
                  step={1}
                  aria-label="Trim start"
                  aria-valuetext={editTime(segment.startMs)}
                  value={segment.startMs}
                  onChange={(event) => trim('startMs', Number(event.target.value))}
                />
              </label>
              <label className="editor-slider">
                <span>
                  Trim end <span className="hint">{editTime(segment.endMs)}</span>
                </span>
                <input
                  className="editor-range"
                  type="range"
                  min={segment.startMs + minimum}
                  max={clip.sourceDurationMs}
                  step={1}
                  aria-label="Trim end"
                  aria-valuetext={editTime(segment.endMs)}
                  value={segment.endMs}
                  onChange={(event) => trim('endMs', Number(event.target.value))}
                />
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={segment.muted}
                  onChange={(event) => updateSegment({ ...segment, muted: event.target.checked })}
                />
                Mute selected segment
              </label>
              <p className="hint">Segment duration {editTime(durationOf(segment))}</p>
            </fieldset>
          </section>
          <section className="editor-tool-panel">
            <h2>Crop</h2>
            <div className="editor-toolbar">
              <button
                className="button"
                type="button"
                disabled={locked}
                onClick={() => changeCrop(edit.crop ?? { x: 0.1, y: 0.1, width: 0.8, height: 0.8 })}
              >
                <CropIcon size={16} aria-hidden="true" /> Free crop
              </button>
              {(
                [
                  ['16:9', 16 / 9],
                  ['9:16', 9 / 16],
                  ['1:1', 1],
                ] as const
              ).map(([label, ratio]) => (
                <button
                  className="button"
                  type="button"
                  key={label}
                  disabled={locked}
                  onClick={() => changeCrop(presetCrop(ratio, clip.sourceWidth / clip.sourceHeight))}
                >
                  {label}
                </button>
              ))}
              {edit.crop && (
                <button
                  className="button"
                  type="button"
                  disabled={locked}
                  onClick={() => changeCrop(null)}
                >
                  Remove crop
                </button>
              )}
            </div>
            {edit.crop && (
              <p className="hint">
                Drag the crop area or its corner. Use the arrow keys when a handle is focused.
              </p>
            )}
          </section>
        </aside>
      </div>
      {reverting && (
        <ClipModal
          title="Revert to original?"
          closeLabel="Close revert confirmation"
          onDismiss={() => {
            if (!revert.isPending) {
              revert.reset()
              setReverting(false)
            }
          }}
        >
          <p>The watch page will play the original version again. The saved edit will be removed.</p>
          {revert.error && <p role="alert">{revert.error.message}</p>}
          <div className="form-actions">
            <button
              className="button"
              type="button"
              disabled={revert.isPending}
              onClick={() => setReverting(false)}
            >
              Keep edit
            </button>
            <button
              className="button"
              type="button"
              disabled={revert.isPending}
              onClick={() => revert.mutate()}
            >
              Revert to original
            </button>
          </div>
        </ClipModal>
      )}
    </section>
  )
}

export function Editor({ viewerId }: { viewerId: string }) {
  const { id = '' } = useParams()
  const query = useQuery({
    queryKey: editorKey(viewerId, id),
    queryFn: () => request<EditorClip>(endpoint(id)),
    retry: (count, error) => (!(error instanceof RequestError) || error.status >= 500) && count < 1,
    refetchInterval: ({ state }) => (state.data?.status === 'rendering' ? 1000 : false),
  })
  if (query.isPending) return <p role="status">Opening editor…</p>
  if (query.error)
    return (
      <section className="panel editor-unavailable">
        <title>Editor unavailable | Clipped</title>
        <h1>Editor unavailable</h1>
        <p role="alert">{query.error.message}</p>
        <div className="form-actions">
          <button className="button" type="button" onClick={() => void query.refetch()}>
            Try again
          </button>
          <Link to="/">Back to library</Link>
        </div>
      </section>
    )
  return query.data && <EditorWorkspace key={id} clip={query.data} viewerId={viewerId} />
}
