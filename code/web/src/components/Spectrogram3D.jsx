import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const W = 10, D = 6, H = 3.2 // scene extents: time (x), frequency (z), level (y)

/**
 * Point-cloud terrain of the spectrogram (time × frequency × dB level),
 * with the estimated frequency track drawn as an amber line on the surface.
 */
export default function Spectrogram3D({ spec, times, track, height = 420, autoRotate = true }) {
  const mount = useRef(null)

  useEffect(() => {
    const el = mount.current
    if (!el || !spec) return
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog(0x12141c, 12, 26)
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
    camera.position.set(7.5, 6.2, 9.5)

    const { nT, nF } = spec
    // lift only what rises above the noise floor (median level) so peaks form ridges
    const sorted = Float32Array.from(spec.values).sort()
    const floor = sorted[Math.floor(sorted.length * 0.5)]
    const lifted = spec.values.map((v) => Math.max(0, (v - floor) / (1 - floor + 1e-9)))
    // separable box blur (purely visual): narrow spectral lines -> broad mountain ridges
    const blur = (src, rT, rF) => {
      const tmp = new Float32Array(src.length), out = new Float32Array(src.length)
      for (let i = 0; i < nT; i++) for (let j = 0; j < nF; j++) {
        let s = 0, m = 0
        for (let k = -rF; k <= rF; k++) { const jj = j + k; if (jj >= 0 && jj < nF) { s += src[i * nF + jj]; m++ } }
        tmp[i * nF + j] = s / m
      }
      for (let i = 0; i < nT; i++) for (let j = 0; j < nF; j++) {
        let s = 0, m = 0
        for (let k = -rT; k <= rT; k++) { const ii = i + k; if (ii >= 0 && ii < nT) { s += tmp[ii * nF + j]; m++ } }
        out[i * nF + j] = s / m
      }
      return out
    }
    const soft = blur(blur(lifted, 2, 4), 2, 4)
    let sMax = 1e-9
    for (const v of soft) sMax = Math.max(sMax, v)
    // keep a hint of the sharp lines on top of the smooth relief
    const values = lifted.map((v, i) => 0.75 * (soft[i] / sMax) + 0.25 * v)
    const hAt = (u, w) => {
      // bilinear height at fractional grid coords (u along time, w along freq)
      const i = Math.min(nT - 2, Math.max(0, Math.floor(u))), j = Math.min(nF - 2, Math.max(0, Math.floor(w)))
      const a = u - i, b = w - j
      const v00 = values[i * nF + j], v10 = values[(i + 1) * nF + j], v01 = values[i * nF + j + 1], v11 = values[(i + 1) * nF + j + 1]
      return (v00 * (1 - a) + v10 * a) * (1 - b) + (v01 * (1 - a) + v11 * a) * b
    }

    // ── point cloud ──
    const per = 3
    const count = (nT - 1) * (nF - 1) * per
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3)
    let seed = 12345
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    let q = 0
    for (let i = 0; i < nT - 1; i++) for (let j = 0; j < nF - 1; j++) for (let k = 0; k < per; k++) {
      const u = i + rnd(), w = j + rnd()
      const h = hAt(u, w)
      const y = Math.pow(h, 1.25) * H + (rnd() - 0.5) * 0.04
      pos[q * 3] = (u / (nT - 1) - 0.5) * W
      pos[q * 3 + 1] = y
      pos[q * 3 + 2] = (0.5 - w / (nF - 1)) * D
      const c = 0.12 + 0.88 * Math.pow(h, 0.9)
      col[q * 3] = c; col[q * 3 + 1] = c; col[q * 3 + 2] = c * 1.04
      q++
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const mat = new THREE.PointsMaterial({
      size: 0.035, vertexColors: true, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    })
    scene.add(new THREE.Points(geo, mat))

    // ── estimated track ──
    let trackGeo, trackMat
    if (times?.length && track?.length) {
      const pts = []
      for (let i = 0; i < times.length; i++) {
        const u = ((times[i] - spec.t0) / (spec.t1 - spec.t0)) * (nT - 1)
        const w = ((track[i] - spec.f0) / (spec.f1 - spec.f0)) * (nF - 1)
        if (u < 0 || u > nT - 1 || w < 0 || w > nF - 1) continue
        pts.push(new THREE.Vector3((u / (nT - 1) - 0.5) * W, Math.pow(hAt(u, w), 1.25) * H + 0.08, (0.5 - w / (nF - 1)) * D))
      }
      trackGeo = new THREE.BufferGeometry().setFromPoints(pts)
      trackMat = new THREE.LineBasicMaterial({ color: 0xf5a524, transparent: true, opacity: 0.95 })
      scene.add(new THREE.Line(trackGeo, trackMat))
    }

    // ── floor grid + frame ──
    const grid = new THREE.GridHelper(12, 24, 0x3d4459, 0x232838)
    grid.position.y = -0.02
    grid.material.transparent = true
    grid.material.opacity = 0.6
    scene.add(grid)
    const box = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(W, 0.001, D)),
      new THREE.LineBasicMaterial({ color: 0x6f7891, transparent: true, opacity: 0.5 }),
    )
    scene.add(box)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.enableZoom = false
    controls.enablePan = false
    controls.autoRotate = autoRotate && !reduced
    controls.autoRotateSpeed = 0.5
    controls.target.set(0, 0.9, 0)
    controls.maxPolarAngle = Math.PI * 0.49

    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      camera.aspect = w / Math.max(1, h)
      camera.position.setLength(w < 560 ? 16 : 13.5)
      camera.updateProjectionMatrix()
    }
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    resize()

    let raf
    const loop = () => { controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop) }
    loop()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      geo.dispose(); mat.dispose(); trackGeo?.dispose(); trackMat?.dispose()
      grid.geometry.dispose(); grid.material.dispose(); box.geometry.dispose(); box.material.dispose()
      renderer.dispose()
      el.removeChild(renderer.domElement)
    }
  }, [spec, times, track, autoRotate])

  return (
    <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ height }}>
      <div ref={mount} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      {spec && (
        <>
          <div className="pointer-events-none absolute left-3 top-3 font-mono text-[10px] leading-relaxed text-ink-300">
            <div>SPECTROGRAM · |X(t,f)| dB</div>
            <div>t {spec.t0.toFixed(2)}–{spec.t1.toFixed(2)} s</div>
            <div>f {spec.f0.toFixed(0)}–{spec.f1.toFixed(0)} Hz</div>
          </div>
          <div className="pointer-events-none absolute bottom-3 right-3 font-mono text-[10px] text-ink-400">
            drag to orbit · <span className="text-amber">━</span> peak track
          </div>
        </>
      )}
    </div>
  )
}
