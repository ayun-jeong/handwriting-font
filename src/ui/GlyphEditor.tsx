import { useEffect, useRef, useState } from 'react'
import type { Stroke } from '../core/brush.ts'
import { isJamoKey, jamoLabel, jamoCell } from '../core/compose.ts'
import { NO_ADJUST, type AutoPlacement, type GlyphAdjust, type Settings } from '../core/layout.ts'
import { request } from '../engine.ts'
import type { GlyphRec, Project } from '../project.ts'
import DonorPicker, { type DonorPickerProps } from './DonorPicker.tsx'
import SyllableComparison from './SyllableComparison.tsx'
import TidyControls from './TidyControls.tsx'
import GlyphTile from './GlyphTile.tsx'
import PartEditor from './PartEditor.tsx'
import ShapeCanvas, { type Tool } from './ShapeCanvas.tsx'

type Props = DonorPickerProps & {
  editorText: string
  setEditorText: (text: string) => void
  editorRuns: ReturnType<typeof import('./previewRuns.ts').previewRuns>
  comparison?: import('../worker/preview.worker.ts').Comparison
  peers?: string[]
  examples: string[]
  project: Project
  glyph: GlyphRec
  order: string[]
  settings: Settings
  adjust: GlyphAdjust
  /** Offset from autoAlign. */
  auto?: AutoPlacement
  /** Stroke weight the glyph's outlines are traced at. */
  onTidy: (level: number) => void
  onSensitivity: (value: number | undefined) => void
  weight: number
  family: string | null
  tool: Tool
  setTool: (t: Tool) => void
  brush: number
  setBrush: (n: number) => void
  onChange: (a: GlyphAdjust) => void
  /** Saves hand corrections; the parent re-traces the glyph with them. */
  onStrokes: (s: Stroke[]) => void
  onGo: (char: string) => void
  onClose: () => void
}

/** Opened per glyph (the parent keys it by the glyph), so the undo history belongs to one glyph. */
export default function GlyphEditor(props: Props) {
  const { glyph, order, settings, adjust, auto, weight, family, tool, setTool, brush, setBrush, onChange, onStrokes, onGo, onClose } = props
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null)
  const selectedPart = selectedSlot ? props.pieces.get(selectedSlot) : undefined
  const previewGlyph = selectedPart ? { ...glyph, char: selectedPart.key, outlines: selectedPart.outlines } : glyph
  const donor = props.pieces.get(glyph.char) ?? selectedPart
  const sensitivity = glyph.sensitivity ?? settings.sensitivity
  const dialog = useRef<HTMLDivElement>(null)
  const [base, setBase] = useState<{ mask: Uint8Array | null; w: number } | null>(null)
  const [selectionVersion, resetSelection] = useState(0)
  const [past, setPast] = useState<Stroke[][]>([])
  const [future, setFuture] = useState<Stroke[][]>([])
  const strokes = glyph.strokes ?? []
  const at = order.indexOf(glyph.char)
  const prev = at > 0 ? order[at - 1] : null
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null

  // the scanner's own ink mask, which the hand corrections are painted over
  useEffect(() => {
    let gone = false
    void request({ t: 'mask', tidy: glyph.tidy ?? 0, weight, sensitivity, crop: glyph.crop, ink: glyph.ink, guide: glyph.guide }).then((r) => {
      if (!gone && r.t === 'masked') setBase({ mask: r.mask, w: r.w })
    })
    return () => { gone = true }
  }, [glyph.crop, glyph.ink, glyph.guide, weight, sensitivity, glyph.tidy])

  const save = (s: Stroke[]) => {
    setPast((h) => [...h, strokes])
    setFuture([])
    onStrokes(s)
  }
  const undo = () => {
    if (!past.length) return
    resetSelection((n) => n + 1)
    setPast(past.slice(0, -1))
    setFuture([strokes, ...future])
    onStrokes(past[past.length - 1])
  }
  const redo = () => {
    if (!future.length) return
    resetSelection((n) => n + 1)
    setFuture(future.slice(1))
    setPast([...past, strokes])
    onStrokes(future[0])
  }

  useEffect(() => {
    dialog.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape') onClose()
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return
      if (e.key === 'ArrowLeft' && prev && !(e.target instanceof HTMLInputElement)) onGo(prev)
      if (e.key === 'ArrowRight' && next && !(e.target instanceof HTMLInputElement)) onGo(next)
      const k = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && (k === 'z' || k === 'y')) {
        e.preventDefault()
        if (k === 'y' || e.shiftKey) redo()
        else undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const jamo = isJamoKey(glyph.char)
  const cell = jamo ? jamoCell(glyph.char) : null
  const label = jamo ? jamoLabel(glyph.char) : glyph.char
  const set = (p: Partial<GlyphAdjust>) => onChange({ ...adjust, ...p })
  const sliders: { key: 'dx' | 'dy' | 'scale'; label: string; min: number; max: number; step: number; fmt: (v: number) => string }[] = [
    { key: 'dx', label: '좌우 위치', min: -200, max: 200, step: 5, fmt: (v) => (v > 0 ? `+${v}` : String(v)) },
    { key: 'dy', label: '위아래 위치', min: -200, max: 200, step: 5, fmt: (v) => (v > 0 ? `+${v}` : String(v)) },
    { key: 'scale', label: '크기', min: 0.6, max: 1.4, step: 0.01, fmt: (v) => `${Math.round(v * 100)}%` },
  ]

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="ge-h" tabIndex={-1} ref={dialog}>
        <div className="dialog-head">
          <h3 id="ge-h">‘{label}’ 고치기</h3>
          <div className="dialog-nav">
            <button type="button" className="ghost" disabled={!prev} onClick={() => prev && onGo(prev)} aria-label="이전 글자">‹</button>
            <span className="hint">{at + 1} / {order.length}</span>
            <button type="button" className="ghost" disabled={!next} onClick={() => next && onGo(next)} aria-label="다음 글자">›</button>
            <button type="button" className="ghost" onClick={onClose} aria-label="닫기">✕</button>
          </div>
        </div>

        <div className="editor">
          <figure>
            <div className="canvas-tools"><button type="button" className={`chip${tool === 'select' ? ' on' : ''}`} disabled={!base} aria-pressed={tool === 'select'} onClick={() => setTool(tool === 'select' ? null : 'select')}>부분 선택</button></div>
            {tool === 'select' ? <PartEditor key={selectionVersion} onApply={(part, previous, remember) => {
              const next = [...(previous && strokes.at(-1) === previous ? strokes.slice(0, -1) : strokes), part]
              if (remember) save(next)
              else onStrokes(next)
            }}>
              {(draft, previous) => <ShapeCanvas crop={glyph.crop} base={base} strokes={draft ? [...(previous && strokes.at(-1) === previous ? strokes.slice(0, -1) : strokes), draft] : strokes}
                outlines={draft ? [] : glyph.outlines} kind={glyph.kind} tool={null} size={brush} onStroke={() => {}} />}
            </PartEditor> : <ShapeCanvas
              crop={glyph.crop} base={base} strokes={strokes} outlines={glyph.outlines} kind={glyph.kind}
              tool={tool} size={brush} onStroke={(s) => save([...strokes, s])}
            />}
            <figcaption>
              {tool === 'draw' ? '칸 위를 문질러 잉크를 더해요.' : tool === 'erase' ? '칸 위를 문질러 지워요.' : '검정 = 폰트에 들어갈 모양, 회색 = 사진 속 글씨, 파란 선 = 따낸 윤곽'}
            </figcaption>
          </figure>
          <figure>
            <GlyphTile glyph={previewGlyph} settings={settings} adjust={selectedPart ? props.project.adjust[selectedPart.key] ?? NO_ADJUST : adjust} auto={auto} className="crop result" />
            <figcaption>{donor ? `‘${donor.donor}’에서 가져온 자모 · 조합에 쓸 모양` : jamo ? '인식한 자모 · 아래 예시 글자에서 조합 후 굵기를 확인하세요.' : '폰트에 들어갈 모양(옅은 띠 = 글자 폭)'}</figcaption>
          </figure>
        </div>

        <TidyControls level={glyph.tidy ?? 0} onChange={props.onTidy} />
        <div className="slider">
          <label htmlFor="ge-sensitivity">연한 획 살리기</label>
          <input id="ge-sensitivity" type="range" min={-3} max={3} step={0.5} value={sensitivity}
            onChange={(e) => props.onSensitivity(Number(e.target.value))} />
          <output htmlFor="ge-sensitivity">{sensitivity > 0 ? '+' : ''}{sensitivity}</output>
        </div>
        <p className="hint">오른쪽으로 움직이면 사진에 연하게 남은 획까지 읽어요. {glyph.sensitivity === undefined
          ? '전체 설정 사용 중' : <button type="button" className="ghost small" onClick={() => props.onSensitivity(undefined)}>전체 설정 따르기</button>}</p>
        <div className="brush" role="toolbar" aria-label="모양 고치기">
          <button type="button" id="ge-draw" className={`chip${tool === 'draw' ? ' on' : ''}`} aria-pressed={tool === 'draw'} onClick={() => setTool(tool === 'draw' ? null : 'draw')}>그리기</button>
          <button type="button" id="ge-erase" className={`chip${tool === 'erase' ? ' on' : ''}`} aria-pressed={tool === 'erase'} onClick={() => setTool(tool === 'erase' ? null : 'erase')}>지우기</button>

          <label htmlFor="ge-brush" className="brush-size">붓 크기</label>
          <input id="ge-brush" type="range" min={2} max={40} step={1} value={brush} onChange={(e) => setBrush(Number(e.target.value))} />
          <button type="button" className="ghost small" disabled={!past.length} onClick={undo}>되돌리기</button>
          <button type="button" className="ghost small" disabled={!future.length} onClick={redo}>다시 하기</button>
          <button type="button" className="ghost small" disabled={!strokes.length} onClick={() => { resetSelection((n) => n + 1); save([]) }}>모양 원래대로</button>
        </div>
        {!glyph.outlines.length && (
          <p className="hint warn">현재 설정에서 남은 획이 없어요. 이 글자는 폰트에서 빠지고, 자모로 조합할 수 있으면 조합한 글자가 대신 들어가요.</p>
        )}

        {(cell || /^[가-힣]$/.test(glyph.char)) &&
          <DonorPicker char={glyph.char} glyphs={props.project.glyphs} pieces={props.pieces} onDonor={(key, manual) => { if (!jamo) setSelectedSlot(manual ? key : null); props.onDonor(key, manual) }} />}
        {cell && <SyllableComparison donorOutlines={props.pieces.get(cell.key)?.outlines} project={props.project} cell={cell} comparison={props.comparison} />}
        {jamo && <p className="hint">{props.examples.length ? '이 자모가 실제로 쓰인 글자' : '현재 폰트에서 이 자모를 사용해 조합한 글자가 없어요.'}</p>}
        <label htmlFor="ge-preview-extra">미리보기에 글자 추가</label>
        <input id="ge-preview-extra" className="preview-text" type="text" spellCheck={false}
          placeholder="함께 볼 글자나 단어 입력" value={props.editorText}
          onChange={(e) => props.setEditorText(e.currentTarget.value)} />
        {(!jamo || props.examples.length > 0 || props.editorText) && <p className="in-context" style={{ fontFamily: family ? `"${family}", var(--font-ui)` : undefined }}>
          {jamo ? (family ? props.examples.join(' ') : '') : `${prev ?? ''}${glyph.char}${next ?? ''} ${props.peers ? props.peers.join('') + glyph.char : glyph.char.repeat(3)}`}
          {props.editorText && <> {props.editorRuns.map((run, i) => <span key={i} className={run.kind}>{run.text}</span>)}</>}
        </p>}
        {props.editorRuns.some((run) => run.kind === 'miss') && <p className="hint">회색 글자는 아직 이 손글씨 폰트에 없어요.</p>}

        {sliders.map((it) => (
          <div key={it.key} className="slider">
            <label htmlFor={`ge-${it.key}`}>{it.label}</label>
            <input id={`ge-${it.key}`} type="range" min={it.min} max={it.max} step={it.step} value={adjust[it.key]} disabled={adjust.off} onChange={(e) => set({ [it.key]: Number(e.target.value) })} />
            <output htmlFor={`ge-${it.key}`}>{it.fmt(adjust[it.key])}</output>
          </div>
        ))}

        <div className="dialog-actions">
          <label className="check">
            <input id="ge-off" type="checkbox" checked={adjust.off} onChange={(e) => set({ off: e.target.checked })} />
            <span>이 글자는 폰트에서 빼기</span>
          </label>
          <button type="button" className="ghost" onClick={() => onChange({ ...NO_ADJUST })}>위치·크기 원래대로</button>
          <button type="button" className="primary" onClick={onClose}>완료</button>
        </div>
      </div>
    </div>
  )
}
