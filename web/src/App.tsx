import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router-dom'
import { Layout } from './components/Layout.tsx'
import Dashboard from './pages/Dashboard.tsx'
import { Glossary, Lab, NotFound, PlaygroundPage, Reference, Review, SearchPage, Settings } from './pages/Misc.tsx'
import { ProjectDetail, ProjectList } from './pages/Projects.tsx'
import { ChallengeDetail, ChallengeList } from './pages/Challenges.tsx'
import { LabPage, LabsHub } from './pages/Labs.tsx'

const Roadmap = lazy(() => import('./pages/Roadmap.tsx'))
const LessonPage = lazy(() => import('./pages/LessonPage.tsx'))

export default function App() {
  return (
    <Layout>
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-2" aria-label="Loading" />}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/roadmap" element={<Roadmap />} />
          <Route path="/lesson/:id" element={<LessonPage />} />
          <Route path="/projects" element={<ProjectList />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/review" element={<Review />} />
          <Route path="/glossary" element={<Glossary />} />
          <Route path="/reference" element={<Reference />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/lab" element={<Lab />} />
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
