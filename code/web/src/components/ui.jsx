/** Small presentational building blocks shared by all pages. */

export function Icon({ name, className = '', size = 20 }) {
  return (
    <span className={`material-symbols-outlined ${className}`} style={{ fontSize: size }} aria-hidden="true">
      {name}
    </span>
  )
}

export function Panel({ title, icon, right, children, className = '', bodyClass = 'p-5' }) {
  return (
    <section className={`panel ${className}`}>
      {(title || right) && (
        <header className="flex items-center justify-between gap-3 border-b border-white/5 px-5 py-3">
          <div className="flex items-center gap-2 text-ink-100">
            {icon && <Icon name={icon} size={18} className="text-amber" />}
            <h2 className="text-sm font-medium tracking-wide">{title}</h2>
          </div>
          {right}
        </header>
      )}
      <div className={bodyClass}>{children}</div>
    </section>
  )
}

/** Big arc gauge (like an AQI dial). value/max fill an open 270° arc. */
export function ArcGauge({ value, max, label, sub, unit, color = 'var(--color-amber)', size = 168, decimals = 1 }) {
  const r = 62, cx = 80, cy = 80, sweep = 270
  const frac = Math.max(0, Math.min(1, (value ?? 0) / max))
  const polar = (deg) => {
    const a = ((deg - 225) * Math.PI) / 180
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)]
  }
  const arc = (from, to) => {
    const [x0, y0] = polar(from), [x1, y1] = polar(to)
    return `M ${x0} ${y0} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1} ${y1}`
  }
  const end = Math.max(0.01, sweep * frac)
  const [kx, ky] = polar(end)
  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 160 160" width={size} height={size} role="img" aria-label={`${label}: ${value}`}>
        <path d={arc(0, sweep)} stroke="#2e3447" strokeWidth="5" fill="none" strokeLinecap="round" />
        <path d={arc(0, end)} stroke={color} strokeWidth="5" fill="none" strokeLinecap="round" />
        <circle cx={kx} cy={ky} r="4.5" fill="#12141c" stroke={color} strokeWidth="2" />
        <text x="80" y="82" textAnchor="middle" className="num" fill="#e6e8ef" fontSize="30" fontWeight="300">
          {value == null || Number.isNaN(value) ? '—' : value.toFixed(decimals)}
        </text>
        <text x="80" y="104" textAnchor="middle" fill="#98a0b6" fontSize="10" letterSpacing="2">{unit}</text>
      </svg>
      <div className="-mt-3 text-center">
        <div className="text-sm text-ink-100">{label}</div>
        {sub && <div className="label mt-0.5">{sub}</div>}
      </div>
    </div>
  )
}

/** Small circular percentage ring. */
export function MiniRing({ value, max = 100, label, unit = '', color = 'var(--color-amber)', decimals = 0 }) {
  const r = 22, c = 2 * Math.PI * r
  const frac = Math.max(0, Math.min(1, (value ?? 0) / max))
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      <svg viewBox="0 0 56 56" width="70" height="70">
        <circle cx="28" cy="28" r={r} stroke="#2e3447" strokeWidth="3" fill="none" />
        <circle cx="28" cy="28" r={r} stroke={color} strokeWidth="3" fill="none" strokeLinecap="round"
          strokeDasharray={`${c * frac} ${c}`} transform="rotate(-90 28 28)" />
        <text x="28" y="32" textAnchor="middle" className="num" fill="#e6e8ef" fontSize="12">
          {value == null || Number.isNaN(value) ? '—' : value.toFixed(decimals)}
        </text>
      </svg>
      <div className="max-w-[9rem] text-[11px] leading-tight text-ink-300">{label}</div>
      {unit && <div className="label -mt-1">{unit}</div>}
    </div>
  )
}

/** Octagon badge (like an "integrated grade" emblem). */
export function OctaBadge({ value, label }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative grid h-28 w-28 place-items-center">
        <svg viewBox="0 0 100 100" className="absolute inset-0">
          <defs>
            <linearGradient id="oct" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#3d4459" />
              <stop offset="1" stopColor="#1d2130" />
            </linearGradient>
          </defs>
          <polygon points="30,4 70,4 96,30 96,70 70,96 30,96 4,70 4,30" fill="url(#oct)" stroke="#6f7891" strokeOpacity=".5" />
        </svg>
        <span className="relative num text-4xl font-light text-ink-100">{value}</span>
      </div>
      <div className="text-xs uppercase tracking-[0.2em] text-ink-200">{label}</div>
    </div>
  )
}

/** Horizontal two-tone bars (value vs reference). */
export function BarRow({ label, a, b, max, aLabel, bLabel, fmt = (v) => v.toFixed(2) }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-ink-200">• {label}</span>
        <span className="num space-x-4">
          <span className="text-amber" title={aLabel}>{fmt(a)}</span>
          {b != null && <span className="text-ink-200" title={bLabel}>{fmt(b)}</span>}
        </span>
      </div>
      <div className="h-[3px] rounded bg-ink-700"><div className="h-full rounded bg-amber" style={{ width: `${Math.min(100, (a / max) * 100)}%` }} /></div>
      {b != null && <div className="h-[3px] rounded bg-ink-700"><div className="h-full rounded bg-lilac" style={{ width: `${Math.min(100, (b / max) * 100)}%` }} /></div>}
    </div>
  )
}

export function Stat({ label, value, unit, accent, hint }) {
  return (
    <div className="rounded-lg border border-white/5 bg-ink-950/40 px-4 py-3">
      <div className="label">{label}</div>
      <div className={`num mt-1 text-xl font-light ${accent ? 'text-amber' : 'text-ink-100'}`}>
        {value}
        {unit && <span className="ml-1 text-xs text-ink-400">{unit}</span>}
      </div>
      {hint && <div className="mt-0.5 text-[11px] text-ink-400">{hint}</div>}
    </div>
  )
}

export function Progress({ value }) {
  return (
    <div className="h-1 w-full overflow-hidden rounded bg-ink-700">
      <div className="h-full bg-amber transition-[width] duration-200" style={{ width: `${Math.round(value * 100)}%` }} />
    </div>
  )
}
