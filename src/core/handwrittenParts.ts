// Measure separable regions of directly written syllables. Coordinates in the small
// ink map increase upwards, like the original font outlines.
import { decompose, jamoCell, syllableParts, type Rect } from './compose.ts'
import { strokeWidth } from './strokeWidth.ts'
import { bounds, median } from './layout.ts'
import { mapOutlines, type Outline } from './tracer.ts'

const N = 48
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
type Ink = { box: Rect; rows: Uint8Array }
const cachedInk = new WeakMap<Outline[], Ink>()

function inkMap(outlines: Outline[]): Ink {
  const cached = cachedInk.get(outlines)
  if (cached) return cached
  const box = bounds(outlines)
  const width = Math.max(1, box[2] - box[0]), height = Math.max(1, box[3] - box[1])
  const lines: number[][] = Array.from({ length: N }, () => [])
  for (const outline of outlines) for (const [a, b, c, d] of outline.segs) {
    let x = (a[0] - box[0]) * N / width, y = (a[1] - box[1]) * N / height
    for (let k = 1; k <= 5; k++) {
      const t = k / 5, u = 1 - t
      const at = (i: number) => u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * d[i]
      const nx = (at(0) - box[0]) * N / width, ny = (at(1) - box[1]) * N / height
      for (let row = Math.max(0, Math.ceil(Math.min(y, ny) - .5)); row < Math.min(N, Math.max(y, ny) - .5); row++)
        lines[row].push(x + (row + .5 - y) * (nx - x) / (ny - y))
      x = nx; y = ny
    }
  }
  const rows = new Uint8Array(N * N)
  lines.forEach((line, row) => {
    line.sort((a, b) => a - b)
    for (let i = 1; i < line.length; i += 2)
      rows.fill(1, row * N + clamp(Math.ceil(line[i - 1] - .5), 0, N), row * N + clamp(Math.ceil(line[i] - .5), 0, N))
  })
  const result = { box, rows }
  cachedInk.set(outlines, result)
  return result
}

// Search near the expected division for a gap or narrow join. Do not split a broad stroke.
function split(ink: Ink, region: Rect, axis: 0 | 1, expected: number): [Rect, Rect] | null {
  const other = axis === 0 ? 1 : 0
  let best = -1, score = Infinity
  for (let i = Math.max(region[axis] + 3, Math.ceil(expected - 8)); i <= Math.min(region[axis + 2] - 3, expected + 8); i++) {
    let hits = 0
    for (let j = region[other]; j < region[other + 2]; j++) hits += ink.rows[axis ? i * N + j : j * N + i]
    const cost = hits + .16 * Math.abs(i - expected)
    if (hits <= .28 * (region[other + 2] - region[other]) && cost < score) { best = i; score = cost }
  }
  if (best < 0) return null
  const low: Rect = [...region], high: Rect = [...region]
  low[axis + 2] = best; high[axis] = best
  return [low, high]
}

function occupied(rows: Uint8Array, region: Rect): Rect | null {
  let l = N, b = N, r = 0, t = 0, pixels = 0
  for (let y = region[1]; y < region[3]; y++) for (let x = region[0]; x < region[2]; x++) {
    if (!rows[y * N + x]) continue
    l = Math.min(l, x); b = Math.min(b, y); r = Math.max(r, x + 1); t = Math.max(t, y + 1); pixels++
  }
  return pixels >= 6 ? [l, b, r, t] : null
}

/** Fractional top of the final and bottom of the body, when the scan separates them. */
export function finalBands(outlines: Outline[]): [number, number] | null {
  const ink = inkMap(outlines)
  const pair = split(ink, [0, 0, N, N], 1, N * .39)
  if (!pair) return null
  const final = occupied(ink.rows, pair[0]), body = occupied(ink.rows, pair[1])
  if (!final || !body || body[1] <= final[3]) return null
  return [final[3] / N, body[1] / N]
}

/** Measure distinct roles in the written syllable’s layout.
 * Measure holes together with their outer contours. Skip roles joined across a cut.
 */
export function writtenRoleWidths(outlines: Outline[], cls: number, hasFinal: boolean): (number | null)[] {
  const ink = inkMap(outlines)
  const full: Rect = [0, 0, N, N]
  const bands = hasFinal ? split(ink, full, 1, N * .4) : null
  const upper = hasFinal ? bands?.[1] : full
  const axis = cls === 0 ? 0 : 1
  const body = upper && cls < 2 ? split(ink, upper, axis, (upper[axis] + upper[axis + 2]) / 2) : null
  const regions = [body?.[cls], body?.[1 - cls], bands?.[0]]
  const contours = outlines.map((outline) => ({ outline, b: bounds([outline]) }))
  return regions.map((region) => {
    if (!region) return null
    const selected: Outline[] = []
    for (const { outline, b } of contours) {
      const grid = (i: number) => {
        const a = i % 2
        return N * (b[i] - ink.box[a]) / Math.max(1, ink.box[a + 2] - ink.box[a])
      }
      const l = grid(0), low = grid(1), r = grid(2), top = grid(3)
      // Ignore a one-cell overlap from rasterisation or off-curve control points.
      if (r <= region[0] + 1 || top <= region[1] + 1 || l >= region[2] - 1 || low >= region[3] - 1) continue
      const overlap = Math.max(0, Math.min(r, region[2]) - Math.max(l, region[0])) *
        Math.max(0, Math.min(top, region[3]) - Math.max(low, region[1]))
      const fraction = overlap / Math.max(.001, (r - l) * (top - low))
      if (fraction < .35) continue
      if (fraction < .65) return null
      selected.push(outline)
    }
    const width = strokeWidth(selected)
    return width > 0 ? width : null
  })
}

export function fitHandwrittenParts(written: { key: string; outlines: Outline[] }[], raw: Map<string, Outline[]>,
  adjusted: Map<string, Outline[]>, strength: number) {
  if (!strength) return adjusted
  const boxes = new Map([...raw].map(([id, o]) => [id, bounds(o)]))
  const observations = new Map<string, Rect[]>()
  const exemplars = new Map<string, Rect>()
  for (const g of written) {
    if (!/^[가-힣]$/.test(g.key)) continue
    const ids = syllableParts(g.key, raw)
    if (!ids) continue
    const parts = ids.map((id) => boxes.get(id)!)
    const { cls } = decompose(g.key)
    const lo = [0, 1].map((i) => Math.min(...parts.map((b) => b[i])))
    const span = [0, 1].map((i) => Math.max(...parts.map((b) => b[i + 2])) - lo[i])
    if (Math.min(...span) <= 0) continue
    const ink = inkMap(g.outlines)
    const aspect = (ink.box[2] - ink.box[0]) / Math.max(1, ink.box[3] - ink.box[1]) * span[1] / span[0]
    const targetSpan = ids.length === 3 ? [span[0] * clamp(aspect, .8, 1.25), span[1]]
      : [span[0] * clamp(aspect ** .55, .8, 1.25), span[1] * clamp(aspect ** -.45, .8, 1.25)]
    const grid = (x: number, axis: number) => (x - lo[axis]) / span[axis] * N
    let body: Rect = [0, 0, N, N]
    const regions: (Rect | null)[] = [null, null, null]
    if (ids.length === 3) {
      const boundary = (parts[2][3] + Math.min(parts[0][1], parts[1][1])) / 2
      const pair = split(ink, body, 1, grid(boundary, 1))
      if (!pair) continue
      regions[2] = pair[0]; body = pair[1]
    }
    if (cls < 2) {
      const axis = cls === 0 ? 0 : 1
      const boundary = cls === 0 ? (parts[0][2] + parts[1][0]) / 2 : (parts[1][3] + parts[0][1]) / 2
      const pair = split(ink, body, axis, grid(boundary, axis))
      if (pair) { regions[0] = pair[cls]; regions[1] = pair[1 - cls] }
    }
    ids.forEach((id, i) => {
      const measured = regions[i] && occupied(ink.rows, regions[i]!)
      if (!measured) return
      const b = parts[i]
      const corrections = [0, 1].map((axis) => {
        const size = b[axis + 2] - b[axis]
        const targetSize = (measured[axis + 2] - measured[axis]) / N * targetSpan[axis]
        const targetMid = lo[axis] + span[axis] / 2 + ((measured[axis + 2] + measured[axis]) / (2 * N) - .5) * targetSpan[axis]
        return [clamp(targetSize / Math.max(1, size), .72, 1.3), clamp(targetMid - (b[axis] + b[axis + 2]) / 2, -span[axis] * .14, span[axis] * .14)]
      })
      // A joined vowel stem can make the inferred initial look too tall. The inner
      // counter of ㅇ still tells us the writer's oval proportions independently.
      if (id.startsWith('L:11:')) {
        const region = regions[i]!
        const sourceHole = raw.get(id)!.find((o) => o.hole)
        const hole = g.outlines.filter((o) => o.hole).map((o) => bounds([o])).find((r) =>
          [0, 1].every((a) => {
            const mid = ((r[a] + r[a + 2]) / 2 - ink.box[a]) * N / Math.max(1, ink.box[a + 2] - ink.box[a])
            return mid >= region[a] && mid < region[a + 2]
          }))
        if (sourceHole && hole) {
          const h = bounds([sourceHole])
          const aspectChange = (hole[2] - hole[0]) / Math.max(1, hole[3] - hole[1]) *
            (h[3] - h[1]) / Math.max(1, h[2] - h[0])
          const area = corrections[0][0] * corrections[1][0]
          const ratio = clamp(aspectChange, .65, 1.55)
          corrections[0][0] = clamp(Math.sqrt(area * ratio), .72, 1.3)
          const sy = clamp(Math.sqrt(area / ratio), .72, 1.3)
          if (cls === 1) corrections[1][1] += (sy - corrections[1][0]) * (b[3] - b[1]) / 2
          corrections[1][0] = sy
        }
      }
      const sample: Rect = [corrections[0][0], corrections[1][0], corrections[0][1], corrections[1][1]]
      const list = observations.get(id) ?? []
      list.push(sample); observations.set(id, list)
      if (jamoCell('j:' + id)?.ctx === g.key) exemplars.set(id, sample)
    })
  }
  const result = new Map(adjusted)
  for (const [id, samples] of observations) {
    const example = exemplars.get(id)
    const [sx, sy, dx, dy] = [0, 1, 2, 3].map((i) => {
      const typical = median(samples.map((s) => s[i]))!
      return example ? .85 * example[i] + .15 * typical : typical
    })
    const b = boxes.get(id)!, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2
    result.set(id, mapOutlines(adjusted.get(id)!, ([x, y]) => [
      x + strength * ((x - cx) * (sx - 1) + dx), y + strength * ((y - cy) * (sy - 1) + dy),
    ]))
  }
  return result
}
