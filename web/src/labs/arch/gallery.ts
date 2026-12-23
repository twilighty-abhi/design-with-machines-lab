import type { ArchDesign, VizSpec } from '../../types/viz.ts'
import { archTemplates } from './templates.ts'

const tpl = (id: string): ArchDesign => archTemplates.find((t) => t.id === id)!.design

/** A deliberately flawed first draft: shows what the validator catches. */
const firstDraft: ArchDesign = {
  nodes: [
    { id: 'app', kind: 'client', label: 'Mobile app', x: 100, y: 280 },
    { id: 'api', kind: 'go-service', label: 'API', x: 360, y: 180 },
    { id: 'db', kind: 'postgres', label: 'Postgres', x: 640, y: 180 },
    { id: 'cache', kind: 'redis', label: 'Redis', x: 360, y: 430 },
    { id: 'pay', kind: 'external-api', label: 'Payments', x: 640, y: 400 },
    { id: 'jobs', kind: 'worker', label: 'Report worker', x: 880, y: 300 },
  ],
  edges: [
    { id: 'e1', from: 'app', to: 'api', protocol: 'http' },
    { id: 'e2', from: 'api', to: 'db', protocol: 'sql' },
    { id: 'e3', from: 'app', to: 'cache', protocol: 'redis', label: 'read feed' },
    { id: 'e4', from: 'api', to: 'pay', protocol: 'https' },
    { id: 'e5', from: 'jobs', to: 'db', protocol: 'sql' },
  ],
  flows: [
    {
      id: 'buy', name: 'Buy a subscription',
      steps: [
        { edge: 'e1', note: 'Plain HTTP from the phone: readable by anyone on the network.' },
        { edge: 'e4', note: 'The user waits while the payment provider answers — no timeout configured.' },
        { edge: 'e4', reverse: true },
        { edge: 'e2', note: 'Record the purchase on the only database server.' },
        { edge: 'e2', reverse: true },
        { edge: 'e1', reverse: true },
      ],
    },
  ],
}

export const archGallery: { title: string; spec: VizSpec }[] = [
  { title: 'Architecture: read-heavy with cache + CDN', spec: { kind: 'arch', props: { design: tpl('read-heavy'), title: 'Read-heavy: CDN, cache-aside Redis, read replicas' } } },
  { title: 'Architecture: first draft with problems', spec: { kind: 'arch', props: { design: firstDraft, title: 'A first draft — what do the checks find?' } } },
  { title: 'Architecture: event-driven with Kafka', spec: { kind: 'arch', props: { design: tpl('event-driven'), title: 'Event-driven: publish, answer, process later' } } },
  { title: 'Architecture: microservices (editable)', spec: { kind: 'arch', props: { design: tpl('microservices'), title: 'Microservices behind an API gateway', editable: true } } },
]
