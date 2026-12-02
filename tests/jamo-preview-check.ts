// A directly written syllable must never masquerade as an example of a jamo edit.
import assert from 'node:assert/strict'
import { availableChars, type SourceGlyph } from '../src/core/glyphset.ts'
import { NO_ADJUST } from '../src/core/layout.ts'
import type { Outline } from '../src/core/tracer.ts'

const shape: Outline[] = [{ hole: false, segs: [[[0, 0], [10, 0], [10, 10], [0, 0]]] }]
const source = (key: string): SourceGlyph => ({ key, kind: 'hangul', outlines: shape })
const key = 'j:L:6:1' // ㅁ as in 마
const glyphs = [key, 'j:L:6:2', 'j:V:0:0', 'j:V:8:0', '마'].map(source)
const normal = availableChars(glyphs, {})
assert(!normal.examples.has(key))
assert.deepEqual(normal.examples.get('j:L:6:2'), ['모'])
const fallback = availableChars(glyphs, { 'j:L:6:2': { ...NO_ADJUST, off: true } })
assert.deepEqual(fallback.examples.get(key), ['모'])
assert(!fallback.examples.has('j:L:6:2'))
const composed = availableChars(glyphs, { 마: { ...NO_ADJUST, off: true } })
assert.deepEqual(composed.examples.get(key), ['마'])
console.log('PASS: examples respect direct syllables, disabled pieces and variant fallback')
