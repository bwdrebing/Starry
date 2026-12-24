// ?relief=test: draws the fixed test scene with the relief renderer and times
// it at three resolutions. Open it on a phone to see what the phone can do.

import { useEffect, useRef, useState } from 'react'
import { createReliefRenderer } from './renderer.js'
import { reliefTestScene } from './testScene.js'

const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1]
const frame = () => new Promise(r => requestAnimationFrame(r))

export default function ReliefTest() {
  const ref = useRef(null)
  const [rows, setRows] = useState([])
  const [note, setNote] = useState('Working…')

  useEffect(() => {
    let live = true
    ;(async () => {
      const W = window.innerWidth, H = window.innerHeight
      const r = createReliefRenderer()
      if (!r) { setNote('This browser has no WebGL2, so relief would fall back to flat colours.'); return }
      const { layers, refLen } = reliefTestScene(Math.min(W, 700), Math.min(H, 700))
      const view = density => ({ width: W, height: H, density, x: W / 2, y: H / 2, scale: 1.4 })
      r.render(layers, view(1), {}, refLen)
      r.finish()
      const out = []
      const runs = Number(new URLSearchParams(window.location.search).get('runs')) || 5
      for (const density of [1, 1.5, 2]) {
        const times = []
        for (let i = 0; i <= runs; i++) {
          await frame()
          if (!live) return
          const t = performance.now()
          r.render(layers, view(density), {}, refLen)
          r.finish()
          if (i) times.push(performance.now() - t)   // the first run allocates
        }
        out.push([density, `${r.canvas.width} × ${r.canvas.height}`, median(times)])
        if (live) setRows([...out])
      }
      const c = ref.current
      c.width = r.canvas.width
      c.height = r.canvas.height
      c.getContext('2d').drawImage(r.canvas, 0, 0)
      setNote(`${layers.reduce((n, l) => n + l.paths.length, 0)} shapes in ${layers.length} layers. Under 300 ms at 1.5 is comfortable.`)
      c.dataset.done = '1'
    })().catch(e => setNote(`Failed: ${e.message}`))
    return () => { live = false }
  }, [])

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#111' }}>
      <canvas ref={ref} data-testid="relief-test" style={{ width: '100%', height: '100%' }} />
      <div style={{ position: 'absolute', left: 12, top: 12, padding: '10px 14px', borderRadius: 10, background: 'rgba(0,0,0,0.75)', color: '#fff', font: '14px/1.5 system-ui' }}>
        <b>Relief timing</b>
        <table><tbody>
          {rows.map(([d, s, t]) => <tr key={d}><td>{d}×</td><td style={{ padding: '0 12px' }}>{s}</td><td>{t.toFixed(0)} ms</td></tr>)}
        </tbody></table>
        <div style={{ opacity: 0.7, maxWidth: 260 }}>{note}</div>
      </div>
    </div>
  )
}
