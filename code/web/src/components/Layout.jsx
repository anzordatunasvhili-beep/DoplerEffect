import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useEffect } from 'react'
import { Icon } from './ui.jsx'

const NAV = [
  { to: '/', label: 'Dashboard', icon: 'monitoring' },
  { to: '/analyze', label: 'Analyzer', icon: 'graphic_eq' },
  { to: '/method', label: 'Method', icon: 'function' },
]

export default function Layout() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-white/5 bg-ink-950/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <NavLink to="/" className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-amber/15 text-amber">
              <Icon name="speed" size={20} />
            </span>
            <span className="leading-tight">
              <span className="block text-sm font-semibold tracking-wide text-ink-100">Doppler Speed Lab</span>
              <span className="hidden text-[10px] uppercase tracking-[0.18em] text-ink-400 sm:block">Numerical Programming · Project 1</span>
            </span>
          </NavLink>
          <nav className="flex items-center gap-1">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to} end={n.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm transition ${
                    isActive ? 'bg-ink-800 text-amber' : 'text-ink-300 hover:text-ink-100'
                  }`}>
                <Icon name={n.icon} size={18} />
                <span className="hidden sm:inline">{n.label}</span>
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
      <footer className="mx-auto max-w-7xl px-4 pb-10 pt-4 text-xs text-ink-400 sm:px-6">
        All processing runs in your browser — recordings never leave your device.
      </footer>
    </div>
  )
}
