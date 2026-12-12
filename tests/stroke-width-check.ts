import { buildGlyphSet, type SourceGlyph } from '../src/core/glyphset.ts'
import { DEFAULT_SETTINGS, hangulSize } from '../src/core/layout.ts'
import assert from 'node:assert/strict'
import type { Pt } from '../src/core/geometry.ts'
import type { Outline } from '../src/core/tracer.ts'
import { mapOutlines } from '../src/core/tracer.ts'
import { matchStroke, strokeWidth } from '../src/core/strokeWidth.ts'

function rectangle(x: number, y: number, width: number, height: number, hole = false): Outline {
  const points: Pt[] = [[x,y], [x+width,y], [x+width,y+height], [x,y+height]]
  return { hole, segs: points.map((a, i) => {
    const b = points[(i + 1) % points.length]
    return [a, a, b, b]
  }) }
}
for (const [written, piece] of [[30, 20], [20, 30]]) {
  const source = [rectangle(0, 0, piece, 450)]
  const width = strokeWidth([rectangle(0, 0, written, 450)])
  const radius = (width - strokeWidth(source)) / 2
  assert(Math.abs(strokeWidth(matchStroke(source, radius)) - width) < Math.abs(strokeWidth(source) - width))
}
const ring = [rectangle(0, 0, 100, 100), rectangle(30, 30, 40, 40, true)]
assert.equal(matchStroke(ring, 9).filter((o) => o.hole).length, 1)
console.log('PASS: narrower and wider jamo, preserved counter')

const sources: SourceGlyph[] = [
  ...['가', '나', '다'].map((key, i) => ({ key, kind: 'hangul' as const, outlines: [100, 300].map((x) => rectangle(x, 50, 20 + i * 8, 500 + i * 60)) })),
  ...['j:L:0:1', 'j:V:0:0'].map((key, i) => ({ key, kind: 'hangul' as const, outlines: [rectangle(100 + i * 200, 80, 50, 440)] })),
]
function compare(weightMatch: number) {
  const settings = { ...DEFAULT_SETTINGS, weightMatch }
  const glyphs = buildGlyphSet(sources, settings, {}, { scope: 'compare', char: '가' }).glyphs
  const direct = glyphs.find((g) => g.type === 'simple' && g.unicode !== undefined)
  const assembled = glyphs.find((g) => g.type === 'composite')
  assert(direct?.type === 'simple' && assembled)
  const pieces = assembled.components.flatMap((c) => {
    const g = glyphs.find((item) => item.name === c.name)
    assert(g?.type === 'simple')
    return mapOutlines(g.outlines, ([x, y]) => [x * c.sx + c.dx, y * c.sy + c.dy])
  })
  const plain = buildGlyphSet(sources.filter((g) => !g.key.startsWith('j:')), settings, {}, { scope: 'only', chars: '가' })
  assert.deepEqual(direct, plain.glyphs.find((g) => g.unicode === direct.unicode))
  const a = direct.bounds, b = assembled.bounds
  for (let axis = 0; axis < 2; axis++) assert(Math.abs((a[axis + 2] - a[axis]) - (b[axis + 2] - b[axis])) < 1)
  assert(Math.abs((a[1] + a[3]) - (b[1] + b[3])) <= 2)
  assert(Math.abs(hangulSize(0, a[2] - a[0], a[3] - a[1]) - hangulSize(0, b[2] - b[0], b[3] - b[1])) < 35)
  return Math.abs(strokeWidth(direct.outlines) - strokeWidth(pieces))
}
assert(compare(1) < compare(0))
