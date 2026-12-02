type Props = { level?: number; disabled?: boolean; onChange: (level: number) => void }

export default function TidyControls({ level, disabled, onChange }: Props) {
  return <div className="chips" role="group" aria-label="획 다듬기">
    <span>획 다듬기</span>
    {['끄기', '약하게', '조금 더'].map((label, value) => (
      <button key={value} type="button" disabled={disabled} aria-pressed={level === value}
        className={`chip${level === value ? ' on' : ''}`} onClick={() => onChange(value)}>{label}</button>
    ))}
  </div>
}
