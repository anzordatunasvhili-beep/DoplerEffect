/**
 * Doppler pass-by speed estimation — JavaScript port of code/python/doppler.
 * Pure ES module (no DOM), so it runs in the browser, in a Web Worker and in Node.
 *
 * Pipeline: STFT -> spectral peak + parabolic interpolation -> median smoothing
 *           -> central-difference df/dt -> k-means (k=2) -> v = c (fa-fr)/(fa+fr)
 */

// ───────────────────────── basics ─────────────────────────
export const speedOfSound = (tempC) => 331.3 * Math.sqrt(1 + tempC / 273.15)
export const autoNfft = (fs) => 2 ** Math.round(Math.log2(fs * 0.2))

/** Deterministic PRNG (mulberry32). */
export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function gaussian(rand) {
  let u = 0
  while (u === 0) u = rand()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand())
}

// ───────────────────────── synthetic pass-by ─────────────────────────
/**
 * Exact moving point source: the emission (retarded) time tau solves
 * c (t - tau) = sqrt(v² (tau - t0)² + d²); smaller root of a quadratic.
 */
export function synthPassBy({
  speedKmh = 72, f0 = 220, d = 10, duration = 6, fs = 16000, snrDb = 20,
  harmonics = [1, 0.5, 0.25], tempC = 20, seed = 0,
} = {}) {
  const rand = mulberry32(seed + 1)
  const v = speedKmh / 3.6
  const c = speedOfSound(tempC)
  const n = Math.round(duration * fs)
  const t0 = duration / 2
  const a = c * c - v * v
  const phases = harmonics.map(() => rand() * 2 * Math.PI)
  const x = new Float64Array(n)
  const fTrue = new Float64Array(n)
  let pSig = 0
  for (let i = 0; i < n; i++) {
    const s = i / fs - t0
    const u = (c * c * s - Math.sqrt((c * s * v) ** 2 + a * d * d)) / a
    const tau = t0 + u
    const r = Math.sqrt(v * v * u * u + d * d)
    let y = 0
    for (let k = 0; k < harmonics.length; k++) y += harmonics[k] * Math.sin(2 * Math.PI * f0 * (k + 1) * tau + phases[k])
    y *= d / r
    x[i] = y
    pSig += y * y
    fTrue[i] = f0 / (1 + (v * v * u) / (r * c))
  }
  pSig /= n
  const sigma = Math.sqrt(pSig / 10 ** (snrDb / 10))
  for (let i = 0; i < n; i++) x[i] += sigma * gaussian(rand)
  // exact minimum slope of f(t)
  let slopeTrue = Infinity
  for (let i = 1; i < n - 1; i++) slopeTrue = Math.min(slopeTrue, (fTrue[i + 1] - fTrue[i - 1]) * fs / 2)
  return {
    x, fs, fTrue, v, c, f0, d,
    faTrue: (f0 * c) / (c - v), frTrue: (f0 * c) / (c + v),
    tPassTrue: t0 + d / c, slopeTrue,
  }
}

// ───────────────────────── FFT (iterative radix-2) ─────────────────────────
const fftCache = new Map()
function fftPlan(n) {
  if (fftCache.has(n)) return fftCache.get(n)
  const bits = Math.log2(n)
  if (!Number.isInteger(bits)) throw new Error('FFT length must be a power of two')
  const rev = new Uint32Array(n)
  for (let i = 0; i < n; i++) {
    let r = 0
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
    rev[i] = r
  }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2)
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n) }
  const plan = { rev, cos, sin }
  fftCache.set(n, plan)
  return plan
}
/** In-place complex FFT of (re, im). */
export function fft(re, im) {
  const n = re.length
  const { rev, cos, sin } = fftPlan(n)
  for (let i = 0; i < n; i++) {
    const j = rev[i]
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1, step = n / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sin[k * step]
        const a = start + k, b = a + half
        const tr = re[b] * wr - im[b] * wi
        const ti = re[b] * wi + im[b] * wr
        re[b] = re[a] - tr; im[b] = im[a] - ti
        re[a] += tr; im[a] += ti
      }
    }
  }
}

// ───────────────────────── numerical building blocks ─────────────────────────
/** Vertex offset of the parabola through three bins (alpha, beta, gamma). */
export function parabolicOffset(alpha, beta, gamma, method = 'log-parabolic') {
  if (method === 'none') return 0
  if (method === 'log-parabolic') {
    alpha = Math.log(Math.max(alpha, 1e-300)); beta = Math.log(Math.max(beta, 1e-300)); gamma = Math.log(Math.max(gamma, 1e-300))
  }
  const den = alpha - 2 * beta + gamma
  if (Math.abs(den) <= 1e-12) return 0
  return Math.min(0.5, Math.max(-0.5, (0.5 * (alpha - gamma)) / den))
}

/** Running median with edge replication. */
export function medianFilter(y, width) {
  if (width <= 1) return Float64Array.from(y)
  if (width % 2 === 0) width += 1
  const half = width >> 1, n = y.length, out = new Float64Array(n), buf = new Float64Array(width)
  for (let i = 0; i < n; i++) {
    for (let j = -half; j <= half; j++) buf[j + half] = y[Math.min(n - 1, Math.max(0, i + j))]
    buf.sort()
    out[i] = buf[half]
  }
  return out
}

/** Central difference with half-stencil `step` on a non-uniform grid (one-sided at ends). */
export function centralDifference(y, t, step = 1) {
  const n = y.length, out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - step), hi = Math.min(n - 1, i + step)
    out[i] = (y[hi] - y[lo]) / (t[hi] - t[lo])
  }
  return out
}

/** k-means (Lloyd + k-means++), Euclidean 2-norm, best of nInit seeded restarts. 1-D data. */
export function kmeans1d(values, k = 2, { nInit = 5, maxIter = 100, tol = 1e-10, seed = 7 } = {}) {
  const n = values.length
  if (n < k) throw new Error('fewer points than clusters')
  const rand = mulberry32(seed)
  let best = null
  for (let run = 0; run < nInit; run++) {
    // k-means++ seeding
    const cent = [values[Math.floor(rand() * n)]]
    while (cent.length < k) {
      const d2 = values.map((x) => Math.min(...cent.map((c) => (x - c) ** 2)))
      const total = d2.reduce((s, v) => s + v, 0)
      let r = rand() * total, idx = 0
      if (total <= 0) idx = Math.floor(rand() * n)
      else while (idx < n - 1 && (r -= d2[idx]) > 0) idx++
      cent.push(values[idx])
    }
    const labels = new Int32Array(n)
    let it = 0
    for (it = 1; it <= maxIter; it++) {
      for (let i = 0; i < n; i++) {
        let bj = 0, bd = Infinity
        for (let j = 0; j < k; j++) { const dd = (values[i] - cent[j]) ** 2; if (dd < bd) { bd = dd; bj = j } }
        labels[i] = bj
      }
      let shift = 0
      for (let j = 0; j < k; j++) {
        let s = 0, m = 0
        for (let i = 0; i < n; i++) if (labels[i] === j) { s += values[i]; m++ }
        if (m) { shift = Math.max(shift, Math.abs(s / m - cent[j])); cent[j] = s / m }
      }
      if (shift <= tol) break
    }
    let inertia = 0
    for (let i = 0; i < n; i++) {
      let bj = 0, bd = Infinity
      for (let j = 0; j < k; j++) { const dd = (values[i] - cent[j]) ** 2; if (dd < bd) { bd = dd; bj = j } }
      labels[i] = bj; inertia += bd
    }
    if (!best || inertia < best.inertia) best = { centroids: [...cent], labels, inertia, iterations: Math.min(it, maxIter) }
  }
  return best
}

/** Solve the small dense system A x = b (Gaussian elimination, partial pivoting). */
export function solveLinear(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let piv = col
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r
    if (Math.abs(M[piv][col]) < 1e-300) throw new Error('singular system')
    ;[M[col], M[piv]] = [M[piv], M[col]]
    for (let r = col + 1; r < n; r++) {
      const fct = M[r][col] / M[col][col]
      for (let c = col; c <= n; c++) M[r][c] -= fct * M[col][c]
    }
  }
  const x = new Array(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n]
    for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c]
    x[r] = s / M[r][r]
  }
  return x
}

/**
 * Least-squares fit of the pass-by curve (first-order Doppler, v << c):
 *     f(t) = M − H · s / sqrt(s² + τ²),   s = t − tc,  τ = d / v
 * Asymptotes: fa = M + H, fr = M − H  ⇒  v = c H / M,  d = v τ.
 * Levenberg–Marquardt with the analytic Jacobian; initialised from k-means + df/dt.
 */
export function fitPassBy(t, f, init, { maxIter = 80 } = {}) {
  let p = [init.M, init.H, init.tc, init.tau]
  const model = (q, ti) => { const s = ti - q[2]; return q[0] - (q[1] * s) / Math.sqrt(s * s + q[3] * q[3]) }
  const cost = (q) => { let c = 0; for (let i = 0; i < t.length; i++) c += (f[i] - model(q, t[i])) ** 2; return c }
  let C = cost(p), lambda = 1e-3, it = 0
  const done = (iters) => ({ M: p[0], H: p[1], tc: p[2], tau: p[3], rms: Math.sqrt(C / t.length), iterations: iters })
  for (it = 1; it <= maxIter; it++) {
    const A = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], g = [0, 0, 0, 0]
    for (let i = 0; i < t.length; i++) {
      const s = t[i] - p[2], q2 = s * s + p[3] * p[3], q = Math.sqrt(q2), q3 = q2 * q
      const J = [1, -s / q, (p[1] * p[3] * p[3]) / q3, (p[1] * s * p[3]) / q3]
      const r = f[i] - model(p, t[i])
      for (let a = 0; a < 4; a++) { g[a] += J[a] * r; for (let b = 0; b < 4; b++) A[a][b] += J[a] * J[b] }
    }
    let accepted = false
    for (let tries = 0; tries < 12 && !accepted; tries++) {
      const Ad = A.map((row, a) => row.map((v, b) => (a === b ? v * (1 + lambda) + 1e-12 : v)))
      let d
      try { d = solveLinear(Ad, g) } catch { lambda *= 10; continue }
      const pn = p.map((v, k) => v + d[k]); pn[3] = Math.abs(pn[3]) || 1e-3
      const Cn = cost(pn)
      if (Cn < C) {
        const rel = Math.max(...d.map((dk, k) => Math.abs(dk) / (Math.abs(p[k]) + 1e-9)))
        const drop = (C - Cn) / Math.max(C, 1e-300)
        p = pn; C = Cn; lambda = Math.max(lambda / 3, 1e-9); accepted = true
        if (rel < 1e-7 || drop < 1e-12) { return done(it) }
      } else lambda *= 4
    }
    if (!accepted) break
  }
  return done(Math.min(it, maxIter))
}

export const speedFromFrequencies = (fa, fr, c) => (c * (fa - fr)) / (fa + fr)
/** Relative 1-norm condition number of v(fa, fr): 4 fa fr / (fa² − fr²) ≈ c / v. */
export const conditionNumber = (fa, fr) => (4 * fa * fr) / (fa * fa - fr * fr)

export const DEFAULT_PARAMS = {
  nFft: 'auto', hop: 'auto', fMin: 60, fMax: 2000, interp: 'log-parabolic', gateDb: 25,
  median: 5, diffStep: 2, gated: true, gateSlope: 0.25, refine: true, tempC: 20, seed: 7,
}

// ───────────────────────── estimator ─────────────────────────
/**
 * @param {Float32Array|Float64Array} x mono signal
 * @param {number} fs sample rate
 * @param {object} params see DEFAULT_PARAMS
 * @param {object} opts { spectrogram: bool, gridT, gridF }
 */
export function analyzeSignal(x, fs, params = {}, opts = {}) {
  const p = { ...DEFAULT_PARAMS, ...params }
  const nFft = p.nFft === 'auto' || !p.nFft ? autoNfft(fs) : Number(p.nFft)
  const hop = p.hop === 'auto' || !p.hop ? Math.max(1, nFft >> 3) : Number(p.hop)
  const c = speedOfSound(p.tempC)
  const n = x.length
  if (n < nFft + 8 * hop) throw new Error(`Recording too short: need at least ${((nFft + 8 * hop) / fs).toFixed(2)} s`)
  const nFrames = 1 + Math.floor((n - nFft) / hop)
  const kMin = Math.max(1, Math.ceil((p.fMin * nFft) / fs))
  const kMax = Math.min(nFft / 2 - 1, Math.floor((p.fMax * nFft) / fs))
  if (kMax <= kMin + 2) throw new Error('Frequency band too narrow for this FFT length')
  const nBand = kMax - kMin + 1

  const win = new Float64Array(nFft)
  for (let i = 0; i < nFft; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / nFft)
  const re = new Float64Array(nFft), im = new Float64Array(nFft)
  const times = new Float64Array(nFrames), freqs = new Float64Array(nFrames), energy = new Float64Array(nFrames)
  const keepSpec = opts.spectrogram !== false
  const band = keepSpec ? new Float32Array(nFrames * nBand) : null

  for (let f = 0; f < nFrames; f++) {
    const off = f * hop
    for (let i = 0; i < nFft; i++) { re[i] = x[off + i] * win[i]; im[i] = 0 }
    fft(re, im)
    let best = kMin, bestMag = -1, e = 0
    for (let k = kMin; k <= kMax; k++) {
      const m = Math.hypot(re[k], im[k])
      e += m * m
      if (m > bestMag) { bestMag = m; best = k }
      if (band) band[f * nBand + (k - kMin)] = m
    }
    const alpha = Math.hypot(re[best - 1], im[best - 1])
    const gamma = Math.hypot(re[best + 1], im[best + 1])
    freqs[f] = ((best + parabolicOffset(alpha, bestMag, gamma, p.interp)) * fs) / nFft
    energy[f] = e
    times[f] = (off + nFft / 2) / fs
  }

  // energy gate
  let eMax = 0
  for (let f = 0; f < nFrames; f++) eMax = Math.max(eMax, energy[f])
  const thr = eMax * 10 ** (-p.gateDb / 10)
  const validIdx = []
  for (let f = 0; f < nFrames; f++) if (energy[f] >= thr) validIdx.push(f)
  if (validIdx.length < 8) throw new Error('Too few audible frames — check the frequency band')
  const tV = Float64Array.from(validIdx, (f) => times[f])
  const rawV = Float64Array.from(validIdx, (f) => freqs[f])
  const fV = medianFilter(rawV, p.median)

  // numerical differentiation
  const dfdt = centralDifference(fV, tV, p.diffStep)
  let iPass = 0
  for (let i = 1; i < dfdt.length; i++) if (dfdt[i] < dfdt[iPass]) iPass = i
  const slope = dfdt[iPass]

  // gated k-means
  let keep = new Array(fV.length).fill(true)
  if (p.gated && slope < 0) {
    keep = Array.from(dfdt, (d) => Math.abs(d) < p.gateSlope * Math.abs(slope))
    if (keep.filter(Boolean).length < 6) keep = keep.map(() => true)
  }
  const kept = []
  fV.forEach((f, i) => { if (keep[i]) kept.push(f) })
  const km = kmeans1d(kept, 2, { seed: p.seed })
  const hi = km.centroids[0] >= km.centroids[1] ? 0 : 1
  const fa = km.centroids[hi], fr = km.centroids[1 - hi]
  const labels = new Array(fV.length).fill(-1)
  let q = 0
  for (let i = 0; i < fV.length; i++) if (keep[i]) labels[i] = km.labels[q++] === hi ? 0 : 1

  const vKm = speedFromFrequencies(fa, fr, c) // clustering-only estimate
  const f0Km = (2 * fa * fr) / (fa + fr)
  const dDeriv = slope < 0 ? (-f0Km * vKm * vKm) / (c * slope) : NaN // distance from the derivative

  // least-squares refinement of the full curve (removes the plateau bias of k-means)
  let fit = null
  if (p.refine !== false && slope < 0) {
    const H0 = (fa - fr) / 2
    fit = fitPassBy(tV, fV, { M: (fa + fr) / 2, H: H0, tc: tV[iPass], tau: Math.min(10, Math.max(0.05, H0 / Math.abs(slope))) })
    if (!(fit.H > 0 && fit.M > 0 && Number.isFinite(fit.tau)) || fit.H > fit.M) fit = null
  }
  const faF = fit ? fit.M + fit.H : fa, frF = fit ? fit.M - fit.H : fr
  const v = speedFromFrequencies(faF, frF, c)
  const f0 = (2 * faF * frF) / (faF + frF)
  const dEst = fit ? v * fit.tau : dDeriv
  const meanT = (lab) => { let s = 0, m = 0; labels.forEach((l, i) => { if (l === lab) { s += tV[i]; m++ } }); return m ? s / m : NaN }
  const warnings = []
  if (!(meanT(0) < meanT(1))) warnings.push('High-frequency cluster is not before the low one — this may not be a clean pass-by.')
  if (v < 0.5) warnings.push('Very small Doppler shift: speed is ill-conditioned (κ ≈ c/v).')

  // within-cluster spread -> separation score
  let ssw = 0
  labels.forEach((l, i) => { if (l >= 0) ssw += (fV[i] - (l === 0 ? fa : fr)) ** 2 })
  const sdWithin = Math.sqrt(ssw / Math.max(1, kept.length - 2))
  const separation = (fa - fr) / Math.max(sdWithin, 1e-9)

  const result = {
    params: { ...p, nFft, hop },
    fs, duration: n / fs, c,
    times: Array.from(tV), track: Array.from(fV), trackRaw: Array.from(rawV), dfdt: Array.from(dfdt), labels,
    fa: faF, fr: frF, f0, vMps: v, vKmh: v * 3.6,
    kmeans: { fa, fr, vKmh: vKm * 3.6 },
    fit: fit && { ...fit, fa: faF, fr: frF },
    tPass: tV[iPass], slope, dEst, dDeriv,
    kappa: conditionNumber(faF, frF),
    inertia: km.inertia, iterations: km.iterations,
    framesUsed: kept.length, framesTotal: nFrames, binHz: fs / nFft,
    separation, warnings,
  }
  if (band) result.spectrogram = poolSpectrogram(band, nFrames, nBand, times, kMin, fs, nFft, fa, opts)
  return result
}

/** Max-pool the band spectrogram to a small dB grid for 3-D display. */
function poolSpectrogram(band, nFrames, nBand, times, kMin, fs, nFft, fa, { gridT = 160, gridF = 110 } = {}) {
  const fLo = kMin * fs / nFft
  const fHi = Math.min((kMin + nBand - 1) * fs / nFft, Math.max(fLo + 50, fa * 3.4))
  const kHiLocal = Math.min(nBand - 1, Math.round(fHi * nFft / fs) - kMin)
  const gT = Math.min(gridT, nFrames), gF = Math.min(gridF, kHiLocal + 1)
  const grid = new Float32Array(gT * gF)
  let gMax = 0
  for (let i = 0; i < gT; i++) {
    const f0i = Math.floor((i * nFrames) / gT), f1i = Math.max(f0i + 1, Math.floor(((i + 1) * nFrames) / gT))
    for (let j = 0; j < gF; j++) {
      const k0 = Math.floor((j * (kHiLocal + 1)) / gF), k1 = Math.max(k0 + 1, Math.floor(((j + 1) * (kHiLocal + 1)) / gF))
      let m = 0
      for (let f = f0i; f < f1i; f++) for (let k = k0; k < k1; k++) m = Math.max(m, band[f * nBand + k])
      grid[i * gF + j] = m
      gMax = Math.max(gMax, m)
    }
  }
  const db = Array.from(grid, (m) => Math.max(0, 1 + (20 * Math.log10(m / gMax + 1e-12)) / 60))
  return {
    nT: gT, nF: gF, values: db.map((v) => Math.round(v * 1000) / 1000),
    t0: times[0], t1: times[nFrames - 1], f0: fLo, f1: (kMin + kHiLocal) * fs / nFft,
  }
}

// ───────────────────────── float16 / float32 emulation ─────────────────────────
export const toF32 = Math.fround
export function toF16(x) {
  if (!isFinite(x) || x === 0) return x
  const s = Math.sign(x), a = Math.abs(x)
  if (a >= 65520) return s * Infinity
  let e = Math.floor(Math.log2(a))
  if (e < -14) e = -14 // subnormals
  const ulp = 2 ** (e - 10)
  const q = a / ulp, r = Math.round(q)
  const rr = Math.abs(q - Math.trunc(q) - 0.5) < 1e-12 ? (Math.trunc(q) % 2 === 0 ? Math.trunc(q) : Math.trunc(q) + 1) : r
  return s * rr * ulp
}

// ───────────────────────── benchmark (dashboard) ─────────────────────────
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))) }

export function runBenchmark(onProgress = () => {}) {
  const t0 = Date.now()
  const jobs = []
  const out = {}
  const relErr = (est, truth) => (Math.abs(est - truth) / Math.abs(truth)) * 100
  const one = (synth, params) => {
    const sig = synthPassBy(synth)
    return { sig, est: analyzeSignal(sig.x, sig.fs, params, { spectrogram: false }) }
  }

  // E1 SNR x interpolation
  const snrs = [-10, -5, 0, 5, 10, 15, 20, 30], methods = ['none', 'parabolic', 'log-parabolic'], seeds1 = [0, 1, 2, 3]
  out.snr = { snrDb: snrs, methods: {} }
  methods.forEach((m) => { out.snr.methods[m] = [] ; snrs.forEach((snr) => jobs.push(() => {
    const errs = seeds1.map((s) => relErr(one({ speedKmh: 72, snrDb: snr, seed: s }, { interp: m }).est.vMps, 20))
    out.snr.methods[m].push({ snr, mean: mean(errs), std: std(errs), max: Math.max(...errs) })
  })) })

  // E2 FFT length
  const sizes = [512, 1024, 2048, 4096, 8192, 16384], m2 = ['none', 'log-parabolic']
  out.window = { nFft: sizes, binHz: sizes.map((n) => 16000 / n), methods: {} }
  m2.forEach((m) => { out.window.methods[m] = []; sizes.forEach((nFft) => jobs.push(() => {
    const errs = [0, 1, 2].map((s) => relErr(one({ speedKmh: 72, snrDb: 20, seed: s }, { interp: m, nFft }).est.vMps, 20))
    out.window.methods[m].push(mean(errs))
  })) })

  // E3 speed sweep plain vs gated
  const speeds = [10, 20, 30, 40, 60, 80, 100, 120, 150]
  out.speed = { speedKmh: speeds, plain: [], gated: [], fit: [] }
  const push3 = (key, kmh, ests) => out.speed[key].push({ kmh, bias: ((mean(ests) - kmh) / kmh) * 100, mae: mean(ests.map((e) => relErr(e, kmh))) })
  speeds.forEach((kmh) => jobs.push(() => {
    const plain = [0, 1, 2].map((s) => one({ speedKmh: kmh, snrDb: 15, seed: s }, { gated: false, refine: false }).est.kmeans.vKmh)
    const both = [0, 1, 2].map((s) => one({ speedKmh: kmh, snrDb: 15, seed: s }, {}).est)
    push3('plain', kmh, plain)
    push3('gated', kmh, both.map((e) => e.kmeans.vKmh))
    push3('fit', kmh, both.map((e) => e.vKmh))
  }))

  // E5 derivative step
  const steps = [1, 2, 3, 4, 6, 8, 12, 16]
  out.diff = { steps, slopeErr: [], tPassErrMs: [], dErr: [] }
  steps.forEach((h) => jobs.push(() => {
    const r = [0, 1, 2, 3, 4, 5].map((s) => one({ speedKmh: 72, snrDb: 5, seed: s }, { diffStep: h }))
    out.diff.slopeErr.push(mean(r.map(({ sig, est }) => relErr(est.slope, sig.slopeTrue))))
    out.diff.tPassErrMs.push(mean(r.map(({ sig, est }) => Math.abs(est.tPass - sig.tPassTrue) * 1000)))
    out.diff.dErr.push(mean(r.map(({ sig, est }) => relErr(est.dDeriv, sig.d))))
  }))

  // E6 temperature
  const temps = [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35, 40]
  out.temperature = { temps, measured: [], predicted: [] }
  temps.forEach((T) => jobs.push(() => {
    const { sig, est } = one({ speedKmh: 72, snrDb: 20, seed: 0 }, { tempC: T })
    out.temperature.measured.push(((est.vMps - sig.v) / sig.v) * 100)
    out.temperature.predicted.push((speedOfSound(T) / speedOfSound(20) - 1) * 100)
  }))

  // run
  jobs.forEach((job, i) => { job(); onProgress((i + 1) / (jobs.length + 2)) })

  // E4 conditioning / floating point (analytic, fast)
  const f0 = 220, c = speedOfSound(20)
  const vs = Array.from({ length: 22 }, (_, i) => 10 ** (-1 + (i * (Math.log10(60) + 1)) / 21))
  out.precision = { vMps: vs, kappa: [], sensitivity: [], f16: [], f32: [], f16Bound: [], f32Bound: [], f64Bound: [] }
  vs.forEach((v) => {
    const fa = (f0 * c) / (c - v), fr = (f0 * c) / (c + v)
    const ref = speedFromFrequencies(fa, fr, c)
    const kap = conditionNumber(fa, fr)
    const v16 = toF16(toF16(toF16(c) * toF16(toF16(fa) - toF16(fr))) / toF16(toF16(fa) + toF16(fr)))
    const v32 = toF32(toF32(toF32(c) * toF32(toF32(fa) - toF32(fr))) / toF32(toF32(fa) + toF32(fr)))
    out.precision.kappa.push(kap)
    out.precision.sensitivity.push(Math.abs(speedFromFrequencies(fa * 1.001, fr, c) - ref) / ref / 1e-3)
    out.precision.f16.push(Math.max(Math.abs(v16 - ref) / ref, 1e-17))
    out.precision.f32.push(Math.max(Math.abs(v32 - ref) / ref, 1e-17))
    out.precision.f16Bound.push(kap * 2 ** -11)
    out.precision.f32Bound.push(kap * 2 ** -24)
    out.precision.f64Bound.push(kap * 2 ** -53)
  })

  // demo run with spectrogram
  const demoSig = synthPassBy({ speedKmh: 72, snrDb: 15, seed: 1 })
  const demo = analyzeSignal(demoSig.x, demoSig.fs, {}, { spectrogram: true })
  const stride = Math.max(1, Math.floor(demoSig.fTrue.length / 400))
  demo.truth = {
    vKmh: demoSig.v * 3.6, fa: demoSig.faTrue, fr: demoSig.frTrue, tPass: demoSig.tPassTrue, d: demoSig.d,
    slope: demoSig.slopeTrue,
    curve: Array.from({ length: Math.floor(demoSig.fTrue.length / stride) }, (_, i) => [i * stride / demoSig.fs, demoSig.fTrue[i * stride]]),
  }
  out.demo = demo
  onProgress(1)
  out.generatedAt = new Date().toISOString()
  out.runtimeMs = Date.now() - t0
  out.runs = jobs.length
  return out
}
