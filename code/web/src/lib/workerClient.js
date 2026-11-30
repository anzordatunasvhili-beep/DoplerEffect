let worker = null
let nextId = 1
const pending = new Map()

function getWorker() {
  if (worker) return worker
  worker = new Worker(new URL('./engine.worker.js', import.meta.url), { type: 'module' })
  worker.onmessage = (e) => {
    const { id, ok, result, error, progress } = e.data
    const job = pending.get(id)
    if (!job) return
    if (progress != null) return job.onProgress?.(progress)
    pending.delete(id)
    ok ? job.resolve(result) : job.reject(new Error(error))
  }
  worker.onerror = (e) => {
    pending.forEach((j) => j.reject(new Error(e.message || 'worker error')))
    pending.clear()
    worker = null
  }
  return worker
}

export function runJob(type, payload, onProgress, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = nextId++
    pending.set(id, { resolve, reject, onProgress })
    getWorker().postMessage({ id, type, payload }, transfer)
  })
}
