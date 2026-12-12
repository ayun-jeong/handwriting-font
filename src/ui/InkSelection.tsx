import { useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Pt } from '../core/geometry.ts'
import { inkFrame, svgPath } from '../core/layout.ts'
import { selectInk } from '../core/strokeWidth.ts'
import type { Outline } from '../core/tracer.ts'

export default function InkSelection({ char, outlines, apply }: { char: string; outlines: Outline[]; apply: (ink: Outline[]) => void }) {
  const [loops, setLoops] = useState<Pt[][]>([])
  const [trail, setTrail] = useState<Pt[]>([])
  const drag = useRef<{ id: number; points: Pt[] } | null>(null)
  const selected = useMemo(() => loops.length ? selectInk(outlines, loops) : [], [outlines, loops])
  const point = (e: PointerEvent<SVGSVGElement>): Pt => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(e.currentTarget.getScreenCTM()!.inverse())
    return [p.x, -p.y]
  }
  return <div className="ink-selection">
    <p>‘{char}’에서 가져올 획을 손가락이나 마우스로 둘러 그리세요. 떨어진 획은 여러 번 나눠 선택할 수 있어요.</p>
    <svg viewBox={inkFrame(outlines)} aria-label={char + '에서 획 선택'} onPointerDown={e => {
      if (e.button !== 0 || drag.current) return
      e.currentTarget.setPointerCapture(e.pointerId)
      const points = [point(e)]
      drag.current = { id: e.pointerId, points }; setTrail([...points])
    }} onPointerMove={e => {
      if (drag.current?.id !== e.pointerId) return
      drag.current.points.push(point(e)); setTrail([...drag.current.points])
    }} onPointerUp={e => {
      if (drag.current?.id !== e.pointerId) return
      const loop = [...drag.current.points, point(e)]
      drag.current = null; setTrail([])
      if (loop.length >= 3) setLoops(prev => [...prev, loop])
    }} onPointerCancel={() => { drag.current = null; setTrail([]) }}>
      <path d={svgPath(outlines)} fill="currentColor"/>
      <path d={svgPath(selected)} fill="#267ab1"/>
      {trail.length > 0 && <polygon points={trail.map(([x,y]) => x + ',' + -y).join(' ')}
        fill="#448dcb33" stroke="#267ab1" vectorEffect="non-scaling-stroke"/>}
    </svg>
    <div className="chips">
      <button type="button" className="ghost small" disabled={!loops.length} onClick={() => setLoops(v=>v.slice(0,-1))}>마지막 선택 취소</button>
      <button type="button" className="primary" disabled={!selected.length} onClick={() => apply(selected)}>선택한 획 사용</button>
    </div>
  </div>
}
