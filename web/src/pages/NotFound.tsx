import { Link } from 'react-router-dom'
import { Empty } from '../components/ui.tsx'

export default function NotFound() {
  return <div className="mx-auto max-w-xl"><Empty title="Page not found"><Link to="/" className="text-accent hover:underline">Go to the dashboard</Link></Empty></div>
}
