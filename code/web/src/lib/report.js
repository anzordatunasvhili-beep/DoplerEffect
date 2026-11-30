/**
 * PDF reports generated client-side with jsPDF (vector plots drawn directly).
 * Standard PDF fonts are Latin-1 only, so Greek letters are spelled out.
 */
import { jsPDF } from 'jspdf'

const C = { ink: [24, 27, 38], text: [40, 44, 56], mute: [110, 118, 140], amber: [222, 140, 10], lilac: [98, 104, 190], coral: [210, 70, 62], teal: [30, 150, 135], grid: [225, 228, 235] }
const M = 16 // page margin [mm]

function fmt(v, d = 3) {
  if (v == null || Number.isNaN(v)) return '-'
  if (!Number.isFinite(v)) return 'inf'
  return Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0) ? v.toExponential(2) : v.toFixed(d)
}

class Doc {
  constructor(title, subtitle) {
    this.pdf = new jsPDF({ unit: 'mm', format: 'a4' })
    this.W = this.pdf.internal.pageSize.getWidth()
    this.H = this.pdf.internal.pageSize.getHeight()
    this.title = title
    this.y = M
    const p = this.pdf
    p.setFillColor(...C.ink)
    p.rect(0, 0, this.W, 30, 'F')
    p.setFillColor(...C.amber)
    p.rect(0, 30, this.W, 1.2, 'F')
    p.setTextColor(255, 255, 255)
    p.setFont('helvetica', 'bold').setFontSize(17)
    p.text(title, M, 15)
    p.setFont('helvetica', 'normal').setFontSize(9).setTextColor(190, 195, 210)
    p.text(subtitle, M, 22)
    p.text(new Date().toLocaleString(), this.W - M, 22, { align: 'right' })
    this.y = 40
  }
  ensure(h) {
    if (this.y + h > this.H - 16) { this.pdf.addPage(); this.y = M }
  }
  heading(t) {
    this.ensure(14)
    const p = this.pdf
    p.setFont('helvetica', 'bold').setFontSize(11.5).setTextColor(...C.ink)
    p.text(t, M, this.y + 4)
    p.setDrawColor(...C.amber).setLineWidth(0.6)
    p.line(M, this.y + 6.2, M + 12, this.y + 6.2)
    this.y += 11
  }
  para(t, size = 9.3) {
    const p = this.pdf
    p.setFont('helvetica', 'normal').setFontSize(size).setTextColor(...C.text)
    const lines = p.splitTextToSize(t, this.W - 2 * M)
    this.ensure(lines.length * size * 0.42 + 2)
    p.text(lines, M, this.y + 3)
    this.y += lines.length * size * 0.42 + 3
  }
  table(head, rows, widths) {
    const p = this.pdf, rowH = 6.2
    const total = widths.reduce((a, b) => a + b, 0), scale = (this.W - 2 * M) / total
    const ws = widths.map((w) => w * scale)
    this.ensure(rowH * (rows.length + 1) + 3)
    let x = M
    p.setFillColor(238, 240, 245).rect(M, this.y, this.W - 2 * M, rowH, 'F')
    p.setFont('helvetica', 'bold').setFontSize(8.3).setTextColor(...C.ink)
    head.forEach((h, i) => { p.text(String(h), x + 2, this.y + 4.2); x += ws[i] })
    this.y += rowH
    p.setFont('helvetica', 'normal').setTextColor(...C.text)
    rows.forEach((r, ri) => {
      if (ri % 2) p.setFillColor(248, 249, 251).rect(M, this.y, this.W - 2 * M, rowH, 'F')
      x = M
      r.forEach((c, i) => { p.text(String(c), x + 2, this.y + 4.2); x += ws[i] })
      this.y += rowH
    })
    this.y += 4
  }
  kv(pairs, cols = 2) {
    const p = this.pdf, colW = (this.W - 2 * M) / cols, rowH = 10.5
    const rows = Math.ceil(pairs.length / cols)
    this.ensure(rows * rowH + 2)
    pairs.forEach(([k, v, accent], i) => {
      const cx = M + (i % cols) * colW, cy = this.y + Math.floor(i / cols) * rowH
      p.setFont('helvetica', 'normal').setFontSize(7.2).setTextColor(...C.mute)
      p.text(k.toUpperCase(), cx, cy + 3)
      p.setFont('helvetica', accent ? 'bold' : 'normal').setFontSize(11).setTextColor(...(accent ? C.amber : C.ink))
      p.text(String(v), cx, cy + 8.3)
    })
    this.y += rows * rowH + 3
  }
  /** Vector line/scatter plot. series: [{x:[], y:[], color, dots, dash, name}] */
  plot({ series, xLabel, yLabel, logX = false, logY = false, h = 62, title, hLines = [] }) {
    const p = this.pdf
    this.ensure(h + 14)
    if (title) {
      p.setFont('helvetica', 'bold').setFontSize(8.8).setTextColor(...C.ink)
      p.text(title, M, this.y + 3)
      this.y += 6
    }
    const x0 = M + 13, y0 = this.y, w = this.W - 2 * M - 15, hh = h
    const tx = (v) => (logX ? Math.log10(v) : v), ty = (v) => (logY ? Math.log10(Math.max(v, 1e-30)) : v)
    const all = series.flatMap((s) => s.x.map((xv, i) => [tx(xv), ty(s.y[i])])).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b))
    hLines.forEach((hl) => all.push([all[0]?.[0] ?? 0, ty(hl.y)]))
    let [xmin, xmax] = [Math.min(...all.map((a) => a[0])), Math.max(...all.map((a) => a[0]))]
    let [ymin, ymax] = [Math.min(...all.map((a) => a[1])), Math.max(...all.map((a) => a[1]))]
    if (xmax === xmin) xmax += 1
    if (ymax === ymin) { ymax += 1; ymin -= 1 }
    const padY = (ymax - ymin) * 0.08
    ymin -= padY; ymax += padY
    if (logY) { ymin = Math.floor(ymin); ymax = Math.ceil(ymax) }
    const X = (v) => x0 + ((tx(v) - xmin) / (xmax - xmin)) * w
    const Y = (v) => y0 + hh - ((ty(v) - ymin) / (ymax - ymin)) * hh
    // grid + ticks
    p.setDrawColor(...C.grid).setLineWidth(0.2)
    p.setFont('helvetica', 'normal').setFontSize(6.8).setTextColor(...C.mute)
    const yt = logY ? range(ymin, ymax, Math.max(1, Math.ceil((ymax - ymin) / 7))) : niceTicks(ymin, ymax)
    yt.forEach((t) => {
      const yy = y0 + hh - ((t - ymin) / (ymax - ymin)) * hh
      p.line(x0, yy, x0 + w, yy)
      p.text(logY ? `1e${t}` : fmtTick(t), x0 - 1.5, yy + 1, { align: 'right' })
    })
    const xt = logX ? range(Math.ceil(xmin), Math.floor(xmax), 1) : niceTicks(xmin, xmax)
    xt.forEach((t) => {
      const xx = x0 + ((t - xmin) / (xmax - xmin)) * w
      p.line(xx, y0, xx, y0 + hh)
      p.text(logX ? fmtTick(10 ** t) : fmtTick(t), xx, y0 + hh + 3.6, { align: 'center' })
    })
    p.setDrawColor(...C.mute).setLineWidth(0.3).rect(x0, y0, w, hh)
    // horizontal reference lines
    hLines.forEach((hl) => {
      p.setDrawColor(...(hl.color || C.mute)).setLineWidth(0.3).setLineDashPattern([1.2, 1], 0)
      p.line(x0, Y(hl.y), x0 + w, Y(hl.y))
      p.setLineDashPattern([], 0)
    })
    // series
    series.forEach((s) => {
      p.setDrawColor(...s.color).setFillColor(...s.color).setLineWidth(s.width || 0.45)
      if (s.dash) p.setLineDashPattern([1.6, 1.2], 0)
      let prev = null
      s.x.forEach((xv, i) => {
        const yv = s.y[i]
        if (!Number.isFinite(tx(xv)) || !Number.isFinite(ty(yv))) { prev = null; return }
        const px = X(xv), py = Math.min(y0 + hh, Math.max(y0, Y(yv)))
        if (s.dots) p.circle(px, py, s.r || 0.55, 'F')
        else if (prev) p.line(prev[0], prev[1], px, py)
        prev = [px, py]
      })
      p.setLineDashPattern([], 0)
    })
    // labels + legend
    p.setFontSize(7.2).setTextColor(...C.mute)
    p.text(xLabel || '', x0 + w / 2, y0 + hh + 7.8, { align: 'center' })
    if (yLabel) p.text(yLabel, M + 1.5, y0 + hh / 2 + p.getTextWidth(yLabel) / 2, { angle: 90 })
    let lx = x0 + w
    ;[...series].reverse().filter((s) => s.name).forEach((s) => {
      const tw = p.getTextWidth(s.name)
      lx -= tw + 8
      p.setFillColor(...s.color).rect(lx, y0 - 3.2, 3.5, 1.4, 'F')
      p.setTextColor(...C.text).text(s.name, lx + 4.6, y0 - 1.9)
    })
    this.y += hh + 13
  }
  save(filename) {
    const n = this.pdf.getNumberOfPages()
    for (let i = 1; i <= n; i++) {
      this.pdf.setPage(i)
      this.pdf.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...C.mute)
      this.pdf.text(this.title, M, this.H - 8)
      this.pdf.text(`Page ${i} of ${n}`, this.W - M, this.H - 8, { align: 'right' })
    }
    this.pdf.save(filename)
  }
}

function range(a, b, s) { const r = []; for (let v = a; v <= b + 1e-9; v += s) r.push(v); return r }
function niceTicks(lo, hi, n = 5) {
  const span = hi - lo, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag
  return range(Math.ceil(lo / step) * step, hi, step)
}
function fmtTick(t) {
  const a = Math.abs(t)
  if (a === 0) return '0'
  if (a >= 1e4 || a < 1e-2) return t.toExponential(0)
  return Number(t.toPrecision(4)).toString()
}

const METHOD_TEXT =
  'Each short frame of the recording is transformed with a Hann-windowed FFT. The dominant spectral peak in the search band is ' +
  'refined to sub-bin accuracy with a parabola through the log-magnitudes of the three highest bins. The resulting frequency track ' +
  'f(t) is median-smoothed and differentiated with a central difference; the most negative slope marks the pass time. ' +
  'k-means (k = 2, Euclidean norm, k-means++ seeding) splits the frames, excluding the steep transition, into an approach cluster (fa) ' +
  'and a recede cluster (fr). These initialise a Levenberg-Marquardt least-squares fit of f(t) = M - H s / sqrt(s^2 + tau^2), whose ' +
  'asymptotes fa = M + H and fr = M - H give the speed v = c (fa - fr) / (fa + fr) independent of the unknown engine frequency, ' +
  'and the closest distance d = v tau.'

// ─────────────────────────── single-recording report ───────────────────────────
export function analysisReport(record) {
  const r = record.result
  const doc = new Doc('Pass-by Speed Analysis', `Recording: ${record.name}`)
  doc.heading('Result')
  const err = record.referenceKmh ? ((r.vKmh - record.referenceKmh) / record.referenceKmh) * 100 : null
  doc.kv([
    ['Estimated speed', `${fmt(r.vKmh, 2)} km/h`, true],
    ['Speed (SI)', `${fmt(r.vMps, 3)} m/s`],
    ['Approach frequency fa', `${fmt(r.fa, 3)} Hz`],
    ['Recede frequency fr', `${fmt(r.fr, 3)} Hz`],
    ['Source frequency f0', `${fmt(r.f0, 3)} Hz`],
    ['Pass time', `${fmt(r.tPass, 3)} s`],
    ['Closest distance (fit)', Number.isFinite(r.dEst) ? `${fmt(r.dEst, 2)} m` : '-'],
    ['Condition number kappa', `${fmt(r.kappa, 1)}`],
    ...(record.referenceKmh ? [['Reference speed', `${fmt(record.referenceKmh, 2)} km/h`], ['Relative error', `${fmt(err, 2)} %`, true]] : []),
  ], 2)
  doc.para(`Sensitivity: kappa = 4 fa fr / (fa^2 - fr^2) = ${fmt(r.kappa, 1)}, so a relative frequency error of 0.1 % can change the speed by up to ${fmt(r.kappa * 0.1, 2)} %. ` +
    `Speed of sound c = ${fmt(r.c, 2)} m/s at ${r.params.tempC} C; a 10 C temperature error changes v by about 1.7 %.`)
  if (r.kmeans) doc.para(`Clustering-only estimate (before least-squares refinement): fa = ${fmt(r.kmeans.fa, 2)} Hz, fr = ${fmt(r.kmeans.fr, 2)} Hz, v = ${fmt(r.kmeans.vKmh, 2)} km/h.` +
    (r.fit ? ` Fit: ${r.fit.iterations} LM iterations, RMS residual ${fmt(r.fit.rms, 3)} Hz.` : ''))
  if (r.warnings?.length) doc.para('Warnings: ' + r.warnings.join(' '))

  const app = r.labels.map((l, i) => (l === 0 ? i : -1)).filter((i) => i >= 0)
  const rec = r.labels.map((l, i) => (l === 1 ? i : -1)).filter((i) => i >= 0)
  const tr = r.labels.map((l, i) => (l === -1 ? i : -1)).filter((i) => i >= 0)
  const pick = (idx, a) => idx.map((i) => a[i])
  const series = [
    { name: 'approach', x: pick(app, r.times), y: pick(app, r.track), color: C.amber, dots: true },
    { name: 'recede', x: pick(rec, r.times), y: pick(rec, r.track), color: C.lilac, dots: true },
    { name: 'transition', x: pick(tr, r.times), y: pick(tr, r.track), color: C.mute, dots: true },
  ]
  if (r.fit) {
    const ts = r.times
    series.push({ name: 'LS fit', x: ts, y: ts.map((t) => { const s = t - r.fit.tc; return r.fit.M - (r.fit.H * s) / Math.sqrt(s * s + r.fit.tau ** 2) }), color: C.coral })
  }
  doc.plot({ title: 'Interpolated peak frequency and clusters', series, xLabel: 'time [s]', yLabel: 'frequency [Hz]',
    hLines: [{ y: r.fa, color: C.amber }, { y: r.fr, color: C.lilac }] })
  doc.plot({ title: 'Central-difference derivative df/dt', series: [{ name: 'df/dt', x: r.times, y: r.dfdt, color: C.coral }],
    xLabel: 'time [s]', yLabel: 'Hz/s', h: 46 })

  doc.heading('Parameters')
  const pp = r.params
  doc.table(['Parameter', 'Value', 'Parameter', 'Value'], [
    ['Sample rate', `${r.fs} Hz`, 'Duration', `${fmt(r.duration, 2)} s`],
    ['FFT length', `${pp.nFft} (${fmt(r.binHz, 2)} Hz/bin)`, 'Hop', `${pp.hop}`],
    ['Search band', `${pp.fMin}-${pp.fMax} Hz`, 'Interpolation', pp.interp],
    ['Median width', `${pp.median}`, 'Derivative step', `${pp.diffStep}`],
    ['Gated k-means', pp.gated ? `yes (${pp.gateSlope})` : 'no', 'LS refinement', pp.refine ? 'yes' : 'no'],
    ['Frames used', `${r.framesUsed} / ${r.framesTotal}`, 'Temperature', `${pp.tempC} C`],
  ], [28, 34, 28, 34])
  doc.heading('Method')
  doc.para(METHOD_TEXT)
  doc.save(`doppler_report_${record.name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_')}.pdf`)
}

// ─────────────────────────── benchmark report ───────────────────────────
export function benchmarkReport(b) {
  const doc = new Doc('Doppler Speed Estimation - Error & Sensitivity Report', `Synthetic benchmark, ${b.runs} parameter settings, generated ${new Date(b.generatedAt).toLocaleString()}`)
  const d = b.demo
  doc.heading('Reference run (72 km/h, SNR 15 dB)')
  doc.kv([
    ['True speed', `${fmt(d.truth.vKmh, 2)} km/h`],
    ['Estimated speed', `${fmt(d.vKmh, 2)} km/h`, true],
    ['Relative error', `${fmt(((d.vKmh - d.truth.vKmh) / d.truth.vKmh) * 100, 3)} %`, true],
    ['Clustering-only', `${fmt(d.kmeans.vKmh, 2)} km/h`],
    ['fa est / true', `${fmt(d.fa, 2)} / ${fmt(d.truth.fa, 2)} Hz`],
    ['fr est / true', `${fmt(d.fr, 2)} / ${fmt(d.truth.fr, 2)} Hz`],
    ['Pass time est / true', `${fmt(d.tPass, 3)} / ${fmt(d.truth.tPass, 3)} s`],
    ['Distance est / true', `${fmt(d.dEst, 2)} / ${fmt(d.truth.d, 2)} m`],
  ], 2)
  doc.para(METHOD_TEXT)

  doc.heading('E1 - Noise sensitivity and peak interpolation')
  const cols = { none: C.mute, parabolic: C.lilac, 'log-parabolic': C.amber }
  doc.plot({ series: Object.entries(b.snr.methods).map(([m, a]) => ({ name: m, x: b.snr.snrDb, y: a.map((v) => v.mean), color: cols[m] })),
    xLabel: 'SNR [dB]', yLabel: 'mean |error| [%]', logY: true })
  doc.table(['SNR [dB]', ...Object.keys(b.snr.methods)], b.snr.snrDb.map((s, i) => [s, ...Object.values(b.snr.methods).map((a) => fmt(a[i].mean, 3))]), [20, 25, 25, 25])

  doc.heading('E2 - FFT length (time vs frequency resolution)')
  doc.plot({ series: Object.entries(b.window.methods).map(([m, a]) => ({ name: m, x: b.window.nFft, y: a, color: cols[m] })),
    xLabel: 'FFT length N (fs = 16 kHz)', yLabel: 'mean |error| [%]', logX: true, logY: true, h: 52 })

  doc.heading('E3 - True speed: clustering bias and least-squares correction')
  doc.plot({ series: [
    { name: 'plain k-means', x: b.speed.speedKmh, y: b.speed.plain.map((v) => v.bias), color: C.mute },
    { name: 'gated k-means', x: b.speed.speedKmh, y: b.speed.gated.map((v) => v.bias), color: C.lilac },
    { name: 'k-means + LS fit', x: b.speed.speedKmh, y: b.speed.fit.map((v) => v.bias), color: C.amber },
  ], xLabel: 'true speed [km/h]', yLabel: 'bias [%]', hLines: [{ y: 0 }] })

  doc.heading('E4 - Conditioning and floating-point precision')
  doc.para('v = c (fa - fr)/(fa + fr) has relative condition number kappa = 4 fa fr/(fa^2 - fr^2), approximately c/v. Rounding the inputs to a format with unit roundoff u gives errors up to about kappa*u: harmless in float64, visible in float32 at walking speeds and severe in float16.')
  doc.plot({ series: [
    { name: 'float16', x: b.precision.vMps, y: b.precision.f16, color: C.coral, dots: true, r: 0.7 },
    { name: 'kappa*u16', x: b.precision.vMps, y: b.precision.f16Bound, color: C.coral, dash: true },
    { name: 'float32', x: b.precision.vMps, y: b.precision.f32, color: C.lilac, dots: true, r: 0.7 },
    { name: 'kappa*u32', x: b.precision.vMps, y: b.precision.f32Bound, color: C.lilac, dash: true },
    { name: 'kappa*u64', x: b.precision.vMps, y: b.precision.f64Bound, color: C.teal, dash: true },
  ], xLabel: 'v [m/s]', yLabel: 'relative error', logX: true, logY: true })

  doc.heading('E5 - Finite-difference step (SNR 5 dB)')
  doc.plot({ series: [
    { name: 'slope error [%]', x: b.diff.steps, y: b.diff.slopeErr, color: C.coral },
    { name: 'distance error [%]', x: b.diff.steps, y: b.diff.dErr, color: C.amber },
  ], xLabel: 'half-stencil h [frames]', yLabel: 'mean error [%]', h: 50 })
  doc.table(['h', 'slope err [%]', 'distance err [%]', 't_pass err [ms]'], b.diff.steps.map((h, i) => [h, fmt(b.diff.slopeErr[i], 2), fmt(b.diff.dErr[i], 2), fmt(b.diff.tPassErrMs[i], 1)]), [10, 25, 25, 25])

  doc.heading('E6 - Parameter perturbation: assumed air temperature (true 20 C)')
  doc.plot({ series: [
    { name: 'measured', x: b.temperature.temps, y: b.temperature.measured, color: C.amber, dots: true, r: 0.9 },
    { name: 'c(T)/c(20)-1', x: b.temperature.temps, y: b.temperature.predicted, color: C.lilac },
  ], xLabel: 'assumed temperature [C]', yLabel: 'speed error [%]', h: 48 })
  doc.save('doppler_benchmark_report.pdf')
}
