import { buildTTF } from '../core/font.ts'
import { buildGlyphSet, type FontGlyph, type SourceGlyph } from '../core/glyphset.ts'
import type { GlyphAdjust, Settings } from '../core/layout.ts'

export type PreviewRequest = {
  changed: SourceGlyph[]
  removed: string[]
  order: string[]
  settings: Settings
  adjust: Record<string, GlyphAdjust>
  chars: string
  compare?: string
}
export type Comparison = { char: string; glyphs: FontGlyph[] }
export type PreviewResult = { buffer: ArrayBuffer; comparison?: Comparison } | { error: string }

const sources = new Map<string, SourceGlyph>()
self.onmessage = ({ data }: MessageEvent<PreviewRequest>) => {
  try {
    for (const key of data.removed) sources.delete(key)
    for (const glyph of data.changed) sources.set(glyph.key, glyph)
    const ordered = data.order.map(key => sources.get(key)!)
    const build = (scope: Parameters<typeof buildGlyphSet>[3]) => buildGlyphSet(ordered, data.settings, data.adjust, scope).glyphs
    const comparison = data.compare ? { char: data.compare, glyphs: build({ scope: 'compare', char: data.compare }) } : undefined
    const glyphs = build({ scope: 'only', chars: data.chars })
    const ttf = buildTTF(glyphs, { family: 'Preview', embedding: 'installable', settings: data.settings })
    self.postMessage({ buffer: ttf.buffer, comparison }, { transfer: [ttf.buffer] })
  } catch (err) {
    self.postMessage({ error: String(err) })
  }
}
