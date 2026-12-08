import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clapperboard } from 'lucide-react'
import type { WatchClip } from '@clipped/shared/types'
import { request, RequestError } from './client'
import { GroupRecommendations } from './Groups'
import { CopyLinkButton } from './sharing'

const dateLabel = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

function WatchPlayer({ clip }: { clip: WatchClip }) {
  const player = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const ratio = clip.width && clip.height ? `${clip.width} / ${clip.height}` : undefined

  return (
    <>
      <div className="watch-player" style={{ '--clip-ratio': ratio } as CSSProperties}>
        <video
          ref={player}
          aria-label={clip.title}
          controls
          playsInline
          preload="metadata"
          poster={clip.thumbnailUrl ?? undefined}
          src={clip.videoUrl ?? undefined}
          onError={() => setFailed(true)}
        />
      </div>
      {failed && (
        <div className="watch-player-error">
          <p role="alert">This video could not play.</p>
          <button
            type="button"
            className="button"
            onClick={() => {
              setFailed(false)
              player.current?.load()
            }}
          >
            Retry playback
          </button>
        </div>
      )}
    </>
  )
}

function WatchMedia({ clip }: { clip: WatchClip }) {
  if (clip.status === 'ready' && clip.videoUrl) {
    return <WatchPlayer key={clip.videoUrl} clip={clip} />
  }

  const unavailable = clip.status === 'failed' || clip.status === 'ready'
  return (
    <div className="panel watch-message">
      <Clapperboard size={30} aria-hidden="true" />
      <p role="status">
        {unavailable ? 'This video is unavailable.' : 'This video is still processing.'}
      </p>
    </div>
  )
}

export function WatchPage({ slug, viewerKey }: { slug: string; viewerKey: string }) {
  const query = useQuery({
    queryKey: ['watch', slug, viewerKey],
    queryFn: () => request<WatchClip>('watch/' + encodeURIComponent(slug)),
    retry: (count, error) => (!(error instanceof RequestError) || error.status >= 500) && count < 1,
    refetchInterval: ({ state }) =>
      state.data?.status === 'processing' || state.data?.status === 'uploading' ? 3000 : false,
    gcTime: 0,
  })
  const notFound = query.error instanceof RequestError && query.error.status === 404
  const clip = query.data
  const title = notFound ? 'Video not found' : clip?.title

  useEffect(() => {
    if (title) document.title = title + ' | Clipped'
  }, [title])

  if (notFound)
    return (
      <section className="panel watch-message">
        <Clapperboard size={28} aria-hidden="true" />
        <h1>Video not found</h1>
        <p className="hint">This link is unavailable.</p>
        <a href="/">Go to Clipped</a>
      </section>
    )
  if (query.isError)
    return (
      <section className="panel watch-message">
        <h1>Video unavailable</h1>
        <p role="alert">{query.error.message}</p>
        <button type="button" className="button" onClick={() => void query.refetch()}>
          Try again
        </button>
      </section>
    )
  if (!clip)
    return (
      <p className="panel watch-message" role="status">
        Loading video…
      </p>
    )

  const content = (
    <article className="watch-clip">
      <WatchMedia clip={clip} />
      <div className="watch-details">
        <div className="watch-details-heading">
          <div>
            <h1>{clip.title}</h1>
            <p className="hint watch-byline">
              <span>By {clip.uploader}</span>
              <span aria-hidden="true">·</span>
              <time dateTime={clip.createdAt}>{dateLabel.format(new Date(clip.createdAt))}</time>
            </p>
          </div>
          {clip.status === 'ready' && clip.shareUrl && <CopyLinkButton href={clip.shareUrl} />}
        </div>
        {clip.description && <p className="watch-description">{clip.description}</p>}
      </div>
    </article>
  )

  if (!clip.group) return content
  return (
    <div className="watch-group-layout">
      {content}
      <GroupRecommendations group={clip.group} currentSlug={clip.slug} />
    </div>
  )
}
