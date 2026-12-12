// Everything the user made, kept in this browser's IndexedDB only (never sent anywhere).
import { get, getMany, keys, set, setMany } from 'idb-keyval'
import type { Embedding } from './core/font.ts'
import type { Stroke } from './core/brush.ts'
import { isJamoKey } from './core/compose.ts'
import type { Kind } from './core/geometry.ts'
import { DEFAULT_SETTINGS, autoAlign, type GlyphAdjust, type Settings } from './core/layout.ts'
import type { Outline } from './core/tracer.ts'

export type GlyphRec = {
  char: string
  kind: Kind
  /** Green-channel darkness of the cell, kept for re-tracing at another weight. */
  crop: Uint8Array
  /** Ink level of the page it came from, and how dark its printed guides came out. */
  ink: number
  guide?: number
  /** Undefined follows the project-wide ink sensitivity. */
  sensitivity?: number
  /** Extra weight steps relative to the project-wide stroke weight. */
  weightOffset?: number
  tidy?: number
  tracedTidy?: number
  tracedSensitivity?: number
  tracedWeight?: number
  needsTrace?: boolean
  outlines: Outline[]
  page: string
  /** Hand corrections painted in the glyph editor, applied over the scanned ink on every re-trace. */
  strokes?: Stroke[]
}

export const TRACE_VERSION = 3

export type Project = {
  traceVersion: number
  version: 1
  glyphs: Record<string, GlyphRec>
  settings: Settings
  adjust: Record<string, GlyphAdjust>
  useWrittenJamo?: boolean
  manualDonors?: Record<string, import('./core/extractJamo.ts').ManualDonor & { edit?: GlyphRec }>
  jamoDonors?: Record<string, string | null>
  preferSheetJamo?: Record<string, boolean>
  editorText?: string
  previewText?: string | null
  fontName: string
  embedding: Embedding
  /** Weight the stored outlines were traced at. */
  tracedWeight: number
  /** Automatic sizing already done (once each, so later photos don't undo the user's choices). */
  fitted: { hangul: 'none' | 'composed' | 'written'; latin: boolean; composed: boolean }
}

export function emptyProject(): Project {
  return { version: 1, traceVersion: TRACE_VERSION, glyphs: {}, settings: { ...DEFAULT_SETTINGS }, adjust: {}, fontName: '내 손글씨', embedding: 'editable', tracedWeight: 0, fitted: { hangul: 'none', latin: false, composed: false } }
}

const KEY = 'handwriting-font/project-v1'

const FIRST = 'first'
const ACTIVE = 'handwriting-font/active'
const META = 'handwriting-font/name/'
const projectKey = (id: string) => id === FIRST ? KEY : `handwriting-font/projects/${id}`
export type ProjectEntry = { id: string; name: string; stored?: boolean }

export async function projectLibrary() {
  const id = await get<string>(ACTIVE) ?? FIRST
  const names = (await keys()).filter((key): key is string => typeof key === 'string' && key.startsWith(META))
  const entries = (await getMany<ProjectEntry>(names)).filter((entry): entry is ProjectEntry => !!entry)
  const project = await loadProject(id) ?? (id === FIRST ? emptyProject() : null)
  if (!project) throw new Error('Project missing')
  if (!entries.some((entry) => entry.id === id)) entries.push({ id, name: project.fontName })
  return { id, project, entries }
}

export async function loadProject(id: string): Promise<Project | null> {
  const p = await get<Project>(projectKey(id))
  if (!p) return null
  if (p.version !== 1) throw new Error('Unsupported project')
  const f = (p as { fitted?: { hangul?: unknown; latin?: boolean; composed?: boolean } }).fitted
  const fitted: Project['fitted'] = {
    hangul: f?.hangul === true ? 'written' : f?.hangul === 'composed' || f?.hangul === 'written' ? f.hangul : 'none',
    latin: !!f?.latin, composed: !!f?.composed,
  }
  const { tidy: previousGlobalTidy, ...savedSettings } = p.settings as Settings & { tidy?: number }
  const settings = { ...DEFAULT_SETTINGS, ...savedSettings }
  // Keep the appearance of existing glyphs when migrating the former global control.
  const glyphs = previousGlobalTidy
    ? Object.fromEntries(Object.entries(p.glyphs).map(([key, g]) => [key, { ...g, tidy: g.tidy ?? previousGlobalTidy }]))
    : p.glyphs
  let adjust = p.adjust
  // saved before the automatic line-up: heights were matched against glyphs that weren't lined up yet
  if ((p.settings as Partial<Settings>).align === undefined) {
    settings.composedShift = 0
    const moved = autoAlign(Object.values(p.glyphs).filter((g) => !isJamoKey(g.char)))
    adjust = Object.fromEntries(Object.entries(p.adjust).map(([k, a]) => [k, moved.get(k)?.dy ? { ...a, dy: 0 } : a]))
  }
  return { ...emptyProject(), ...p, traceVersion: p.traceVersion ?? 1, glyphs, settings, adjust, fitted }
}

export function saveProject(id: string, project: Project, activate = false) {
  const entries: [string, unknown][] = [[projectKey(id), project], [META + id, { id, name: project.fontName, stored: true }]]
  if (activate) entries.push([ACTIVE, id])
  return setMany(entries)
}

export function activateProject(id: string) {
  return set(ACTIVE, id)
}
