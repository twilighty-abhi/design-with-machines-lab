/**
 * Checks every external URL in the course content (lessons, levels, projects,
 * glossary, reference) and that go.dev/ref/spec#anchors exist.
 *   node scripts/check-links.ts
 */
import { levels, lessonList, projects, glossary, reference } from '../src/content/index.ts'

const urls = new Set<string>()
const scan = (v: unknown) => {
  if (typeof v === 'string') for (const m of v.matchAll(/https?:\/\/[^\s)"'`<>\]]+/g)) urls.add(m[0].replace(/[.,;:]+$/, ''))
  else if (Array.isArray(v)) v.forEach(scan)
  else if (v && typeof v === 'object') Object.values(v).forEach(scan)
}
scan(lessonList); scan(levels); scan(projects); scan(glossary); scan(reference)
const skip = (u: string) => /localhost|127\.0\.0\.1|example\.(com|org)|proxy\.golang\.org,direct/.test(u)

const pageCache = new Map<string, Promise<{ status: number; body: string }>>()
const get = (u: string) => {
  if (!pageCache.has(u))
    pageCache.set(u, fetch(u, { redirect: 'follow', headers: { 'User-Agent': 'go-academy-linkcheck' }, signal: AbortSignal.timeout(20000) })
      .then(async (r) => ({ status: r.status, body: await r.text() }))
      .catch((e) => ({ status: 0, body: String(e) })))
  return pageCache.get(u)!
}

const list = [...urls].filter((u) => !skip(u)).sort()
const bad: string[] = []
let i = 0
await Promise.all(Array.from({ length: 8 }, async () => {
  while (i < list.length) {
    const u = list[i++]
    const [base, anchor] = u.split('#')
    const r = await get(base)
    if (r.status < 200 || r.status >= 400) bad.push(`${r.status} ${u}`)
    else if (anchor && r.body && !new RegExp(`(id|name)=["']${anchor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']`).test(r.body)) bad.push(`missing anchor ${u}`)
  }
}))
for (const b of bad) console.log('✗', b)
console.log(`${list.length} URLs checked, ${bad.length} problems`)
process.exit(bad.length ? 1 : 0)
