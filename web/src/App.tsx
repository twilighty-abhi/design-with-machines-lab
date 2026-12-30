import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout.tsx'

// Every page is its own chunk: the entry chunk carries only the shell (Layout, search over
// titles, progress store) and the slim catalog. Data a page alone needs (projects,
// challenges, glossary, reference, galleries, CodeMirror) arrives with that page.
const Dashboard = lazy(() => import('./pages/Dashboard.tsx'))
const Roadmap = lazy(() => import('./pages/Roadmap.tsx'))
const StoriesPage = lazy(() => import('./pages/Stories.tsx'))
const StoryPage = lazy(() => import('./pages/StoryPage.tsx'))
const LessonPage = lazy(() => import('./pages/LessonPage.tsx'))
const ProjectList = lazy(() => import('./pages/Projects.tsx').then((m) => ({ default: m.ProjectList })))
const ProjectDetail = lazy(() => import('./pages/Projects.tsx').then((m) => ({ default: m.ProjectDetail })))
const ChallengeList = lazy(() => import('./pages/Challenges.tsx').then((m) => ({ default: m.ChallengeList })))
const ChallengeDetail = lazy(() => import('./pages/Challenges.tsx').then((m) => ({ default: m.ChallengeDetail })))
const LabsHub = lazy(() => import('./pages/Labs.tsx').then((m) => ({ default: m.LabsHub })))
const LabPage = lazy(() => import('./pages/Labs.tsx').then((m) => ({ default: m.LabPage })))
const Review = lazy(() => import('./pages/Review.tsx'))
const Glossary = lazy(() => import('./pages/Glossary.tsx'))
const Reference = lazy(() => import('./pages/Reference.tsx'))
const SearchPage = lazy(() => import('./pages/SearchPage.tsx'))
const Gallery = lazy(() => import('./pages/Gallery.tsx'))
const PlaygroundPage = lazy(() => import('./pages/PlaygroundPage.tsx'))
const Settings = lazy(() => import('./pages/Settings.tsx'))
const NotFound = lazy(() => import('./pages/NotFound.tsx'))

export default function App() {
  return (
    <Layout>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-2" aria-label="Loading" />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/roadmap" element={<Roadmap />} />
          <Route path="/lesson/:id" element={<LessonPage />} />
          <Route path="/stories" element={<StoriesPage />} />
          <Route path="/stories/:id" element={<StoryPage />} />
          <Route path="/projects" element={<ProjectList />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/review" element={<Review />} />
          <Route path="/glossary" element={<Glossary />} />
          <Route path="/reference" element={<Reference />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/lab" element={<Gallery />} />
          <Route path="/labs" element={<LabsHub />} />
          <Route path="/labs/:id" element={<LabPage />} />
          <Route path="/challenges" element={<ChallengeList />} />
          <Route path="/challenges/:id" element={<ChallengeDetail />} />
          <Route path="/playground" element={<PlaygroundPage />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Layout>
  )
}
