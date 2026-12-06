import { StrictMode, useState } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { Film, LogOut, Moon, Settings2, Sun } from 'lucide-react'
import type { Viewer, Workspace } from '@clipped/shared/types'
import { Account } from './Account'
import { request, workspace } from './client'
import './style.css'

function Brand() {
  return <Link to="/" className="brand" aria-label="Clipped home">
    <img src="/wordmark.svg" alt="" width="85" height="30"/>
  </Link>
}

function Sidebar({ role }: { role: Viewer['role'] }) {
  return <aside className="workspace-sidebar">
    <nav className="workspace-nav" aria-label="Workspace">
      <NavLink to="/" end>
        <Film size={18} aria-hidden="true"/><span>Library</span>
      </NavLink>
      {role === 'admin' && <NavLink to="/settings" aria-label="Workspace settings">
        <Settings2 size={18} aria-hidden="true"/><span>Settings</span>
      </NavLink>}
    </nav>
  </aside>
}

function ThemeSwitch() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme !== 'light')

  function toggle() {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    setDark(!dark)
    try { localStorage.setItem('clipped-theme', theme) } catch { /* The current page already uses the new theme. */ }
  }

  const label = dark ? 'Use light mode' : 'Use dark mode'
  return <button type="button" className="icon-button" aria-label={label} title={label} onClick={toggle}>
    {dark ? <Sun size={19} aria-hidden="true"/> : <Moon size={19} aria-hidden="true"/>}
  </button>
}

function Settings({ state }: { state: Workspace }) {
  const queries = useQueryClient()
  const save = useMutation({
    mutationFn: (input: { publicUrl: string; allowSignups: boolean }) => request('settings', 'PATCH', input),
    onSuccess: () => queries.invalidateQueries({ queryKey: workspace.queryKey }),
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    save.mutate({ publicUrl: String(fields.get('publicUrl')), allowSignups: fields.has('allowSignups') })
  }

  return <section className="settings">
    <title>Workspace settings | Clipped</title>
    <meta name="description" content="Manage the Clipped workspace address and account registration."/>
    <h1>Workspace settings</h1>
    <form className="panel" onSubmit={submit}>
      <fieldset disabled={save.isPending} onChange={() => save.reset()}>
        <div className="field">
          <label htmlFor="public-url">Public URL</label>
          <input id="public-url" type="url" name="publicUrl" required defaultValue={state.publicUrl} aria-describedby="public-url-help"/>
          <p className="hint" id="public-url-help">The address used in shared video links.</p>
        </div>
        <label className="checkbox">
          <input type="checkbox" name="allowSignups" defaultChecked={state.allowSignups}/>
          Allow new sign-ups
        </label>
        {save.error && <p role="alert">{save.error.message}</p>}
        <div className="form-actions">
          <button className="button">{save.isPending ? 'Saving…' : 'Save changes'}</button>
          {save.isSuccess && <p role="status">Changes saved.</p>}
        </div>
      </fieldset>
    </form>
  </section>
}

function Library() {
  return <section>
    <title>Your clip library | Clipped</title>
    <meta name="description" content="Your personal library of videos in Clipped."/>
    <h1>Your clip library</h1>
    <div className="library-empty">
      <span className="library-icon"><Film size={24} aria-hidden="true"/></span>
      <h2>No clips yet</h2>
      <p>Video uploads arrive in Part 2.</p>
    </div>
  </section>
}

function App() {
  const query = useQuery(workspace)
  const queries = useQueryClient()
  const logout = useMutation({
    mutationFn: () => request('logout', 'POST'),
    onSuccess: () => queries.invalidateQueries({ queryKey: workspace.queryKey }),
  })
  const state = query.data
  const user = state?.user
  const entry = state?.needsSetup ? '/setup' : '/login'

  return <>
    <header className="site-header">
      <div className="bar">
        <Brand/>
        <div className="account-controls">
          {user && <button type="button" className="icon-button" aria-label="Sign out" title="Sign out" disabled={logout.isPending} onClick={() => logout.mutate()}>
            <LogOut size={18} aria-hidden="true"/>
          </button>}
          <ThemeSwitch/>
        </div>
      </div>
    </header>
    <div className={user ? 'workspace-shell' : undefined}>
      {user && <Sidebar role={user.role}/>}
      <main>
        {logout.error && <p role="alert">{logout.error.message}</p>}
        {query.isError ? <section className="panel account">
          <title>Workspace unavailable | Clipped</title>
          <h1>Workspace unavailable</h1>
          <p role="alert">{query.error.message}</p>
          <button className="button" onClick={() => query.refetch()}>Try again</button>
        </section> : !state ? <p className="account" role="status">Opening workspace…</p> :
          <Routes>
            <Route path="/" element={user ? <Library/> : <Navigate to={entry} replace/>}/>
            <Route path="/setup" element={state.needsSetup ? <Account key="setup" mode="setup" state={state}/> : <Navigate to="/" replace/>}/>
            <Route path="/login" element={user || state.needsSetup ? <Navigate to="/" replace/> : <Account key="login" mode="login" state={state}/>}/>
            <Route path="/register" element={user || state.needsSetup || !state.allowSignups ? <Navigate to="/" replace/> : <Account key="register" mode="register" state={state}/>}/>
            <Route path="/settings" element={user?.role === 'admin' ? <Settings state={state}/> : <Navigate to="/" replace/>}/>
            <Route path="*" element={<section className="panel account">
              <title>Page not found | Clipped</title>
              <meta name="description" content="This page could not be found in Clipped."/>
              <h1>Page not found</h1>
              <Link to="/">Return to workspace</Link>
            </section>}/>
          </Routes>}
      </main>
    </div>
  </>
}

const client = new QueryClient()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter><App/></BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
