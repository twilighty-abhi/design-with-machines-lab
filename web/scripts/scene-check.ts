/**
 * Shared checks for scenes (stories, practice, blueprints) and Go excerpts.
 * Used by check-stories.ts and check-extras.ts.
 */
import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Scene } from '../src/types/story.ts'

const here = dirname(fileURLToPath(import.meta.url))
export type Report = (where: string, msg: string) => void

export const ENTITY = new Set(['users', 'user', 'phone', 'browser', 'dns', 'cdn', 'lb', 'gateway', 'firewall', 'server', 'service', 'worker', 'function', 'job', 'goroutine', 'channel', 'scheduler', 'mutex', 'db', 'replica', 'cache', 'shard', 'index', 'log', 'storage', 'search', 'kv', 'queue', 'topic', 'stream', 'monitor', 'auth', 'vault', 'ci', 'registry', 'region', 'zone', 'note'])
export const STATE = new Set(['ok', 'hot', 'down', 'off', 'new', 'ghost', 'slow'])
export const PACKET = new Set(['req', 'res', 'heavy', 'slow', 'write', 'msg', 'ping', 'fail', 'retry', 'mine', 'poison'])
export const CHAPTER = new Set(['setup', 'problem', 'solution', 'technique', 'tradeoff', 'case', 'insight', 'recap'])
export const TONE = new Set(['green', 'red', 'amber', 'violet', 'blue', 'gray'])
export const ICON = new Set(['alert', 'check', 'clock', 'hourglass', 'layers', 'lock', 'unlock', 'replay', 'globe', 'timer', 'list', 'hash', 'activity', 'key', 'network', 'database', 'id', 'gauge', 'file', 'users', 'user', 'shield', 'server', 'bug', 'heart', 'trend', 'split', 'merge', 'search', 'filter', 'ban', 'flag', 'eye', 'zap', 'refresh', 'undo', 'bot', 'go', 'box', 'cloud', 'mail'])
export const LINKSTYLE = new Set(['solid', 'dashed', 'off', 'cut', 'beat'])
export const UNIT = new Set(['ms', 'pct', 'rps', 'usd', 'bytes', 'count', 'none'])


let warnedGofmt = false
export const gofmt = (() => {
  const local = resolve(here, '../../toolchain/go/bin/gofmt')
  if (existsSync(local)) return local
  const r = spawnSync('gofmt', ['-h'], { encoding: 'utf8' })
  return r.error ? null : 'gofmt'
})()

export function parsesAsGo(code: string): string | null {
  if (!gofmt) return null
  const tries = [code, `package p\n${code}`, `package p\nfunc _() {\n${code}\n}`]
  let first = ''
  for (const src of tries) {
    const r = spawnSync(gofmt, ['-e'], { input: src, encoding: 'utf8' })
    if (r.status === 0) return null
    if (!first) first = r.stderr.trim().split('\n')[0] ?? 'parse error'
  }
  return first
}

export function warnIfNoGofmt(warn: Report) { if (!gofmt && !warnedGofmt) { warnedGofmt = true; warn('gofmt', 'not found; Go excerpts are not parsed') } }

export function checkScene(where: string, s: Scene, legend: Set<string>, err: Report, warn: Report) {
  const ents = s.entities ?? {}
  if (!Object.keys(ents).length) err(where, 'scene has no entities')
  for (const [id, e] of Object.entries(ents)) {
    const w = `${where} entity ${id}`
    if (!ENTITY.has(e.kind)) err(w, `unknown kind ${e.kind}`)
    if (typeof e.x !== 'number' || typeof e.y !== 'number') err(w, 'x and y must be numbers')
    if (e.state && !STATE.has(e.state)) err(w, `unknown state ${e.state}`)
    if (e.load !== undefined && (e.load < 0 || e.load > 1)) err(w, 'load must be 0..1')
    if ((e.kind === 'region' || e.kind === 'zone') && (!e.w || !e.h)) err(w, 'region/zone needs w and h')
    if (e.label && e.label.length > 22) warn(w, `label over 22 chars: "${e.label}"`)
    if (e.sub && e.sub.length > 24) warn(w, `sub over 24 chars: "${e.sub}"`)
    if ((e.tags?.length ?? 0) > 3) warn(w, 'more than 3 tags')
    for (const t of e.tags ?? []) {
      if (t.tone && !TONE.has(t.tone)) err(w, `unknown tone ${t.tone}`)
      if (t.icon && !ICON.has(t.icon)) err(w, `unknown icon ${t.icon}`)
    }
  }
  const links = s.links ?? {}
  for (const [id, l] of Object.entries(links)) {
    const w = `${where} link ${id}`
    if (!ents[l.from]) err(w, `from "${l.from}" is not an entity in this scene`)
    if (!ents[l.to]) err(w, `to "${l.to}" is not an entity in this scene`)
    if (l.style && !LINKSTYLE.has(l.style)) err(w, `unknown style ${l.style}`)
    if (l.fail !== undefined && (l.fail < 0 || l.fail > 1)) err(w, 'fail must be 0..1')
  }
  for (const [i, f] of (s.flows ?? []).entries()) {
    const w = `${where} flow ${i}`
    if (!(f.rate > 0)) err(w, 'rate must be > 0')
    if (f.kind && !PACKET.has(f.kind)) err(w, `unknown packet kind ${f.kind}`)
    for (const k of f.pattern ?? []) if (!PACKET.has(k)) err(w, `unknown packet kind ${k}`)
    for (const k of [f.kind ?? 'req', ...(f.pattern ?? []), ...(f.back ? ['res'] : [])]) if (!legend.has(k)) warn(w, `packet kind "${k}" is not in the story legend`)
    if (!f.route?.length) { err(w, 'empty route'); continue }
    // continuity: the set of nodes a packet can be at after each hop
    let at: Set<string> | null = null
    for (const hop of f.route) {
      const opts = Array.isArray(hop) ? hop : [hop]
      if (Array.isArray(hop) && f.pick === 'weights' && f.weights?.length !== hop.length) err(w, 'weights length must match the fork')
      const next = new Set<string>()
      for (const lid of opts) {
        const l = links[lid]
        if (!l) { err(w, `link "${lid}" is not in this scene`); continue }
        if (at === null) { next.add(l.to); next.add(l.from) }
        else if (at.has(l.from)) next.add(l.to)
        else if (at.has(l.to)) next.add(l.from)
        else err(w, `link "${lid}" does not continue from the previous hop`)
      }
      at = next
    }
  }
}


import { mentalModelIds } from '../src/content/thinking/ids.ts'
import type { ThinkingGuide } from '../src/types/content.ts'

/** Checks a ThinkingGuide (lessons and stories). */
export function checkThinking(where: string, t: ThinkingGuide | undefined, err: Report, warn: Report, required = false) {
  if (!t) { if (required) warn(where, 'no thinking guide'); return }
  const w = `${where} thinking`
  if (!t.model?.trim()) err(w, 'model is empty')
  const range = (name: string, n: number | undefined, lo: number, hi: number) => { if ((n ?? 0) < lo || (n ?? 0) > hi) warn(w, `${name}: ${n ?? 0} items (aim for ${lo}–${hi})`) }
  range('questions', t.questions?.length, 3, 6)
  range('approach', t.approach?.length, 3, 6)
  range('rulesOfThumb', t.rulesOfThumb?.length, 2, 5)
  if (t.misconceptions) range('misconceptions', t.misconceptions.length, 1, 3)
  for (const m of t.models ?? []) if (!(m in mentalModelIds)) err(w, `unknown mental model id "${m}" (see src/content/thinking/ids.ts)`)
  if (!t.models?.length) warn(w, 'link 1–3 Thinking toolkit models')
}
