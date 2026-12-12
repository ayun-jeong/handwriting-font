import { memo, useState } from 'react'
import { decompose, isSyllable, isJamoKey, JAMO_L, JAMO_T, JAMO_V } from '../core/compose.ts'
import { placeSelection, type ManualDonor, type Piece } from '../core/extractJamo.ts'
import { inkFrame, svgPath } from '../core/layout.ts'

import InkSelection from './InkSelection.tsx'
import type { GlyphRec } from '../project.ts'

const FullGlyph = memo(function FullGlyph({ glyph }: { glyph: GlyphRec }) {
  return <svg viewBox={inkFrame(glyph.outlines)} aria-hidden="true"><path d={svgPath(glyph.outlines)} /></svg>
})

export type DonorPickerProps = {
  pieces: Map<string, Piece>
  onDonor: (key: string, donor: ManualDonor | null) => void
}

function slotLabel(key: string) {
  const [, role, index] = key.split(':')
  if (role === 'L') return '초성 ' + JAMO_L[Number(index)]
  if (role === 'V') return '모음 ' + JAMO_V[Number(index)]
  return '받침 ' + JAMO_T[Number(index)]
}

export default function DonorPicker({ char, glyphs, pieces, onDonor }: DonorPickerProps & { char: string; glyphs: Record<string, GlyphRec> }) {
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState(0)
  const [source, setSource] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  let slots = [char]
  if (!isJamoKey(char)) {
    const { l, v, t, type } = decompose(char)
    slots = ['j:L:' + l + ':' + type, 'j:V:' + v + ':' + (t ? 1 : 0)]
    if (t) slots.push('j:T:' + t + ':0')
  }
  const key = slots[role], current = pieces.get(key)
  const [, targetRole, targetIndex] = key.split(':')
  const matches = (c: string) => {
    const { l,v,t } = decompose(c)
    return (targetRole === 'L' ? l : targetRole === 'V' ? v : t) === Number(targetIndex)
  }
  const options = open && !source ? Object.values(glyphs).filter(g => isSyllable(g.char) && g.outlines.length && g.char.includes(query.trim()))
    .sort((a,b) => Number(matches(b.char)) - Number(matches(a.char)) || a.char.localeCompare(b.char,'ko')) : []
  const glyph = source ? glyphs[source] : undefined
  return <div className="donor-picker">
    <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>다른 글자에서 추출하기</button>
    {!open && slots.length === 1 && current && <span className="hint"> ‘{current.donor}’ 사용 중</span>}
    {open && <>
      {slots.length > 1 && <div className="chips">{slots.map((slot, i) =>
        <button type="button" className="chip" key={slot} aria-pressed={role === i} onClick={() => { setRole(i); setSource(null) }}>{slotLabel(slot)}</button>
      )}</div>}
      {glyph ? <>
        <button type="button" className="ghost small" onClick={() => setSource(null)}>다른 글자 고르기</button>
        <InkSelection key={key + glyph.char} char={glyph.char} outlines={glyph.outlines} apply={ink => {
          onDonor(key, placeSelection({ key: glyph.char, kind: glyph.kind, outlines: glyph.outlines }, ink, key))
          setSource(null); setOpen(false)
        }} />
      </> : <>
        <p className="hint">{slotLabel(key)}을 가져올 글자를 고르세요. 같은 자모가 들어간 글자가 먼저 보여요.</p>
        <input type="search" aria-label="손글씨 찾기" placeholder="손글씨 찾기" value={query} onChange={e=>setQuery(e.target.value)} />
        <div className="extracted-parts" role="group" aria-label="추출할 글자">
          {options.map(g => <button type="button" key={g.char} aria-pressed={current?.donor === g.char} onClick={() => setSource(g.char)}>
            <FullGlyph glyph={g} /><span>{g.char}</span>
          </button>)}
        </div>
        {!options.length && <p className="hint">선택할 손글씨가 없어요.</p>}
      </>}
      {current && <button type="button" className="ghost small" onClick={() => onDonor(key, null)}>‘{current.donor}’ 선택 해제</button>}
    </>}
  </div>
}
