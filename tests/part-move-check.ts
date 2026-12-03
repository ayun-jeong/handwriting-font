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
