import assert from 'node:assert/strict'
import { paintStrokes, type PartMove } from '../src/core/brush.ts'
import { CROP } from '../src/core/geometry.ts'

for (const w of [CROP, CROP * 2]) {
  const k = w / CROP
  const pixel = (x: number, y: number) => y * k * w + x * k
  const mask = new Uint8Array(w * w)
  for (let y = 20 * k; y < 24 * k; y++) mask.fill(255, y * w + 20 * k, y * w + 24 * k)
  mask[pixel(32, 24)] = 255 // another stroke under the transparent part of the destination
  mask[pixel(80, 80)] = 255
  const p: PartMove = { kind: 'part', x: 20, y: 20, width: 8, height: 8, cx: 30, cy: 24, scale: 2 }
  paintStrokes(mask, w, [p])
  assert.equal(mask[pixel(20, 20)], 0)
  for (let y = 16; y < 24; y++) for (let x = 22; x < 30; x++) assert.equal(mask[pixel(x, y)], 255)
  assert.equal(mask[pixel(32, 24)], 255)
  assert.equal(mask[pixel(80, 80)], 255)
  assert.equal(mask.filter(Boolean).length, 64 * k * k + 2)
}

// The notch in a concave lasso leaves the neighboring stroke in place.
const ink = new Uint8Array(CROP * CROP)
const at = (x: number, y: number) => y * CROP + x
for (const [x, y] of [[22, 28], [28, 22], [28, 28]]) ink[at(x, y)] = 255
paintStrokes(ink, CROP, [{ kind: 'part', polygon: [[20,20], [30,20], [30,25], [25,25], [25,30], [20,30]],
  x: 20, y: 20, width: 10, height: 10, cx: 45, cy: 25, scale: 1 }])
for (const [x, y] of [[42, 28], [48, 22], [28, 28]]) assert.equal(ink[at(x, y)], 255)
assert.equal(ink.filter(Boolean).length, 3)
