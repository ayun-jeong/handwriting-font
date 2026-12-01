import assert from 'node:assert/strict'
import type { Pt } from '../src/core/geometry.ts'
import type { Outline } from '../src/core/tracer.ts'
import { matchedRadius, matchStroke, strokeWidth } from '../src/core/strokeWidth.ts'

function rectangle(x: number, y: number, width: number, height: number, hole = false): Outline {
  const points: Pt[] = [[x,y], [x+width,y], [x+width,y+height], [x,y+height]]
  return { hole, segs: points.map((a, i) => {
    const b = points[(i + 1) % points.length]
    return [a, a, b, b]
  }) }
}
for (const [written, piece] of [[30, 20], [20, 30]]) {
  const source = [rectangle(0, 0, piece, 450)]
  const plain = ['가', '나', '다'].map((key) => ({ key, outlines: [rectangle(0, 0, written, 450)] }))
  const variants = new Map(['L:0:1', 'L:2:1', 'L:3:1', 'V:0:0'].map((key) => [key, source]))
  const radius = matchedRadius(plain, variants, 1, () => 1)
  const width = strokeWidth(plain[0].outlines)
  assert(Math.abs(strokeWidth(matchStroke(source, radius)) - width) < Math.abs(strokeWidth(source) - width))
  assert.equal(matchedRadius(plain.slice(0, 1), variants, 1, () => 1), 0)
}
const ring = [rectangle(0, 0, 100, 100), rectangle(30, 30, 40, 40, true)]
assert.equal(matchStroke(ring, 9).filter((o) => o.hole).length, 1)
console.log('PASS: narrower and wider jamo, insufficient samples, preserved counter')
