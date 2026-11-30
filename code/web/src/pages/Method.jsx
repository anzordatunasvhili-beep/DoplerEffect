import { Link } from 'react-router-dom'
import { Icon, Panel } from '../components/ui.jsx'

const STEPS = [
  {
    icon: 'graphic_eq', title: '1 · Short-time Fourier transform',
    text: 'The recording is cut into overlapping frames (≈0.2 s, hop N/8), each multiplied by a periodic Hann window and transformed with a radix-2 FFT.',
    eq: 'X_m[k] = Σₙ x[mH + n] · w[n] · e^{−2πikn/N}',
  },
  {
    icon: 'insights', title: '2 · Spectral peak interpolation',
    text: 'Bin k* with the largest magnitude in the search band gives a coarse frequency (resolution fs/N). A parabola through the log-magnitudes of bins k*−1, k*, k*+1 locates the true peak to a fraction of a bin.',
    eq: 'p = ½ (α − γ) / (α − 2β + γ),   f = (k* + p) · fs / N',
    concept: 'Interpolation / approximation',
  },
  {
    icon: 'show_chart', title: '3 · Numerical differentiation',
    text: 'The track f(t) is median-smoothed and differentiated with a central difference. The most negative slope marks the moment of closest approach; |df/dt| also flags the transition frames.',
    eq: "f'(tᵢ) ≈ (f(tᵢ₊ₕ) − f(tᵢ₋ₕ)) / (tᵢ₊ₕ − tᵢ₋ₕ),   error ≈ h²f'''/6 + σ/(√2·h)",
    concept: 'Numerical differentiation',
  },
  {
    icon: 'bubble_chart', title: '4 · k-means clustering',
    text: 'Frames outside the steep transition are split into two groups by k-means (k-means++ seeding, Euclidean 2-norm, seeded restarts). The high centroid is the approach frequency, the low one the recede frequency.',
    eq: 'min Σⱼ Σ_{i∈Cⱼ} ‖fᵢ − μⱼ‖₂²',
    concept: 'Clustering · vector norms',
  },
  {
    icon: 'timeline', title: '5 · Least-squares curve fit',
    text: 'Centroids average frames that have not yet reached the plateaus, so they are biased towards each other. Levenberg–Marquardt fits the whole pass-by curve, initialised from the centroids and the derivative.',
    eq: 'f(t) = M − H·s / √(s² + τ²),  s = t − t_c,  fa = M + H,  fr = M − H,  d = v·τ',
    concept: 'Approximation of data',
  },
  {
    icon: 'speed', title: '6 · Doppler inversion',
    text: 'For a source passing a stationary microphone the unknown engine frequency cancels. The result is ill-conditioned for slow vehicles: relative frequency errors are amplified by κ ≈ c/v.',
    eq: 'v = c (fa − fr)/(fa + fr),   κ = 4·fa·fr / (fa² − fr²) ≈ c / v,   c = 331.3 √(1 + T/273.15)',
    concept: 'Floating point & conditioning',
  },
]

const EXPERIMENTS = [
  ['E1', 'Noise (SNR −10…30 dB) × interpolation method', 'data perturbation'],
  ['E2', 'FFT length 512…16384', 'parameter'],
  ['E3', 'True speed 10…150 km/h; plain vs gated k-means vs LS fit', 'model bias'],
  ['E4', 'float16 / float32 / float64 and κ ≈ c/v; audio quantisation', 'precision'],
  ['E5', 'Finite-difference step h (truncation vs noise)', 'parameter'],
  ['E6', 'Assumed air temperature −10…40 °C', 'parameter perturbation'],
]

export default function Method() {
  return (
    <div className="space-y-5">
      <div>
        <div className="label">Model · numerics · reproducibility</div>
        <h1 className="mt-1 text-2xl font-light text-ink-100 sm:text-3xl">How the speed is computed</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-300">
          A vehicle emits a roughly constant tone (engine harmonics, tyre noise). While it approaches, the microphone hears
          fa = f0·c/(c − v); after it passes, fr = f0·c/(c + v). Measuring both is enough to recover v without knowing f0.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        {STEPS.map((s) => (
          <Panel key={s.title} title={s.title} icon={s.icon}
            right={s.concept && <span className="rounded bg-amber/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-amber">{s.concept}</span>}>
            <p className="text-sm leading-relaxed text-ink-300">{s.text}</p>
            <div className="mt-3 overflow-x-auto rounded-md border border-white/5 bg-ink-950/70 px-3 py-2 font-mono text-[12.5px] text-ink-100">{s.eq}</div>
          </Panel>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <Panel title="Error & sensitivity experiments" icon="science" bodyClass="p-0">
          <table className="w-full text-sm">
            <tbody>
              {EXPERIMENTS.map(([id, what, kind]) => (
                <tr key={id} className="border-t border-white/5 first:border-t-0">
                  <td className="num px-5 py-2.5 text-amber">{id}</td>
                  <td className="py-2.5 text-ink-200">{what}</td>
                  <td className="px-5 py-2.5 text-right text-xs text-ink-400">{kind}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-white/5 px-5 py-3 text-xs text-ink-400">
            Ground truth comes from an exact moving-source simulation (retarded time solved in closed form, 1/r spreading,
            three harmonics, white noise). All random numbers use fixed seeds.
          </div>
        </Panel>
        <Panel title="Downloads" icon="download" bodyClass="p-5 space-y-3">
          {['40', '80', '120'].map((k) => (
            <a key={k} href={`/samples/synthetic_passby_${k}kmh.wav`} download
              className="flex items-center justify-between rounded-md border border-white/5 bg-ink-950/50 px-3 py-2 text-sm hover:border-amber/50">
              <span className="flex items-center gap-2"><Icon name="audio_file" size={18} className="text-amber" /> synthetic_passby_{k}kmh.wav</span>
              <Icon name="download" size={18} className="text-ink-400" />
            </a>
          ))}
          <Link to="/" className="flex items-center justify-between rounded-md border border-white/5 bg-ink-950/50 px-3 py-2 text-sm hover:border-amber/50">
            <span className="flex items-center gap-2"><Icon name="picture_as_pdf" size={18} className="text-amber" /> Benchmark PDF (from the dashboard)</span>
            <Icon name="arrow_forward" size={18} className="text-ink-400" />
          </Link>
          <div className="rounded-md bg-ink-950/60 p-3 font-mono text-[11.5px] leading-relaxed text-ink-300">
            <div className="text-ink-400"># reference implementation (Python)</div>
            <div>pip install -r code/python/requirements.txt</div>
            <div>python code/python/run_all.py</div>
            <div>python code/python/analyze_file.py clip.wav</div>
          </div>
        </Panel>
      </div>

      <Panel title="Recording tips" icon="mic" bodyClass="p-5 grid gap-4 text-sm text-ink-300 sm:grid-cols-3">
        <div><span className="text-ink-100">Constant speed.</span> The model assumes a straight line at constant speed — no braking or gear changes during the clip.</div>
        <div><span className="text-ink-100">Capture both sides.</span> Start recording 3–5 s before the vehicle arrives and stop 3–5 s after it has passed.</div>
        <div><span className="text-ink-100">Single vehicle.</span> Other traffic adds competing peaks; narrow the f min / f max band to the engine tone if needed.</div>
      </Panel>
    </div>
  )
}
