// Everything that goes into a font file, with every user adjustment applied. Preview and export both
// build from here, so the preview is exactly the downloaded font.
//
// Assembled syllables are TrueType composites that reference the jamo variant glyphs, which keeps a full
// 11,172-syllable font small (a few hundred KB instead of several MB).
import { ALL_SYLLABLES, decompose, isJamoKey, isSyllable, resolveVariants, syllableParts, type Rect, type VariantId } from './compose.ts'
import syllables from './data/syllables.json' with { type: 'json' }
import { finalBands, fitHandwrittenParts, writtenRoleWidths } from './handwrittenParts.ts'
import { matchStroke, strokeWidth } from './strokeWidth.ts'
import type { Kind, Pt } from './geometry.ts'
import { MID, NO_ADJUST, SIDE, autoAlign, bounds, median, hangulSize, syllableSizeAxis, layoutGlyph, type GlyphAdjust, type Settings } from './layout.ts'
import { mapOutlines, type Outline } from './tracer.ts'

export type SourceGlyph = { key: string; kind: Kind; outlines: Outline[] }

export type SimpleGlyph = { type: 'simple'; name: string; unicode?: number; outlines: Outline[]; advance: number; bounds: Rect }
export type CompositeGlyph = { type: 'composite'; name: string; unicode: number; components: { name: string; dx: number; dy: number; sx: number; sy: number }[]; advance: number; bounds: Rect }
export type FontGlyph = SimpleGlyph | CompositeGlyph

/** Which Hangul syllables to assemble: all 11,172, the 2,350 of KS X 1001, or only those in `only`. */
export type SyllableScope = { scope: 'all' | 'ks' } | { scope: 'only'; chars: Iterable<string> } | { scope: 'compare'; char: string }

let ksCache: string[] | null = null
/** The 2,350 syllables of KS X 1001 (EUC-KR), the common Hangul set. */
export function ksSyllables(): string[] {
  if (ksCache) return ksCache
  const dec = new TextDecoder('euc-kr')
  const out: string[] = []
  for (let b1 = 0xb0; b1 <= 0xc8; b1++) for (let b2 = 0xa1; b2 <= 0xfe; b2++) {
    const c = dec.decode(new Uint8Array([b1, b2]))
    if (c.length === 1 && isSyllable(c)) out.push(c)
  }
  return (ksCache = out)
}

const glyphName = (c: string) => `uni${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`
const variantName = (id: VariantId) => `jamo.${id.replace(/:/g, '_')}`

function adjustPiece(o: Outline[], a: GlyphAdjust): Outline[] {
  if (!a.dx && !a.dy && a.scale === 1) return o
  const [x0, y0, x1, y1] = bounds(o)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  return mapOutlines(o, ([x, y]): Pt => [cx + (x - cx) * a.scale + a.dx, cy + (y - cy) * a.scale + a.dy])
}

/** Where an assembled-syllable point lands in the font: matched to the written syllables, then the Hangul size. */
export function composedToFont([x, y]: Pt, s: Settings): Pt {
  const cx = 500 + (x - 500) * s.composedScale, cy = MID + (y - MID) * s.composedScale + s.composedShift
  return [500 + (cx - 500) * s.hangulScale, MID + (cy - MID) * s.hangulScale + s.hangulShift]
}

/** Offset in final font units; preserve the part's fitted box and check its resulting weight. */
function matchPlacedStroke(placed: Outline[], target: number, strength: number): Outline[] {
  const current = strokeWidth(placed)
  const wanted = current + (target - current) * strength
  const box = bounds(placed)
  let result = placed, error = Math.abs(wanted - current), radius = (wanted - current) / 2
  for (let attempt = 0; attempt < 4 && error > .6; attempt++) {
    const shifted = matchStroke(result, radius)
    if (shifted === result) break
    const b = bounds(shifted)
    if (b[2] <= b[0] || b[3] <= b[1]) break
    // A single bar needs room to grow across its short axis.
    const scale = (i: number) => box[i + 2] - box[i] < 3 * current ? 1 :
      (box[i + 2] - box[i]) / (b[i + 2] - b[i])
    const sx = scale(0), sy = scale(1)
    const fitted = mapOutlines(shifted, ([x, y]) => [
      (box[0] + box[2]) / 2 + (x - (b[0] + b[2]) / 2) * sx,
      (box[1] + box[3]) / 2 + (y - (b[1] + b[3]) / 2) * sy,
    ])
    const residual = wanted - strokeWidth(fitted)
    if (Math.abs(residual) >= error) break
    error = Math.abs(residual)
    result = fitted
    radius = residual / 2
  }
  return result
}

export type GlyphSet = { glyphs: FontGlyph[]; written: Set<string>; composed: Set<string> }

export function buildGlyphSet(sources: SourceGlyph[], s: Settings, adjust: Record<string, GlyphAdjust>, which: SyllableScope): GlyphSet {
  const originalPieces = new Map<string, Outline[]>()
  const pieces = new Map<string, Outline[]>()
  const plain: SourceGlyph[] = []
  for (const g of sources) {
    const a = adjust[g.key] ?? NO_ADJUST
    if (a.off || !g.outlines.length) continue // erased completely in the editor: as if never written
    if (isJamoKey(g.key)) { originalPieces.set(g.key, g.outlines); pieces.set(g.key, adjustPiece(g.outlines, a)) }
    else plain.push(g)
  }

  const glyphs: FontGlyph[] = []
  const written = new Set<string>()
  const auto = autoAlign(plain.map((g) => ({ char: g.key, kind: g.kind, outlines: g.outlines })))
  const widths: number[][] = [[], []], heights: number[][] = [[], []], centres: number[][] = [[], []]
  const directBoxes = new Map<string, Rect>()
  const bandsByChar = new Map<string, [number, number]>()
  const bandSamples = new Map<string, [number, number][]>()
  const cohorts = new Map<string, Rect[]>()
  const cohortKeys = (ch: string) => {
    const { v, t, type } = decompose(ch)
    return [`v${v}:t${t}`, `type${type}`]
  }
  const roleWidths = new Map<string, (number | null)[]>()
  const roleSamples = new Map<string, number[]>()
  const roleKeys = (ch: string) => {
    const { l, v, t, type } = decompose(ch)
    return [l, v, t].map((id, role) => [type, role, id].join('.'))
  }
  const penWidths: number[] = []
  for (const g of plain) {
    if (which.scope === 'compare' && !isSyllable(g.key) && g.key !== which.char) continue
    const laid = layoutGlyph({ char: g.key, kind: g.kind, outlines: g.outlines }, s, adjust[g.key], auto.get(g.key))
    if (isSyllable(g.key)) {
      if (s.weightMatch && pieces.size) {
        const { cls, t } = decompose(g.key)
        const measured = writtenRoleWidths(laid.outlines, cls, !!t)
        roleWidths.set(g.key, measured)
        roleKeys(g.key).forEach((key, i) => {
          const width = measured[i]
          if (!width) return
          const samples = roleSamples.get(key) ?? []
          samples.push(width)
          roleSamples.set(key, samples)
        })
      }
      const group = syllableSizeAxis(g.key)
      const [left, bottom, right, top] = laid.bounds
      if (right > left) widths[group].push(right - left)
      if (right > left && top > bottom) {
        directBoxes.set(g.key, laid.bounds)
        const bands = group ? finalBands(g.outlines) : null
        if (bands) bandsByChar.set(g.key, bands)
        for (const key of cohortKeys(g.key)) {
          if (bands) {
            const samples = bandSamples.get(key) ?? []
            samples.push(bands)
            bandSamples.set(key, samples)
          }
          const boxes = cohorts.get(key) ?? []
          boxes.push(laid.bounds)
          cohorts.set(key, boxes)
        }
      }
      heights[group].push(top - bottom)
      centres[group].push((top + bottom) / 2)
      penWidths.push(strokeWidth(laid.outlines))
    }
    if (which.scope === 'compare' && g.key !== which.char) continue
    glyphs.push({ type: 'simple', name: glyphName(g.key), unicode: g.key.codePointAt(0), outlines: laid.outlines, advance: laid.advance, bounds: laid.bounds })
    written.add(g.key)
  }

  const composed = new Set<string>()
  if (!pieces.size) return { glyphs, written, composed }
  const variants = fitHandwrittenParts(plain, resolveVariants(originalPieces), resolveVariants(pieces), s.align)
  const rawBounds = new Map([...variants].map(([id, outlines]) => [id, bounds(outlines)]))
  const rawExtent = (parts: VariantId[], axis: 0 | 1) => {
    const boxes = parts.map((id) => rawBounds.get(id)!)
    return Math.max(...boxes.map((b) => b[axis + 2])) - Math.min(...boxes.map((b) => b[axis]))
  }
  const rawSize = (parts: VariantId[], group: 0 | 1) =>
    hangulSize(group, group ? 0 : rawExtent(parts, 0), rawExtent(parts, 1))
  // Older projects only stored the composed-size slider. Recover its original fit so
  // relative manual changes to that slider still work after individual syllables are sized.
  let fitted = s.composedFitScale
  if (fitted === undefined) {
    const ratios = []
    for (const g of plain) {
      if (!isSyllable(g.key)) continue
      const parts = syllableParts(g.key, variants)
      if (!parts) continue
      const h = rawExtent(parts, 1), b = bounds(g.outlines)
      if (h > 0) ratios.push((b[3] - b[1]) / h)
    }
    fitted = ratios.length >= 8 ? Math.min(1.6, Math.max(0.6, median(ratios)!)) : 1
  }
  const targetSize = [widths[0].length ? hangulSize(0, median(widths[0])!, median(heights[0])!) : undefined, median(heights[1])]
  // With only jamo or a partial sheet, use available syllables of the same form.
  // The reference must stay the same in a one-word preview and in a full export.
  for (const axis of [0, 1] as const) {
    if (targetSize[axis] !== undefined) continue
    const spans: number[] = []
    for (const ch of exampleOrder) {
      if (syllableSizeAxis(ch) !== axis) continue
      const parts = syllableParts(ch, variants)
      if (parts) spans.push(rawSize(parts, axis) * fitted * s.hangulScale)
      if (spans.length === 128) break
    }
    targetSize[axis] = median(spans)
  }
  const targetCentre = centres.map((v) => median(v) ?? median(centres.flat()))
  const pen = median(penWidths.filter((v) => v > 0)) ??
    (median([...pieces.values()].map(strokeWidth).filter((v) => v > 0)) ?? 0) * s.hangulScale * s.composedScale
  const want: string[] = which.scope === 'compare' ? [which.char] : which.scope === 'only' ? [...new Set(which.chars)].filter(isSyllable) : which.scope === 'all' ? ALL_SYLLABLES : ksSyllables()

  // Nearby syllable sizes share component outlines, keeping full Hangul fonts compact.
  const used = new Map<string, SimpleGlyph>()
  const variant = (id: VariantId, factor: number) => {
    const name = variantName(id) + (factor === 1 ? '' : `.${Math.round(factor * 100)}`)
    let v = used.get(name)
    if (!v) {
      const source = variants.get(id)!
      const finalScale = s.composedScale * s.hangulScale * factor
      const radius = pen > 0 ? (pen / finalScale - strokeWidth(source)) * s.weightMatch / 2 : 0
      const outlines = mapOutlines(matchStroke(source, radius), ([x, y]) =>
        composedToFont([500 + (x - 500) * factor, MID + (y - MID) * factor], s))
      v = { type: 'simple', name, outlines, bounds: bounds(outlines), advance: 0 }
      used.set(name, v)
    }
    return v
  }
  // Match the final ink box in both axes. A shared vowel and final (e.g. 밝/맑)
  // is a closer reference than the median height of every syllable with a final.
  const references = new Map<string, Rect>()
  for (const [key, boxes] of cohorts) {
    const left = median(boxes.map((b) => b[0]))!
    const width = median(boxes.map((b) => b[2] - b[0]))!
    const centre = median(boxes.map((b) => (b[1] + b[3]) / 2))!
    const height = median(boxes.map((b) => b[3] - b[1]))!
    references.set(key, [left, centre - height / 2, left + width, centre + height / 2])
  }
  const referenceBands = new Map([...bandSamples].map(([key, samples]) =>
    [key, [median(samples.map((v) => v[0]))!, median(samples.map((v) => v[1]))!]]))
  const manualScale = s.composedScale / fitted
  const fitAxis = (wanted: number, actual: number) => {
    if (!actual || !wanted) return 1
    const ratio = Math.max(.65, Math.min(1.55, wanted * manualScale / actual))
    // The same F2Dot14 factor is used by the TrueType, CFF and on-screen paths.
    return Math.round((1 + s.align * (ratio - 1)) * 16384) / 16384
  }
  const typicalWidths = new Map([...roleSamples].map(([key, values]) => [key, median(values)!]))
  const stretchedWidths = new Map<string, number>()
  const correctedParts = new Map<string, SimpleGlyph>()
  const composites: CompositeGlyph[] = []
  for (const ch of want) {
    if (which.scope !== 'compare' && written.has(ch)) continue
    const parts = syllableParts(ch, variants)
    if (!parts) continue
    const group = syllableSizeAxis(ch)
    const sourceSize = rawSize(parts, group)
    const h = sourceSize * fitted * s.hangulScale
    const ratio = h && targetSize[group] ? targetSize[group] / h : 1
    const desired = 1 + s.align * (Math.max(0.65, Math.min(1.55, ratio)) - 1)
    const factor = Math.round(20 * desired) / 20
    let components = parts.map((id) => variant(id, factor))
    // Offsetting the pen can also shorten or extend the tips. Check the resulting ink extent.
    if (targetSize[group] && s.align && s.weightMatch) {
      const extent = (axis: number) => Math.max(...components.map((p) => p.bounds[axis + 2])) - Math.min(...components.map((p) => p.bounds[axis]))
      const actual = hangulSize(group, group ? 0 : extent(0), extent(1))
      const wanted = sourceSize * s.composedScale * s.hangulScale * desired
      if (actual > 0) {
        const refined = Math.round(20 * Math.max(0.65, Math.min(1.55, factor * wanted / actual))) / 20
        if (refined !== factor) components = parts.map((id) => variant(id, refined))
      }
    }
    const bs = components.map((v) => v.bounds)
    const [sameEnding, sameLayout] = cohortKeys(ch)
    const reference = directBoxes.get(ch) ?? references.get(sameEnding) ?? references.get(sameLayout)
    const centre = reference ? (reference[1] + reference[3]) / 2 : targetCentre[group]
    const line = (centre ?? (MID + s.hangulShift)) + s.composedShift * s.hangulScale
    const x0 = Math.min(...bs.map((b) => b[0])), y0 = Math.min(...bs.map((b) => b[1]))
    const x1 = Math.max(...bs.map((b) => b[2])), y1 = Math.max(...bs.map((b) => b[3]))
    const sx = reference ? fitAxis(reference[2] - reference[0], x1 - x0) : 1
    const sy = reference ? fitAxis(reference[3] - reference[1], y1 - y0) : 1
    const bearing = SIDE + s.tracking / 2
    const dx = Math.round(bearing + s.align * ((reference?.[0] ?? bearing) - bearing) - x0 * sx)
    const dy = Math.round(s.align * (line - (y0 + y1) / 2) + (1 - sy) * (y0 + y1) / 2)
    const bands = bandsByChar.get(ch) ?? referenceBands.get(sameEnding) ?? referenceBands.get(sameLayout)
    const transforms = components.map((p) => ({ name: p.name, dx, dy, sx, sy }))
    if (bands && components.length === 3 && s.align && reference) {
      const fullHeight = y1 - y0
      const bodyHeight = y1 - Math.min(bs[0][1], bs[1][1])
      const finalHeight = bs[2][3] - y0
      for (const [i, transform] of transforms.entries()) {
        const final = i === 2
        const span = final ? finalHeight : bodyHeight
        if (span <= 0) continue
        const ratio = fullHeight * (final ? bands[0] : 1 - bands[1]) / span
        const adjusted = sy * (1 + s.align * (Math.max(.75, Math.min(1.25, ratio)) - 1))
        transform.sy = Math.min(1.99, Math.round(adjusted * 16384) / 16384)
        transform.dy = Math.round(dy + (sy - transform.sy) * (final ? y0 : y1))
      }
    }
    if (s.weightMatch && pen > 0) {
      const direct = roleWidths.get(ch) ?? (ch === '맑' || ch === '랅' ? roleWidths.get('밝') : undefined)
      const keys = roleKeys(ch)
      for (const [i, transform] of transforms.entries()) {
        const part = components[i]
        const target = direct?.[i] ?? typicalWidths.get(keys[i]) ?? pen
        const aspect = Math.max(.05, Math.round(20 * transform.sx / transform.sy) / 20)
        const aspectKey = part.name + '/' + aspect
        let stretched = stretchedWidths.get(aspectKey)
        if (stretched === undefined) {
          stretched = aspect === 1 ? strokeWidth(part.outlines) :
            strokeWidth(mapOutlines(part.outlines, ([x, y]) => [x * aspect, y]))
          stretchedWidths.set(aspectKey, stretched)
        }
        if (stretched <= 0) continue
        const native = strokeWidth(part.outlines)
        const wanted = native * target / (stretched * transform.sy)
        const rounded = 2 * Math.round((native + s.weightMatch * (wanted - native)) / 2)
        const name = part.name + '.w' + rounded
        let corrected = correctedParts.get(name)
        if (!corrected) {
          const outlines = matchPlacedStroke(part.outlines, rounded, 1)
          corrected = outlines === part.outlines ? part :
            { type: 'simple', name, outlines, bounds: bounds(outlines), advance: 0 }
          correctedParts.set(name, corrected)
          used.set(corrected.name, corrected)
        }
        // Anchor an outer tip when a narrow bar changes thickness.
        for (const axis of [0, 1] as const) {
          const low = part.bounds[axis] === (axis === 0 ? x0 : y0)
          const high = part.bounds[axis + 2] === (axis === 0 ? x1 : y1)
          if (low === high) continue
          const edge = low ? axis : axis + 2
          const delta = part.bounds[edge] - corrected.bounds[edge]
          if (axis === 0) transform.dx += Math.round(delta * transform.sx)
          else transform.dy += Math.round(delta * transform.sy)
        }
        transform.name = corrected.name
      }
    }
    const edges = transforms.map((c) => {
      const b = used.get(c.name)!.bounds
      return [b[0] * c.sx + c.dx, b[1] * c.sy + c.dy, b[2] * c.sx + c.dx, b[3] * c.sy + c.dy]
    })
    composites.push({
      type: 'composite', name: glyphName(ch), unicode: ch.charCodeAt(0),
      components: transforms,
      advance: Math.max(50, Math.round((x1 - x0) * sx + 2 * SIDE + s.tracking)),
      bounds: [Math.min(...edges.map(b => b[0])), Math.min(...edges.map(b => b[1])),
        Math.max(...edges.map(b => b[2])), Math.max(...edges.map(b => b[3]))],
    })
    composed.add(ch)
  }
  const referenced = new Set(composites.flatMap(g => g.components.map(c => c.name)))
  for (const v of used.values()) if (referenced.has(v.name)) glyphs.push(v)
  glyphs.push(...composites)
  return { glyphs, written, composed }
}

// Prefer common syllables for the editor, including rarer syllables when necessary.
const exampleOrder = [...new Set([...syllables.ranked, ...ALL_SYLLABLES])]

/** Characters this project can show: written ones plus every syllable the jamo can assemble. */
export function availableChars(sources: SourceGlyph[], adjust: Record<string, GlyphAdjust>) {
  const written = new Set<string>()
  const pieces = new Map<string, Outline[]>()
  for (const g of sources) {
    if (adjust[g.key]?.off || !g.outlines.length) continue
    if (isJamoKey(g.key)) pieces.set(g.key, g.outlines)
    else written.add(g.key)
  }
  const composable = new Set<string>()
  const examples = new Map<string, string[]>()
  if (pieces.size) {
    const sourcesByVariant = new Map<VariantId, string>()
    const variants = resolveVariants(pieces, sourcesByVariant)
    for (const ch of exampleOrder) {
      if (written.has(ch)) continue
      const parts = syllableParts(ch, variants)
      if (!parts) continue
      composable.add(ch)
      for (const part of parts) {
        const source = sourcesByVariant.get(part)!
        const chars = examples.get(source)
        if (!chars) examples.set(source, [ch])
        else if (chars.length < 3) chars.push(ch)
      }
    }
  }
  return { written, composable, examples }
}

/** Raw (unadjusted) assembled outlines for the given syllables, where the jamo allow it. */
export function assembledOutlines(sources: SourceGlyph[], chars: string[]): Map<string, Outline[]> {
  const pieces = new Map<string, Outline[]>()
  for (const g of sources) if (isJamoKey(g.key) && g.outlines.length) pieces.set(g.key, g.outlines)
  const out = new Map<string, Outline[]>()
  if (!pieces.size) return out
  const variants = resolveVariants(pieces)
  for (const ch of chars) {
    const parts = syllableParts(ch, variants)
    if (parts) out.set(ch, parts.flatMap((p) => variants.get(p)!))
  }
  return out
}
