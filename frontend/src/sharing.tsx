import { useRef, useState } from 'react'
import { Check, Link2 } from 'lucide-react'

export function CopyLinkButton({ href }: { href: string }) {
  const text = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<{ href: string; status: 'copied' | 'manual' }>()
  const status = result?.href === href ? result.status : undefined

  async function copy(button: HTMLButtonElement) {
    if (navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(href)
        setResult({ href, status: 'copied' })
        return
      } catch {
        // The browser may deny clipboard access even on HTTPS.
      }
    }
    const field = text.current
    if (!field) return
    field.focus()
    field.select()
    try {
      if (document.execCommand('copy')) {
        button.focus()
        setResult({ href, status: 'copied' })
        return
      }
    } catch {
      // Keep the URL selected for manual copying.
    }
    setResult({ href, status: 'manual' })
  }

  return (
    <div className="share-action">
      <button type="button" className="button" onClick={(event) => void copy(event.currentTarget)}>
        {status === 'copied' ? (
          <>
            <Check size={16} aria-hidden="true" /> Copied
          </>
        ) : (
          <>
            <Link2 size={16} aria-hidden="true" /> Copy link
          </>
        )}
      </button>
      {status === 'manual' && (
        <p className="hint">The browser blocked clipboard access. Copy the selected link.</p>
      )}
      <input
        ref={text}
        className={status === 'manual' ? undefined : 'sr-only'}
        aria-label="Share link"
        readOnly
        value={href}
        tabIndex={status === 'manual' ? 0 : -1}
        onFocus={(event) => event.currentTarget.select()}
      />
      <span className="sr-only" role="status">
        {status === 'copied' ? 'Link copied.' : ''}
      </span>
    </div>
  )
}
