import { jamoCell } from '../core/compose.ts'
import type { SimpleGlyph } from '../core/glyphset.ts'
import { NO_ADJUST, svgPath } from '../core/layout.ts'
import GlyphTile from './GlyphTile.tsx'
import type { Project } from '../project.ts'

type Props = { donorOutlines?: SimpleGlyph['outlines']; comparison?: import('../worker/preview.worker.ts').Comparison; project: Project; cell: NonNullable<ReturnType<typeof jamoCell>> }

export default function SyllableComparison({ project, cell, comparison, donorOutlines }: Props) {
  const { glyphs, adjust, settings } = project
  const simple = comparison?.glyphs.filter((g): g is SimpleGlyph => g.type === 'simple') ?? []
  const direct = simple.find((g) => g.unicode === cell.ctx.codePointAt(0))
  const assembled = comparison?.glyphs.find((g) => g.type === 'composite')
  const active = !adjust[cell.key]?.off && (donorOutlines?.length ?? glyphs[cell.key]?.outlines.length)
  const frame = (advance: number) => `${advance / 2 - 600} -1000 1200 1300`

  if (!comparison) return <p className="hint" role="status">‘{cell.ctx}’ 비교 준비 중…</p>
  return <div className="syllable-comparison" role="group" aria-label={`${cell.ctx} 완성 글자 비교`}>
    <figure>
      <svg aria-hidden="true" viewBox={frame(direct?.advance ?? 1000)}>
        {direct ? <path d={svgPath(direct.outlines)} /> : <g transform="scale(1,-1)"><path d={cell.target} /><path d={cell.rest} /></g>}
      </svg>
      <figcaption>{direct ? '직접 쓴' : '양식 기준'} ‘{cell.ctx}’</figcaption>
    </figure>
    <figure>
      {active && assembled?.type === 'composite' ? <svg aria-hidden="true" viewBox={frame(assembled.advance)}>
        {assembled.components.map((part) => {
          const piece = simple.find((g) => g.name === part.name)!
          return <path key={part.name} transform={`translate(${part.dx} ${-part.dy}) scale(${part.sx} ${part.sy})`} d={svgPath(piece.outlines)} />
        })}
      </svg> : active ? <GlyphTile glyph={glyphs[cell.key]} outlines={donorOutlines} settings={settings} adjust={adjust[cell.key] ?? NO_ADJUST} />
        : <p className="hint">이 자모를 켜고 획을 남겨 주세요.</p>}
      <figcaption>{active && !assembled ? '양식에 맞춰 본' : '자모로 조합한'} ‘{cell.ctx}’</figcaption>
    </figure>
  </div>
}
