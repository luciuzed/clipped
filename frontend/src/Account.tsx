import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Copy } from 'lucide-react'
import type { Workspace } from '@clipped/shared/types'
import { request, workspace } from './client'

const setupCommand = 'docker compose -f compose.yml logs app'
const forms = {
  setup: {
    title: 'Create your workspace',
    description: 'Create the first administrator account for Clipped.',
    submit: 'Create workspace',
  },
  login: {
    title: 'Welcome back',
    description: 'Sign in to your Clipped video library.',
    submit: 'Sign in',
  },
  register: {
    title: 'Create an account',
    description: 'Create an account in this Clipped workspace.',
    submit: 'Create account',
  },
}

function SetupInstructions() {
  const [copyStatus, setCopyStatus] = useState('')

  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(setupCommand)
      setCopyStatus('Copied')
    } catch {
      setCopyStatus('Select and copy the command above.')
    }
  }

  return (
    <section className="panel account">
      <title>Open your workspace | Clipped</title>
      <meta name="description" content="Find the one-time link to set up your Clipped workspace." />
      <h1>Open your workspace</h1>
      <p className="intro">Open the one-time setup link from your server logs.</p>
      <p>
        In Portainer, open the app container logs. For a source build, run{' '}
        <code>docker compose -f docker-compose.yml logs app</code>. For the Docker Hub image, run this
        from the stack folder.
      </p>
      <pre>
        <code>{setupCommand}</code>
      </pre>
      <div className="form-actions">
        <button className="button" onClick={copyCommand}>
          {copyStatus === 'Copied' ? (
            <Check size={16} aria-hidden="true" />
          ) : (
            <Copy size={16} aria-hidden="true" />
          )}
          Copy command
        </button>
        <small role="status">{copyStatus}</small>
      </div>
      <p className="hint setup-help">
        Look for “First-run setup” in the logs. For Docker development, use{' '}
        <code>docker compose -f docker-compose.dev.yml logs app</code>. For local development, check the
        terminal running <code>npm run dev</code>.
      </p>
    </section>
  )
}

export function Account({ mode, state }: { mode: keyof typeof forms; state: Workspace }) {
  const [params] = useSearchParams()
  const token = params.get('token')
  const navigate = useNavigate()
  const queries = useQueryClient()
  const action = useMutation({
    mutationFn: (input: Record<string, FormDataEntryValue>) => request(mode, 'POST', input),
    onSuccess: async () => {
      await queries.invalidateQueries({ queryKey: workspace.queryKey })
      navigate('/', { replace: true })
    },
  })
  const { title, description, submit } = forms[mode]

  function submitAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (mode === 'setup' && token) fields.token = token
    action.mutate(fields)
  }

  if (mode === 'setup' && !token) return <SetupInstructions />

  return (
    <section className="panel account">
      <title>{title + ' | Clipped'}</title>
      <meta name="description" content={description} />
      <h1>{title}</h1>
      {mode === 'setup' && <p className="intro">{description}</p>}
      <form onSubmit={submitAccount}>
        <fieldset disabled={action.isPending}>
          <div className="field">
            <label htmlFor="username">Username</label>
            <input
              id="username"
              name="username"
              autoComplete="username"
              required
              pattern="[A-Za-z0-9_\-]{3,32}"
              title="3–32 letters, digits, underscores, or dashes"
              minLength={3}
              maxLength={32}
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={10}
              maxLength={128}
              aria-describedby={mode === 'login' ? undefined : 'password-help'}
            />
            {mode !== 'login' && (
              <p id="password-help" className="hint">
                Use at least 10 characters.
              </p>
            )}
          </div>
          {mode === 'setup' && (
            <div className="field">
              <label htmlFor="public-url">Public URL</label>
              <input
                id="public-url"
                name="publicUrl"
                type="url"
                required
                defaultValue={state.publicUrl}
              />
            </div>
          )}
          {action.error && <p role="alert">{action.error.message}</p>}
          <button className="button">{action.isPending ? 'Please wait…' : submit}</button>
        </fieldset>
      </form>
      {mode === 'login' && state.allowSignups && (
        <Link className="account-link" to="/register">
          Create an account
        </Link>
      )}
      {mode === 'register' && (
        <Link className="account-link" to="/login">
          Back to sign in
        </Link>
      )}
    </section>
  )
}
