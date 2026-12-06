import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Check, Clapperboard, Pencil, Play, Plus, RotateCcw, Scissors, Trash2 } from 'lucide-react'
import { clipShareUrl, needsPublicHttps } from '@clipped/shared/links'
import type { Clip, GroupSummary } from '@clipped/shared/types'
import { ClipFields, ClipModal, ClipProgress, GroupField } from './clip-controls'
import { request } from './client'
import { CopyLinkButton } from './sharing'
import { UploadDialog } from './UploadDialog'

type ClipList = { videos: Clip[]; maxUploadBytes: number }
type ClipAction = 'play' | 'edit' | 'delete' | 'resume'
type OpenDialog = { action: 'new' } | { action: ClipAction; clip: Clip }

function durationLabel(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(seconds / 60)
  const mm = minutes >= 60 ? String(minutes % 60).padStart(2, '0') : String(minutes)
  const ss = String(seconds % 60).padStart(2, '0')
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${mm}:${ss}` : `${mm}:${ss}`
}

function ClipStatus({ clip, uploadingHere }: { clip: Clip; uploadingHere: boolean }) {
  if (clip.status === 'ready') {
    const size = clip.width && clip.height ? `${clip.width} × ${clip.height}` : 'Video'
    const access = clip.access === 'private' ? 'Private' : 'Anyone with the link'
    return (
      <p className="hint">
        {size} · {access}
      </p>
    )
  }
  if (uploadingHere) return <p className="hint">Upload in progress</p>
  const paused = clip.status === 'uploading'
  let progress = clip.progress
  if (paused) progress = Math.min(99, (clip.uploadedBytes / clip.sourceSize) * 100)
  return <ClipProgress status={clip.status} paused={paused} progress={progress} />
}

function ClipCard({
  clip,
  publicUrl,
  activeTransfer,
  onAction,
  onRefresh,
}: {
  clip: Clip
  publicUrl: string
  activeTransfer: boolean
  onAction: (action: ClipAction) => void
  onRefresh: () => void
}) {
  const retry = useMutation({
    mutationFn: () => request<Clip>(`videos/${clip.id}/retry`, 'POST'),
    onSuccess: onRefresh,
  })
  const isReady = clip.status === 'ready'
  const uploadingHere = clip.status === 'uploading' && activeTransfer
  const canResume = clip.status === 'uploading' && !activeTransfer
  const canRetry = clip.status === 'failed'
  const canEditDetails = clip.status !== 'uploading'
  const canDelete = clip.status !== 'processing' && clip.editStatus !== 'rendering' && !uploadingHere
  const shareUrl =
    isReady && clip.access === 'link' ? clipShareUrl(publicUrl, clip.slug, clip.version) : null

  return (
    <article className="clip-card" aria-label={clip.title}>
      <div className="clip-thumbnail">
        {isReady ? (
          <img src={`/api/videos/${clip.id}/thumbnail?v=${clip.version}`} alt="" loading="lazy" />
        ) : (
          <Clapperboard size={32} aria-hidden="true" />
        )}
        {isReady && clip.durationMs !== null && (
          <span className="clip-duration" aria-label={`Duration ${durationLabel(clip.durationMs)}`}>
            {durationLabel(clip.durationMs)}
          </span>
        )}
      </div>
      <div className="clip-card-body">
        <div className="clip-card-title">
          <h2 title={clip.title}>{clip.title}</h2>
          {isReady && (
            <span className="clip-ready" role="status">
              <Check size={15} aria-hidden="true" />
              {clip.editStatus === 'rendering' ? 'Rendering edit' : 'Ready'}
            </span>
          )}
        </div>
        {clip.description && <p className="clip-description">{clip.description}</p>}
        <ClipStatus clip={clip} uploadingHere={uploadingHere} />
        {clip.error && <p role="alert">{clip.error}</p>}
        {shareUrl && clip.discordFallback && (
          <p className="hint">Discord uses a thumbnail preview for this clip.</p>
        )}
        {retry.error && <p role="alert">{retry.error.message}</p>}
        {!uploadingHere && (
          <div className="clip-card-actions">
            {(isReady || canResume || canRetry) && (
              <div className="clip-card-primary-actions">
                {isReady && (
                  <button
                    type="button"
                    className="button"
                    aria-label={`Play ${clip.title}`}
                    onClick={() => onAction('play')}
                  >
                    <Play size={16} aria-hidden="true" /> Play
                  </button>
                )}
                {shareUrl && <CopyLinkButton href={shareUrl} />}
                {canResume && (
                  <button type="button" className="button" onClick={() => onAction('resume')}>
                    Resume upload
                  </button>
                )}
                {canRetry && (
                  <button
                    type="button"
                    className="button"
                    disabled={retry.isPending}
                    onClick={() => retry.mutate()}
                  >
                    <RotateCcw size={16} aria-hidden="true" />{' '}
                    {retry.isPending ? 'Retrying…' : 'Retry processing'}
                  </button>
                )}
              </div>
            )}
            {(canEditDetails || canDelete) && (
              <div className="clip-card-secondary-actions">
                {isReady && (
                  <Link
                    className="button clip-action-icon"
                    to={`/videos/${clip.id}/edit`}
                    aria-label={`Edit video ${clip.title}`}
                    title="Edit video"
                  >
                    <Scissors size={16} aria-hidden="true" />
                  </Link>
                )}
                {canEditDetails && (
                  <button
                    type="button"
                    className="button clip-action-icon"
                    aria-label={`Edit ${clip.title}`}
                    title="Edit details"
                    onClick={() => onAction('edit')}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </button>
                )}
                {canDelete && (
                  <button
                    type="button"
                    className="button clip-action-icon"
                    aria-label={`Delete ${clip.title}`}
                    title="Delete video"
                    disabled={retry.isPending}
                    onClick={() => onAction('delete')}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  )
}

function EditClip({
  clip,
  groups,
  onSaved,
  onClose,
}: {
  clip: Clip
  groups: GroupSummary[]
  onSaved: (clip: Clip) => void
  onClose: () => void
}) {
  const [details, setDetails] = useState({
    title: clip.title,
    description: clip.description,
    access: clip.access,
  })
  const [groupId, setGroupId] = useState(clip.groupId ?? '')
  const save = useMutation({
    mutationFn: () =>
      request<Clip>(`videos/${clip.id}`, 'PATCH', {
        ...details,
        groupId: groupId === (clip.groupId ?? '') ? undefined : groupId || null,
      }),
    onSuccess: (updated) => {
      onSaved(updated)
      onClose()
    },
  })
  return (
    <ClipModal
      title="Edit video details"
      closeLabel="Close editor"
      onDismiss={() => {
        if (!save.isPending) onClose()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          save.mutate()
        }}
      >
        <fieldset disabled={save.isPending}>
          <ClipFields
            details={details}
            onChange={(value) => {
              save.reset()
              setDetails(value)
            }}
          />
          <GroupField
            groupId={groupId}
            groups={groups}
            onChange={(value) => {
              save.reset()
              setGroupId(value)
            }}
          />
          {save.error && <p role="alert">{save.error.message}</p>}
          <button type="submit" className="button clip-block-button">
            {save.isPending ? 'Saving…' : 'Save details'}
          </button>
        </fieldset>
      </form>
    </ClipModal>
  )
}

function DeleteClip({
  clip,
  onDeleted,
  onClose,
}: {
  clip: Clip
  onDeleted: () => void
  onClose: () => void
}) {
  const remove = useMutation({
    mutationFn: () => request(`videos/${clip.id}`, 'DELETE'),
    onSuccess: () => {
      onDeleted()
      onClose()
    },
    onError: onDeleted,
  })
  return (
    <ClipModal
      title="Delete video?"
      closeLabel="Close confirmation"
      onDismiss={() => {
        if (!remove.isPending) onClose()
      }}
    >
      <p className="clip-delete-copy">
        <strong>{clip.title}</strong> and its files will be permanently deleted.
      </p>
      {remove.error && <p role="alert">{remove.error.message}</p>}
      <div className="form-actions">
        <button type="button" className="button" disabled={remove.isPending} onClick={onClose}>
          Keep video
        </button>
        <button
          type="button"
          className="button"
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          {remove.isPending ? 'Deleting…' : 'Delete video'}
        </button>
      </div>
    </ClipModal>
  )
}

function PlayClip({ clip, onClose }: { clip: Clip; onClose: () => void }) {
  const [failed, setFailed] = useState(false)
  return (
    <ClipModal title={clip.title} closeLabel="Close player" onDismiss={onClose}>
      <video
        className="clip-player"
        aria-label={clip.title}
        controls
        playsInline
        preload="metadata"
        poster={`/api/videos/${clip.id}/thumbnail`}
        src={`/api/videos/${clip.id}/preview`}
        onError={() => setFailed(true)}
      />
      {failed && <p role="alert">The video could not play. Close the player and try again.</p>}
      {clip.description && <p className="clip-player-description">{clip.description}</p>}
    </ClipModal>
  )
}

export function Library({ viewerId, publicUrl }: { viewerId: string; publicUrl: string }) {
  const [dialog, setDialog] = useState<OpenDialog | null>(null)
  const [activeTransfer, setActiveTransfer] = useState<string | null>(null)
  const queries = useQueryClient()
  const queryKey = ['videos', viewerId] as const
  const query = useQuery({
    queryKey,
    queryFn: () => request<ClipList>('videos'),
    refetchInterval: ({ state }) => {
      if (dialog?.action === 'new' || dialog?.action === 'resume') return 1000
      const busy = state.data?.videos.some(
        (clip) =>
          clip.status === 'uploading' || clip.status === 'processing' || clip.editStatus === 'rendering',
      )
      return busy ? 1000 : false
    },
  })
  const groupList = useQuery({
    queryKey: ['groups', viewerId],
    queryFn: () => request<{ groups: GroupSummary[] }>('groups'),
    enabled: dialog?.action === 'new' || dialog?.action === 'edit',
  })
  const clips = query.data?.videos ?? []
  const pendingUpload = clips.some((clip) => clip.status === 'uploading')
  const close = () => {
    setActiveTransfer(null)
    setDialog(null)
  }
  const refresh = () => {
    void queries.invalidateQueries({ queryKey })
  }

  function received(clip: Clip) {
    queries.setQueryData<ClipList>(queryKey, (data) => {
      if (!data) return data
      const videos = [...data.videos]
      const index = videos.findIndex((item) => item.id === clip.id)
      if (index === -1) videos.unshift(clip)
      else videos[index] = clip
      return { ...data, videos }
    })
    void queries.invalidateQueries({ queryKey: ['groups', viewerId] })
    refresh()
  }

  return (
    <section>
      <title>Your clip library | Clipped</title>
      <meta name="description" content="Your personal library of videos in Clipped." />
      <div className="library-heading">
        <h1>Your clip library</h1>
        {query.data && !pendingUpload && (
          <button className="button" type="button" onClick={() => setDialog({ action: 'new' })}>
            <Plus size={18} aria-hidden="true" /> Upload video
          </button>
        )}
      </div>
      {query.isPending && (
        <p className="library-message" role="status">
          Loading clips…
        </p>
      )}
      {query.isError && (
        <div className="panel library-message">
          <p role="alert">{query.error.message}</p>
          <button className="button" onClick={() => query.refetch()}>
            Try again
          </button>
        </div>
      )}
      {query.data && clips.length === 0 && (
        <div className="library-empty">
          <span className="library-icon">
            <Clapperboard size={30} aria-hidden="true" />
          </span>
          <h2>No clips yet</h2>
          <p>Upload a video to add it to your library.</p>
        </div>
      )}
      {clips.length > 0 && (
        <div className="clip-grid">
          {clips.map((clip) => (
            <ClipCard
              key={clip.id}
              clip={clip}
              publicUrl={publicUrl}
              activeTransfer={activeTransfer === clip.id}
              onAction={(action) => setDialog({ action, clip })}
              onRefresh={refresh}
            />
          ))}
        </div>
      )}
      {needsPublicHttps(publicUrl) &&
        clips.some((clip) => clip.status === 'ready' && clip.access === 'link') && (
          <p className="hint library-message">
            Discord previews need a public HTTPS address. Update the Public URL in Workspace settings.
          </p>
        )}
      {query.data && (dialog?.action === 'new' || dialog?.action === 'resume') && (
        <UploadDialog
          resume={dialog.action === 'resume' ? dialog.clip : undefined}
          clips={clips}
          publicUrl={publicUrl}
          maxUploadBytes={query.data.maxUploadBytes}
          groups={groupList.data?.groups ?? []}
          onClipChange={received}
          onTransferChange={setActiveTransfer}
          onRefresh={refresh}
          onClose={close}
        />
      )}
      {dialog?.action === 'play' && <PlayClip clip={dialog.clip} onClose={close} />}
      {dialog?.action === 'edit' && (
        <EditClip
          clip={dialog.clip}
          groups={groupList.data?.groups ?? []}
          onSaved={received}
          onClose={close}
        />
      )}
      {dialog?.action === 'delete' && (
        <DeleteClip clip={dialog.clip} onDeleted={refresh} onClose={close} />
      )}
    </section>
  )
}
