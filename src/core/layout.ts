// User adjustments (spacing, size, position) applied to traced glyphs. Preview and export share this code,
// so what the user sees is exactly what ends up in the font file.
import { matchStroke, strokeWidth } from './strokeWidth.ts'
import type { Kind, Pt } from './geometry.ts'
import { mapOutlines, type Outline } from './tracer.ts'

export type Settings = {
  /** Font units added to every advance width, split evenly to both sides. */
  tracking: number
  /** Advance width of the word space. */
  space: number
  hangulScale: number
  latinScale: number
  /** Vertical shift in font units (+ = up). */
  hangulShift: number
  latinShift: number
  /** Recognition sensitivity for faint ink, from -3 to +3. */
  sensitivity: number
  /** Stroke weight steps; each step grows or shrinks strokes by about one 300-dpi pixel. */
  weight: number
  /** Extra space between lines. */
  lineGap: number
  /** Assembled syllables relative to written ones (size matched automatically, adjustable). */
  composedFitScale?: number
  weightMatch: number
  composedScale: number
  composedShift: number
  /** How far each glyph is moved onto the common line (see autoAlign): 0 = as written, 1 = fully lined up. */
  align: number
}

export const DEFAULT_SETTINGS: Settings = {
  tracking: 0, space: 280, hangulScale: 1, latinScale: 1, hangulShift: 0, latinShift: 0, weight: 0, sensitivity: 0, lineGap: 200,
  weightMatch: 1, composedScale: 1, composedShift: 0, align: 1,
}

export type GlyphAdjust = { dx: number; dy: number; scale: number; off: boolean }
export const NO_ADJUST: GlyphAdjust = { dx: 0, dy: 0, scale: 1, off: false }

/** Base side bearing, font units. */
export const SIDE = 40

export type GlyphShape = { char: string; kind: Kind; outlines: Outline[] }
export type LaidGlyph = { char: string; outlines: Outline[]; advance: number; bounds: [number, number, number, number] }

export function bounds(outlines: Outline[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const o of outlines) for (const s of o.segs) for (const [x, y] of s) {
    if (x < x0) x0 = x; if (x > x1) x1 = x
    if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : [0, 0, 0, 0]
}

/** Middle of the em box: Hangul and other full-width glyphs are centred on it. */
export const MID = 380

export const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length ? (sorted[mid] + sorted[(sorted.length - 1) >> 1]) / 2 : undefined
}

/** Index of the open or closed Hangul reference group. */
export const syllableSizeAxis = (ch: string): 0 | 1 => (ch.charCodeAt(0) - 0xac00) % 28 === 0 ? 0 : 1

// A uniform enlargement scales this measure by the same factor on both axes.
export const hangulSize = (group: 0 | 1, width: number, height: number) =>
  group ? height : Math.pow(width, 0.45) * Math.pow(height, 0.55)

function sizeGroup(c: string) {
  if (c.length === 1 && c >= '가' && c <= '힣') return syllableSizeAxis(c) ? 'closed' : 'open'
  if (/^[acemnorsuvwxz]$/.test(c)) return 'short'
  if (/^[bdfhklt]$/.test(c)) return 'tall'
  if (/^[gpqy]$/.test(c)) return 'tail'
  if (/^[A-PR-Z]$/.test(c)) return 'caps'
  if (/^[0-9]$/.test(c)) return 'digits'
  return ''
}

export type AutoPlacement = { anchor: number; dy: number; scale: number; targetWidth?: number }

/** Group sizes come from the whole project so every preview and export uses the same references. */
export function autoAlign(glyphs: GlyphShape[]): Map<string, AutoPlacement> {
  const measured = glyphs.filter((g) => g.outlines.length).map((g) => {
    const [left, bottom, right, top] = bounds(g.outlines)
    return { char: g.char, kind: g.kind, group: sizeGroup(g.char), bottom, top, width: right - left, height: top - bottom }
  }).filter((g) => g.height > 0)
  const groups = new Map<string, number[]>()
  for (const g of measured) {
    if (!g.group) continue
    const sizes = groups.get(g.group) ?? []
    if (g.group === 'open' && !g.width) continue
    sizes.push(g.group === 'open' ? g.width : g.height)
    groups.set(g.group, sizes)
  }
  const target = new Map([...groups].map(([group, sizes]) => [group, median(sizes)!]))
  const openHeight = median(measured.filter((g) => g.group === 'open').map((g) => g.height))
  const closedHeight = target.get('closed')
  const openWidth = target.get('open')
  if (openWidth && openHeight) {
    // Give a low-written body enough presence beside syllables with a final.
    const referenceHeight = closedHeight && groups.get('closed')!.length >= 3
      ? Math.max(openHeight, Math.min(openHeight * 1.25, closedHeight * .94)) : openHeight
    const closedWidths = measured.filter((g) => g.group === 'closed' && g.width > 0).map((g) => g.width)
    const referenceWidth = closedWidths.length >= 3
      ? Math.max(openWidth, Math.min(openWidth * 1.25, median(closedWidths)! * .9)) : openWidth
    target.set('open', hangulSize(0, referenceWidth, referenceHeight))
  }
  const xHeight = target.get('short') ?? (target.get('tail') ?? target.get('tall') ?? target.get('caps') ?? 560) * 0.72
  const tall = target.get('tall') ?? target.get('caps') ?? xHeight * 1.4
  const dotted = measured.find((g) => g.char === 'i')?.height ?? tall
  const depth = Math.max(xHeight * 0.15, Math.min(xHeight * 0.75, (target.get('tail') ?? xHeight * 1.4) - xHeight))
  const out = new Map<string, AutoPlacement>()
  for (const g of measured) {
    const extent = g.group === 'open' ? hangulSize(0, g.width, g.height) : g.height
    let desired = target.get(g.group) ?? extent
    let anchor = g.bottom, line = 0
    if (g.kind === 'hangul') {
      anchor = (g.top + g.bottom) / 2
      line = MID
      if (!g.group) desired = extent
    } else if (g.group === 'tail' || g.char === 'j') {
      anchor = g.top
      line = g.char === 'j' ? dotted : xHeight
      desired = line + depth
    } else if (g.char === 'Q') {
      anchor = g.top
      line = target.get('caps') ?? tall
      desired = extent
    } else if (!g.group) {
      desired = extent
      if (!/^[i.:!?%&#₩€¥£…]$/.test(g.char)) continue
    }
    // Limit the correction on exceptionally tiny marks or oversized scans.
    out.set(g.char, { anchor, dy: line - anchor, scale: Math.max(0.65, Math.min(1.55, extent > 0 ? desired / extent : 1)) })
  }
  for (const script of ['hangul', 'latin']) {
    const letters = glyphs.filter((g) => g.kind === script && (script === 'hangul' ? /^[가-힣]$/ : /^[a-zA-Z0-9]$/).test(g.char) && out.has(g.char))
    const widths = letters.map((g) => strokeWidth(g.outlines)).filter((width) => width > 0)
    if (widths.length < 3) continue
    const targetWidth = median(widths)
    for (const g of letters) out.get(g.char)!.targetWidth = targetWidth
  }
  return out
}

export const groupScaleAt = (auto: AutoPlacement | undefined, strength: number) => 1 + strength * ((auto?.scale ?? 1) - 1)

export function layoutGlyph(g: GlyphShape, s: Settings, adj: GlyphAdjust = NO_ADJUST, auto?: AutoPlacement): LaidGlyph {
  const hangul = g.kind === 'hangul'
  const scale = (hangul ? s.hangulScale : s.latinScale) * adj.scale
  const [bx0, bottom, bx1, top] = bounds(g.outlines)
  const ax = (bx0 + bx1) / 2
  const ay = hangul ? MID : 0
  const groupScale = groupScaleAt(auto, s.align)
  const anchor = auto?.anchor ?? 0
  const pre = s.align * (auto?.dy ?? 0)
  const lift = (hangul ? s.hangulShift : s.latinShift) + adj.dy
  // Express the final-size pen target in source coordinates before offsetting the curves.
  const source = auto?.targetWidth && s.weightMatch ? matchStroke(g.outlines,
    s.weightMatch * (auto.targetWidth / (groupScale * adj.scale) - strokeWidth(g.outlines)) / 2) : g.outlines
  // Keep the baseline, top or centre anchored when an offset changes the ink bounds.
  let anchorCorrection = 0
  if (source !== g.outlines && top > bottom) {
    const [, low, , high] = bounds(source)
    anchorCorrection = anchor - (low + (anchor - bottom) / (top - bottom) * (high - low))
  }
  let outlines = mapOutlines(source, ([x, y]): Pt => [
    ax + (x - ax) * groupScale * scale,
    ay + (anchor + (y + anchorCorrection - anchor) * groupScale + pre - ay) * scale + lift,
  ])
  const [x0, y0, x1, y1] = bounds(outlines)
  const left = SIDE + s.tracking / 2
  const dx = left - x0 + adj.dx
  outlines = mapOutlines(outlines, ([x, y]): Pt => [x + dx, y])
  const advance = Math.max(50, Math.round(x1 - x0 + 2 * SIDE + s.tracking))
  return { char: g.char, outlines, advance, bounds: [x0 + dx, y0, x1 + dx, y1] }
}

/** SVG path data (y flipped, so it can be drawn with a font-unit viewBox). */
export function svgPath(outlines: Outline[]): string {
  const f = (n: number) => Math.round(n * 10) / 10
  return outlines.map((o) => {
    const [p0] = o.segs[0]
    return `M${f(p0[0])} ${f(-p0[1])}` + o.segs.map(([, c1, c2, p]) => `C${f(c1[0])} ${f(-c1[1])} ${f(c2[0])} ${f(-c2[1])} ${f(p[0])} ${f(-p[1])}`).join('') + 'Z'
  }).join('')
}

/**
 * Scales that bring a fresh set of glyphs to a typical size: Hangul about 720 units tall, Latin capitals
 * about 700 units. Each script is fitted once, as soon as it has enough glyphs to measure.
 */
export function fitScale(target: number, heights: number[]): number {
  const v = [...heights].sort((a, b) => a - b)[Math.floor(heights.length / 2)]
  return Math.round(Math.min(1.5, Math.max(0.8, target / v)) * 100) / 100
}


export function inkFrame(outlines: Outline[]) {
  const [l,b,r,t] = bounds(outlines)
  const size = Math.max(1,r-l,t-b) * 1.2
  return [(l+r-size)/2,(-t-b-size)/2,size,size].join(' ')
}
