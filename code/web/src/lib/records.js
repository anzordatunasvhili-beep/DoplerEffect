/**
 * Local "records" of analysed recordings. Stored in this browser only (localStorage);
 * the audio itself is never stored or uploaded.
 */
const KEY = 'doppler-lab.records.v1'
const MAX_RECORDS = 25

export function loadRecords() {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? JSON.parse(raw) : []
  } catch {
    return []
  }
}

export function saveRecords(records) {
  const list = records.slice(0, MAX_RECORDS)
  // if storage is full, keep full detail only for the newest `keep` records
  for (const keep of [list.length, 8, 3, 0]) {
    try {
      const slim = list.map((r, i) => (i < keep || !r.result ? r : { ...r, result: stripHeavy(r.result) }))
      localStorage.setItem(KEY, JSON.stringify(slim))
      return true
    } catch {
      /* try a lighter version */
    }
  }
  return false
}

export function stripHeavy(result) {
  // eslint-disable-next-line no-unused-vars
  const { spectrogram, trackRaw, ...rest } = result
  return rest
}

/** Records keep a light copy of the result; the spectrogram grid is quantised to bytes. */
export function compactResult(result) {
  const r = { ...result }
  if (r.spectrogram) r.spectrogram = { ...r.spectrogram, values: r.spectrogram.values.map((v) => Math.round(v * 255) / 255) }
  const round = (a, d) => a.map((v) => Math.round(v * 10 ** d) / 10 ** d)
  r.times = round(r.times, 4)
  r.track = round(r.track, 3)
  r.dfdt = round(r.dfdt, 3)
  delete r.trackRaw
  return r
}

export function recordsToCsv(records) {
  const head = ['file', 'analysed_at', 'duration_s', 'fs', 'speed_kmh', 'fa_hz', 'fr_hz', 'f0_hz', 't_pass_s', 'distance_m', 'kappa', 'reference_kmh', 'error_pct']
  const rows = records.filter((r) => r.result).map((r) => {
    const x = r.result
    const err = r.referenceKmh ? ((x.vKmh - r.referenceKmh) / r.referenceKmh) * 100 : ''
    return [r.name, r.createdAt, x.duration?.toFixed(2), x.fs, x.vKmh.toFixed(3), x.fa.toFixed(3), x.fr.toFixed(3), x.f0.toFixed(3),
      x.tPass.toFixed(3), Number.isFinite(x.dEst) ? x.dEst.toFixed(2) : '', x.kappa.toFixed(2), r.referenceKmh ?? '', err === '' ? '' : err.toFixed(2)]
  })
  return [head, ...rows].map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n')
}

export function downloadBlob(content, filename, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
