// Keep whole contours (including counters) from the same handwritten syllable.
// A clean gap is required so a connected stroke is never cut to invent a component.
import { decompose, isSyllable, normalizeFinal, fitDonorSlot, type Rect } from './compose.ts'
import { bounds } from './layout.ts'
import { mapOutlines, type Outline } from './tracer.ts'
import type { SourceGlyph } from './glyphset.ts'

export type Piece = { key: string; donor: string; outlines: Outline[]; score: number }
type Contour = { outline: Outline; box: Rect }
const cache = new WeakMap<Outline[], { donor: string; pieces: Piece[] }>()

function gap(groups: Contour[], axis: 0 | 1, expected: number) {
  const sorted = [...groups].sort((a, b) => a.box[axis] - b.box[axis])
  const low = sorted[0].box[axis], high = Math.max(...sorted.map(g => g.box[axis + 2]))
  const span = high - low
  let end = sorted[0].box[axis + 2], best = -Infinity, cut = 0
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i].box[axis]
    const distance = (next - end) / span
    const deviation = Math.abs((.5 * (next + end) - low) / span - expected)
    if (distance > .008 && deviation < .23) {
      const score = Math.min(.18, distance) - deviation
      if (score > best) { best = score; cut = i }
    }
    end = Math.max(end, sorted[i].box[axis + 2])
  }
  return cut ? { low: sorted.slice(0, cut), high: sorted.slice(cut), score: best } : null
}

export type ManualDonor = { donor: string; outlines: Outline[] }

export function placeSelection(g: SourceGlyph, selected: Outline[], key: string): ManualDonor {
  const [x0, y0, x1, y1] = bounds(g.outlines)
  const size = Math.max(1, x1 - x0, y1 - y0)
  const { cls, type, t } = decompose(g.key)
  const [, role, id] = key.split(':')
  const normalized = mapOutlines(selected, ([x,y]) => [500 + (x - (x0+x1)/2)*800/size, 380 + (y - (y0+y1)/2)*800/size])
  const outlines = role === 'T' ? normalizeFinal(normalized, cls) :
    fitDonorSlot(normalized, 'j:' + role + ':' + id + ':' + (role === 'L' ? type : Number(!!t)), key)
  return { donor: g.key, outlines }
}

function extract(g: SourceGlyph): Piece[] {
  const cached = cache.get(g.outlines)
  if (cached?.donor === g.key) return cached.pieces
  const { l, v, t, cls, type } = decompose(g.key)
  const contours = g.outlines.map(outline => ({ outline, box: bounds([outline]) }))
  const [x0, y0, x1, y1] = bounds(g.outlines)
  const size = Math.max(x1 - x0, y1 - y0)
  const pieces: Piece[] = []
  function add(key: string, group: Contour[], score: number, final = false) {
    if (size <= 0 || !group.some(c => !c.outline.hole)) return
    // Place each donor in the same em frame, retaining its pen shape and proportions.
    const outlines = mapOutlines(group.map(c => c.outline), ([x, y]) => [
      500 + (x - (x0 + x1) / 2) * 800 / size, 380 + (y - (y0 + y1) / 2) * 800 / size,
    ])
    pieces.push({ key, donor: g.key, score, outlines: final ? normalizeFinal(outlines, cls) : outlines })
  }
  let bands = t ? gap(contours, 1, .36) : null
  // The vowel can descend alongside a short final, as in 안. Their boxes
  // overlap in y even though the original outlines are separate.
  if (t && !bands && cls === 0) {
    const bottom = contours.filter(c => c.box[3] < y0 + .48 * (y1 - y0))
    const top = contours.filter(c => !bottom.includes(c))
    if (bottom.some(c => !c.outline.hole) && top.length >= 2 &&
      top.every(c => c.box[1] > y0 + .17 * (y1 - y0)) &&
      top.every(c => (c.box[1] + c.box[3]) / 2 > y0 + .48 * (y1 - y0)) &&
      !bottom.some(c => c.outline.hole && top.some(p => p.box[0] <= c.box[0] && p.box[2] >= c.box[2] && p.box[1] <= c.box[1]))) {
      bands = { low: bottom, high: top, score: -.15 }
    }
  }
  const body = t ? bands?.high : contours
  if (bands) add('j:T:' + t + ':0', bands.low, bands.score, true)
  if (body && cls < 2) {
    const pair = gap(body, cls === 0 ? 0 : 1, cls === 0 ? .52 : .42)
    if (pair) {
      const score = Math.min(pair.score, bands?.score ?? Infinity)
      add('j:L:' + l + ':' + type, cls === 0 ? pair.low : pair.high, score)
      add('j:V:' + v + ':' + (t ? 1 : 0), cls === 0 ? pair.high : pair.low, score)
    }
  } else if (body && cls === 2) {
    // A joined compound vowel wraps around the initial. Its bounding box can
    // overlap the initial, so accept only a distinct lower-right outer contour.
    const b = bounds(body.map(c => c.outline))
    const right = b[0] + .73 * (b[2] - b[0]), bottom = b[1] + .29 * (b[3] - b[1])
    const initial = body.filter(c => c.box[2] < right && c.box[1] > bottom)
    const vowel = body.filter(c => !initial.includes(c))
    const outer = vowel.filter(c => !c.outline.hole)
    if (initial.length && outer.length === 1 && outer[0].box[0] < right && outer[0].box[1] <= bottom && outer[0].box[2] >= right) {
      add('j:L:' + l + ':' + type, initial, -.2)
      add('j:V:' + v + ':' + (t ? 1 : 0), vowel, -.2)
    }
  }
  cache.set(g.outlines, { donor: g.key, pieces })
  return pieces
}

export function donorIndex(sources: SourceGlyph[], adjust: Record<string, { off: boolean }>) {
  const index = new Map<string, Piece[]>()
  for (const glyph of sources) {
    if (!isSyllable(glyph.key) || !glyph.outlines.length || adjust[glyph.key]?.off) continue
    for (const piece of extract(glyph)) {
      const list = index.get(piece.key) ?? []
      list.push(piece)
      index.set(piece.key, list)
    }
  }
  for (const list of index.values()) list.sort((a, b) => b.score - a.score || a.donor.charCodeAt(0) - b.donor.charCodeAt(0))
  return index
}

export function donorOptions(index: Map<string, Piece[]>, key: string) {
  const options = [...(index.get(key) ?? [])]
  const prefix = key.slice(0, key.lastIndexOf(':') + 1)
  for (const [other, list] of index) {
    if (other !== key && other.startsWith(prefix)) options.push(...list)
  }
  return options
}

export function selectedPieces(index: Map<string, Piece[]>, selected: Record<string, string | null>,
  legacyAuto: boolean, preferSheet: Record<string, boolean>) {
  const pieces = new Map<string, Piece>()
  if (legacyAuto) for (const [key, list] of index) {
    if (!preferSheet[key]) pieces.set(key, list[0])
  }
  for (const [key, donor] of Object.entries(selected)) {
    const piece = donor && donorOptions(index, key).find(p => p.donor === donor)
    if (piece) pieces.set(key, piece.key === key ? piece :
      { ...piece, key, outlines: fitDonorSlot(piece.outlines, piece.key, key) })
    else pieces.delete(key)
  }
  return pieces
}
