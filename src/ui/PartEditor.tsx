import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { CROP } from '../core/geometry.ts'
import type { PartMove } from '../core/brush.ts'

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
function position(p: PartMove, cx: number, cy: number, scale = p.scale): PartMove {
  const hw = p.width * scale / 2, hh = p.height * scale / 2
  return { ...p, scale, cx: clamp(cx, hw, CROP - hw), cy: clamp(cy, hh, CROP - hh) }
}

export default function PartEditor({ children, onApply }: {
  children: (draft: PartMove | null) => ReactNode
  onApply: (part: PartMove) => void
}) {
  const [part, setPart] = useState<PartMove | null>(null)
  const drag = useRef<{ id: number; x: number; y: number; moving: PartMove | null; previous: PartMove | null } | null>(null)
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [clamp((e.clientX - r.left) / r.width * CROP, 0, CROP), clamp((e.clientY - r.top) / r.height * CROP, 0, CROP)]
  }
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current || e.button !== 0) return
    const [x, y] = point(e)
    const inside = part && Math.abs(x - part.cx) <= part.width * part.scale / 2 && Math.abs(y - part.cy) <= part.height * part.scale / 2
    drag.current = { id: e.pointerId, x, y, moving: inside ? part : null, previous: part }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!inside) setPart(null)
  }
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const [x, y] = point(e)
    if (d.moving) setPart(position(d.moving, d.moving.cx + x - d.x, d.moving.cy + y - d.y))
    else {
      const width = Math.abs(x - d.x), height = Math.abs(y - d.y)
      setPart(width >= 1 && height >= 1 ? { kind: 'part', x: Math.min(x, d.x), y: Math.min(y, d.y),
        width, height, cx: (x + d.x) / 2, cy: (y + d.y) / 2, scale: 1 } : null)
    }
  }
  const changed = part && (Math.abs(part.cx - part.x - part.width / 2) > 0.001 ||
    Math.abs(part.cy - part.y - part.height / 2) > 0.001 || part.scale !== 1)
  const maxPercent = part ? Math.floor(Math.min(2, CROP / part.width, CROP / part.height) * 100) : 200
  return <>
    <div className="part-surface">
      {children(changed ? part : null)}
      <svg viewBox={`0 0 ${CROP} ${CROP}`} aria-label="이동하거나 크기를 바꿀 영역 선택"
        onPointerDown={down} onPointerMove={move}
        onPointerUp={(e) => { if (drag.current?.id === e.pointerId) { move(e); drag.current = null } }}
        onPointerCancel={(e) => { if (drag.current?.id === e.pointerId) { setPart(drag.current.previous); drag.current = null } }}>
        {part && <rect x={part.cx - part.width * part.scale / 2} y={part.cy - part.height * part.scale / 2}
          width={part.width * part.scale} height={part.height * part.scale} />}
      </svg>
    </div>
    <p className="hint">받침 등 고칠 부분을 사각형으로 둘러싸세요. 선택한 칸 안을 끌면 이동해요.</p>
    {part && <>
      <div className="slider"><label htmlFor="part-scale">부분 크기</label>
        <input id="part-scale" type="range" min={25} max={maxPercent} value={Math.round(part.scale * 100)}
          onChange={(e) => setPart(position(part, part.cx, part.cy, e.currentTarget.valueAsNumber / 100))} />
        <output htmlFor="part-scale">{Math.round(part.scale * 100)}%</output></div>
      <button type="button" className="secondary" disabled={!changed} onClick={() => { onApply(part); setPart(null) }}>부분 적용</button>
      <button type="button" className="ghost" onClick={() => setPart(null)}>선택 취소</button>
    </>}
  </>
}
