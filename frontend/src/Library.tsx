import { useQuery } from '@tanstack/react-query'
import { request } from './client'
import type { Clip } from '@clipped/shared/types'

type Item = Pick<Clip, 'id' | 'title' | 'status'>
export function Library({ viewerId }: { viewerId: string; publicUrl: string }) {
  const query = useQuery({
    queryKey: ['videos', viewerId],
    queryFn: () => request<{ videos: Item[] }>('videos'),
  })
  if (query.isPending) return <p role="status">Loading clips…</p>
  if (query.error) return <p role="alert">{query.error.message}</p>
  return (
    <section>
      <h1>Your clip library</h1>
      {query.data.videos.length === 0 && <p>No clips yet</p>}
      {query.data.videos.map((clip) => (
        <article key={clip.id}>
          {clip.title} ({clip.status})
        </article>
      ))}
    </section>
  )
}
