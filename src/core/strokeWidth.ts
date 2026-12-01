// Compare the ink area per unit of contour length for matched written and assembled syllables.
// For a long pen stroke, twice the area divided by the perimeter approximates its width.
import Clipper from 'clipper-lib'
import type { Pt } from './geometry.ts'
import type { Outline } from './tracer.ts'
import { isSyllable, syllableParts } from './compose.ts'

const precision = 8
type Measurement = { paths: Clipper.Paths; area: number; perimeter: number }
const cache = new WeakMap<Outline[], Measurement>()

function measure(outlines: Outline[]): Measurement {
  const cached = cache.get(outlines)
  if (cached) return cached
  const paths: Clipper.Paths = []
  let area = 0, perimeter = 0
  for (const { segs, hole } of outlines) {
    const path: Clipper.Path = []
    for (const [a, b, c, d] of segs) {
      const length = Math.hypot(a[0] - b[0], a[1] - b[1]) + Math.hypot(b[0] - c[0], b[1] - c[1]) + Math.hypot(c[0] - d[0], c[1] - d[1])
      const steps = Math.max(2, Math.ceil(length / 8))
      for (let i = 0; i < steps; i++) {
        const t = i / steps, u = 1 - t
        const point = (k: number) => Math.round(precision * (u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]))
        path.push({ X: point(0), Y: point(1) })
      }
    }
    if (Clipper.Clipper.Orientation(path) === hole) path.reverse()
    area += Clipper.Clipper.Area(path) / (precision * precision)
    perimeter += Clipper.JS.PerimeterOfPath(path, true, precision)
    paths.push(path)
  }
  const result = { paths, area, perimeter }
  cache.set(outlines, result)
  return result
}

export function strokeWidth(outlines: Outline[]): number {
  const { area, perimeter } = measure(outlines)
  return perimeter ? 2 * area / perimeter : 0
}

/** Offset radius in unscaled jamo coordinates, robust to unusual letters and tiny samples. */
export function matchedRadius(written: { key: string; outlines: Outline[] }[], variants: Map<string, Outline[]>, scale: number, writtenScale: (key: string) => number): number {
  const differences: number[] = []
  for (const g of written) {
    if (!isSyllable(g.key)) continue
    const parts = syllableParts(g.key, variants)
    if (!parts) continue
    let area = 0, perimeter = 0
    for (const part of parts) {
      const m = measure(variants.get(part)!)
      area += m.area
      perimeter += m.perimeter
    }
    if (perimeter) differences.push(strokeWidth(g.outlines) * writtenScale(g.key) / scale - 2 * area / perimeter)
  }
  if (differences.length < 3) return 0
  differences.sort((a, b) => a - b)
  return differences[Math.floor(differences.length / 2)] / 2
}

export function matchStroke(outlines: Outline[], radius: number): Outline[] {
  if (Math.abs(radius) < 0.6) return outlines
  const { paths } = measure(outlines)
  const limit = 0.22 * strokeWidth(outlines)
  const holes = outlines.filter((o) => o.hole).length
  const offset = new Clipper.ClipperOffset(2, precision * 0.4)
  offset.AddPaths(paths, Clipper.JoinType.jtRound, Clipper.EndType.etClosedPolygon)
  // Back off if a fine stroke splits, two pieces merge, or a counter closes.
  for (let r = Math.min(limit, Math.max(-limit, radius)); Math.abs(r) >= 0.6; r /= 2) {
    const result: Clipper.Paths = []
    offset.Execute(result, r * precision)
    const clean = Clipper.Clipper.CleanPolygons(result, precision * 0.4).filter((p) => p.length >= 3)
    if (clean.length !== paths.length || clean.filter((p) => !Clipper.Clipper.Orientation(p)).length !== holes) continue
    return clean.map((path) => {
      const points: Pt[] = path.map((p) => [p.X / precision, p.Y / precision])
      return { hole: !Clipper.Clipper.Orientation(path), segs: points.map((a, i) => {
        const b = points[(i + 1) % points.length]
        return [a, a, b, b]
      }) }
    })
  }
  return outlines
}
