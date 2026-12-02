import type { Stroke } from '../core/brush.ts'
import type { Kind, LayoutId } from '../core/geometry.ts'
import type { Outline } from '../core/tracer.ts'

export type ScannedGlyph = { index: number; char: string; kind: Kind; crop: Uint8Array; outlines: Outline[] }

export type EngineRequest =
  | { t: 'warmup'; id: number }
  | { t: 'scan'; id: number; bitmap: ImageBitmap; weight: number; sensitivity: number }
  | { t: 'retrace'; id: number; items: { weight: number; key: string; kind: Kind; crop: Uint8Array; ink: number; guide?: number; sensitivity: number; tidy: number; strokes?: Stroke[] }[] }
  /** The ink mask the scanner extracts from a crop (before hand corrections), for the shape editor. */
  | { t: 'mask'; id: number; tidy: number; weight: number; sensitivity: number; crop: Uint8Array; ink: number; guide?: number }

export type EngineResponse =
  | { t: 'ready'; id: number }
  | { t: 'scanned'; id: number; ok: false; reason: 'markers' | 'qr' | 'page'; markers: number }
  | {
      t: 'scanned'; id: number; ok: true
      page: { id: string; title: string; layout: LayoutId }
      ink: number; glyphs: ScannedGlyph[]; empties: string[]; check: Blob
      /** Cells inside this photo, out of all cells on the page, and which ones (slot indices). */
      visible: number; total: number; seen: number[]
      /** Photo pixels across one cell, and the photo's blur (Gaussian sigma) in photo pixels. */
      cellPx: number; blurPx: number
      /** How dark the printed guides came out (0..1), and whether this is a black-and-white (1-bit) scan. */
      guide: number; binary: boolean
    }
  | { t: 'retraced'; id: number; items: { key: string; outlines: Outline[] }[] }
  /** `w`×`w` mask (0 / 255) over the crop, or null when the scanner found no ink. */
  | { t: 'masked'; id: number; mask: Uint8Array | null; w: number }
  /** Sent while a scan runs; `done` is 0..1. */
  | { t: 'progress'; id: number; done: number }
  | { t: 'error'; id: number; message: string }
