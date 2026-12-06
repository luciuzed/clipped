import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import type { Clip } from '@clipped/shared/types'

export type ClipDetails = { title: string; description: string }

export function ClipModal({ title, closeLabel, onDismiss, children }: {
  title: string
  closeLabel: string
  onDismiss: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  return <dialog ref={dialog} className="clip-modal" aria-labelledby={headingId} onCancel={event => {
    event.preventDefault()
    onDismiss()
  }}>
    <header className="clip-modal-head">
      <h2 id={headingId}>{title}</h2>
      <button type="button" className="icon-button" aria-label={closeLabel} onClick={onDismiss}>
        <X size={19} aria-hidden="true"/>
      </button>
    </header>
    <div className="clip-modal-body">{children}</div>
  </dialog>
}

export function ClipFields({ details, onChange }: {
  details: ClipDetails
  onChange: (details: ClipDetails) => void
}) {
  const titleId = useId()
  const descriptionId = useId()
  return <>
    <div className="field">
      <label htmlFor={titleId}>Title</label>
      <input id={titleId} value={details.title} required maxLength={200}
        onChange={event => onChange({ ...details, title: event.target.value })}/>
    </div>
    <div className="field">
      <label htmlFor={descriptionId}>Description</label>
      <textarea id={descriptionId} value={details.description} maxLength={2000} rows={3}
        onChange={event => onChange({ ...details, description: event.target.value })}/>
    </div>
  </>
}

export function ClipProgress({ status, progress, paused = false }: {
  status: Clip['status']
  progress: number
  paused?: boolean
}) {
  const percent = Math.floor(progress)
  const label = {
    uploading: paused ? 'Upload paused' : 'Uploading',
    processing: 'Processing',
    ready: 'Ready',
    failed: 'Processing failed',
  }[status]
  return <div className="clip-progress">
    <div className="clip-progress-label">
      <span role="status">{status === 'ready' && <Check size={16} aria-hidden="true"/>}{label}</span>
      {(status === 'uploading' || status === 'processing') && <span>{percent}%</span>}
    </div>
    <progress aria-label={label} max={100} value={status === 'ready' ? 100 : percent}/>
  </div>
}
