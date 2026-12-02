import { useId } from 'react'

type Props = { level?: number; disabled?: boolean; onChange: (level: number) => void }

export default function TidyControls({ level, disabled, onChange }: Props) {
  const id = useId()
  const mixed = level === undefined && !disabled
  return <div className="tidy-control">
    <div className="slider">
      <label htmlFor={id}>획 다듬기</label>
      <input id={id} type="range" min={0} max={2} step={0.25} value={level ?? 0}
        disabled={disabled} aria-valuetext={mixed ? '서로 다름' : level === 0 ? '끄기' : String(level ?? 0)}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)} />
      <output htmlFor={id}>{disabled ? '—' : mixed ? '서로 다름' : level === 0 ? '끄기' : level}</output>
    </div>
    {mixed && <button type="button" className="ghost" onClick={() => onChange(0)}>선택한 글자 다듬기 끄기</button>}
  </div>
}
