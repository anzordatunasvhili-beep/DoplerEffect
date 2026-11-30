import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Chart, { COLORS } from '../components/Chart.jsx'
import Spectrogram3D from '../components/Spectrogram3D.jsx'
import { ArcGauge, Icon, Panel, Stat } from '../components/ui.jsx'
import { DEFAULT_PARAMS } from '../lib/engine.js'
import { decodeAudioFile } from '../lib/audio.js'
import { runJob } from '../lib/workerClient.js'
import { compactResult, downloadBlob, loadRecords, recordsToCsv, saveRecords } from '../lib/records.js'
import { analysisReport } from '../lib/report.js'

const SAMPLES = [
  { file: 'synthetic_passby_40kmh.wav', kmh: 40 },
  { file: 'synthetic_passby_80kmh.wav', kmh: 80 },
  { file: 'synthetic_passby_120kmh.wav', kmh: 120 },
]
const uid = () => Math.random().toString(36).slice(2, 10)

export default function Analyzer() {
  const [records, setRecords] = useState(loadRecords)
  const [selectedId, setSelectedId] = useState(() => loadRecords()[0]?.id ?? null)
  const [params, setParams] = useState(DEFAULT_PARAMS)
  const [dragging, setDragging] = useState(false)
  const audio = useRef(new Map()) // id -> { samples, fs, url }  (this session only)
  const queue = useRef(Promise.resolve())
  const inputRef = useRef(null)

  useEffect(() => { saveRecords(records) }, [records])
  useEffect(() => () => audio.current.forEach((a) => a.url && URL.revokeObjectURL(a.url)), [])

  const patch = useCallback((id, upd) => setRecords((rs) => rs.map((r) => (r.id === id ? { ...r, ...upd } : r))), [])

  const analyze = useCallback((id, p) => {
    queue.current = queue.current.then(async () => {
      const a = audio.current.get(id)
      if (!a) return
      patch(id, { status: 'processing', error: null })
      try {
        const result = await runJob('analyze', { samples: a.samples, fs: a.fs, params: p })
        patch(id, { status: 'done', result: compactResult(result), analysedAt: new Date().toISOString() })
      } catch (e) {
        patch(id, { status: 'error', error: e.message })
      }
    })
    return queue.current
  }, [patch])

  const addFiles = useCallback(async (files, referenceKmh = null) => {
    for (const file of files) {
      const id = uid()
      const rec = { id, name: file.name, size: file.size, createdAt: new Date().toISOString(), referenceKmh, status: 'decoding', result: null }
      setRecords((rs) => [rec, ...rs])
      setSelectedId(id)
      try {
        const dec = await decodeAudioFile(file)
        audio.current.set(id, { samples: dec.samples, fs: dec.fs, url: URL.createObjectURL(file) })
        patch(id, { status: 'queued', truncated: dec.truncated })
        analyze(id, params)
      } catch (e) {
        patch(id, { status: 'error', error: e.message })
      }
    }
  }, [analyze, params, patch])

  const loadSample = async (s) => {
    const res = await fetch(`/samples/${s.file}`)
    const blob = await res.blob()
    addFiles([new File([blob], s.file, { type: 'audio/wav' })], s.kmh)
  }

  // deep link: /analyze?sample=80 loads a sample recording straight away
  const autoLoaded = useRef(false)
  useEffect(() => {
    if (autoLoaded.current) return
    autoLoaded.current = true
    const kmh = Number(new URLSearchParams(window.location.search).get('sample'))
    const s = SAMPLES.find((x) => x.kmh === kmh)
    if (s) loadSample(s)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|m4a|ogg|flac|webm|aac)$/i.test(f.name))
    if (files.length) addFiles(files)
  }

  const remove = (id) => {
    const a = audio.current.get(id)
    if (a?.url) URL.revokeObjectURL(a.url)
    audio.current.delete(id)
    setRecords((rs) => rs.filter((r) => r.id !== id))
    if (selectedId === id) setSelectedId(null)
  }

  const selected = records.find((r) => r.id === selectedId) || null
  const hasAudio = selected && audio.current.has(selected.id)

  return (
    <div className="space-y-5">
      <div>
        <div className="label">Upload · analyse · report</div>
        <h1 className="mt-1 text-2xl font-light text-ink-100 sm:text-3xl">Analyse a pass-by recording</h1>
        <p className="mt-1 max-w-2xl text-sm text-ink-300">
          Record a vehicle driving past at constant speed with your phone held still, 5–20 m from the road. Upload WAV, MP3, M4A or OGG.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        {/* dropzone */}
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`panel grid-bg flex min-h-[210px] flex-col items-center justify-center gap-3 border-2 border-dashed p-6 text-center transition ${
            dragging ? 'border-amber bg-amber-soft' : 'border-white/10'}`}>
          <Icon name="upload_file" size={40} className="text-amber" />
          <div className="text-ink-100">Drop audio files here</div>
          <div className="text-xs text-ink-400">Processed locally in your browser · nothing is uploaded to a server</div>
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            <button className="btn-primary" onClick={() => inputRef.current?.click()}>
              <Icon name="folder_open" size={18} /> Choose files
            </button>
            {SAMPLES.map((s) => (
              <button key={s.file} className="btn-ghost" onClick={() => loadSample(s)}>
                <Icon name="music_note" size={18} /> Sample {s.kmh} km/h
              </button>
            ))}
          </div>
          <input ref={inputRef} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" multiple hidden
            onChange={(e) => { addFiles([...e.target.files]); e.target.value = '' }} />
        </div>

        <ParamsPanel params={params} setParams={setParams}
          onApply={() => selected && hasAudio && analyze(selected.id, params)} canApply={!!hasAudio} />
      </div>

      <RecordsPanel records={records} selectedId={selectedId} onSelect={setSelectedId} onRemove={remove}
        onClear={() => { records.forEach((r) => remove(r.id)); setRecords([]) }} />

      {selected && <RecordDetail record={selected} audioUrl={audio.current.get(selected.id)?.url} hasAudio={hasAudio}
        onReference={(v) => patch(selected.id, { referenceKmh: v })} />}
    </div>
  )
}

function ParamsPanel({ params, setParams, onApply, canApply }) {
  const set = (k) => (e) => {
    const t = e.target
    setParams((p) => ({ ...p, [k]: t.type === 'checkbox' ? t.checked : t.type === 'number' ? Number(t.value) : t.value }))
  }
  const num = (k, label, step = 1, unit) => (
    <label className="space-y-1">
      <span className="label block">{label}{unit && <span className="normal-case tracking-normal"> [{unit}]</span>}</span>
      <input className="field" type="number" step={step} value={params[k]} onChange={set(k)} />
    </label>
  )
  return (
    <Panel title="Parameters" icon="tune" bodyClass="p-4 space-y-3"
      right={<button className="text-xs text-ink-400 hover:text-amber" onClick={() => setParams(DEFAULT_PARAMS)}>reset</button>}>
      <div className="grid grid-cols-2 gap-3">
        {num('fMin', 'f min', 10, 'Hz')}
        {num('fMax', 'f max', 50, 'Hz')}
        <label className="space-y-1">
          <span className="label block">FFT length</span>
          <select className="field" value={params.nFft} onChange={set('nFft')}>
            {['auto', 1024, 2048, 4096, 8192, 16384].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="label block">Interpolation</span>
          <select className="field" value={params.interp} onChange={set('interp')}>
            {['log-parabolic', 'parabolic', 'none'].map((n) => <option key={n}>{n}</option>)}
          </select>
        </label>
        {num('tempC', 'Air temp', 1, '°C')}
        {num('diffStep', 'Diff. step h', 1)}
        {num('median', 'Median width', 2)}
        {num('gateDb', 'Energy gate', 1, 'dB')}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-amber" checked={params.gated} onChange={set('gated')} /> gated k-means</label>
        <label className="flex items-center gap-2"><input type="checkbox" className="accent-amber" checked={params.refine} onChange={set('refine')} /> LS refinement</label>
      </div>
      <button className="btn-ghost w-full justify-center" onClick={onApply} disabled={!canApply}
        title={canApply ? '' : 'Select a record uploaded in this session'}>
        <Icon name="autorenew" size={18} /> Re-analyse selected
      </button>
    </Panel>
  )
}

const STATUS = {
  decoding: ['hourglass_top', 'text-ink-300', 'decoding'],
  queued: ['schedule', 'text-ink-300', 'queued'],
  processing: ['progress_activity', 'text-amber animate-spin', 'analysing'],
  done: ['check_circle', 'text-teal', 'done'],
  error: ['error', 'text-coral', 'error'],
}

function RecordsPanel({ records, selectedId, onSelect, onRemove, onClear }) {
  return (
    <Panel title={`Records (${records.length})`} icon="folder_special" bodyClass="p-0"
      right={records.length > 0 && (
        <div className="flex gap-1">
          <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => downloadBlob(recordsToCsv(records), 'doppler_records.csv', 'text/csv')}>
            <Icon name="download" size={16} /> CSV
          </button>
          <button className="btn-ghost !px-2 !py-1 text-xs" onClick={() => confirm('Delete all records?') && onClear()}>
            <Icon name="delete_sweep" size={16} /> Clear
          </button>
        </div>
      )}>
      {records.length === 0 ? (
        <div className="px-5 py-8 text-center text-sm text-ink-400">No recordings yet — upload one or try a sample.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="label text-left">
                <th className="px-5 py-2 font-normal">#</th>
                <th className="py-2 font-normal">File</th>
                <th className="py-2 font-normal">Status</th>
                <th className="py-2 text-right font-normal">Speed</th>
                <th className="py-2 text-right font-normal">Reference</th>
                <th className="py-2 text-right font-normal">Error</th>
                <th className="px-5 py-2 text-right font-normal">Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r, i) => {
                const [icon, cls, txt] = STATUS[r.status] || STATUS.error
                const err = r.result && r.referenceKmh ? ((r.result.vKmh - r.referenceKmh) / r.referenceKmh) * 100 : null
                return (
                  <tr key={r.id} onClick={() => onSelect(r.id)}
                    className={`cursor-pointer border-t border-white/5 transition hover:bg-white/[.03] ${r.id === selectedId ? 'bg-amber/5' : ''}`}>
                    <td className="px-5 py-2.5"><span className="num grid h-5 w-5 place-items-center rounded bg-ink-700 text-[10px]">{i + 1}</span></td>
                    <td className="max-w-[16rem] truncate py-2.5 text-ink-100" title={r.name}>{r.name}</td>
                    <td className="py-2.5">
                      <span className={`inline-flex items-center gap-1 text-xs ${cls.includes('coral') ? 'text-coral' : 'text-ink-300'}`} title={r.error || ''}>
                        <Icon name={icon} size={16} className={cls} /> {txt}
                      </span>
                    </td>
                    <td className="num py-2.5 text-right text-amber">{r.result ? `${r.result.vKmh.toFixed(1)} km/h` : '—'}</td>
                    <td className="num py-2.5 text-right">{r.referenceKmh ? `${r.referenceKmh} km/h` : '—'}</td>
                    <td className={`num py-2.5 text-right ${err == null ? '' : Math.abs(err) < 3 ? 'text-teal' : 'text-coral'}`}>
                      {err == null ? '—' : `${err >= 0 ? '+' : ''}${err.toFixed(2)} %`}
                    </td>
                    <td className="px-5 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <button className="p-1 text-ink-400 hover:text-amber disabled:opacity-30" title="Download PDF report"
                        disabled={!r.result?.labels} onClick={() => analysisReport(r)}>
                        <Icon name="picture_as_pdf" size={18} />
                      </button>
                      <button className="p-1 text-ink-400 hover:text-coral" title="Delete" onClick={() => onRemove(r.id)}>
                        <Icon name="delete" size={18} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function RecordDetail({ record, audioUrl, hasAudio, onReference }) {
  const r = record.result
  const [ref, setRef] = useState(record.referenceKmh ?? '')
  useEffect(() => { setRef(record.referenceKmh ?? '') }, [record.id, record.referenceKmh])

  const trackOpts = useMemo(() => {
    if (!r?.labels) return null
    const pts = (lab) => r.times.map((t, i) => (r.labels[i] === lab ? [t, r.track[i]] : null)).filter(Boolean)
    const fit = r.fit ? r.times.map((t) => { const s = t - r.fit.tc; return [t, r.fit.M - (r.fit.H * s) / Math.hypot(s, r.fit.tau)] }) : []
    return {
      chart: { type: 'scatter', zooming: { type: 'x' } },
      xAxis: { title: { text: 'time [s]' }, plotLines: [{ value: r.tPass, color: COLORS.coral, width: 1, dashStyle: 'Dot' }] },
      yAxis: {
        title: { text: 'frequency [Hz]' },
        plotLines: [{ value: r.fa, color: COLORS.amber, dashStyle: 'Dash', width: 1 }, { value: r.fr, color: COLORS.lilac, dashStyle: 'Dash', width: 1 }],
      },
      tooltip: { headerFormat: '', pointFormat: '{series.name}: <b>{point.y:.2f} Hz</b> @ {point.x:.2f} s' },
      series: [
        { name: 'LS fit', type: 'line', data: fit, color: COLORS.coral, marker: { enabled: false } },
        { name: 'approach', data: pts(0), color: COLORS.amber, marker: { radius: 2.5 } },
        { name: 'recede', data: pts(1), color: COLORS.lilac, marker: { radius: 2.5 } },
        { name: 'transition', data: pts(-1), color: COLORS.grey, marker: { radius: 2 } },
      ],
    }
  }, [r])

  const derivOpts = useMemo(() => r?.dfdt && ({
    chart: { type: 'line' },
    xAxis: { title: { text: 'time [s]' } },
    yAxis: { title: { text: 'df/dt [Hz/s]' } },
    legend: { enabled: false },
    tooltip: { valueDecimals: 2 },
    series: [{ name: 'df/dt', data: r.times.map((t, i) => [t, r.dfdt[i]]), color: COLORS.amber, marker: { enabled: false } }],
  }), [r])

  if (!r) {
    return (
      <Panel title={record.name} icon="graphic_eq">
        <div className="text-sm text-ink-300">
          {record.status === 'error' ? <span className="text-coral">{record.error}</span> : 'Analysing…'}
        </div>
      </Panel>
    )
  }

  const err = record.referenceKmh ? ((r.vKmh - record.referenceKmh) / record.referenceKmh) * 100 : null
  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
        <Panel title="Result" icon="speed" bodyClass="p-5 flex flex-col items-center gap-4">
          <ArcGauge value={r.vKmh} max={Math.max(160, Math.ceil(r.vKmh / 20) * 20)} unit="KM/H" label="Estimated speed"
            sub={`${r.vMps.toFixed(2)} m/s`} />
          <div className="grid w-full grid-cols-2 gap-2">
            <Stat label="fa" value={r.fa.toFixed(2)} unit="Hz" />
            <Stat label="fr" value={r.fr.toFixed(2)} unit="Hz" />
            <Stat label="Pass time" value={r.tPass.toFixed(2)} unit="s" />
            <Stat label="Distance" value={Number.isFinite(r.dEst) ? r.dEst.toFixed(1) : '—'} unit="m" />
            <Stat label="κ" value={r.kappa.toFixed(1)} hint="1 % Δf → κ % Δv" />
            <Stat label="Error" value={err == null ? '—' : `${err >= 0 ? '+' : ''}${err.toFixed(2)}`} unit={err == null ? '' : '%'} accent={err != null} />
          </div>
          <label className="w-full space-y-1">
            <span className="label block">Reference speed (radar / speedometer) [km/h]</span>
            <div className="flex gap-2">
              <input className="field" type="number" min="0" value={ref} placeholder="optional"
                onChange={(e) => setRef(e.target.value)}
                onBlur={() => onReference(ref === '' ? null : Number(ref))} />
            </div>
          </label>
          <button className="btn-primary w-full justify-center" onClick={() => analysisReport(record)} disabled={!r.labels}>
            <Icon name="picture_as_pdf" size={18} /> Download PDF report
          </button>
          {audioUrl && <audio controls src={audioUrl} className="w-full" />}
        </Panel>
        <div className="space-y-5">
          <Panel title={record.name} icon="scatter_plot"
            right={<span className="label">{r.fs} Hz · {r.duration.toFixed(1)} s · N={r.params.nFft}</span>}>
            {trackOpts ? <Chart options={trackOpts} height={300} /> : <div className="text-sm text-ink-400">Re-upload the file to see the plots.</div>}
            {r.warnings?.map((w) => (
              <div key={w} className="mt-3 flex items-start gap-2 rounded-md bg-coral/10 px-3 py-2 text-xs text-coral">
                <Icon name="warning" size={16} /> {w}
              </div>
            ))}
            {record.truncated && <div className="mt-2 text-xs text-ink-400">Only the first 180 s were analysed.</div>}
            {!hasAudio && <div className="mt-2 text-xs text-ink-400">Stored record — upload the file again to re-analyse with new parameters.</div>}
          </Panel>
          {derivOpts && <Panel title="Numerical derivative df/dt" icon="show_chart"><Chart options={derivOpts} height={200} /></Panel>}
        </div>
      </div>
      {r.spectrogram && (
        <Panel title="Spectrogram terrain" icon="landscape" bodyClass="p-2 sm:p-3">
          <Spectrogram3D spec={r.spectrogram} times={r.times} track={r.track} height={400} />
        </Panel>
      )}
    </div>
  )
}
