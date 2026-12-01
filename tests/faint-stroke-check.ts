// A pen stroke fades in the middle. The guide and detached specks must stay out of the font.
import assert from 'node:assert/strict'
import cvModule from '@techstark/opencv-js'
import { CROP } from '../src/core/geometry.ts'
import { extractMask, maskToOutlines, UPSAMPLE } from '../src/core/pipeline.ts'

const cv = await cvModule
const crop = new Uint8Array(CROP * CROP)
function rect(x: number, y: number, w: number, h: number, darkness: number) {
  for (let row = y; row < y + h; row++) crop.fill(darkness, row * CROP + x, row * CROP + x + w)
}
rect(70, 25, 6, 130, 220)
rect(70, 68, 6, 39, 96)
rect(15, 85, 175, 2, 75)
rect(70, 85, 6, 2, 96)
rect(120, 70, 5, 18, 96)
const mask = extractMask(cv, crop, 0.65, 0, 0.31)!
assert(mask)
const at = (x: number, y: number) => mask[(y * UPSAMPLE) * CROP * UPSAMPLE + x * UPSAMPLE]
assert(at(73, 85), 'continuous faint middle should survive')
assert.equal(at(45, 85), 0, 'guide must stay out')
assert.equal(at(122, 80), 0, 'detached weak patch must stay out')
assert.equal(maskToOutlines(cv, mask, 'hangul').length, 1, 'stem must reach the font as one contour')
rect(65, 80, 15, 12, 0)
const gap = extractMask(cv, crop, 0.65, 0, 0.31)!
assert.equal(maskToOutlines(cv, gap, 'hangul').length, 2, 'real gap must stay open')
console.log('PASS: faded stem, crossing guide, detached noise, real gap')

rect(70, 68, 6, 39, 72)
const sample = (level: number) => extractMask(cv, crop, 0.65, 0, 0.31, level)![(95 * UPSAMPLE) * CROP * UPSAMPLE + 73 * UPSAMPLE]
assert.equal(sample(0), 0)
assert(sample(2), 'raising ink sensitivity should recover the faint section')
