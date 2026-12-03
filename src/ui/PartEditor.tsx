import { useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { CROP } from '../core/geometry.ts'
import type { PartMove } from '../core/brush.ts'

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
function position(p: PartMove, cx: number, cy: number, scale = p.scale): PartMove {
  const hw = p.width * scale / 2, hh = p.height * scale / 2
  return { ...p, scale, cx: clamp(cx, hw, CROP - hw), cy: clamp(cy, hh, CROP - hh) }
}

export default function PartEditor({ children, onApply }: {
  children: (draft: PartMove | null, previous: PartMove | null) => ReactNode
  onApply: (part: PartMove, previous: PartMove | null, remember: boolean) => void
}) {
  const [part, setPart] = useState<PartMove | null>(null)
  const [trail, setTrail] = useState<[number, number][]>([])
  const drag = useRef<{ id: number; points: [number, number][]; x: number; y: number; moving: PartMove | null; previous: PartMove | null; applied: PartMove | null } | null>(null)
  const [applied, setApplied] = useState<PartMove | null>(null)
  const scaling = useRef(false)
  const rememberScale = useRef(true)
  const apply = (next: PartMove, remember = true) => {
    setPart(next)
    onApply(next, applied, remember)
    setApplied(next)
  }
  const point = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [clamp((e.clientX - r.left) / r.width * CROP, 0, CROP), clamp((e.clientY - r.top) / r.height * CROP, 0, CROP)]
  }
  const down = (e: PointerEvent<SVGSVGElement>) => {
    if (drag.current || e.button !== 0) return
    const [x, y] = point(e)
    const inside = e.target instanceof SVGPolygonElement
    drag.current = { id: e.pointerId, x, y, points: [[x, y]], moving: inside ? part : null, previous: part, applied }
    e.currentTarget.setPointerCapture(e.pointerId)
    if (!inside) { setApplied(null); setPart(null); setTrail([[x, y]]) }
  }
  const move = (e: PointerEvent<SVGSVGElement>, finish = false) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const [x, y] = point(e)
    if (d.moving) {
      const next = position(d.moving, d.moving.cx + x - d.x, d.moving.cy + y - d.y)
      if (finish && (next.cx !== d.moving.cx || next.cy !== d.moving.cy)) apply(next)
      else setPart(next)
    } else {
      const last = d.points[d.points.length - 1]
      if (Math.hypot(last[0] - x, last[1] - y) >= 0.5) d.points.push([x, y])
      if (!finish) { setTrail([...d.points]); return }
      setTrail([])
      if (d.points.length < 3) return
      let left = CROP, top = CROP, right = 0, bottom = 0
      for (const [px, py] of d.points) {
        left = Math.min(left, px); right = Math.max(right, px)
        top = Math.min(top, py); bottom = Math.max(bottom, py)
      }
      if (right - left >= 1 && bottom - top >= 1) setPart({ kind: 'part', polygon: d.points, x: left, y: top,
        width: right - left, height: bottom - top, cx: (left + right) / 2, cy: (top + bottom) / 2, scale: 1 })
    }
  }
  const changed = part && (applied !== null || Math.abs(part.cx - part.x - part.width / 2) > 0.001 ||
    Math.abs(part.cy - part.y - part.height / 2) > 0.001 || part.scale !== 1)
  const maxPercent = part ? Math.floor(Math.min(2, CROP / part.width, CROP / part.height) * 100) : 200
  return <>
    <div className="part-surface">
      {children(changed && part !== applied ? part : null, applied)}
      <svg viewBox={`0 0 ${CROP} ${CROP}`} aria-label="이동하거나 크기를 바꿀 영역 선택"
        onPointerDown={down} onPointerMove={move}
        onPointerUp={(e) => { if (drag.current?.id === e.pointerId) { move(e, true); drag.current = null } }}
        onPointerCancel={(e) => { if (drag.current?.id === e.pointerId) { setTrail([]); setApplied(drag.current.applied); setPart(drag.current.previous); drag.current = null } }}>
        {trail.length > 0 && <polyline points={trail.join(' ')} />}
        {part?.polygon && <polygon fillRule="evenodd" points={part.polygon.join(' ')}
          transform={`translate(${part.cx} ${part.cy}) scale(${part.scale}) translate(${-part.x - part.width / 2} ${-part.y - part.height / 2})`} />}
      </svg>
    </div>
    <p className="hint">고칠 획 주위를 따라 그리세요. 손을 떼면 경계가 닫히고, 그 안을 끌면 선택한 획이 이동해요.</p>
    {part && <>
      <div className="slider"><label htmlFor="part-scale">부분 크기</label>
        <input id="part-scale" type="range" min={25} max={maxPercent} value={Math.round(part.scale * 100)}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scaling.current = true; rememberScale.current = true }}
          onLostPointerCapture={() => { scaling.current = false }}
          onChange={(e) => {
            apply(position(part, part.cx, part.cy, e.currentTarget.valueAsNumber / 100), !scaling.current || rememberScale.current)
            rememberScale.current = false
          }} />
        <output htmlFor="part-scale">{Math.round(part.scale * 100)}%</output></div>
      <button type="button" className="ghost" onClick={() => { setApplied(null); setPart(null) }}>선택 해제</button>
    </>}
  </>
}
