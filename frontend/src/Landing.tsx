import type { ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  Film,
  Folder,
  Link2,
  Mountain,
  Scissors,
  Upload,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Workspace } from '@clipped/shared/types'
import './landing.css'

const features = [
  {
    Icon: Upload,
    title: 'Pick up where you left off',
    description:
      'Resume an interrupted upload. Clipped prepares your video for playback in the background.',
  },
  {
    Icon: Scissors,
    title: 'Make the cut',
    description: 'Trim, split, crop, or add audio in your browser. Your original upload stays intact.',
  },
  {
    Icon: Link2,
    title: 'Share on your terms',
    description:
      'Keep a clip private or send a watch link. People with the link can watch without an account.',
  },
]

function LibraryPreview() {
  return (
    <figure className="landing-preview" aria-label="Clipped library preview with sample clips">
      <figcaption>
        <span>
          <Film size={17} aria-hidden="true" /> Library preview
        </span>
        <span className="landing-preview-label">Sample clips</span>
      </figcaption>
      <div className="landing-preview-body">
        <div className="landing-preview-sidebar" aria-hidden="true">
          <span>
            <Film size={15} /> Library
          </span>
          <span>
            <Folder size={15} /> Groups
          </span>
        </div>
        <div className="landing-preview-library">
          <p className="landing-preview-heading">Your clip library</p>
          <div className="landing-preview-clips">
            <div className="landing-preview-clip">
              <div className="landing-preview-poster">
                <Mountain size={42} strokeWidth={1.1} aria-hidden="true" />
                <span>0:42</span>
              </div>
              <div className="landing-preview-details">
                <strong>Coast at dusk</strong>
                <span>
                  <Check size={13} aria-hidden="true" /> Ready to share
                </span>
              </div>
            </div>
            <div className="landing-preview-clip">
              <div className="landing-preview-poster landing-preview-film">
                <Film size={37} strokeWidth={1.1} aria-hidden="true" />
                <span>1:08</span>
              </div>
              <div className="landing-preview-details">
                <strong>Studio take</strong>
                <span>Private</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </figure>
  )
}

export function Landing({ state, themeControl }: { state?: Workspace; themeControl: ReactNode }) {
  let entry = { path: '/login', label: 'Sign in' }
  if (state?.user) entry = { path: '/', label: 'Open library' }
  else if (state?.needsSetup) entry = { path: '/setup', label: 'Set up workspace' }
  let primary = entry
  if (state?.allowSignups && !state.needsSetup && !state.user) {
    primary = { path: '/register', label: 'Create account' }
  }

  return (
    <div className="landing">
      <title>Clipped | Your clips. Your server.</title>
      <meta
        name="description"
        content="Upload, edit, organize, and share video clips from your own server with Clipped."
      />
      <header className="landing-header" id="top">
        <div className="landing-width landing-bar">
          <a href="#top" className="brand" aria-label="Clipped home">
            <img src="/wordmark.svg" alt="" width="112" height="40" />
          </a>
          <nav aria-label="Explore Clipped">
            <a href="#features">Features</a>
            <a href="#how-it-works">How it works</a>
          </nav>
          <div className="landing-account">
            {themeControl}
            <Link className="landing-header-link" to={entry.path}>
              {entry.label}
            </Link>
          </div>
        </div>
      </header>
      <main className="landing-width landing-main">
        <section className="landing-hero" aria-labelledby="landing-title">
          <div className="landing-intro">
            <h1 id="landing-title">
              Your clips.
              <br />
              Your server.
            </h1>
            <p className="landing-lede">
              Upload, edit, and organize your videos in one place. When a clip is ready, send a link
              straight to the player.
            </p>
            <div className="landing-cta">
              <Link to={primary.path} className="button">
                {primary.label}
                <ArrowUpRight size={18} aria-hidden="true" />
              </Link>
              <a href="#how-it-works" className="landing-secondary-link">
                See how it works
                <ArrowDown size={16} aria-hidden="true" />
              </a>
            </div>
          </div>
          <LibraryPreview />
        </section>

        <section className="landing-features" id="features" aria-label="Features">
          {features.map(({ Icon, title, description }) => (
            <article key={title}>
              <Icon size={22} aria-hidden="true" />
              <h2>{title}</h2>
              <p>{description}</p>
            </article>
          ))}
        </section>

        <section className="landing-workflow" id="how-it-works" aria-labelledby="landing-workflow-title">
          <h2 id="landing-workflow-title">
            From upload
            <br />
            to watch link.
          </h2>
          <ol>
            <li>
              <strong>Upload a clip</strong>
              <p>Drop in a video and add a title and description while it transfers.</p>
            </li>
            <li>
              <strong>Edit or organize</strong>
              <p>Cut the video to what you want to show, or add it to a group with related clips.</p>
            </li>
            <li>
              <strong>Copy the link</strong>
              <p>Choose who can watch and share the link when the clip is ready.</p>
            </li>
          </ol>
        </section>
      </main>
      <footer className="landing-width landing-footer">
        <a className="brand" href="#top" aria-label="Back to top">
          <img src="/wordmark.svg" alt="" width="85" height="30" />
        </a>
        <Link to={entry.path}>{entry.label}</Link>
      </footer>
    </div>
  )
}
