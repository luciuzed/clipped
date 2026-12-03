import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import type { Clip, GroupSummary } from '@clipped/shared/types'

export type ClipDetails = { title: string; description: string; access: Clip['access'] }

export function ClipModal({
  title,
  closeLabel,
  onDismiss,
  children,
}: {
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

  return (
    <dialog
      ref={dialog}
      className="clip-modal"
      aria-labelledby={headingId}
      onCancel={(event) => {
        event.preventDefault()
        onDismiss()
      }}
    >
      <header className="clip-modal-head">
        <h2 id={headingId}>{title}</h2>
        <button type="button" className="icon-button" aria-label={closeLabel} onClick={onDismiss}>
          <X size={19} aria-hidden="true" />
        </button>
      </header>
      <div className="clip-modal-body">{children}</div>
    </dialog>
  )
}

export function ClipFields({
  details,
  onChange,
}: {
  details: ClipDetails
  onChange: (details: ClipDetails) => void
}) {
  const titleId = useId()
  const descriptionId = useId()
  return (
    <>
      <div className="field">
        <label htmlFor={titleId}>Title</label>
        <input
          id={titleId}
          value={details.title}
          required
          maxLength={200}
          onChange={(event) => onChange({ ...details, title: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor={descriptionId}>Description</label>
        <textarea
          id={descriptionId}
          value={details.description}
          maxLength={2000}
          rows={3}
          onChange={(event) => onChange({ ...details, description: event.target.value })}
        />
      </div>
      <ClipAccessField access={details.access} onChange={(access) => onChange({ ...details, access })} />
    </>
  )
}

export function ClipAccessField({
  access,
  onChange,
}: {
  access: Clip['access']
  onChange: (access: Clip['access']) => void
}) {
  const inputId = useId()
  return (
    <div className="field">
      <label htmlFor={inputId}>Access</label>
      <select
        id={inputId}
        value={access}
        onChange={(event) => onChange(event.target.value === 'private' ? 'private' : 'link')}
      >
        <option value="link">Anyone with the link</option>
        <option value="private">Private</option>
      </select>
    </div>
  )
}

export function GroupField({
  groupId,
  groups,
  onChange,
}: {
  groupId: string
  groups: GroupSummary[]
  onChange: (id: string) => void
}) {
  const id = useId()
  if (!groups.length) return null
  return (
    <div className="field">
      <label htmlFor={id}>Group</label>
      <select id={id} value={groupId} onChange={(event) => onChange(event.target.value)}>
        <option value="">No group</option>
        {groups.map((group) => (
          <option
            key={group.id}
            value={group.id}
            disabled={group.clipCount >= 30 && group.id !== groupId}
          >
            {group.name}
            {group.clipCount >= 30 ? ' (full)' : ''}
          </option>
        ))}
      </select>
    </div>
  )
}

export function ClipProgress({
  status,
  progress,
  paused = false,
}: {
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
  return (
    <div className="clip-progress">
      <div className="clip-progress-label">
        <span role="status">
          {status === 'ready' && <Check size={16} aria-hidden="true" />}
          {label}
        </span>
        {(status === 'uploading' || status === 'processing') && <span>{percent}%</span>}
      </div>
      <progress aria-label={label} max={100} value={status === 'ready' ? 100 : percent} />
    </div>
  )
}
