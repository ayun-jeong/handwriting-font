// A directly written syllable must never masquerade as an example of a jamo edit.
import assert from 'node:assert/strict'
import { availableChars, buildGlyphSet, type SourceGlyph } from '../src/core/glyphset.ts'
import { DEFAULT_SETTINGS, NO_ADJUST } from '../src/core/layout.ts'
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

const compare = (dx: number) => buildGlyphSet(glyphs, DEFAULT_SETTINGS, { [key]: { ...NO_ADJUST, dx } }, { scope: 'compare', char: '마' })
const original = compare(0)
const adjusted = compare(100)
const direct = original.glyphs.find((g) => g.type === 'simple' && g.unicode === '마'.codePointAt(0))
assert(direct)
assert.deepEqual(adjusted.glyphs.find((g) => g.name === direct.name && g.type === 'simple'), direct)
const compound = original.glyphs.find((g) => g.type === 'composite')
assert(compound?.type === 'composite')
const initial = compound.components[0].name
assert.notDeepEqual(original.glyphs.find((g) => g.name === initial), adjusted.glyphs.find((g) => g.name === initial))
assert(!buildGlyphSet(glyphs, DEFAULT_SETTINGS, {}, { scope: 'only', chars: '마' }).composed.has('마'))
console.log('PASS: comparison includes both versions and editing moves only the assembled initial')
