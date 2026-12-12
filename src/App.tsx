import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { request } from './engine.ts'
import { comparisonPeers, jamoCell, isJamoKey, isSyllable } from './core/compose.ts'
import { availableChars, type SourceGlyph } from './core/glyphset.ts'
import { TRACE_VERSION, activateProject, projectLibrary, emptyProject, loadProject, saveProject, type Project, type ProjectEntry } from './project.ts'
import { donorIndex, selectedPieces } from './core/extractJamo.ts'
import { sampleText } from './sampleText.ts'
import { useLiveFont } from './useLiveFont.ts'
import TemplateStep from './ui/TemplateStep.tsx'
import PhotosStep, { type PhotoItem } from './ui/PhotosStep.tsx'
import AdjustStep from './ui/AdjustStep.tsx'
import ExportStep from './ui/ExportStep.tsx'
import Footer from './ui/Footer.tsx'

export type Update = (fn: (p: Project) => Project) => void
export type Counts = { hangul: number; jamo: number; latin: number; composable: number; total: number }
type Step = 1 | 2 | 3 | 4

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: '템플릿 받기' },
  { n: 2, label: '사진 올리기' },
  { n: 3, label: '다듬기' },
  { n: 4, label: '폰트 받기' },
]

export default function App() {
  const [library, setLibrary] = useState<Awaited<ReturnType<typeof projectLibrary>> | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    let active = true
    projectLibrary().then((result) => { if (active) setLibrary(result) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt])
  if (!library) return <main className="app">{failed ? <p role="alert">저장된 프로젝트를 열 수 없어요. <button onClick={() => { setFailed(false); retry(attempt + 1) }}>다시 시도</button></p> : '프로젝트 여는 중…'}</main>
  return <Workspace key={library.id} id={library.id} initial={library.project} entries={library.entries} onOpen={setLibrary} />
}

function Workspace({ id, initial, entries, onOpen }: {
  id: string; initial: Project; entries: ProjectEntry[]; onOpen: (library: Awaited<ReturnType<typeof projectLibrary>>) => void
}) {
  const [project, setProject] = useState(initial)
  const [step, changeStep] = useState<Step>(Object.keys(initial.glyphs).length ? 3 : 1)
  const [editing, setEditing] = useState<string | null>(null)
  const setStep = (next: Step) => { if (next !== step) setEditing(null); changeStep(next) }
  const [busy, setBusy] = useState(false)
  const [uploads, setUploads] = useState(0)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [storageError, setStorageError] = useState('')
  const [saveAttempt, retrySave] = useState(0)
  const saved = useRef<Project | null>(initial)
  const [photos, setPhotos] = useState<PhotoItem[]>([])
  const [traceError, setTraceError] = useState('')
  const [retry, setRetry] = useState(0)
  const { editorText = '', previewText = null } = project

  useEffect(() => {
    let current = true
    const persist = () => {
      if (saved.current === project) return
      void saveProject(id, project).then(() => {
        if (current) { saved.current = project; setStorageError('') }
      }).catch(() => { if (current) setStorageError('이 브라우저에 저장하지 못했어요. 저장 공간을 확인해 주세요.') })
    }
    const timer = setTimeout(persist, 400)
    const onHidden = () => { if (document.visibilityState === 'hidden') persist() }
    document.addEventListener('visibilitychange', onHidden)
    return () => { current = false; clearTimeout(timer); document.removeEventListener('visibilitychange', onHidden) }
  }, [id, project, saveAttempt])

  const update: Update = useCallback((fn) => setProject((p) => fn(p)), [])

  const { weight, sensitivity } = project.settings
  const { traceVersion, tracedWeight, glyphs, manualDonors } = project
  const pending = useMemo(() => [
    ...Object.entries(glyphs),
    ...Object.entries(manualDonors ?? {}).flatMap(([key, piece]) => piece.edit ? [[`donor/${key}`, piece.edit] as const] : []),
  ].filter(([,g]) =>
    g.needsTrace || (g.tracedTidy ?? 0) !== (g.tidy ?? 0) || traceVersion !== TRACE_VERSION || (g.tracedWeight ?? tracedWeight) !== weight + (g.weightOffset ?? 0) ||
    (g.tracedSensitivity ?? 0) !== (g.sensitivity ?? sensitivity)
  ), [glyphs, manualDonors, traceVersion, tracedWeight, weight, sensitivity])

  useEffect(() => {
    if (!pending.length) return
    let cancelled = false
    const timer = setTimeout(async () => {
      setTraceError('')
      try {
        const next = { ...glyphs }
        const donors = { ...manualDonors }
        // Small batches let a newer slider movement interrupt a long project-wide trace.
        for (let i = 0; i < pending.length; i += 32) {
          const items = pending.slice(i, i + 32).map(([key, g]) => ({
            key, kind: g.kind, crop: g.crop, ink: g.ink, guide: g.guide,
            weight: weight + (g.weightOffset ?? 0), sensitivity: g.sensitivity ?? sensitivity, tidy: g.tidy ?? 0, strokes: g.strokes,
          }))
          const res = await request({ t: 'retrace', items })
          if (cancelled || res.t !== 'retraced') return
          for (const { key, outlines } of res.items) {
            const donorKey = key.startsWith('donor/') ? key.slice(6) : null
            const g = donorKey ? donors[donorKey].edit! : glyphs[key]
            const updated = { ...g, outlines, tracedWeight: weight + (g.weightOffset ?? 0), tracedTidy: g.tidy ?? 0, tracedSensitivity: g.sensitivity ?? sensitivity, needsTrace: false }
            if (donorKey) donors[donorKey] = { ...donors[donorKey], edit: updated }
            else next[key] = updated
          }
        }
        setProject((p) => p.glyphs === glyphs && p.manualDonors === manualDonors && p.settings.weight === weight && p.settings.sensitivity === sensitivity
          ? { ...p, glyphs: next, manualDonors: donors, tracedWeight: weight, traceVersion: TRACE_VERSION } : p)
      } catch {
        if (!cancelled) setTraceError('글씨를 다시 읽지 못했어요.')
      }
    }, 160)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [pending, glyphs, manualDonors, weight, sensitivity, retry])

  const scanned: SourceGlyph[] = useMemo(
    () => Object.values(project.glyphs).map((g) => ({ key: g.char, kind: g.kind, outlines: g.outlines })),
    [project.glyphs],
  )
  const needDonors = !!(project.useWrittenJamo || Object.values(project.jamoDonors ?? {}).some(Boolean))
  const donors = useMemo(() => needDonors ? donorIndex(scanned, project.adjust) : new Map(),
    [needDonors, scanned, project.adjust])
  const pieces = useMemo(() => {
    const result = selectedPieces(donors, project.jamoDonors ?? {}, !!project.useWrittenJamo, project.preferSheetJamo ?? {})
    for (const [key, manual] of Object.entries(project.manualDonors ?? {})) {
      result.set(key, { ...manual, outlines: manual.edit?.outlines ?? manual.outlines, key, score: 1 })
    }
    return result
  }, [donors, project.jamoDonors, project.useWrittenJamo, project.preferSheetJamo, project.manualDonors])
  const sources = useMemo(() => {
    if (!pieces.size) return scanned
    return [...scanned.filter(g => !pieces.has(g.key)),
      ...Array.from(pieces.values(), p => ({ key: p.key, kind: 'hangul' as const, outlines: p.outlines }))]
  }, [scanned, pieces])
  const available = useMemo(() => availableChars(sources, project.adjust), [sources, project.adjust])
  const have = useMemo(() => new Set([...available.written, ...available.composable]), [available])
  const text = previewText ?? sampleText(have)
  const active = step === 3 ? editing : null
  const peers = useMemo(() => active && isSyllable(active) ? comparisonPeers(active, have) : [], [active, have])
  const fontChars = [...new Set(text + sampleText(have) + (active ? editorText + peers.join('') +
    (available.examples.get(active) ?? []).join('') : ''))].join('')
  const live = useLiveFont(sources, project.settings, project.adjust, fontChars, active ? jamoCell(active)?.ctx : undefined)

  const counts: Counts = useMemo(() => {
    let hangul = 0, jamo = 0, latin = 0
    for (const g of Object.values(project.glyphs)) {
      if (isJamoKey(g.char)) jamo++
      else if (isSyllable(g.char)) hangul++
      else latin++
    }
    return { hangul, jamo, latin, composable: available.composable.size, total: hangul + jamo + latin }
  }, [project.glyphs, available])

  const switchProject = async (target?: string) => {
    if (busy || uploads || target === id) return
    setBusy(true)
    try {
      if (saved.current !== project || !entries.find((entry) => entry.id === id)?.stored) {
        await saveProject(id, project)
      }
      const nextId = target ?? crypto.randomUUID()
      const next = target ? await loadProject(target) : { ...emptyProject(), fontName: name.trim() || '내 손글씨' }
      if (!next) throw new Error('Project missing')
      if (target) await activateProject(target)
      else await saveProject(nextId, next, true)
      const list = entries.map((entry) => entry.id === id ? { id, name: project.fontName, stored: true } : entry)
      if (!target) list.push({ id: nextId, name: next.fontName, stored: true })
      for (const photo of photos) {
        if (photo.thumb) URL.revokeObjectURL(photo.thumb)
        if (photo.check) URL.revokeObjectURL(photo.check)
      }
      onOpen({ id: nextId, project: next, entries: list })
    } catch {
      setStorageError('프로젝트를 저장하거나 열지 못했어요. 브라우저 저장 공간을 확인한 뒤 다시 시도해 주세요.')
      setBusy(false)
    }
  }

  return (
    <div className="app" inert={busy}>
      <header className="top">
        <div className="brand">
          <span className="brand-cell" aria-hidden="true">손</span>
          <div>
            <h1>손글씨 폰트 만들기</h1>
            <p className="tagline">종이에 쓴 글씨를 사진이나 스캔(PDF)으로 올리면 내 글씨체 폰트(TTF·OTF)가 돼요. 사진과 PDF는 이 기기 밖으로 나가지 않아요.</p>
          </div>
        </div>
        <div className="project-tools">
          <label htmlFor="saved-projects">내 프로젝트</label>
          <select id="saved-projects" value={id} disabled={!!uploads} onChange={(e) => void switchProject(e.target.value)}>
            {entries.map((entry) => <option key={entry.id} value={entry.id}>{(entry.id === id ? project.fontName : entry.name) || '내 손글씨'}</option>)}
          </select>
          <button className="secondary" disabled={!!uploads} onClick={() => { setCreating(true); setName(`내 손글씨 ${entries.length + 1}`) }}>새 프로젝트</button>
          {creating && <form onSubmit={(e) => { e.preventDefault(); void switchProject() }}>
            <label htmlFor="new-project-name">새 프로젝트 이름</label>
            <input id="new-project-name" autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <button className="primary" disabled={!!uploads || !name.trim()}>만들기</button>
            <button type="button" className="ghost" onClick={() => setCreating(false)}>취소</button>
          </form>}
          {storageError && <p role="alert">{storageError} <button onClick={() => { saved.current = null; retrySave((n) => n + 1) }}>저장 다시 시도</button></p>}
        </div>
        <nav className="steps" aria-label="단계">
          {STEPS.map((s) => (
            <button key={s.n} type="button" className={`step${step === s.n ? ' on' : ''}`} aria-current={step === s.n ? 'step' : undefined} onClick={() => setStep(s.n)}>
              <span className="step-n">{s.n}</span>
              <span className="step-l">{s.label}</span>
              {s.n === 3 && counts.total > 0 && <span className="step-c">{counts.total}칸</span>}
            </button>
          ))}
        </nav>
      </header>

      <main>
        {traceError && pending.length > 0 && <p role="alert">{traceError} <button onClick={() => setRetry((n) => n + 1)}>다시 시도</button></p>}
        {step === 1 && <TemplateStep onNext={() => setStep(2)} />}
        {step === 2 && (
          <PhotosStep onUploadChange={setUploads} photos={photos} setPhotos={setPhotos} update={update} weight={weight} sensitivity={sensitivity} counts={counts} onNext={() => setStep(3)} />
        )}
        {step === 3 && (
          <AdjustStep
            project={project} update={update} family={live.family} building={live.building || pending.length > 0} counts={counts}
            editorText={editorText} setEditorText={(editorText) => update((p) => ({ ...p, editorText }))}
            pieces={pieces} editing={editing} setEditing={setEditing} comparison={live.comparison} peers={peers} examples={available.examples} written={available.written} composable={available.composable} text={text} setText={(previewText) => update((p) => ({ ...p, previewText }))}
            onAdd={() => setStep(2)} onNext={() => setStep(4)}
          />
        )}
        {step === 4 && <ExportStep sources={sources} tracing={pending.length > 0} project={project} update={update} family={live.family} counts={counts} sample={sampleText(have)} />}
      </main>

      <Footer />
    </div>
  )
}
