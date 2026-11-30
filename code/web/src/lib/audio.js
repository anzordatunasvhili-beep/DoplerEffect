/** Decode any browser-supported audio file (wav, mp3, m4a, ogg, webm …) into a mono Float32Array. */
export const MAX_SECONDS = 180

export async function decodeAudioFile(file) {
  const buf = await file.arrayBuffer()
  const Ctx = window.AudioContext || window.webkitAudioContext
  if (!Ctx) throw new Error('Web Audio API not supported in this browser')
  const ctx = new Ctx()
  try {
    const audio = await ctx.decodeAudioData(buf)
    const n = Math.min(audio.length, Math.round(MAX_SECONDS * audio.sampleRate))
    const mono = new Float32Array(n)
    for (let ch = 0; ch < audio.numberOfChannels; ch++) {
      const data = audio.getChannelData(ch)
      for (let i = 0; i < n; i++) mono[i] += data[i] / audio.numberOfChannels
    }
    return { samples: mono, fs: audio.sampleRate, duration: audio.duration, truncated: audio.length > n, channels: audio.numberOfChannels }
  } catch (e) {
    throw new Error(`Could not decode "${file.name}": ${e?.message || 'unsupported format'}`)
  } finally {
    ctx.close?.()
  }
}
