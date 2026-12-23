import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useProgress } from '../store/progress.ts'
import { badges } from '../lib/stats.ts'
import { flatById, readyLessons } from '../lib/course.ts'
import { runnerHealth, type Health } from '../lib/runner.ts'
import { Card, Eyebrow } from '../components/ui.tsx'
import { useHashScroll } from './useHashScroll.ts'

export default function Settings() {
  useHashScroll()
  const s = useProgress()
  const [health, setHealth] = useState<Health | null | undefined>()
  const [msg, setMsg] = useState<string>()
  useEffect(() => { runnerHealth(true).then(setHealth) }, [])
  const exportData = () => {
    const { version, lessons, projects, challenges, srs, activity, activeDays, lastLessonId, drafts, theme, reduceMotion } = useProgress.getState()
    const blob = new Blob([JSON.stringify({ version, lessons, projects, challenges, srs, activity, activeDays, lastLessonId, drafts, theme, reduceMotion }, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `go-academy-progress-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const bookmarks = Object.entries(s.lessons).filter(([, l]) => l.bookmarked).map(([id]) => flatById[id]).filter(Boolean)
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div><Eyebrow>Settings</Eyebrow><h1 className="text-3xl font-semibold tracking-tight text-ink">Preferences & data</h1></div>
      <Card>
        <Eyebrow>Appearance</Eyebrow>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={s.theme === t} onClick={() => s.setTheme(t)} className={'rounded-lg border px-3 py-1.5 text-sm capitalize ' + (s.theme === t ? 'border-accent text-accent' : 'border-line text-ink-2')}>{t}</button>)}
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm text-ink-2"><input type="checkbox" checked={s.reduceMotion} onChange={(e) => s.setReduceMotion(e.target.checked)} className="accent-[var(--accent)]" />Reduce motion (also follows your OS setting)</label>
      </Card>
      <Card>
        <Eyebrow>Go runner</Eyebrow>
        {health === undefined ? <p className="text-sm text-ink-3">Checking…</p> : health?.ok ? <p className="text-sm text-ok">● Connected · {health.go} · sandbox: {health.sandbox}</p> : <p className="text-sm text-err">○ Not reachable. Start it with <code className="font-mono">scripts/start.sh</code> (or <code className="font-mono">scripts/dev.sh</code> while developing). Lessons still work; running code and checking exercises need the runner.</p>}
      </Card>
      <Card>
        <Eyebrow>Bookmarks</Eyebrow>
        {bookmarks.length ? <ul className="space-y-1 text-sm">{bookmarks.map((f) => <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="text-ink hover:text-accent">★ {f.meta.title}</Link></li>)}</ul> : <p className="text-sm text-ink-3">Bookmark lessons from their header.</p>}
      </Card>
      <Card>
        <div id="badges" className="scroll-mt-20"><Eyebrow>Badges</Eyebrow></div>
        <ul className="grid gap-2 sm:grid-cols-2">
          {badges(s).map((b) => <li key={b.id} className={'rounded-lg border px-3 py-2 text-sm ' + (b.earned ? 'border-ok/40 text-ink' : 'border-dashed border-line text-ink-3')}><span className="font-medium">{b.earned ? '★' : '☆'} {b.title}</span><span className="block text-xs text-ink-3">{b.description}</span></li>)}
        </ul>
      </Card>
      <Card>
        <Eyebrow>Your data</Eyebrow>
        <p className="text-sm text-ink-2">Progress is stored only in this browser ({readyLessons.length} lessons tracked). Export it to back it up or move it to another browser.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={exportData} className="rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-surface-2">Export JSON</button>
          <label className="cursor-pointer rounded-lg border border-line px-3 py-1.5 text-sm text-ink-2 hover:bg-surface-2">Import JSON
            <input type="file" accept="application/json" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; try { s.importData(await f.text()); setMsg('Imported.') } catch (err) { setMsg('Import failed: ' + (err as Error).message) } }} />
          </label>
          <button type="button" onClick={() => { if (confirm('Erase all progress, drafts and settings in this browser? This cannot be undone.')) { s.reset(); setMsg('Progress reset.') } }} className="rounded-lg border border-err/40 px-3 py-1.5 text-sm text-err hover:bg-err/5">Reset progress</button>
        </div>
        {msg && <p className="mt-2 text-sm text-ink-2" role="status">{msg}</p>}
      </Card>
    </div>
  )
}
