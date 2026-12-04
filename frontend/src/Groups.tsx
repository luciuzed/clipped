import { useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Folder,
  Globe,
  LockKeyhole,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import type { Clip, GroupClip, GroupDetail, GroupSummary, PublicGroup } from '@clipped/shared/types'
import { ClipModal } from './clip-controls'
import { RequestError, request } from './client'
import { CopyLinkButton } from './sharing'
import './groups.css'

type Fields = Pick<GroupSummary, 'name' | 'access'>
const groupQuery = (viewerId: string) => ['groups', viewerId] as const

function GroupFields({ fields, onChange }: { fields: Fields; onChange: (fields: Fields) => void }) {
  const nameId = useId()
  const accessId = useId()
  return (
    <>
      <div className="field">
        <label htmlFor={nameId}>Group name</label>
        <input
          id={nameId}
          value={fields.name}
          onChange={(event) => onChange({ ...fields, name: event.target.value })}
          required
          maxLength={120}
        />
      </div>
      <div className="field">
        <label htmlFor={accessId}>Group access</label>
        <select
          id={accessId}
          value={fields.access}
          onChange={(event) =>
            onChange({
              ...fields,
              access: event.target.value === 'public' ? 'public' : 'private',
            })
          }
        >
          <option value="private">Private</option>
          <option value="public">Public</option>
        </select>
        {fields.access === 'public' && (
          <p className="hint">The group page shows ready videos that allow link access.</p>
        )}
      </div>
    </>
  )
}

function GroupStatus({ group }: { group: GroupSummary }) {
  return (
    <span className="hint group-status">
      {group.access === 'public' ? (
        <>
          <Globe size={14} aria-hidden="true" /> Public
        </>
      ) : (
        <>
          <LockKeyhole size={14} aria-hidden="true" /> Private
        </>
      )}
      <span aria-hidden="true">·</span> {group.clipCount} {group.clipCount === 1 ? 'video' : 'videos'}
    </span>
  )
}

function QueryError({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="panel group-message">
      <p role="alert">{error.message}</p>
      <button className="button" type="button" onClick={retry}>
        Try again
      </button>
    </div>
  )
}

function CreateGroup({ viewerId, dismiss }: { viewerId: string; dismiss: () => void }) {
  const [fields, setFields] = useState<Fields>({ name: '', access: 'private' })
  const queries = useQueryClient()
  const navigate = useNavigate()
  const create = useMutation({
    mutationFn: () => request<GroupSummary>('groups', 'POST', fields),
    onSuccess: (group) => {
      void queries.invalidateQueries({ queryKey: groupQuery(viewerId) })
      dismiss()
      navigate('/groups/' + group.id)
    },
  })
  return (
    <ClipModal
      title="Create group"
      closeLabel="Close create group"
      onDismiss={() => {
        if (!create.isPending) dismiss()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          create.mutate()
        }}
      >
        <fieldset disabled={create.isPending}>
          <GroupFields
            fields={fields}
            onChange={(value) => {
              create.reset()
              setFields(value)
            }}
          />
          {create.error && <p role="alert">{create.error.message}</p>}
          <button className="button" type="submit">
            {create.isPending ? 'Creating…' : 'Create group'}
          </button>
        </fieldset>
      </form>
    </ClipModal>
  )
}

export function Groups({ viewerId }: { viewerId: string }) {
  const [creating, setCreating] = useState(false)
  const query = useQuery({
    queryKey: groupQuery(viewerId),
    queryFn: () => request<{ groups: GroupSummary[] }>('groups'),
  })
  return (
    <section className="groups-page">
      <title>Groups | Clipped</title>
      <header className="library-heading">
        <h1>Groups</h1>
        <button type="button" className="button" onClick={() => setCreating(true)}>
          <Plus size={18} aria-hidden="true" /> Create group
        </button>
      </header>
      {query.isPending && (
        <p className="group-message" role="status">
          Loading groups…
        </p>
      )}
      {query.error && <QueryError error={query.error} retry={() => void query.refetch()} />}
      {query.data?.groups.length === 0 && (
        <div className="library-empty">
          <Folder className="library-icon" size={30} aria-hidden="true" />
          <h2>No groups yet</h2>
          <p>Create a group to organize videos and set their order.</p>
        </div>
      )}
      {Boolean(query.data?.groups.length) && (
        <ul className="group-list">
          {query.data?.groups.map((group) => (
            <li key={group.id}>
              <Link className="group-list-link" to={'/groups/' + group.id}>
                <span className="group-list-icon">
                  <Folder size={22} aria-hidden="true" />
                </span>
                <span className="group-list-text">
                  <strong>{group.name}</strong>
                  <GroupStatus group={group} />
                </span>
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && <CreateGroup viewerId={viewerId} dismiss={() => setCreating(false)} />}
    </section>
  )
}

function GroupSettings({
  group,
  onSaved,
}: {
  group: GroupDetail
  onSaved: (group: GroupDetail) => void
}) {
  const [draft, setDraft] = useState<Fields | null>(null)
  const edit = useMutation({
    mutationFn: (fields: Fields) => request<GroupDetail>('groups/' + group.id, 'PATCH', fields),
    onSuccess: (updated) => {
      setDraft(null)
      onSaved(updated)
    },
  })
  const fields = draft ?? group
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    edit.mutate({ name: fields.name, access: fields.access })
  }
  return (
    <form className="panel group-settings" onSubmit={submit}>
      <fieldset disabled={edit.isPending}>
        <h2>Group settings</h2>
        <GroupFields
          fields={fields}
          onChange={(value) => {
            edit.reset()
            setDraft(value)
          }}
        />
        {group.access === 'public' && (
          <p className="hint">
            {group.hiddenCount} {group.hiddenCount === 1 ? 'video is' : 'videos are'} hidden from the
            public list.
          </p>
        )}
        {edit.error && <p role="alert">{edit.error.message}</p>}
        <div className="form-actions">
          <button className="button" type="submit">
            {edit.isPending ? 'Saving…' : 'Save changes'}
          </button>
          {edit.isSuccess && <p role="status">Changes saved.</p>}
        </div>
      </fieldset>
    </form>
  )
}

function DeleteGroup({
  group,
  viewerId,
  dismiss,
}: {
  group: GroupDetail
  viewerId: string
  dismiss: () => void
}) {
  const queries = useQueryClient()
  const navigate = useNavigate()
  const remove = useMutation({
    mutationFn: () => request('groups/' + group.id, 'DELETE'),
    onSuccess: async () => {
      await Promise.all([
        queries.invalidateQueries({ queryKey: groupQuery(viewerId), refetchType: 'inactive' }),
        queries.invalidateQueries({ queryKey: ['videos', viewerId] }),
      ])
      navigate('/groups')
    },
  })
  return (
    <ClipModal
      title="Delete group?"
      closeLabel="Close delete group"
      onDismiss={() => {
        if (!remove.isPending) dismiss()
      }}
    >
      <p className="clip-delete-copy">
        Delete <strong>{group.name}</strong>? Its videos will stay in your library.
      </p>
      {remove.error && <p role="alert">{remove.error.message}</p>}
      <div className="form-actions">
        <button className="button" type="button" disabled={remove.isPending} onClick={dismiss}>
          Keep group
        </button>
        <button
          className="button"
          type="button"
          disabled={remove.isPending}
          onClick={() => remove.mutate()}
        >
          {remove.isPending ? 'Deleting…' : 'Delete group'}
        </button>
      </div>
    </ClipModal>
  )
}

function GroupThumbnail({ clip }: { clip: GroupClip }) {
  return (
    <span className="group-thumbnail">
      {clip.thumbnailUrl ? (
        <img src={clip.thumbnailUrl} width="112" height="63" loading="lazy" alt="" />
      ) : (
        <Clapperboard size={20} aria-hidden="true" />
      )}
    </span>
  )
}

function durationLabel(durationMs: number) {
  const seconds = Math.floor(durationMs / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const remainder = String(seconds % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`
}

function GroupVideos({
  group,
  viewerId,
  refresh,
}: {
  group: GroupDetail
  viewerId: string
  refresh: () => Promise<unknown>
}) {
  const [selected, setSelected] = useState('')
  const addId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const library = useQuery({
    queryKey: ['videos', viewerId],
    queryFn: () => request<{ videos: Clip[] }>('videos'),
  })
  const currentIds = new Set(group.clips.map((clip) => clip.id))
  const candidates = library.data?.videos.filter((clip) => !currentIds.has(clip.id)) ?? []
  const position = useMutation({
    mutationFn: (order: string[]) => request<GroupDetail>('groups/' + group.id, 'PATCH', { order }),
    onSettled: refresh,
  })
  const membership = useMutation({
    mutationFn: ({ id, add }: { id: string; add: boolean }) =>
      request('videos/' + id + '/group', 'PATCH', {
        groupId: add ? group.id : null,
      }),
    onSuccess: (_response, change) => {
      setSelected('')
      if (!change.add) heading.current?.focus()
      return refresh()
    },
  })
  const pending = position.isPending || membership.isPending
  function move(index: number, direction: -1 | 1) {
    const order = group.clips.map((clip) => clip.id)
    const destination = index + direction
    if (destination < 0 || destination >= order.length) return
    const [clipId] = order.splice(index, 1)
    order.splice(destination, 0, clipId)
    membership.reset()
    position.mutate(order)
  }
  let savedMessage = 'Video removed.'
  if (position.isSuccess) savedMessage = 'Video order saved.'
  else if (membership.variables?.add) savedMessage = 'Video added.'

  return (
    <section className="panel group-videos">
      <header className="library-heading">
        <h2 ref={heading} tabIndex={-1}>
          Videos
        </h2>
        <p className="hint">{group.clipCount} of 30</p>
      </header>
      {group.clips.length > 0 ? (
        <ol className="group-video-list">
          {group.clips.map((clip, index) => (
            <li className="group-video-row" key={clip.id}>
              <div className="group-video-info">
                <GroupThumbnail clip={clip} />
                <div>
                  {clip.watchUrl ? (
                    <a href={clip.watchUrl}>{clip.title}</a>
                  ) : (
                    <strong>{clip.title}</strong>
                  )}
                  <p className="hint">
                    {clip.access === 'private' ? 'Private' : 'Anyone with the link'}
                    {clip.status !== 'ready' && ` · ${clip.status}`}
                  </p>
                </div>
              </div>
              <div className="group-row-actions">
                <button
                  type="button"
                  className="button clip-action-icon"
                  onClick={() => move(index, -1)}
                  aria-label={`Move ${clip.title} up`}
                  title="Move up"
                  disabled={pending || index === 0}
                >
                  <ArrowUp size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="button clip-action-icon"
                  onClick={() => move(index, 1)}
                  aria-label={`Move ${clip.title} down`}
                  title="Move down"
                  disabled={pending || index === group.clips.length - 1}
                >
                  <ArrowDown size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="button clip-action-icon"
                  onClick={() => {
                    position.reset()
                    membership.mutate({ id: clip.id, add: false })
                  }}
                  aria-label={`Remove ${clip.title} from group`}
                  title="Remove from group"
                  disabled={pending}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="hint">This group has no videos yet.</p>
      )}
      {group.clipCount >= 30 ? (
        <p className="hint">This group is full. Remove a video to make room.</p>
      ) : (
        <>
          {library.isPending && (
            <p role="status" className="hint">
              Loading your library…
            </p>
          )}
          {library.error && (
            <div className="form-actions">
              <p role="alert">{library.error.message}</p>
              <button className="button" type="button" onClick={() => void library.refetch()}>
                Reload library
              </button>
            </div>
          )}
          {library.data &&
            (candidates.length > 0 ? (
              <form
                className="group-add-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!selected) return
                  position.reset()
                  membership.mutate({ id: selected, add: true })
                }}
              >
                <div className="field">
                  <label htmlFor={addId}>Video to add</label>
                  <select
                    id={addId}
                    required
                    value={selected}
                    disabled={pending}
                    onChange={(event) => {
                      membership.reset()
                      setSelected(event.target.value)
                    }}
                  >
                    <option value="">Select from your library</option>
                    {candidates.map((clip) => (
                      <option key={clip.id} value={clip.id}>
                        {clip.title}
                      </option>
                    ))}
                  </select>
                </div>
                <button className="button" type="submit" disabled={pending || !selected}>
                  Add video
                </button>
              </form>
            ) : (
              <p className="hint">
                There are no other videos to add. <Link to="/">Go to your library</Link>
              </p>
            ))}
        </>
      )}
      {(position.error || membership.error) && (
        <p role="alert">{(position.error ?? membership.error)?.message}</p>
      )}
      {(position.isSuccess || membership.isSuccess) && (
        <p className="hint" role="status">
          {savedMessage}
        </p>
      )}
    </section>
  )
}

export function GroupManager({ viewerId, publicUrl }: { viewerId: string; publicUrl: string }) {
  const { id = '' } = useParams()
  return <GroupManagerPage key={id} id={id} viewerId={viewerId} publicUrl={publicUrl} />
}

function GroupManagerPage({
  id,
  viewerId,
  publicUrl,
}: {
  id: string
  viewerId: string
  publicUrl: string
}) {
  const [deleting, setDeleting] = useState(false)
  const queries = useQueryClient()
  const queryKey = [...groupQuery(viewerId), id] as const
  const query = useQuery({
    queryKey,
    queryFn: () => request<GroupDetail>('groups/' + id),
    retry: (count, error) => (!(error instanceof RequestError) || error.status >= 500) && count < 1,
  })
  const group = query.data
  function refresh() {
    return Promise.all([
      queries.invalidateQueries({ queryKey: groupQuery(viewerId) }),
      queries.invalidateQueries({ queryKey: ['videos', viewerId] }),
    ])
  }
  return (
    <section className="groups-page">
      <title>{group ? group.name + ' | Clipped' : 'Group | Clipped'}</title>
      <Link className="group-back" to="/groups">
        <ChevronLeft size={18} aria-hidden="true" /> All groups
      </Link>
      {query.isPending && <p role="status">Loading group…</p>}
      {query.error && (
        <>
          <h1>Group unavailable</h1>
          <QueryError error={query.error} retry={() => void query.refetch()} />
        </>
      )}
      {group && (
        <>
          <header className="library-heading">
            <div className="group-heading-text">
              <h1>{group.name}</h1>
              <GroupStatus group={group} />
            </div>
            <div className="form-actions">
              {group.access === 'public' && (
                <CopyLinkButton href={new URL('/g/' + group.slug, publicUrl).href} />
              )}
              <button type="button" className="button" onClick={() => setDeleting(true)}>
                <Trash2 size={16} aria-hidden="true" /> Delete group
              </button>
            </div>
          </header>
          <div className="group-manage-layout">
            <GroupVideos group={group} viewerId={viewerId} refresh={refresh} />
            <GroupSettings
              group={group}
              onSaved={(updated) => {
                queries.setQueryData(queryKey, updated)
                void refresh()
              }}
            />
          </div>
          {deleting && (
            <DeleteGroup group={group} viewerId={viewerId} dismiss={() => setDeleting(false)} />
          )}
        </>
      )}
    </section>
  )
}

function GroupWatchList({ clips, currentSlug }: { clips: GroupClip[]; currentSlug?: string }) {
  return (
    <ol className="group-watch-list">
      {clips.map(
        (clip) =>
          clip.watchUrl && (
            <li key={clip.id}>
              <a
                href={clip.watchUrl}
                className="group-watch-link"
                aria-current={clip.slug === currentSlug ? 'page' : undefined}
              >
                <GroupThumbnail clip={clip} />
                <span>
                  <strong>{clip.title}</strong>
                  {clip.slug === currentSlug ? (
                    <span className="hint">Now watching</span>
                  ) : (
                    clip.durationMs !== null && (
                      <span className="hint">{durationLabel(clip.durationMs)}</span>
                    )
                  )}
                </span>
              </a>
            </li>
          ),
      )}
    </ol>
  )
}

export function GroupRecommendations({
  group,
  currentSlug,
}: {
  group: { slug: string; name: string; clips: GroupClip[] }
  currentSlug: string
}) {
  return (
    <aside className="group-recommendations" aria-label={group.name}>
      <h2>
        <a href={'/g/' + group.slug}>{group.name}</a>
      </h2>
      <GroupWatchList clips={group.clips} currentSlug={currentSlug} />
    </aside>
  )
}

export function PublicGroupPage({ slug }: { slug: string }) {
  const query = useQuery({
    queryKey: ['public-group', slug],
    queryFn: () => request<PublicGroup>('public-groups/' + encodeURIComponent(slug)),
    retry: (count, error) => (!(error instanceof RequestError) || error.status >= 500) && count < 1,
  })
  if (query.isPending)
    return (
      <p className="panel watch-message" role="status">
        Loading group…
      </p>
    )
  if (query.error instanceof RequestError && query.error.status === 404)
    return (
      <section className="panel watch-message">
        <title>Group not found | Clipped</title>
        <Folder size={28} aria-hidden="true" />
        <h1>Group not found</h1>
        <p className="hint">This link is unavailable.</p>
        <a href="/">Go to Clipped</a>
      </section>
    )
  if (query.error)
    return (
      <section className="public-group">
        <h1>Group unavailable</h1>
        <QueryError error={query.error} retry={() => void query.refetch()} />
      </section>
    )
  if (!query.data) return null
  const group = query.data
  return (
    <section className="public-group">
      <title>{group.name + ' | Clipped'}</title>
      <header>
        <h1>{group.name}</h1>
        <p className="hint watch-byline">By {group.uploader}</p>
      </header>
      {group.clips.length ? (
        <GroupWatchList clips={group.clips} />
      ) : (
        <div className="library-empty">
          <Folder className="library-icon" size={28} aria-hidden="true" />
          <h2>No videos to watch</h2>
          <p>Public videos will appear here when they are ready.</p>
        </div>
      )}
    </section>
  )
}
