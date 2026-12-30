/**
 * Persistence (named-design library in localStorage) and export helpers
 * (JSON, standalone SVG, PNG rendered through a canvas).
 */
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { ArchDesign } from '../../types/viz.ts'
import { Diagram, resolveCssVars } from './Diagram.tsx'
import { bounds, parseDesign } from './model.ts'
import { renamedKey } from '../../lib/storageKeys.ts'

// Keys moved from the old `go-academy:` prefix; renamedKey copies saved designs over once.
export const storageKeyFor = (k: string) => renamedKey(`go-academy:arch:${k}`, `dwm-lab:arch:${k}`)
const LIB_KEY = renamedKey('go-academy:arch-library', 'dwm-lab:arch-library')

export interface LibItem { id: string; name: string; updated: number; design: ArchDesign }

export function loadStored(key: string | null): ArchDesign | null {
  if (!key) return null
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return parseDesign(raw).design ?? null
  } catch {
    return null
  }
}
export function saveStored(key: string, d: ArchDesign) {
  try { localStorage.setItem(key, JSON.stringify(d)) } catch { /* quota or private mode: ignore */ }
}

export function loadLibrary(): LibItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(LIB_KEY) ?? '[]') as LibItem[]
    return Array.isArray(raw) ? raw.filter((x) => x && typeof x.id === 'string' && x.design && Array.isArray(x.design.nodes)) : []
  } catch {
    return []
  }
}
export function saveLibrary(items: LibItem[]): boolean {
  try { localStorage.setItem(LIB_KEY, JSON.stringify(items)); return true } catch { return false }
}

export function download(name: string, data: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export const fileSafe = (s: string) => (s.trim() || 'architecture').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'architecture'

export function exportJson(d: ArchDesign, name: string) {
  download(`${fileSafe(name)}.json`, new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }))
}

/** Render the design off-screen and serialize it as a self-contained SVG (colors from the current theme). */
export function designSvg(d: ArchDesign, title: string): { svg: string; w: number; h: number } {
  const b = bounds(d, 36)
  const host = document.createElement('div')
  const root = createRoot(host)
  flushSync(() => root.render(<Diagram design={d} view={b} prefix="x" exportMode ariaLabel={title} />))
  const inner = host.innerHTML
  root.unmount()
  const esc = title.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const svg = '<?xml version="1.0" encoding="UTF-8"?>\n' + resolveCssVars(inner).replace(/^<svg([^>]*)>/, `<svg$1><title>${esc}</title>`)
  return { svg, w: Math.round(b.w), h: Math.round(b.h) }
}

export function exportSvg(d: ArchDesign, name: string) {
  const { svg } = designSvg(d, name)
  download(`${fileSafe(name)}.svg`, new Blob([svg], { type: 'image/svg+xml' }))
}

export function exportPng(d: ArchDesign, name: string, scale = 2): Promise<void> {
  const { svg, w, h } = designSvg(d, name)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = w * scale
      c.height = h * scale
      const ctx = c.getContext('2d')
      if (!ctx) return reject(new Error('Canvas is not available'))
      ctx.scale(scale, scale)
      ctx.drawImage(img, 0, 0, w, h)
      c.toBlob((blob) => {
        if (!blob) return reject(new Error('PNG encoding failed'))
        download(`${fileSafe(name)}.png`, blob)
        resolve()
      }, 'image/png')
    }
    img.onerror = () => reject(new Error('Could not render the SVG'))
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  })
}
