import { useEffect, useState } from 'react'
import Link from './Link'
import Segmented from './Segmented'

const THEMES = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]

const savedTheme = () => {
  try { return localStorage.getItem('theme') ?? 'auto' } catch { return 'auto' }
}

function applyTheme(theme) {
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.dataset.theme = theme
}

function ThemeChoice() {
  const [theme, setTheme] = useState(savedTheme)
  const choose = t => {
    setTheme(t)
    applyTheme(t)
    try { localStorage.setItem('theme', t) } catch { /* private mode: lasts until reload */ }
  }
  return <Segmented label="Color theme" options={THEMES} value={theme} onChange={choose} />
}

/** Page frame. `title` names the browser tab, `section` marks the current menu link. */
export default function Layout({ title, section, children }) {
  useEffect(() => { document.title = title }, [title])

  const current = name => (name === section ? 'page' : undefined)
  return (
    <>
      <a className="skip" href="#content">Skip to content</a>
      <header className="menu">
        <nav aria-label="Main">
          <strong>SentimentDash</strong>
          <Link to="/" aria-current={current('today')}>Today</Link>
          <Link to="/stock/SPY" aria-current={current('stock')}>Stocks</Link>
          <Link to="/track-record" aria-current={current('record')}>Track record</Link>
          <Link to="/how-it-works" aria-current={current('how')}>How it works</Link>
        </nav>
      </header>
      <main id="content" className="page">{children}</main>
      <footer className="foot row between">
        <p className="small muted">A data project by <a href="https://shanksoff.com">Shashank Sangepu</a>. Not financial advice.</p>
        <ThemeChoice />
      </footer>
    </>
  )
}
