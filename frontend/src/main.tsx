import { LibraryPreview } from './Landing'
import { ThemeSwitch } from './ThemeSwitch'
import { createRoot } from 'react-dom/client'
import './style.css'
createRoot(document.getElementById('root')!).render(
  <>
    <header className="site-header">
      <div className="bar">
        <img src="/wordmark.svg" alt="Clipped" width="112" />
        <ThemeSwitch />
      </div>
    </header>
    <main>
      <h1>Your clips. Your server.</h1>
      <LibraryPreview />
    </main>
  </>,
)
