import { BOX, CROP, INSET, KIND } from '../core/geometry.ts'
import { svgPath, type Settings } from '../core/layout.ts'
import type { Piece } from '../core/extractJamo.ts'
import type { GlyphRec } from '../project.ts'

// Give the brush and the preview the same source when a donor replaces a sheet cell.
export function donorGlyph(piece: Piece, settings: Settings): GlyphRec {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = CROP
  const ctx = canvas.getContext('2d')!
  const scale = BOX / KIND.hangul.U
  ctx.setTransform(scale, 0, 0, scale, -INSET, KIND.hangul.TOP * scale - INSET)
  ctx.fill(new Path2D(svgPath(piece.outlines)), 'evenodd')
  const pixels = ctx.getImageData(0, 0, CROP, CROP).data
  const crop = Uint8Array.from({ length: CROP*CROP }, (_, i) => pixels[i*4+3])
  return { char: piece.key, kind: 'hangul', page: '', outlines: piece.outlines, crop, ink: 1,
    tracedSensitivity: settings.sensitivity, tracedWeight: settings.weight }
}
