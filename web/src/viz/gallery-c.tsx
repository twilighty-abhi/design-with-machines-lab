import type { VizSpec } from '../types/viz.ts'

/** One sample spec per concurrency scenario (rendered on the /lab page). */
export const galleryC: { title: string; spec: VizSpec }[] = [
  { title: 'Concurrency: goroutines + WaitGroup fix', spec: { kind: 'concurrency', props: { scenario: 'goroutines', workers: 3 } } },
  { title: 'Concurrency: unbuffered channel', spec: { kind: 'concurrency', props: { scenario: 'unbuffered' } } },
  { title: 'Concurrency: buffered channel', spec: { kind: 'concurrency', props: { scenario: 'buffered', buffer: 2 } } },
  { title: 'Concurrency: close and range', spec: { kind: 'concurrency', props: { scenario: 'close-range' } } },
  { title: 'Concurrency: select', spec: { kind: 'concurrency', props: { scenario: 'select' } } },
  { title: 'Concurrency: data race', spec: { kind: 'concurrency', props: { scenario: 'race', workers: 3 } } },
  { title: 'Concurrency: sync.Mutex', spec: { kind: 'concurrency', props: { scenario: 'mutex', workers: 3 } } },
  { title: 'Concurrency: deadlock', spec: { kind: 'concurrency', props: { scenario: 'deadlock', workers: 2 } } },
  { title: 'Concurrency: worker pool', spec: { kind: 'concurrency', props: { scenario: 'worker-pool', workers: 3, buffer: 2 } } },
  { title: 'Concurrency: pipeline', spec: { kind: 'concurrency', props: { scenario: 'pipeline' } } },
  { title: 'Concurrency: fan-in', spec: { kind: 'concurrency', props: { scenario: 'fan-in', workers: 3 } } },
  { title: 'Concurrency: scheduler (G-M-P, conceptual)', spec: { kind: 'concurrency', props: { scenario: 'scheduler', workers: 4 } } },
  { title: 'Concurrency: sync.RWMutex readers and a writer', spec: { kind: 'concurrency', props: { scenario: 'rwmutex', workers: 3 } } },
  { title: 'Concurrency: pipeline stopped early (leak)', spec: { kind: 'concurrency', props: { scenario: 'pipeline-cancel' } } },
  { title: 'Concurrency: pipeline stopped early (done channel fix)', spec: { kind: 'concurrency', props: { scenario: 'pipeline-cancel', fix: true } } },
  { title: 'Concurrency: close(done) broadcast', spec: { kind: 'concurrency', props: { scenario: 'done-broadcast', workers: 3 } } },
]
