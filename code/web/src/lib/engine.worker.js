// Runs the heavy numerics off the UI thread.
import { analyzeSignal, runBenchmark } from './engine.js'

self.onmessage = (e) => {
  const { id, type, payload } = e.data
  try {
    let result
    if (type === 'analyze') result = analyzeSignal(payload.samples, payload.fs, payload.params, { spectrogram: true })
    else if (type === 'benchmark') result = runBenchmark((p) => self.postMessage({ id, progress: p }))
    else throw new Error(`unknown job ${type}`)
    self.postMessage({ id, ok: true, result })
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) })
  }
}
