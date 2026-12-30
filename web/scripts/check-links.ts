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
// Skip loopback, example domains and RFC 5737 / RFC 3849 documentation addresses used in prose.
// Also skip hosts that only exist inside a config snippet: single-label names (http://orders/),
// cluster-internal names (*.svc, *.cluster.local), the reserved .example/.test/.internal TLDs,
// and link-local metadata addresses.
const internalHost = (u: string) => {
  const m = /^https?:\/\/([^/?#]+)/.exec(u)
  if (!m) return false
  const h = m[1].toLowerCase().replace(/^.*@/, '') // drop userinfo (SSRF examples like https://x.example@169.254.169.254/)
  return !h.includes('.') || /\.(svc|cluster\.local|example|test|internal|invalid)$/.test(h) || /\.svc\./.test(h) || h.startsWith('169.254.') || /(^|\.)example\./.test(h)
}
const skip = (u: string) =>
  /localhost|127\.0\.0\.1|example\.(com|org|net)|proxy\.golang\.org,direct|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|\[2001:db8/.test(u) ||
  /^https?:\/\/$/.test(u) ||
  internalHost(u)

const pageCache = new Map<string, Promise<{ status: number; body: string }>>()
const get = (u: string) => {
  if (!pageCache.has(u))
    pageCache.set(u, (async () => {
      // Some sites (e.g. Wikipedia) reject unknown bot user agents; retry with a curl-style one.
      for (const ua of ['design-with-machines-lab-linkcheck', 'curl/8.5.0']) {
        try {
          let r = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(20000) })
          // Rate limited (Wikipedia, pkg.go.dev): back off and retry a few times.
          for (let k = 0; r.status === 429 && k < 4; k++) {
            const wait = Math.min(60, Number(r.headers.get('retry-after')) || 5 * 2 ** k)
            await new Promise((res) => setTimeout(res, wait * 1000))
            r = await fetch(u, { redirect: 'follow', headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(20000) })
          }
          if (r.status === 403 && ua !== 'curl/8.5.0') continue
          return { status: r.status, body: await r.text() }
        } catch (e) {
          if (ua === 'curl/8.5.0') return { status: 0, body: String(e) }
        }
      }
      return { status: 0, body: '' }
    })())
  return pageCache.get(u)!
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** id/name attributes, quoted or not; GitHub prefixes rendered-markdown ids with "user-content-". */
const hasAnchor = (body: string, a: string) =>
  new RegExp(`(id|name)=["']?(user-content-)?${esc(decodeURIComponent(a))}(["'\\s>])`).test(body)

const list = [...urls].filter((u) => !skip(u)).sort()
const bad: string[] = []
let i = 0
await Promise.all(Array.from({ length: 8 }, async () => {
  while (i < list.length) {
    const u = list[i++]
    const [base, anchor] = u.split('#')
    const r = await get(base)
    if (r.status < 200 || r.status >= 400) bad.push(`${r.status} ${u}`)
    else if (anchor && r.body && !hasAnchor(r.body, anchor)) bad.push(`missing anchor ${u}`)
  }
}))
for (const b of bad) console.log('✗', b)
console.log(`${list.length} URLs checked, ${bad.length} problems`)
process.exit(bad.length ? 1 : 0)
