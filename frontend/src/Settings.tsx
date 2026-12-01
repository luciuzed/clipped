import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { needsPublicHttps } from '@clipped/shared/links'
import type { Workspace } from '@clipped/shared/types'
import { request, workspace } from './client'

function parseOrigin(value: string) {
  const url = URL.parse(value)
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('Enter an HTTP or HTTPS address without a path.')
  }
  return url.origin
}

async function checkDomain(address: string) {
  const origin = parseOrigin(address)
  const options = {
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  } as const
  async function instanceId(url: string): Promise<string> {
    const response = await fetch(url, options)
    if (!response.ok) throw new Error('Health check failed.')
    const health = await response.json()
    if (health?.status !== 'ok' || typeof health.instanceId !== 'string')
      throw new Error('Unexpected health response.')
    return health.instanceId
  }

  const [local, candidate] = await Promise.all([
    instanceId('/api/health').catch(() => {
      throw new Error('The current workspace did not respond. Try again.')
    }),
    instanceId(origin + '/api/health').catch(() => {
      throw new Error('Clipped could not reach that address. Check the URL and try again.')
    }),
  ])
  if (local !== candidate) throw new Error('This address points to a different Clipped workspace.')
}

export function Settings({ state }: { state: Workspace }) {
  const queries = useQueryClient()
  const [publicUrl, setPublicUrl] = useState(state.publicUrl)
  const save = useMutation({
    mutationFn: (input: { publicUrl: string; allowSignups: boolean }) =>
      request('settings', 'PATCH', input),
    onSuccess: () => queries.invalidateQueries({ queryKey: workspace.queryKey }),
  })
  const check = useMutation({ mutationFn: checkDomain })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    save.mutate({ publicUrl, allowSignups: fields.has('allowSignups') })
  }

  return (
    <section className="settings">
      <title>Workspace settings | Clipped</title>
      <meta
        name="description"
        content="Manage the Clipped workspace address and account registration."
      />
      <h1>Workspace settings</h1>
      <form className="panel" onSubmit={submit}>
        <fieldset disabled={save.isPending} onChange={() => save.reset()}>
          <div className="field">
            <label htmlFor="public-url">Public URL</label>
            <input
              id="public-url"
              type="url"
              name="publicUrl"
              required
              value={publicUrl}
              aria-describedby="public-url-help"
              onChange={(event) => {
                setPublicUrl(event.target.value)
                check.reset()
              }}
            />
            <p className="hint" id="public-url-help">
              The address used in shared video links.
            </p>
            {URL.parse(publicUrl) && needsPublicHttps(publicUrl) && (
              <p className="hint">Discord previews need a public HTTPS address.</p>
            )}
            <div className="form-actions domain-check">
              <button
                className="button"
                type="button"
                disabled={check.isPending}
                onClick={() => check.mutate(publicUrl)}
              >
                {check.isPending ? 'Checking…' : 'Check domain'}
              </button>
              {check.isSuccess && <p role="status">This address reaches your Clipped workspace.</p>}
            </div>
            {check.error && <p role="alert">{check.error.message}</p>}
          </div>
          <label className="checkbox">
            <input type="checkbox" name="allowSignups" defaultChecked={state.allowSignups} />
            Allow new sign-ups
          </label>
          {save.error && <p role="alert">{save.error.message}</p>}
          <div className="form-actions">
            <button className="button" type="submit">
              {save.isPending ? 'Saving…' : 'Save changes'}
            </button>
            {save.isSuccess && <p role="status">Changes saved.</p>}
          </div>
        </fieldset>
      </form>
    </section>
  )
}
