/** Site footer: who made this, an honest note about mistakes, and how to help fix them. */
import { AUTHOR, CONTRIBUTING_URL, ISSUES_URL, REPO_URL } from '../lib/site.ts'
import { LogoMark } from './brand/Logo.tsx'

const ext = { target: '_blank', rel: 'noreferrer' } as const
const link = 'font-medium text-accent-ink underline-offset-2 hover:underline'

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line pt-6 pb-2 text-sm text-ink-3 print:hidden" aria-label="Credits">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <LogoMark size={28} />
          <div className="space-y-1">
            <p className="text-ink-2">
              Made by{' '}
              <a href={AUTHOR.site} {...ext} className={link}>{AUTHOR.name}</a>
              {' · '}
              <a href={AUTHOR.github} {...ext} className={link}>GitHub</a>
              {' · '}
              <a href={AUTHOR.x} {...ext} className={link}>X</a>
              {' · '}
              <a href={AUTHOR.peerlist} {...ext} className={link}>Peerlist</a>
            </p>
            <p className="max-w-prose">
              Built with care, but it may still contain mistakes: an unclear explanation, a wrong number or a bug.
              Spotted one?{' '}
              <a href={ISSUES_URL} {...ext} className={link}>Report an issue</a> or{' '}
              <a href={CONTRIBUTING_URL} {...ext} className={link}>contribute a fix</a>. Every correction helps the next learner.
            </p>
          </div>
        </div>
        <p className="shrink-0 sm:text-right">
          <a href={REPO_URL} {...ext} className={link}>Open source</a> under the MIT licence
          <br />
          <span>© 2026 {AUTHOR.name}</span>
        </p>
      </div>
    </footer>
  )
}
