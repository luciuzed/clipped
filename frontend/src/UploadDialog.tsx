import type { DragEvent } from 'react'
import { useEffect, useId, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { FileVideo, Upload as UploadIcon } from 'lucide-react'
import { Upload } from 'tus-js-client'
import { clipShareUrl, needsPublicHttps } from '@clipped/shared/links'
import type { Clip, GroupSummary } from '@clipped/shared/types'
import { ClipAccessField, ClipFields, ClipModal, ClipProgress, GroupField } from './clip-controls'
import type { ClipDetails } from './clip-controls'
import { request } from './client'
import { CopyLinkButton } from './sharing'

const megabyte = 1024 * 1024
const uploadChunk = 50 * megabyte
const videoTypes = 'video/*,.mkv,.avi,.ts,.m4v,.ogv,.mts,.m2ts,.wmv,.webm,.mov,.mpg,.mpeg,.flv'

function detailsFromClip(clip?: Clip): ClipDetails {
  return {
    title: clip?.title ?? '',
    description: clip?.description ?? '',
    access: clip?.access ?? 'link',
  }
}

export function UploadDialog({
  resume,
  clips,
  publicUrl,
  maxUploadBytes,
  groups,
  onClipChange,
  onTransferChange,
  onRefresh,
  onClose,
}: {
  resume?: Clip
  clips: Clip[]
  maxUploadBytes: number
  groups: GroupSummary[]
  publicUrl: string
  onClipChange: (clip: Clip) => void
  onTransferChange: (id: string | null) => void
  onRefresh: () => void
  onClose: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const fileInputId = useId()
  const currentUpload = useRef<Upload | null>(null)
  const mounted = useRef(false)
  const starting = useRef(false)
  const [reservation, setReservation] = useState(resume)
  const [source, setSource] = useState<File>()
  const [details, setDetails] = useState(() => detailsFromClip(resume))
  const [savedDetails, setSavedDetails] = useState(() => detailsFromClip(resume))
  const [dragging, setDragging] = useState(false)
  const [transferring, setTransferring] = useState(false)
  const [uploaded, setUploaded] = useState(false)
  const [transferPercent, setTransferPercent] = useState(0)
  const [cancelPrompt, setCancelPrompt] = useState(false)
  const [error, setError] = useState('')
  const [groupId, setGroupId] = useState('')

  const clip = clips.find((item) => item.id === reservation?.id) ?? reservation
  let status = clip?.status ?? 'uploading'
  if (uploaded && status === 'uploading') status = 'processing'

  const dirty =
    details.title !== savedDetails.title ||
    details.description !== savedDetails.description ||
    details.access !== savedDetails.access

  let progress = clip?.progress ?? 0
  if (status === 'uploading') {
    const savedPercent = clip ? (clip.uploadedBytes / clip.sourceSize) * 100 : 0
    progress = Math.min(99, Math.max(transferPercent, savedPercent))
  } else if (clip?.status === 'uploading') {
    // The last chunk arrived before the processing job appeared in the library.
    progress = 0
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      void currentUpload.current?.abort()
    }
  }, [])

  const save = useMutation({
    mutationFn: ({ id, value }: { id: string; value: ClipDetails }) =>
      request<Clip>(`videos/${id}`, 'PATCH', value),
    onSuccess: (updated) => {
      setSavedDetails(detailsFromClip(updated))
      setDetails(detailsFromClip(updated))
      onClipChange(updated)
    },
  })

  const discard = useMutation({
    mutationFn: async (id: string) => {
      await currentUpload.current?.abort()
      setTransferring(false)
      onTransferChange(null)
      await request(`videos/${id}`, 'DELETE')
    },
    onSuccess: () => {
      onRefresh()
      onClose()
    },
    onError: () => onRefresh(),
  })

  function startTransfer(file: File, video: Clip, continuing: boolean) {
    const endpoint = `/api/uploads/${video.id}`
    const upload = new Upload(file, {
      endpoint,
      uploadUrl: continuing ? endpoint : undefined,
      chunkSize: uploadChunk,
      retryDelays: [0, 1000, 3000, 5000, 10000],
      storeFingerprintForResuming: false,
      onProgress: (sent, total) => {
        if (total > 0) setTransferPercent((sent / total) * 100)
      },
      onSuccess: () => {
        currentUpload.current = null
        setUploaded(true)
        setTransferring(false)
        setCancelPrompt(false)
        onRefresh()
      },
      onError: () => {
        currentUpload.current = null
        onTransferChange(null)
        setTransferPercent(0)
        setTransferring(false)
        setError('The upload stopped. Resume to continue from the last saved point.')
        onRefresh()
      },
    })
    currentUpload.current = upload
    onTransferChange(video.id)
    upload.start()
  }

  async function choose(files: FileList | File[]) {
    if (starting.current || currentUpload.current || uploaded) return
    setError('')
    if (files.length !== 1) {
      setError('Select one video at a time.')
      return
    }
    const file = files[0]
    if (file.size === 0 || file.size > maxUploadBytes) {
      setError(file.size === 0 ? 'This file is empty.' : 'This file exceeds the workspace upload limit.')
      return
    }
    if (file.name.length > 255) {
      setError('Shorten the filename to 255 characters or fewer.')
      return
    }
    if (
      clip &&
      (file.name !== clip.sourceFilename ||
        file.size !== clip.sourceSize ||
        file.lastModified !== clip.sourceModified)
    ) {
      setError('Select the original file to resume this upload.')
      return
    }

    starting.current = true
    setTransferring(true)
    setSource(file)
    try {
      let video = clip
      if (!video) {
        video = await request<Clip>('videos', 'POST', {
          filename: file.name,
          size: file.size,
          lastModified: file.lastModified,
          access: details.access,
          groupId: groupId || null,
        })
        onClipChange(video)
      }

      if (!mounted.current) return
      if (!clip) {
        const initialDetails = detailsFromClip(video)
        setReservation(video)
        setDetails(initialDetails)
        setSavedDetails(initialDetails)
      }
      startTransfer(file, video, Boolean(clip))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The upload could not start.')
      setTransferring(false)
      setSource(undefined)
      onRefresh()
    } finally {
      starting.current = false
    }
  }

  async function closeUpload() {
    if (starting.current || save.isPending || discard.isPending) return
    if (clip && status === 'uploading') {
      setCancelPrompt(true)
      return
    }
    if (clip && dirty) {
      try {
        await save.mutateAsync({ id: clip.id, value: details })
      } catch {
        return
      }
    }
    onClose()
  }

  const filename = clip?.sourceFilename ?? source?.name
  const size = clip?.sourceSize ?? source?.size
  const canSelect = !transferring && (!clip || status === 'uploading') && !cancelPrompt
  const showCancelPrompt = cancelPrompt && status === 'uploading'
  const uploadLimit = Math.floor(maxUploadBytes / megabyte).toLocaleString()
  let shareUrl = null
  if (clip?.status === 'ready' && clip.access === 'link' && !dirty && !save.isPending) {
    shareUrl = clipShareUrl(publicUrl, clip.slug, clip.version)
  }

  function dragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  }

  function dragLeave(event: DragEvent<HTMLDivElement>) {
    const target = event.relatedTarget
    if (target instanceof Node && event.currentTarget.contains(target)) return
    setDragging(false)
  }

  function dropFiles(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    void choose(event.dataTransfer.files)
  }

  function keepUpload() {
    if (transferring) setCancelPrompt(false)
    else onClose()
  }

  return (
    <ClipModal
      title={resume ? 'Resume upload' : 'Upload video'}
      closeLabel="Close upload"
      onDismiss={closeUpload}
    >
      {!clip && !transferring && (
        <ClipAccessField
          access={details.access}
          onChange={(access) => {
            setDetails({ ...details, access })
            setSavedDetails({ ...savedDetails, access })
          }}
        />
      )}
      {!clip && !transferring && <GroupField groupId={groupId} groups={groups} onChange={setGroupId} />}
      {canSelect && (!clip || !source) && (
        <div
          className={dragging ? 'upload-drop is-dragging' : 'upload-drop'}
          onDragOver={dragOver}
          onDragLeave={dragLeave}
          onDrop={dropFiles}
        >
          <UploadIcon size={26} aria-hidden="true" />
          <p>{clip ? 'Select the original video to continue.' : 'Drag and drop a video here'}</p>
          <p className="hint">{clip ? clip.sourceFilename : 'Up to ' + uploadLimit + ' MB'}</p>
          <label className="sr-only" htmlFor={fileInputId}>
            Video file
          </label>
          <input
            id={fileInputId}
            className="sr-only"
            ref={input}
            type="file"
            accept={videoTypes}
            tabIndex={-1}
            onChange={(event) => {
              if (event.target.files?.length) void choose(Array.from(event.target.files))
              event.target.value = ''
            }}
          />
          <button className="button" type="button" onClick={() => input.current?.click()}>
            Select file
          </button>
        </div>
      )}
      {filename && (
        <div className="upload-file">
          <FileVideo size={22} aria-hidden="true" />
          <div>
            <strong>{filename}</strong>
            {size && <p className="hint">{(size / megabyte).toFixed(1)} MB</p>}
          </div>
        </div>
      )}
      <ClipProgress
        status={status}
        progress={progress}
        paused={Boolean(clip && !transferring && !uploaded)}
      />
      {error && status === 'uploading' && <p role="alert">{error}</p>}
      {clip?.error && status === 'failed' && <p role="alert">{clip.error}</p>}
      {clip && showCancelPrompt && (
        <div className="upload-cancel">
          <h3>Cancel this upload?</h3>
          <p className="hint">The file transfer and its saved progress will be removed.</p>
          {discard.error && <p role="alert">{discard.error.message}</p>}
          <div className="form-actions">
            <button className="button" type="button" disabled={discard.isPending} onClick={keepUpload}>
              {transferring ? 'Keep uploading' : 'Resume later'}
            </button>
            <button
              className="button"
              type="button"
              disabled={discard.isPending}
              onClick={() => discard.mutate(clip.id)}
            >
              {discard.isPending ? 'Cancelling…' : 'Cancel upload'}
            </button>
          </div>
        </div>
      )}
      {clip && !showCancelPrompt && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            save.mutate({ id: clip.id, value: details })
          }}
        >
          <fieldset disabled={save.isPending || discard.isPending}>
            <ClipFields
              details={details}
              onChange={(value) => {
                save.reset()
                setDetails(value)
              }}
            />
            {save.error && <p role="alert">{save.error.message}</p>}
            <div className="form-actions">
              {canSelect && source && (
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    void choose([source])
                  }}
                >
                  Resume upload
                </button>
              )}
              <button className="button" type="submit">
                {save.isPending ? 'Saving…' : 'Save details'}
              </button>
              {save.isSuccess && <p role="status">Details saved.</p>}
            </div>
          </fieldset>
        </form>
      )}
      {shareUrl && (
        <div className="share-action">
          <CopyLinkButton href={shareUrl} />
          {needsPublicHttps(publicUrl) && (
            <p className="hint">Discord previews need a public HTTPS address.</p>
          )}
        </div>
      )}
    </ClipModal>
  )
}
