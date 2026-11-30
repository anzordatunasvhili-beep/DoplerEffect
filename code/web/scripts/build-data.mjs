// Precompute the dashboard benchmark and the sample recordings (deterministic).
//   npm run data
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBenchmark, synthPassBy } from '../src/lib/engine.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
mkdirSync(join(root, 'data'), { recursive: true })
mkdirSync(join(root, 'samples'), { recursive: true })

function wav16(x, fs) {
  let peak = 0
  for (const v of x) peak = Math.max(peak, Math.abs(v))
  const n = x.length, buf = Buffer.alloc(44 + 2 * n)
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + 2 * n, 4); buf.write('WAVE', 8)
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22)
  buf.writeUInt32LE(fs, 24); buf.writeUInt32LE(fs * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34)
  buf.write('data', 36); buf.writeUInt32LE(2 * n, 40)
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round((x[i] / peak) * 0.9 * 32767), 44 + 2 * i)
  return buf
}

const truth = []
;[40, 80, 120].forEach((kmh, i) => {
  const s = synthPassBy({ speedKmh: kmh, snrDb: 15, seed: 100 + i, f0: 180 + 40 * i, d: 8 + 4 * i, duration: 8 })
  writeFileSync(join(root, 'samples', `synthetic_passby_${kmh}kmh.wav`), wav16(s.x, s.fs))
  truth.push({ file: `synthetic_passby_${kmh}kmh.wav`, kmh, f0: s.f0, d: s.d, snrDb: 15, fs: s.fs })
})
writeFileSync(join(root, 'samples', 'ground_truth.json'), JSON.stringify(truth, null, 2))

let last = 0
const bench = runBenchmark((p) => { if (p - last > 0.1) { last = p; process.stdout.write(`${Math.round(p * 100)}% `) } })
// round long floats to keep the JSON small
const json = JSON.stringify(bench, (k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toPrecision(6)) : v))
writeFileSync(join(root, 'data', 'benchmark.json'), json)
console.log(`\nbenchmark.json ${(json.length / 1024).toFixed(0)} kB, ${bench.runs} settings, ${(bench.runtimeMs / 1000).toFixed(1)} s`)
