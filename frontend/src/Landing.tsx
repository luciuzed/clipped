import { Check, Film, Folder, Mountain } from 'lucide-react'
import './landing.css'
export function LibraryPreview() {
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
