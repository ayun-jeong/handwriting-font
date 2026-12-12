import assert from 'node:assert/strict'
import { autoAlign, DEFAULT_SETTINGS, layoutGlyph, MID, NO_ADJUST, type GlyphShape } from '../src/core/layout.ts'

function sample(char: string, height: number, bottom: number, width = 50): GlyphShape {
  return { char, kind: char >= '가' ? 'hangul' : 'latin',
    outlines: [{ hole: false, segs: [[[0, bottom], [width, bottom], [width, bottom + height], [0, bottom + height]]] }] }
}
const glyphs = [sample('a', 320, 20), sample('o', 400, 0), sample('v', 480, 72),
  sample('h', 630, -15), sample('k', 570, 30), sample('g', 530, -110), sample('y', 590, -150),
  sample('i', 580, -10), sample('j', 710, -145), sample('가', 600, 50), sample('다', 720, 0),
  sample('나', 400, 20, 40), sample('각', 700, -30), sample('닥', 800, -100)]
const placement = autoAlign(glyphs)
const span = (char: string, align = 1) => {
  const g = glyphs.find((g) => g.char === char)!
  const [, low, , high] = layoutGlyph(g, { ...DEFAULT_SETTINGS, weightMatch: 0, align }, NO_ADJUST, placement.get(char)).bounds
  return [Math.round(low), Math.round(high)]
}
for (const char of 'aov') assert.deepEqual(span(char), [0,400])
for (const char of 'hk') assert.deepEqual(span(char), [0,600])
for (const char of 'gy') assert.deepEqual(span(char), [-160,400])
assert.deepEqual(span('j'), [-160,580])
assert.deepEqual(span('가'), [MID - 300, MID + 300])
assert(placement.get('나')!.scale > 1.25) // its height also matters, even when the width is close
assert(placement.get('다')!.scale < 1)
const adjacent = autoAlign([sample('가', 400, 20), ...['각', '낙', '닥'].map((c) => sample(c, 650, 0))])
assert(adjacent.get('가')!.scale > 1 && adjacent.get('가')!.scale < 1.25)
for (const char of '각닥') assert.deepEqual(span(char), [MID - 375, MID + 375])
assert.deepEqual(span('v', 0), [72,552])
const adjusted = layoutGlyph(glyphs[0], { ...DEFAULT_SETTINGS, weightMatch: 0 }, { ...NO_ADJUST, dy: 50, scale: 1.1 }, placement.get('a'))
assert.equal(Math.round(adjusted.bounds[3]), 490)
console.log('PASS: lowercase, ascenders, descenders, dotted j, Hangul finals, manual adjustments')
