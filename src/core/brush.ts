// Hand corrections to a traced glyph: round-brush strokes that add ink or erase it, painted over the mask the
// scanner extracted. They are kept as strokes rather than pixels, so they survive re-tracing at another stroke
// weight and can be undone one by one. The editor and the worker paint them with this same code.
import { CROP } from './geometry.ts'

/** `pts` are crop pixels (0..CROP) as [x0, y0, x1, y1, ...]; `r` is the brush radius in crop pixels. */
export type BrushStroke = { erase: boolean; r: number; pts: number[] }

export type PartMove = { kind: 'part'; polygon?: [number, number][]; x: number; y: number; width: number; height: number; cx: number; cy: number; scale: number }
export type Stroke = BrushStroke | PartMove

/** Cut from the current mask, then composite only the transformed ink. */
function movePart(mask: Uint8Array, w: number, p: PartMove) {
  const k = w / CROP
  const edge = (x: number) => Math.max(0, Math.min(w, Math.ceil(k * x - 0.5)))
  const x0 = edge(p.x), y0 = edge(p.y), x1 = edge(p.x + p.width), y1 = edge(p.y + p.height)
  const source = new Uint8Array(mask.length)
  const cut = (y: number, start: number, end: number) => {
    const a = y * w + start, b = y * w + end
    source.set(mask.subarray(a, b), a)
    mask.fill(0, a, b)
  }
  for (let y = y0; y < y1; y++) {
    if (!p.polygon) { cut(y, x0, x1); continue } // previously saved rectangle
    const scanY = (y + 0.5) / k
    const crossings: number[] = []
    let previous = p.polygon[p.polygon.length - 1]
    for (const current of p.polygon) {
      const [ax, ay] = previous, [bx, by] = current
      if ((ay > scanY) !== (by > scanY)) crossings.push(ax + (scanY - ay) * (bx - ax) / (by - ay))
      previous = current
    }
    crossings.sort((a, b) => a - b)
    for (let i = 1; i < crossings.length; i += 2) cut(y, edge(crossings[i - 1]), edge(crossings[i]))
  }
  const left = p.cx - p.width * p.scale / 2, top = p.cy - p.height * p.scale / 2
  const right = edge(left + p.width * p.scale), bottom = edge(top + p.height * p.scale)
  for (let y = edge(top); y < bottom; y++) {
    const sy = Math.floor(k * p.y + (y + 0.5 - k * top) / p.scale)
    for (let x = edge(left); x < right; x++) {
      const sx = Math.floor(k * p.x + (x + 0.5 - k * left) / p.scale)
      if (sy >= y0 && sy < y1 && sx >= x0 && sx < x1 && source[sy * w + sx]) mask[y * w + x] = 255
    }
  }
}

/** Paint strokes into a `w`×`w` mask (0 / 255) that covers the crop at `w / CROP` pixels per crop pixel. */
export function paintStrokes(mask: Uint8Array, w: number, strokes: Stroke[]): void {
  for (const s of strokes) {
    if ('kind' in s) movePart(mask, w, s)
    else paintSegments(mask, w, s, 0)
  }
}

/** Paint the part of one stroke from point `from` on (to extend a stroke that is being drawn). */
export function paintSegments(mask: Uint8Array, w: number, s: BrushStroke, from: number): void {
  const k = w / CROP
  const v = s.erase ? 0 : 255
  const r = s.r * k, r2 = r * r
  const n = s.pts.length / 2
  for (let i = Math.max(0, from - 1); i < Math.max(1, n - 1); i++) {
    const ax = s.pts[2 * i] * k, ay = s.pts[2 * i + 1] * k
    const bx = n > 1 ? s.pts[2 * i + 2] * k : ax, by = n > 1 ? s.pts[2 * i + 3] * k : ay
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r))
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)), y1 = Math.min(w - 1, Math.ceil(Math.max(ay, by) + r))
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5
        const t = len2 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
        const qx = ax + t * dx - px, qy = ay + t * dy - py
        if (qx * qx + qy * qy <= r2) mask[y * w + x] = v
      }
    }
  }
}
