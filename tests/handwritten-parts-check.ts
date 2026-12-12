import assert from 'node:assert/strict'
import { strokeWidth } from '../src/core/strokeWidth.ts'
import { fitHandwrittenParts, writtenRoleWidths } from '../src/core/handwrittenParts.ts'
import { bounds } from '../src/core/layout.ts'
import type { Pt } from '../src/core/geometry.ts'
import type { Outline } from '../src/core/tracer.ts'

function rectangle(left: number, bottom: number, right: number, top: number): Outline {
  const corners: Pt[] = [[left, bottom], [right, bottom], [right, top], [left, top]]
  return { hole: false, segs: corners.map((a, i) => {
    const b = corners[(i + 1) % corners.length]
    return [a, a, b, b]
  }) }
}
const initial = 'L:11:5'
const pieces = new Map([[initial, [rectangle(20, 60, 80, 100)]], ['V:8:1', [rectangle(0, 40, 100, 50)]],
  ['T:4:1', [rectangle(15, 0, 85, 28)]]])
const written = [{ key: '온', outlines: [rectangle(30, 72, 70, 100), rectangle(0, 45, 100, 55), rectangle(20, 0, 86, 26)] }]
const fitted = fitHandwrittenParts(written, pieces, pieces, 1)
const [left, low, right] = bounds(fitted.get(initial)!)
assert(left > 20 && right < 80 && low > 60)
assert.deepEqual(fitHandwrittenParts(written, pieces, pieces, 0), pieces)
assert.deepEqual(fitHandwrittenParts([], pieces, pieces, 1), pieces)
const edited = new Map(pieces).set(initial, [rectangle(30, 60, 90, 100)])
assert(bounds(fitHandwrittenParts(written, pieces, edited, 1).get(initial)!)[0] > left)
console.log('PASS: learned initial proportions and spacing, preserved manual offset and fallback')

// The three roles must retain distinct reference weights, including both pieces of ㄺ.
const roles = [
  [rectangle(0, 60, 42, 72), rectangle(12, 60, 20, 100)],
  [rectangle(65, 55, 72, 100)],
  [rectangle(5, 0, 24, 33), rectangle(45, 0, 67, 33)],
]
const roleWidths = writtenRoleWidths(roles.flat(), 0, true)
roles.forEach((group, i) => assert.equal(roleWidths[i], strokeWidth(group)))
const horizontal = written[0].outlines
assert.deepEqual(writtenRoleWidths(horizontal, 1, true), horizontal.map(o => strokeWidth([o])))
