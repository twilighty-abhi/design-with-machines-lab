import { ButtonLink, Empty } from '../components/ui.tsx'
import { Mascot } from '../components/brand/Mascot.tsx'

export default function NotFound() {
  return (
    <div className="mx-auto max-w-xl">
      <div className="-mb-3 flex justify-center"><Mascot pose="fixing" size={148} /></div>
      <Empty title="Page not found"><p>This address does not match any page. Check the link, or start again from the dashboard.</p><div className="mt-4 flex flex-wrap justify-center gap-2"><ButtonLink to="/">Go to the dashboard</ButtonLink><ButtonLink to="/search" variant="ghost">Search</ButtonLink></div></Empty>
    </div>
  )
}
