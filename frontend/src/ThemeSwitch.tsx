import { useState } from 'react'
import { Moon, Sun } from 'lucide-react'
export function ThemeSwitch() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme !== 'light')

  function toggle() {
    const theme = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = theme
    setDark(!dark)
    try {
      localStorage.setItem('clipped-theme', theme)
    } catch {
      /* The current page already uses the new theme. */
    }
  }

  const label = dark ? 'Use light mode' : 'Use dark mode'
  return (
    <button type="button" className="icon-button" aria-label={label} title={label} onClick={toggle}>
      {dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
    </button>
  )
}
