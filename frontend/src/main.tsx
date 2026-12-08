import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useMatch } from 'react-router-dom'
import { Film, Folder, LogOut, Settings2 } from 'lucide-react'
import type { Viewer, Workspace } from '@clipped/shared/types'
import { Account } from './Account'
import { Editor } from './Editor'
import { GroupManager, Groups, PublicGroupPage } from './Groups'
import { Landing } from './Landing'
import { Library } from './Library'
import { Settings } from './Settings'
import { ThemeSwitch } from './ThemeSwitch'
import { WatchPage } from './WatchPage'
import { request, workspace } from './client'
import './style.css'

function Brand({ fullPage }: { fullPage: boolean }) {
  const wordmark = <img src="/wordmark.svg" alt="" width="85" height="30" />
  if (fullPage) {
    return (
      <a href="/" className="brand" aria-label="Clipped home">
        {wordmark}
      </a>
    )
  }

  return (
    <Link to="/" className="brand" aria-label="Clipped home">
      {wordmark}
    </Link>
  )
}

function Sidebar({ role }: { role: Viewer['role'] }) {
  return (
    <aside className="workspace-sidebar">
      <nav className="workspace-nav" aria-label="Workspace">
        <NavLink to="/" end>
          <Film size={18} aria-hidden="true" />
          <span>Library</span>
        </NavLink>
        <NavLink to="/groups">
          <Folder size={18} aria-hidden="true" />
          <span>Groups</span>
        </NavLink>
        {role === 'admin' && (
          <NavLink to="/settings" aria-label="Workspace settings">
            <Settings2 size={18} aria-hidden="true" />
            <span>Settings</span>
          </NavLink>
        )}
      </nav>
    </aside>
  )
}

function WorkspaceRoutes({ state }: { state: Workspace }) {
  const { user, needsSetup, allowSignups, publicUrl } = state
  const home = <Navigate to="/" replace />
  const signIn = <Navigate to={needsSetup ? '/setup' : '/login'} replace />

  let setup = home
  let login = home
  let register = home
  if (needsSetup) {
    setup = <Account key="setup" mode="setup" state={state} />
  } else if (!user) {
    login = <Account key="login" mode="login" state={state} />
    if (allowSignups) register = <Account key="register" mode="register" state={state} />
  }

  let library = signIn
  let groups = signIn
  let group = signIn
  let editor = signIn
  let settings = home
  if (user) {
    library = <Library key={user.id} viewerId={user.id} publicUrl={publicUrl} />
    groups = <Groups key={user.id} viewerId={user.id} />
    group = <GroupManager key={user.id} viewerId={user.id} publicUrl={publicUrl} />
    editor = <Editor key={user.id} viewerId={user.id} />
    if (user.role === 'admin') settings = <Settings state={state} />
  }

  return (
    <Routes>
      <Route path="/" element={library} />
      <Route path="/groups" element={groups} />
      <Route path="/groups/:id" element={group} />
      <Route path="/videos/:id/edit" element={editor} />
      <Route path="/settings" element={settings} />
      <Route path="/setup" element={setup} />
      <Route path="/login" element={login} />
      <Route path="/register" element={register} />
      <Route
        path="*"
        element={
          <section className="panel account">
            <title>Page not found | Clipped</title>
            <meta name="description" content="This page could not be found in Clipped." />
            <h1>Page not found</h1>
            <Link to="/">Return to workspace</Link>
          </section>
        }
      />
    </Routes>
  )
}

function App() {
  const watchSlug = useMatch('/v/:slug')?.params.slug
  const groupSlug = useMatch('/g/:slug')?.params.slug
  const home = useMatch('/')
  const welcome = useMatch('/welcome')
  const publicPage = Boolean(watchSlug || groupSlug)
  const query = useQuery(workspace)
  const queries = useQueryClient()
  const logout = useMutation({
    mutationFn: () => request('logout', 'POST'),
    onSuccess: () => {
      queries.setQueryData(workspace.queryKey, (state) => state && { ...state, user: null })
      queries.removeQueries({ queryKey: ['videos'] })
      queries.removeQueries({ queryKey: ['groups'] })
      queries.removeQueries({ queryKey: ['clip-editor'] })
      queries.removeQueries({ queryKey: ['watch'] })
      return queries.invalidateQueries({ queryKey: workspace.queryKey })
    },
  })
  const state = query.data
  const user = state?.user
  const logoutError = logout.error && <p role="alert">{logout.error.message}</p>

  function workspaceContent() {
    if (query.isError) {
      return (
        <section className="panel account">
          <title>Workspace unavailable | Clipped</title>
          <h1>Workspace unavailable</h1>
          <p role="alert">{query.error.message}</p>
          <button className="button" onClick={() => query.refetch()}>
            Try again
          </button>
        </section>
      )
    }

    if (!state)
      return (
        <p className="account" role="status">
          Opening workspace…
        </p>
      )
    return <WorkspaceRoutes state={state} />
  }

  if (welcome || (home && state && !state.needsSetup && !user)) {
    return <Landing state={state} themeControl={<ThemeSwitch />} />
  }

  const header = (
    <header className="site-header">
      <div className="bar">
        <Brand fullPage={publicPage} />
        <div className="account-controls">
          {user && (
            <button
              type="button"
              className="icon-button"
              aria-label="Sign out"
              title="Sign out"
              disabled={logout.isPending}
              onClick={() => logout.mutate()}
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          )}
          <ThemeSwitch />
        </div>
      </div>
    </header>
  )

  if (publicPage) {
    return (
      <>
        {header}
        <main className="watch-page">
          {logoutError}
          {watchSlug && <WatchPage slug={watchSlug} viewerKey={user?.id ?? 'guest'} />}
          {groupSlug && <PublicGroupPage slug={groupSlug} />}
        </main>
      </>
    )
  }

  return (
    <>
      {header}
      <div className={user ? 'workspace-shell' : undefined}>
        {user && <Sidebar role={user.role} />}
        <main>
          {logoutError}
          {workspaceContent()}
        </main>
      </div>
    </>
  )
}

const client = new QueryClient()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
