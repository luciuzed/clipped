import { createRoot } from 'react-dom/client'
import { Landing } from './Landing'
import { ThemeSwitch } from './ThemeSwitch'
import './style.css'

createRoot(document.getElementById('root')!).render(<Landing themeControl={<ThemeSwitch />} />)
