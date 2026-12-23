import { useEffect, useRef } from 'react'
import toShapes from '@hhogg/antwerp/lib/cjs/toShapes'
import { generateMultigrid } from './penrose'
import { generateGirih } from './girih'
import { getSubgrid } from './subgrid'
import { generateDualTiling, DUAL_PREFIX } from './dual'
import { generateSubdivision, SUB_COLORS } from './subdivide'
import { generateTruchetTiling, drawTruchetShapes } from './truchet'

const PALETTE = {
  3:  ['rgba(255,107, 87,0.25)', 'rgba(255,107, 87,0.85)'],
  4:  ['rgba( 72,149,239,0.25)', 'rgba( 72,149,239,0.85)'],
  5:  ['rgba( 67,210,163,0.25)', 'rgba( 67,210,163,0.85)'],
  6:  ['rgba(167, 86,255,0.25)', 'rgba(167, 86,255,0.85)'],
  8:  ['rgba( 67,210,163,0.25)', 'rgba( 67,210,163,0.85)'],
  12: ['rgba(255,200, 55,0.25)', 'rgba(255,200, 55,0.85)'],
}
const DEFAULT_COLOR = ['rgba(200,200,255,0.2)', 'rgba(200,200,255,0.8)']

const MULTIGRID_COLORS = [
  ['rgba(255,195, 40,0.28)', 'rgba(255,195, 40,0.90)'],
  ['rgba(255,120, 40,0.22)', 'rgba(255,140, 50,0.85)'],
  ['rgba(220,  60, 60,0.22)', 'rgba(230,  80, 80,0.85)'],
  ['rgba(140,  60,220,0.22)', 'rgba(160,  80,230,0.85)'],
]

const GIRIH_COLORS = {
  decagon: ['rgba(255,195, 40,0.24)', 'rgba(255,195, 40,0.90)'],
  hexagon: ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],
  bowtie:  ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'],
  pentagon: ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],
  rhombus: ['rgba(167,  86,255,0.22)', 'rgba(167,  86,255,0.85)'],
}

// Sub-grid tiles (quasi-periodic rhombi refined into 2n-gons etc.) by kind.
const SUBGRID_COLORS = {
  rosette:    ['rgba(255,195, 40,0.24)', 'rgba(255,195, 40,0.90)'],  // gold
  union:      ['rgba(255,120, 40,0.22)', 'rgba(255,140, 50,0.85)'],  // amber
  shield:     ['rgba( 72,149,239,0.22)', 'rgba( 72,149,239,0.85)'],  // blue
  bowtie:     ['rgba(220,  70, 60,0.22)', 'rgba(230,  90, 75,0.85)'],  // red
  interstice: ['rgba( 67,210,163,0.22)', 'rgba( 67,210,163,0.85)'],  // teal
}

export default function TilingThumbnail({ configuration, size = 88 }) {
  const canvasRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    canvas.width = size
    canvas.height = size

    const ctx = canvas.getContext('2d')
    ctx.clearRect(0, 0, size, size)
    ctx.save()
    ctx.translate(size / 2, size / 2)

    if (configuration === 'truchet') {
      const shapes = generateTruchetTiling(size, size)
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'
      ctx.lineWidth = 1
      drawTruchetShapes(ctx, shapes)
      ctx.restore()
      return
    }

    let shapes = []
    let lineScale = 1
    if (configuration.startsWith('penrose')) {
      const sym = parseInt(configuration.slice(6)) || 5
      // The multigrid sizes its tiles for the full canvas, far too fine to
      // read at thumbnail scale; generate for a larger virtual canvas so the
      // thumbnail zooms in on the tiling's rotationally symmetric centre.
      shapes = generateMultigrid(size * 4, size * 4, sym)
    } else if (configuration.startsWith('girih-')) {
      shapes = generateGirih(size, size, configuration.slice(6))
    } else if (configuration.startsWith('subgrid')) {
      // Same zoom-in as the multigrid thumbnails above.
      shapes = getSubgrid(size * 4, size * 4, parseInt(configuration.slice(7)) || 7)
    } else if (configuration.startsWith(DUAL_PREFIX)) {
      // Boundary vertices yield no dual face, so generate the base tiling a
      // little larger than the thumbnail to keep its corners filled.
      try {
        shapes = generateDualTiling(toShapes, configuration, size * 1.6, size * 1.6, 32)
      } catch {
        ctx.restore()
        return
      }
    } else if (configuration.startsWith('sub-')) {
      // Generate at 3× and draw scaled down, so the minimum tile size guard
      // does not cut the hierarchy short and the scale changes stay visible.
      shapes = generateSubdivision(size * 3, size * 3, configuration, 2)
      ctx.scale(1 / 3, 1 / 3)
      lineScale = 3
    } else {
      try {
        const data = toShapes({ configuration, width: size, height: size, shapeSize: 32 })
        shapes = data?.shapes ?? []
      } catch {
        ctx.restore()
        return
      }
    }

    for (const shape of shapes) {
      const vertices = shape[0]
      const meta = shape[1]
      if (!vertices || vertices.length < 3) continue
      let [fill, stroke] = PALETTE[vertices.length] ?? DEFAULT_COLOR
      if (meta?.multigrid) [fill, stroke] = MULTIGRID_COLORS[meta.diff - 1] ?? DEFAULT_COLOR
      if (meta?.girih) [fill, stroke] = GIRIH_COLORS[meta.kind] ?? DEFAULT_COLOR
      if (meta?.sub) [fill, stroke] = SUB_COLORS[meta.kind] ?? DEFAULT_COLOR
      if (meta?.subgrid) [fill, stroke] = SUBGRID_COLORS[meta.kind] ?? DEFAULT_COLOR
      ctx.beginPath()
      ctx.moveTo(vertices[0][0], vertices[0][1])
      for (let i = 1; i < vertices.length; i++) ctx.lineTo(vertices[i][0], vertices[i][1])
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = stroke
      ctx.lineWidth = 0.5 * lineScale
      ctx.stroke()
    }

    ctx.restore()
  }, [configuration, size])

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      style={{ display: 'block', width: size, height: size }}
    />
  )
}
