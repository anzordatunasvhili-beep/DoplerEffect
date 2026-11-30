import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import Chart, { COLORS } from '../components/Chart.jsx'
import Spectrogram3D from '../components/Spectrogram3D.jsx'
import { ArcGauge, BarRow, Icon, MiniRing, OctaBadge, Panel, Progress, Stat } from '../components/ui.jsx'
import { runJob } from '../lib/workerClient.js'
import { benchmarkReport } from '../lib/report.js'

const METHOD_COLORS = { none: COLORS.grey, parabolic: COLORS.lilac, 'log-parabolic': COLORS.amber }

export default function Dashboard() {
  const [bench, setBench] = useState(null)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState(null)

  const rerun = async () => {
    setError(null)
    setProgress(0)
    try {
      setBench(await runJob('benchmark', {}, setProgress))
    } catch (e) {
      setError(e.message)
    } finally {
      setProgress(null)
    }
  }

  useEffect(() => {
    let alive = true
    fetch('/data/benchmark.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((d) => alive && setBench(d))
      .catch(() => alive && rerun()) // no precomputed file -> compute live
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!bench) {
    return (
      <div className="panel mx-auto mt-16 max-w-md space-y-4 p-8 text-center">
        <Icon name="hourglass_top" size={32} className="text-amber" />
        <div className="text-ink-100">Running the synthetic benchmark…</div>
        {progress != null && <Progress value={progress} />}
        {error && <div className="text-sm text-coral">{error}</div>}
      </div>
    )
  }
  return <DashboardView bench={bench} onRerun={rerun} progress={progress} error={error} />
}

function DashboardView({ bench: b, onRerun, progress, error }) {
  const d = b.demo
  const err = ((d.vKmh - d.truth.vKmh) / d.truth.vKmh) * 100
  const grade = Math.max(0, Math.round(100 - Math.abs(err) * 20))
  const snr20 = (m) => b.snr.methods[m][b.snr.snrDb.indexOf(20)].mean

  const trackOpts = useMemo(() => {
    const pts = (lab) => d.times.map((t, i) => (d.labels[i] === lab ? [t, d.track[i]] : null)).filter(Boolean)
    const fitCurve = d.fit ? d.times.map((t) => { const s = t - d.fit.tc; return [t, d.fit.M - (d.fit.H * s) / Math.hypot(s, d.fit.tau)] }) : []
    return {
      chart: { type: 'scatter', zooming: { type: 'x' } },
      xAxis: { title: { text: 'time [s]' } },
      yAxis: {
        title: { text: 'frequency [Hz]' },
        plotLines: [
          { value: d.fa, color: COLORS.amber, dashStyle: 'Dash', width: 1, label: { text: `fa ${d.fa.toFixed(2)}`, style: { color: COLORS.amber, fontSize: '10px' } } },
          { value: d.fr, color: COLORS.lilac, dashStyle: 'Dash', width: 1, label: { text: `fr ${d.fr.toFixed(2)}`, style: { color: COLORS.lilac, fontSize: '10px' } } },
        ],
      },
      tooltip: { valueDecimals: 2, headerFormat: '', pointFormat: '{series.name}: <b>{point.y:.2f} Hz</b> @ {point.x:.2f} s' },
      series: [
        { name: 'exact f(t)', type: 'line', data: d.truth.curve, color: COLORS.white, lineWidth: 1, dashStyle: 'ShortDot', marker: { enabled: false }, enableMouseTracking: false },
        { name: 'LS fit', type: 'line', data: fitCurve, color: COLORS.coral, lineWidth: 1.4, marker: { enabled: false } },
        { name: 'approach', data: pts(0), color: COLORS.amber, marker: { radius: 2.5 } },
        { name: 'recede', data: pts(1), color: COLORS.lilac, marker: { radius: 2.5 } },
        { name: 'transition', data: pts(-1), color: COLORS.grey, marker: { radius: 2 } },
      ],
    }
  }, [d])

  const derivOpts = useMemo(() => ({
    chart: { type: 'area' },
    xAxis: { title: { text: 'time [s]' }, plotLines: [{ value: d.tPass, color: COLORS.coral, width: 1, dashStyle: 'Dot' }] },
    yAxis: { title: { text: 'df/dt [Hz/s]' } },
    legend: { enabled: false },
    tooltip: { valueDecimals: 2, valueSuffix: ' Hz/s' },
    series: [{
      name: 'df/dt', data: d.times.map((t, i) => [t, d.dfdt[i]]), color: COLORS.amber, lineWidth: 1.4,
      fillColor: { linearGradient: { x1: 0, y1: 1, x2: 0, y2: 0 }, stops: [[0, 'rgba(245,165,36,.35)'], [1, 'rgba(245,165,36,0)']] },
      threshold: 0, marker: { enabled: false },
    }],
  }), [d])

  const snrOpts = useMemo(() => ({
    xAxis: { title: { text: 'SNR [dB]' } },
    yAxis: { type: 'logarithmic', title: { text: 'mean |speed error| [%]' } },
    tooltip: { valueSuffix: ' %', valueDecimals: 3 },
    series: Object.entries(b.snr.methods).map(([m, a]) => ({
      name: m, color: METHOD_COLORS[m], data: b.snr.snrDb.map((s, i) => [s, a[i].mean]),
    })),
  }), [b])

  const windowOpts = useMemo(() => ({
    chart: { type: 'column' },
    xAxis: { categories: b.window.nFft.map((n) => `${n}`), title: { text: 'FFT length (16 kHz)' } },
    yAxis: { type: 'logarithmic', title: { text: 'mean |error| [%]' } },
    tooltip: { valueSuffix: ' %', valueDecimals: 3 },
    series: Object.entries(b.window.methods).map(([m, a]) => ({ name: m, color: METHOD_COLORS[m], data: a.map((v) => Math.max(v, 1e-3)) })),
  }), [b])

  const speedOpts = useMemo(() => ({
    xAxis: { title: { text: 'true speed [km/h]' } },
    yAxis: { title: { text: 'bias [%]' }, plotLines: [{ value: 0, color: '#6f7891', width: 1 }] },
    tooltip: { valueSuffix: ' %', valueDecimals: 2 },
    series: [
      { name: 'plain k-means', color: COLORS.grey, data: b.speed.plain.map((v) => [v.kmh, v.bias]) },
      { name: 'gated k-means', color: COLORS.lilac, data: b.speed.gated.map((v) => [v.kmh, v.bias]) },
      { name: 'k-means + LS fit', color: COLORS.amber, data: b.speed.fit.map((v) => [v.kmh, v.bias]) },
    ],
  }), [b])

  const diffOpts = useMemo(() => ({
    xAxis: { title: { text: 'half-stencil h [frames]' } },
    yAxis: { title: { text: 'mean error [%]' }, min: 0 },
    tooltip: { valueSuffix: ' %', valueDecimals: 2 },
    series: [
      { name: 'slope df/dt', type: 'areaspline', color: COLORS.coral, fillOpacity: 0.08, data: b.diff.steps.map((h, i) => [h, b.diff.slopeErr[i]]) },
      { name: 'distance d', type: 'spline', color: COLORS.amber, data: b.diff.steps.map((h, i) => [h, b.diff.dErr[i]]) },
    ],
  }), [b])

  const precOpts = useMemo(() => {
    const p = b.precision
    const s = (name, arr, color, dash) => ({
      name, color, data: p.vMps.map((v, i) => [v, arr[i]]),
      ...(dash ? { dashStyle: 'Dash', lineWidth: 1, marker: { enabled: false } } : { lineWidth: 0, marker: { enabled: true, radius: 3 } }),
    })
    return {
      xAxis: { type: 'logarithmic', title: { text: 'v [m/s]' } },
      yAxis: { type: 'logarithmic', title: { text: 'relative error of v' } },
      tooltip: { valueDecimals: undefined, pointFormat: '{series.name}: <b>{point.y:.2e}</b>' },
      series: [
        s('float16', p.f16, COLORS.coral), s('κ·u (f16)', p.f16Bound, COLORS.coral, true),
        s('float32', p.f32, COLORS.lilac), s('κ·u (f32)', p.f32Bound, COLORS.lilac, true),
        s('κ·u (f64)', p.f64Bound, COLORS.teal, true),
      ],
    }
  }, [b])

  const tempOpts = useMemo(() => ({
    xAxis: { title: { text: 'assumed temperature [°C] (true 20 °C)' } },
    yAxis: { title: { text: 'speed error [%]' }, plotLines: [{ value: 0, color: '#6f7891', width: 1 }] },
    tooltip: { valueSuffix: ' %', valueDecimals: 2 },
    series: [
      { name: 'measured', type: 'column', color: COLORS.lilac, data: b.temperature.temps.map((t, i) => [t, b.temperature.measured[i]]) },
      { name: 'c(T)/c(20)−1', type: 'line', color: COLORS.amber, data: b.temperature.temps.map((t, i) => [t, b.temperature.predicted[i]]), marker: { enabled: false } },
    ],
  }), [b])

  return (
    <div className="space-y-5">
      {/* hero */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <div className="label">Synthetic benchmark · ground truth known</div>
          <h1 className="mt-1 text-2xl font-light text-ink-100 sm:text-3xl">Vehicle speed from pass-by audio</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-300">
            Doppler shift via spectral peak interpolation, numerical differentiation and k-means clustering, with
            error and sensitivity analysis over noise, window length, speed, precision and model parameters.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-ghost" onClick={onRerun} disabled={progress != null}>
            <Icon name="replay" size={18} /> Re-run in browser
          </button>
          <button className="btn-primary" onClick={() => benchmarkReport(b)}>
            <Icon name="picture_as_pdf" size={18} /> Download report
          </button>
        </div>
      </div>
      {progress != null && <Progress value={progress} />}
      {error && <div className="text-sm text-coral">{error}</div>}

      {/* row 1: gauge + track */}
      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <Panel title="Reference pass-by" icon="speed" bodyClass="p-5 flex flex-col items-center gap-5">
          <ArcGauge value={d.vKmh} max={160} unit="KM/H" label="Estimated speed" sub={`true ${d.truth.vKmh.toFixed(1)} km/h`} />
          <div className="grid w-full grid-cols-2 gap-2">
            <Stat label="Error" value={`${err >= 0 ? '+' : ''}${err.toFixed(2)}`} unit="%" accent />
            <Stat label="κ ≈ c/v" value={d.kappa.toFixed(1)} />
            <Stat label="Pass time" value={d.tPass.toFixed(2)} unit="s" />
            <Stat label="Distance" value={d.dEst.toFixed(1)} unit="m" hint={`true ${d.truth.d} m`} />
          </div>
        </Panel>
        <Panel title="Interpolated peak track & k-means clusters" icon="scatter_plot"
          right={<span className="label">drag to zoom</span>}>
          <Chart options={trackOpts} height={330} />
        </Panel>
      </div>

      {/* row 2: 3d */}
      <Panel title="Spectrogram terrain" icon="landscape" bodyClass="p-2 sm:p-3"
        right={<span className="label hidden sm:inline">three.js · {d.spectrogram.nT}×{d.spectrogram.nF} cells</span>}>
        <Spectrogram3D spec={d.spectrogram} times={d.times} track={d.track} height={440} />
      </Panel>

      {/* row 3: grade + bars + derivative */}
      <div className="grid gap-5 lg:grid-cols-[300px_1fr_1fr]">
        <Panel title="Accuracy score" icon="verified" bodyClass="p-6 flex justify-center">
          <OctaBadge value={grade} label="Integrated grade" />
        </Panel>
        <Panel title="Error by interpolation (SNR 20 dB)" icon="tune" bodyClass="p-5 space-y-5">
          <div className="flex justify-end gap-4 text-[10px] text-ink-400">
            <span><span className="mr-1 inline-block h-1.5 w-3 bg-amber" />mean |error| %</span>
          </div>
          {Object.keys(b.snr.methods).map((m) => (
            <BarRow key={m} label={m} a={snr20(m)} max={Math.max(...Object.keys(b.snr.methods).map(snr20))} fmt={(v) => `${v.toFixed(3)} %`} />
          ))}
          <p className="text-[11px] leading-relaxed text-ink-400">
            A parabola through the log-magnitudes of three bins recovers the peak to a small fraction of a bin —
            roughly a {Math.round(snr20('none') / snr20('log-parabolic'))}× error reduction for free.
          </p>
        </Panel>
        <Panel title="Numerical derivative df/dt" icon="show_chart">
          <Chart options={derivOpts} height={230} />
        </Panel>
      </div>

      {/* row 4 */}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="E1 · Noise sensitivity" icon="noise_aware"><Chart options={snrOpts} /></Panel>
        <Panel title="E2 · FFT window length" icon="view_week"><Chart options={windowOpts} /></Panel>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="E3 · Clustering bias vs true speed" icon="directions_car"><Chart options={speedOpts} /></Panel>
        <Panel title="E5 · Finite-difference step (SNR 5 dB)" icon="functions"><Chart options={diffOpts} /></Panel>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="E4 · Conditioning & floating point" icon="memory"><Chart options={precOpts} /></Panel>
        <Panel title="E6 · Speed-of-sound perturbation" icon="device_thermostat"><Chart options={tempOpts} /></Panel>
      </div>

      {/* rings */}
      <Panel title="Pipeline indicators" icon="donut_large" bodyClass="grid grid-cols-2 gap-6 p-6 sm:grid-cols-4">
        <MiniRing value={(d.framesUsed / d.framesTotal) * 100} label="Frames used for clustering" unit="%" />
        <MiniRing value={Math.min(100, d.separation)} label="Cluster separation (Δf / σ)" color="var(--color-lilac)" decimals={1} />
        <MiniRing value={d.fit?.iterations ?? 0} max={80} label="Levenberg–Marquardt iterations" color="var(--color-teal)" />
        <MiniRing value={Math.min(100, d.kappa)} label="Condition number κ" color="var(--color-coral)" decimals={1} />
      </Panel>

      <div className="panel flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div className="text-sm text-ink-300">
          Try it on a real recording — upload a pass-by clip and download its PDF report.
          <span className="ml-1 text-ink-400">({b.runs} benchmark settings, {(b.runtimeMs / 1000).toFixed(1)} s compute)</span>
        </div>
        <Link to="/analyze" className="btn-primary"><Icon name="upload_file" size={18} /> Open analyzer</Link>
      </div>
    </div>
  )
}
