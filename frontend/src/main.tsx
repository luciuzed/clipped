import { ThemeSwitch } from './ThemeSwitch'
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
import type { Viewer } from '@clipped/shared/types'
import { Account } from './Account'
import { Editor } from './Editor'
import { GroupManager, Groups, PublicGroupPage } from './Groups'
import { Landing } from './Landing'
import { Library } from './Library'
import { Settings } from './Settings'
import { WatchPage } from './WatchPage'
import { request, workspace } from './client'
import './style.css'

function Brand({ fullPage }: { fullPage: boolean }) {
  const wordmark = <img src="/wordmark.svg" alt="" width="85" height="30" />
  return fullPage ? (
    <a href="/" className="brand" aria-label="Clipped home">
      {wordmark}
    </a>
  ) : (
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
  const entry = state?.needsSetup ? '/setup' : '/login'

  if (welcome || (home && state && !state.needsSetup && !user)) {
    return <Landing state={state} themeControl={<ThemeSwitch />} />
  }

  return (
    <>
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
      {publicPage ? (
        <main className="watch-page">
          {logout.error && <p role="alert">{logout.error.message}</p>}
          {watchSlug ? (
            <WatchPage slug={watchSlug} viewerKey={user?.id ?? 'guest'} />
          ) : (
            groupSlug && <PublicGroupPage slug={groupSlug} />
          )}
        </main>
      ) : (
        <div className={user ? 'workspace-shell' : undefined}>
          {user && <Sidebar role={user.role} />}
          <main>
            {logout.error && <p role="alert">{logout.error.message}</p>}
            {query.isError ? (
              <section className="panel account">
                <title>Workspace unavailable | Clipped</title>
                <h1>Workspace unavailable</h1>
                <p role="alert">{query.error.message}</p>
                <button className="button" onClick={() => query.refetch()}>
                  Try again
                </button>
              </section>
            ) : !state ? (
              <p className="account" role="status">
                Opening workspace…
              </p>
            ) : (
              <Routes>
                <Route
                  path="/"
                  element={
                    user ? (
                      <Library key={user.id} viewerId={user.id} publicUrl={state.publicUrl} />
                    ) : (
                      <Navigate to={entry} replace />
                    )
                  }
                />
                <Route
                  path="/groups"
                  element={
                    user ? <Groups key={user.id} viewerId={user.id} /> : <Navigate to={entry} replace />
                  }
                />
                <Route
                  path="/groups/:id"
                  element={
                    user ? (
                      <GroupManager key={user.id} viewerId={user.id} publicUrl={state.publicUrl} />
                    ) : (
                      <Navigate to={entry} replace />
                    )
                  }
                />
                <Route
                  path="/videos/:id/edit"
                  element={
                    user ? <Editor key={user.id} viewerId={user.id} /> : <Navigate to={entry} replace />
                  }
                />
                <Route
                  path="/setup"
                  element={
                    state.needsSetup ? (
                      <Account key="setup" mode="setup" state={state} />
                    ) : (
                      <Navigate to="/" replace />
                    )
                  }
                />
                <Route
                  path="/login"
                  element={
                    user || state.needsSetup ? (
                      <Navigate to="/" replace />
                    ) : (
                      <Account key="login" mode="login" state={state} />
                    )
                  }
                />
                <Route
                  path="/register"
                  element={
                    user || state.needsSetup || !state.allowSignups ? (
                      <Navigate to="/" replace />
                    ) : (
                      <Account key="register" mode="register" state={state} />
                    )
                  }
                />
                <Route
                  path="/settings"
                  element={
                    user?.role === 'admin' ? <Settings state={state} /> : <Navigate to="/" replace />
                  }
                />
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
            )}
          </main>
        </div>
      )}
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
