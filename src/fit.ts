// Automatic sizing, applied as photos come in (each step once, so later photos never undo the user's sliders).
import { koreanPage } from './core/charsets.ts'
import { isSyllable } from './core/compose.ts'
import { assembledOutlines } from './core/glyphset.ts'
import { bounds, fitScale, hangulSize, syllableSizeAxis } from './core/layout.ts'
import type { Outline } from './core/tracer.ts'
import type { Project } from './project.ts'

const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)]

export function refit(p: Project): Project {
  const all = Object.values(p.glyphs)
  const sources = all.map((g) => ({ key: g.char, kind: g.kind, outlines: g.outlines }))
  const written = all.filter((g) => isSyllable(g.char))
  const settings = { ...p.settings }
  const fitted = { ...p.fitted }
  const height = (o: Outline[]) => { const b = bounds(o); return b[3] - b[1] }

  const size = (ch: string, outlines: Outline[]) => {
    const b = bounds(outlines), axis = syllableSizeAxis(ch)
    return hangulSize(axis, b[2] - b[0], b[3] - b[1])
  }

  // Hangul size: from the user's own syllables, or from assembled ones until there are some
  if (fitted.hangul !== 'written') {
    if (written.length >= 8) {
      settings.hangulScale = fitScale(720, written.map((g) => size(g.char, g.outlines)))
      fitted.hangul = 'written'
    } else if (fitted.hangul === 'none') {
      const asm = assembledOutlines(sources, koreanPage(1).chars)
      if (asm.size >= 8) { settings.hangulScale = fitScale(720, Array.from(asm, ([ch, o]) => size(ch, o))); fitted.hangul = 'composed' }
    }
  }

  // assembled syllables: same size as the same syllables written by hand (both are centred by autoAlign)
  if (!fitted.composed && written.length >= 8) {
    const ratios: number[] = []
    const assembled = assembledOutlines(sources, written.map((g) => g.char))
    for (const g of written) {
      const a = assembled.get(g.char)
      if (!a) continue
      const span = size(g.char, a)
      if (span > 0) ratios.push(size(g.char, g.outlines) / span)
    }
    if (ratios.length >= 8) {
      settings.composedScale = Math.round(Math.min(1.6, Math.max(0.6, median(ratios))) * 100) / 100
      settings.composedFitScale = settings.composedScale
      fitted.composed = true
    }
  }

  if (!fitted.latin) {
    const caps = all.filter((g) => /^[A-Z]$/.test(g.char)).map((g) => height(g.outlines)).filter((h) => h > 0)
    if (caps.length >= 8) { settings.latinScale = fitScale(700, caps); fitted.latin = true }
  }
  return { ...p, settings, fitted }
}
