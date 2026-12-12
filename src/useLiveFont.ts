import { useEffect, useRef, useState } from 'react'
import type { SourceGlyph } from './core/glyphset.ts'
import type { GlyphAdjust, Settings } from './core/layout.ts'
import type { Comparison, PreviewRequest, PreviewResult } from './worker/preview.worker.ts'

let counter = 0

export function useLiveFont(sources: SourceGlyph[], settings: Settings, adjust: Record<string, GlyphAdjust>, chars: string, compare?: string) {
  const [family, setFamily] = useState<string | null>(null)
  const [building, setBuilding] = useState(false)
  const [comparison, setComparison] = useState<Comparison>()
  const current = useRef<FontFace | null>(null)
  const worker = useRef<Worker | null>(null)
  const sent = useRef(new Map<string, SourceGlyph>())
  const busy = useRef(false)
  const queued = useRef<(() => void) | null>(null)

  useEffect(() => () => {
    worker.current?.terminate()
    worker.current = null
    busy.current = false
    sent.current.clear()
    if (current.current) document.fonts.delete(current.current)
  }, [])

  useEffect(() => {
    if (!sources.length) return
    let cancelled = false
    const start = () => {
      if (cancelled) return
      if (busy.current) { queued.current = start; return }
      setBuilding(true)
      const w = worker.current ??= new Worker(new URL('./worker/preview.worker.ts', import.meta.url), { type: 'module' })
      const next = new Map(sources.map(g => [g.key, g]))
      const changed = sources.filter(g => {
        const prev = sent.current.get(g.key)
        return prev?.outlines !== g.outlines || prev.kind !== g.kind
      })
      const finish = () => {
        busy.current = false
        if (!cancelled) setBuilding(false)
        const run = queued.current
        queued.current = null
        run?.()
      }
      w.onerror = e => {
        console.error('preview worker failed', e.message)
        w.terminate()
        worker.current = null
        sent.current.clear()
        finish()
      }
      w.onmessage = async ({ data }: MessageEvent<PreviewResult>) => {
        try {
          if (cancelled) return
          if ('error' in data) throw new Error(data.error)
          const name = 'HandPreview' + ++counter
          const face = await new FontFace(name, data.buffer).load()
          if (cancelled) return
          document.fonts.add(face)
          if (current.current) document.fonts.delete(current.current)
          current.current = face
          setFamily(name)
          setComparison(data.comparison)
        } catch (err) {
          console.error('preview font failed', err)
        } finally { finish() }
      }
      const request: PreviewRequest = { changed, removed: [...sent.current.keys()].filter(k => !next.has(k)),
        order: [...next.keys()], settings, adjust, chars, compare }
      w.postMessage(request)
      sent.current = next
      busy.current = true
    }
    const timer = setTimeout(start, 150)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [sources, settings, adjust, chars, compare])

  return { family: sources.length ? family : null, building: !!sources.length && building, comparison: comparison?.char === compare ? comparison : undefined }
}
