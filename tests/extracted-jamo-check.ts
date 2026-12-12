import assert from 'node:assert/strict'
import { donorIndex, donorOptions, selectedPieces } from '../src/core/extractJamo.ts'
import { availableChars, buildGlyphSet, type SourceGlyph } from '../src/core/glyphset.ts'
import { selectInk } from '../src/core/strokeWidth.ts'
import { bounds, DEFAULT_SETTINGS } from '../src/core/layout.ts'
import type { Pt } from '../src/core/geometry.ts'
import type { Outline } from '../src/core/tracer.ts'

function rectangle(x: number, y: number, w: number, h: number, hole = false): Outline {
  const p: Pt[] = [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]
  return { hole, segs: p.map((a,i) => [a,a,p[(i+1)%4],p[(i+1)%4]]) }
}
const donor: SourceGlyph = { key: '안', kind: 'hangul', outlines: [
  rectangle(100,430,220,230), rectangle(140,465,150,150,true),
  rectangle(480,340,40,420), rectangle(160,100,400,110),
] }
const index = donorIndex([donor], {})
const parts = selectedPieces(index, {}, true, {})
assert.equal(parts.size, 3)
assert.equal(parts.get('j:L:11:4')?.outlines.filter(o=>o.hole).length, 1)
assert.equal(donorIndex([donor], {안:{off:true}}).size, 0)
assert.equal(donorIndex([{...donor,outlines:[rectangle(0,0,600,700)]}], {}).size, 0)
const sources = [donor,...Array.from(parts.values(), p => ({ ...p, kind:'hangul' as const }))]
assert(availableChars(sources, {}).composable.has('아'))
const build = (src: SourceGlyph[]) => buildGlyphSet(src, DEFAULT_SETTINGS, {}, {scope:'only',chars:'안아'})
assert.deepEqual(build(sources).glyphs.find(g=>g.unicode==='안'.charCodeAt(0)), build([donor]).glyphs[0])
assert(build(sources).composed.has('아'))
console.log('PASS: extracted initial, vowel and final, kept counter and written donor, composed without a jamo sheet')

const second = { ...donor, key: '앙' }
const multiple = donorIndex([donor, second], {})
const initial = 'j:L:11:4'
assert.deepEqual(donorOptions(multiple, initial).map(p => p.donor).sort(), ['안', '앙'])
assert.equal(selectedPieces(multiple, { [initial]: '앙' }, false, {}).size, 1)
assert.equal(selectedPieces(multiple, { [initial]: '앙' }, false, {}).get(initial)?.donor, '앙')
assert.equal(selectedPieces(multiple, { [initial]: null }, true, {}).has(initial), false)
assert.equal(selectedPieces(multiple, { 'j:L:11:1': '안' }, false, {}).get('j:L:11:1')?.key, 'j:L:11:1')

// Select two disconnected strokes, including a counter, and cut through a joined stroke.
const loops: Pt[][] = [[[60,390],[350,390],[350,700],[60,700]], [[470,300],[500,300],[500,800],[470,800]]]
const clipped = selectInk(donor.outlines, loops)
assert.equal(clipped.filter(o => o.hole).length, 1)
assert.equal(clipped.filter(o => !o.hole).length, 2)
assert.deepEqual(bounds(clipped), [100,340,500,760])
assert.deepEqual(selectInk(donor.outlines,[loops[0], [...loops[0]].reverse()]),selectInk(donor.outlines,[loops[0]]))
assert.deepEqual(selectInk(donor.outlines, [[[0,0],[10,0],[0,10]]]), [])
