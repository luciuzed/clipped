import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'

import type { Workspace } from '@clipped/shared/types'
import { request, workspace } from './client'

export function Settings({ state }: { state: Workspace }) {
  const queries = useQueryClient()
  const [publicUrl, setPublicUrl] = useState(state.publicUrl)
  const save = useMutation({
    mutationFn: (input: { publicUrl: string; allowSignups: boolean }) =>
      request('settings', 'PATCH', input),
    onSuccess: () => queries.invalidateQueries({ queryKey: workspace.queryKey }),
  })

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
              }}
            />
            <p className="hint" id="public-url-help">
              The address used in shared video links.
            </p>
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
