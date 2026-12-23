// Browser smoke test against a running server (scripts/start.sh).
// Needs Playwright: PLAYWRIGHT_MODULE_DIR=/path/to/node_modules/ PLAYWRIGHT_BROWSERS_PATH=... node scripts/smoke.mjs
import { createRequire } from 'node:module'
const require = createRequire(process.env.PLAYWRIGHT_MODULE_DIR ?? import.meta.url)
const { chromium } = require('playwright')
const B = process.env.BASE_URL ?? 'http://localhost:8790'
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()) })
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) process.exitCode = 1 }
const requested = []
page.on('request', (r) => requested.push(r.url()))

// ---- code splitting: the dashboard must not pull page-only data or CodeMirror ----
await page.goto(B + '/'); await page.getByText('Recently completed').waitFor({ timeout: 15000 })
await page.waitForTimeout(500)
const eager = requested.filter((u) => /\/assets\/(projects-all|glossary-all|challenges|reference|CodeEditor|lesson-search|plans)-/.test(u))
ok(eager.length === 0, 'dashboard loads no page-only chunks' + (eager.length ? ': ' + eager.join(', ') : ''))

await page.goto(B + '/playground'); await page.locator('.cm-content').waitFor({ timeout: 15000 }); ok(true, 'CodeMirror editor loads lazily')
await page.getByRole('button', { name: 'Run ▸' }).click()
await page.getByText('Hello, Gopher!').first().waitFor({ timeout: 30000 }); ok(true, 'playground runs real Go')

await page.goto(B + '/lesson/l1-func-basics')
await page.locator('#example').getByRole('button', { name: 'Run ▸' }).click()
await page.locator('#example').getByText('matches expected output').waitFor({ timeout: 30000 }); ok(true, 'lesson example matches expected output')

const ex = page.locator('#exercise > div > div').first()
await ex.getByRole('button', { name: /Check ▸|Run tests ▸/ }).click()
await ex.getByText(/Some tests failed|does not match|build failed/).first().waitFor({ timeout: 30000 }); ok(true, 'starter fails check')
await ex.getByRole('button', { name: 'Show solution' }).click()
await ex.getByRole('button', { name: 'Load into editor' }).click()
await ex.getByRole('button', { name: /Check ▸|Run tests ▸/ }).click()
await ex.getByText('All checks passed').waitFor({ timeout: 30000 }); ok(true, 'solution passes check')

// quiz: answer all mcq with first option, predict with wrong text
const qcount = await page.locator('#quiz > div > div').count(); ok(qcount > 0, `quiz has ${qcount} questions`)
// terms panel: the lesson's own glossary field, names from the lazily loaded glossary
await page.locator('a[href^="/glossary#"]').first().waitFor({ timeout: 15000 }); ok(true, 'lesson glossary terms panel')

await page.goto(B + '/lab')
const items = page.locator('ul[aria-label="Visualizations"] button')
await items.first().waitFor({ timeout: 15000 })
const n = await items.count()
for (let i = 0; i < n; i++) { await items.nth(i).click(); await page.waitForTimeout(250) }
ok(n >= 40, `lab rendered ${n} visualizations`)

await page.goto(B + '/projects'); await page.locator('a[href^="/projects/"]').first().click(); await page.getByRole('checkbox').first().check(); ok(true, 'project task checkbox')
await page.goto(B + '/glossary'); await page.locator('dt').first().waitFor({ timeout: 15000 }); ok((await page.locator('dt').count()) > 100, 'glossary terms')
// term -> lessons links are derived from lesson glossary fields
await page.goto(B + '/glossary#goroutine'); await page.locator('#goroutine a[href^="/lesson/"]').first().waitFor({ timeout: 15000 }); ok(true, 'glossary term links to its lessons')
await page.goto(B + '/reference'); await page.locator('section h2').first().waitFor({ timeout: 15000 }); ok((await page.locator('section h2').count()) >= 8, 'reference sections')
await page.goto(B + '/search?q=goroutine'); await page.locator('main li').nth(3).waitFor({ timeout: 15000 }); ok(true, 'search results')
await page.goto(B + '/search?q=pastebin'); await page.locator('main li a[href^="/challenges/"]').first().waitFor({ timeout: 15000 }); ok(true, 'search finds lazily loaded challenges')
await page.goto(B + '/'); await page.getByText('Recently completed').waitFor({ timeout: 15000 }); ok(true, 'dashboard loads')
await page.goto(B + '/lesson/does-not-exist'); await page.getByText('Lesson not found').waitFor({ timeout: 5000 }); ok(true, 'unknown lesson shows not-found')
// ---- Track B / C ---------------------------------------------------------
await page.goto(B + '/roadmap?track=sd'); await page.getByText('Computer Science & Networking Foundations').first().waitFor(); ok(true, 'system design roadmap')
await page.getByRole('tab', { name: /Production System Engineering/ }).click(); await page.getByText('C1').first().waitFor(); ok(true, 'production path')
await page.goto(B + '/lesson/b5-scale-rate-limiting'); await page.locator('#reading').waitFor()
for (const id of ['architecture', 'tradeoffs', 'failure', 'goconnection']) ok((await page.locator('#' + id).count()) === 1, `SD lesson has #${id}`)
await page.locator('#example').getByRole('button', { name: 'Run ▸' }).click()
await page.locator('#example').getByText('matches expected output').waitFor({ timeout: 30000 }); ok(true, 'SD Go implementation runs and matches')
const sdEx = page.locator('#exercise > div > div').first()
await sdEx.getByRole('button', { name: /Check ▸|Run tests ▸/ }).click()
await sdEx.getByText(/Some tests failed|does not match|build failed/).first().waitFor({ timeout: 30000 })
await sdEx.getByRole('button', { name: 'Show solution' }).click(); await sdEx.getByRole('button', { name: 'Load into editor' }).click()
await sdEx.getByRole('button', { name: /Check ▸|Run tests ▸/ }).click()
await sdEx.getByText('All checks passed').waitFor({ timeout: 30000 }); ok(true, 'SD exercise graded by real Go')
for (const lab of ['architecture', 'distributed', 'database', 'scalability', 'cloud']) {
  await page.goto(B + '/labs/' + lab); await page.waitForTimeout(1500)
  ok((await page.getByText('Not implemented yet').count()) === 0 && (await page.locator('main').innerText()).length > 400, `lab ${lab} renders`)
}
await page.goto(B + '/challenges'); await page.locator('a[href^="/challenges/"]').first().click()
const est = page.locator('#estimation')
await est.locator('textarea').fill('100M URLs/month → ~40 writes/s; 100:1 reads → ~4k reads/s; 500 bytes × 100M × 12 × 5y ≈ 3 TB')
await est.getByRole('button', { name: 'Compare with reference' }).click()
await est.getByText(/Reference — one reasonable answer/).waitFor(); ok(true, 'challenge reveals reference after an answer')
ok((await page.locator('#highLevel').count()) === 1, 'challenge has architecture step')
await page.goto(B + '/'); await page.getByText('System Design & Software Architecture').first().waitFor(); ok(true, 'dashboard shows tracks')
console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no browser errors')
await browser.close()
