import assert from 'node:assert/strict'
import { tidyInk } from '../src/core/tidy.ts'

const width = 96
const mask = new Uint8Array(width * width)
for (let y = 10; y < 86; y++) {
  const wobble = y % 4 === 0 ? 2 : 0
  mask.fill(255, y * width + 27 - wobble, y * width + 36 + wobble)
  mask[y * width + 39] = 255 // separate hairline
}
const original = mask.slice()
const variation = (m: Uint8Array) => {
  let previous = 0, total = 0
  for (let y = 18; y < 78; y++) {
    const thickness = m.slice(y * width + 22, y * width + 39).filter(Boolean).length
    if (previous) total += Math.abs(thickness - previous)
    previous = thickness
  }
  return total
}
for (const level of [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]) {
  const out = tidyInk(mask, width, level)
  assert(variation(out) < variation(mask))
  for (let y = 10; y < 86; y++) {
    assert(out[y * width + 39])
    assert(!out[y * width + 38])
  }
}
assert.deepEqual(mask, original)
assert.deepEqual(tidyInk(mask, width, 0), original)
console.log('PASS: reduced width variation, separate hairline preserved, source unchanged')
