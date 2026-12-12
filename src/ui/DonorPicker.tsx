import { useState } from 'react'
import { decompose, fitDonorSlot, isJamoKey, JAMO_L, JAMO_T, JAMO_V } from '../core/compose.ts'
import { donorOptions, type Piece } from '../core/extractJamo.ts'
import { svgPath } from '../core/layout.ts'

export type DonorPickerProps = {
  donors: Map<string, Piece[]>
  pieces: Map<string, Piece>
  onDonor: (key: string, donor: string | null) => void
}

function slotLabel(key: string) {
  const [, role, index] = key.split(':')
  if (role === 'L') return '초성 ' + JAMO_L[Number(index)]
  if (role === 'V') return '모음 ' + JAMO_V[Number(index)]
  return '받침 ' + JAMO_T[Number(index)]
}

export default function DonorPicker({ char, donors, pieces, onDonor }: DonorPickerProps & { char: string }) {
  const [open, setOpen] = useState(false)
  const [role, setRole] = useState(0)
  let slots = [char]
  if (!isJamoKey(char)) {
    const { l, v, t, type } = decompose(char)
    slots = ['j:L:' + l + ':' + type, 'j:V:' + v + ':' + (t ? 1 : 0)]
    if (t) slots.push('j:T:' + t + ':0')
  }
  const key = slots[role], current = pieces.get(key)
  const options = open ? donorOptions(donors, key) : []
  return <div className="donor-picker">
    <button type="button" className="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>다른 글자에서 추출하기</button>
    {!open && slots.length === 1 && current && <span className="hint"> ‘{current.donor}’ 사용 중</span>}
    {open && <>
      {slots.length > 1 && <div className="chips">{slots.map((slot, i) =>
        <button type="button" className="chip" key={slot} aria-pressed={role === i} onClick={() => setRole(i)}>{slotLabel(slot)}</button>
      )}</div>}
      <p className="hint">{slotLabel(key)}을 조합할 때 쓸 모양을 고르세요.</p>
      <div className="extracted-parts" role="group" aria-label="추출할 글자">
        {options.map(p => <button type="button" key={p.donor} aria-pressed={current?.donor === p.donor}
          onClick={() => onDonor(key, p.donor)}>
          <svg viewBox="0 -880 1000 1000" aria-hidden="true"><path d={svgPath(fitDonorSlot(p.outlines, p.key, key))} /></svg>
          <span>‘{p.donor}’에서</span>
        </button>)}
      </div>
      {!options.length && <p className="hint">이 자모의 획을 분리할 수 있는 손글씨가 아직 없어요.</p>}
      {current && <button type="button" className="ghost small" onClick={() => onDonor(key, null)}>‘{current.donor}’ 선택 해제</button>}
    </>}
  </div>
}
