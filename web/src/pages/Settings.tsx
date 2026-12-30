import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { pickData, useProgress } from '../store/progress.ts'
import { badges } from '../lib/stats.ts'
import { flatById, readyLessons } from '../lib/course.ts'
import { INSTALL_URL, STATIC_SITE } from '../lib/site.ts'
import { runnerHealth, type Health } from '../lib/runner.ts'
import { Button, Card, Eyebrow, PageHeader, Pill, buttonClass, cx } from '../components/ui.tsx'
import { Icon } from '../components/icons.tsx'
import { TEXT_SIZES, usePrefs } from '../components/prefs.ts'
import { useHashScroll } from './useHashScroll.ts'

export default function Settings() {
  useHashScroll()
  const s = useProgress()
  const [health, setHealth] = useState<Health | null | undefined>()
  const [msg, setMsg] = useState<string>()
  useEffect(() => { runnerHealth(true).then(setHealth) }, [])
  // Everything the store persists (stories and practice included), so an export round-trips.
  const exportData = () => {
    const blob = new Blob([JSON.stringify(pickData(useProgress.getState()), null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `design-with-machines-lab-progress-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    // revoking in the same tick can cancel the download in some browsers
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    setMsg('Exported. Keep the file somewhere safe; Import JSON restores it.')
  }
  const bookmarks = Object.entries(s.lessons).filter(([, l]) => l.bookmarked).map(([id]) => flatById[id]).filter(Boolean)
  const prefs = usePrefs()
  const allBadges = badges(s)
  const earned = allBadges.filter((b) => b.earned)
  const optRow = 'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0'
  const segClass = (on: boolean) => cx('inline-flex min-h-9 items-center gap-1 rounded-lg border px-3 py-1.5 text-sm font-medium', on ? 'border-accent bg-accent-soft text-accent-ink' : 'border-line bg-surface text-ink-2 hover:border-ink-3/50 hover:text-ink')
  const sizeLabel = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large' } as const
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader eyebrow="Settings" title="Preferences & data" lead="Change how the app looks and reads, check the Go runner, and back up or reset your progress. Changes apply straight away." />
      <Card>
        <Eyebrow>Appearance</Eyebrow>
        <div className="divide-y divide-line">
          <div className={optRow}>
            <div className="min-w-0 flex-1 basis-56"><p className="font-medium text-ink">Theme</p><p className="text-sm text-ink-3">System follows the light or dark setting of your device.</p></div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Theme">
              {(['system', 'light', 'dark'] as const).map((t) => <button key={t} type="button" role="radio" aria-checked={s.theme === t} onClick={() => s.setTheme(t)} className={segClass(s.theme === t) + ' capitalize'}>{s.theme === t && <Icon name="check" size={14} />}{t}</button>)}
            </div>
          </div>
          <div className={optRow}>
            <div className="min-w-0 flex-1 basis-56"><p className="font-medium text-ink">Text size</p><p className="text-sm text-ink-3">Scales lesson text and the whole app. You can also press + or - on any page.</p></div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Text size">
              {TEXT_SIZES.map((t) => <button key={t} type="button" role="radio" aria-checked={prefs.textSize === t} onClick={() => prefs.setTextSize(t)} className={segClass(prefs.textSize === t)}>{prefs.textSize === t && <Icon name="check" size={14} />}{sizeLabel[t]}</button>)}
            </div>
          </div>
          <label className={optRow + ' cursor-pointer'}>
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">Focus mode</span><span className="block text-sm text-ink-3">Hides the side menu so only the lesson is on screen. Shortcut: f.</span></span>
            <input type="checkbox" checked={prefs.focus} onChange={(e) => prefs.setFocus(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
          <label className={optRow + ' cursor-pointer'}>
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">Wrap long code lines</span><span className="block text-sm text-ink-3">Breaks long lines in code blocks instead of scrolling sideways.</span></span>
            <input type="checkbox" checked={prefs.wrapCode} onChange={(e) => prefs.setWrapCode(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
          <label className={optRow + ' cursor-pointer'}>
            <span className="min-w-0 flex-1 basis-56"><span className="block font-medium text-ink">Reduce motion</span><span className="block text-sm text-ink-3">Turns off animations and transitions. Also follows your OS setting.</span></span>
            <input type="checkbox" checked={s.reduceMotion} onChange={(e) => s.setReduceMotion(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />
          </label>
        </div>
      </Card>
      <Card>
        <Eyebrow>Go runner</Eyebrow>
        <p className="mb-2 text-sm text-ink-3">The local service that compiles and runs your Go code for the playground and exercises.</p>
        {STATIC_SITE ? <p className="text-sm text-ink-2">Not available on the website. <a href={INSTALL_URL} target="_blank" rel="noreferrer" className="text-accent-ink hover:underline">Install Design with Machines Lab ↗</a> to run code and check exercises.</p> : health === undefined ? <p className="text-sm text-ink-3">Checking…</p> : health?.ok ? <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2"><Pill tone="ok"><Icon name="check" size={13} />Connected</Pill>{health.go} · sandbox: {health.sandbox}</p> : <div className="text-sm leading-relaxed text-ink-2"><Pill tone="err"><Icon name="x" size={13} />Not reachable</Pill><p className="mt-2">Start it with <code className="font-mono">scripts/start.sh</code> (or <code className="font-mono">scripts/dev.sh</code> while developing). Lessons still work; running code and checking exercises need the runner.</p></div>}
      </Card>
      <Card>
        <Eyebrow>Bookmarks</Eyebrow>
        <p className="mb-2 text-sm text-ink-3">Lessons you saved to come back to.</p>
        {bookmarks.length ? <ul className="space-y-0.5">{bookmarks.map((f) => <li key={f.meta.id}><Link to={`/lesson/${f.meta.id}`} className="-mx-2 block rounded-md px-2 py-1.5 text-ink hover:bg-surface-2 hover:text-accent-ink">★ {f.meta.title}</Link></li>)}</ul> : <p className="text-sm text-ink-2">No bookmarks yet. Use the bookmark button in a lesson's header to add one.</p>}
      </Card>
      <Card>
        <div id="badges"><Eyebrow>Badges</Eyebrow></div>
        <p className="mb-3 text-sm text-ink-3">Earned by completing lessons, exercises and projects. {earned.length} of {allBadges.length} earned.</p>
        <ul className="grid gap-2 sm:grid-cols-2">
          {allBadges.map((b) => <li key={b.id} className={'rounded-lg border px-3 py-2.5 ' + (b.earned ? 'border-ok/40 bg-ok/5 text-ink' : 'border-dashed border-line text-ink-2')}><span className="flex items-center justify-between gap-2"><span className="font-medium">{b.earned ? '★' : '☆'} {b.title}</span><Pill tone={b.earned ? 'ok' : 'neutral'}>{b.earned ? 'Earned' : 'Not yet'}</Pill></span><span className="mt-0.5 block text-sm text-ink-3">{b.description}</span></li>)}
        </ul>
      </Card>
      <Card>
        <Eyebrow>Your data</Eyebrow>
        <p className="text-sm leading-relaxed text-ink-2">Progress is stored only in this browser ({readyLessons.length} lessons tracked). Export it to back it up or move it to another browser.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="ghost" onClick={exportData}>Export JSON</Button>
          <label className={buttonClass('ghost') + ' cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-accent'}>Import JSON
            <input type="file" accept="application/json,.json" className="sr-only" onChange={async (e) => {
              const input = e.currentTarget
              const f = input.files?.[0]
              // clear it so choosing the same file again still fires a change
              input.value = ''
              if (!f) return
              if (!confirm('Replace the progress in this browser with the progress in this file?')) return
              try { s.importData(await f.text()); setMsg(`Imported progress from ${f.name}.`) } catch (err) { setMsg('Import failed: ' + (err as Error).message) }
            }} />
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="min-w-0 flex-1 basis-56 text-sm text-ink-3"><span className="block font-medium text-ink">Reset progress</span>Erases all progress, drafts and settings in this browser. This cannot be undone, so export first.</p>
          <Button variant="ghost" className="border-err/40 text-err hover:border-err/60 hover:bg-err/5 hover:text-err" onClick={() => { if (confirm('Erase all progress, drafts and settings in this browser? This cannot be undone.')) { s.reset(); setMsg('Progress reset.') } }}><Icon name="warn" size={16} />Reset progress</Button>
        </div>
        {msg && <p className="mt-3 text-sm text-ink-2" role="status">{msg}</p>}
      </Card>
    </div>
  )
}
