/** Demo specs for the viz-B components, rendered on the /lab page. */
import type { VizSpec } from '../types/viz.ts'
import { galleryD } from './gallery-d.tsx'

export const galleryB: { title: string; spec: VizSpec }[] = [
  { title: 'Map — default contents', spec: { kind: 'map', props: { initial: { alice: 31, bob: 27, carol: 45 } } } },
  {
    title: 'Map — near the growth threshold',
    spec: { kind: 'map', props: { initial: { apple: 3, banana: 7, cherry: 0, date: 12, elder: 5, fig: 9 } } },
  },
  {
    title: 'Interface — Shape with value & pointer receivers',
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Shape', methods: [{ sig: 'Area() float64' }, { sig: 'Perimeter() float64' }] },
          { name: 'Stringer', methods: [{ sig: 'String() string' }] },
        ],
        types: [
          { name: 'Circle', methods: [{ sig: 'Area() float64', receiver: 'pointer' }, { sig: 'Perimeter() float64', receiver: 'value' }] },
          { name: 'Square', methods: [{ sig: 'Area() float64', receiver: 'value' }, { sig: 'Perimeter() float64', receiver: 'value' }, { sig: 'String() string', receiver: 'value' }] },
          { name: 'Line', methods: [{ sig: 'Length() float64', receiver: 'value' }] },
        ],
      },
    },
  },
  {
    title: 'Interface — io.Reader / io.Writer style',
    spec: {
      kind: 'interface',
      props: {
        interfaces: [
          { name: 'Reader', methods: [{ sig: 'Read(p []byte) (n int, err error)' }] },
          { name: 'Writer', methods: [{ sig: 'Write(p []byte) (n int, err error)' }] },
          { name: 'ReadWriter', methods: [{ sig: 'Read(p []byte) (n int, err error)' }, { sig: 'Write(p []byte) (n int, err error)' }] },
        ],
        types: [
          { name: 'Buffer', methods: [{ sig: 'Read(p []byte) (n int, err error)', receiver: 'pointer' }, { sig: 'Write(p []byte) (n int, err error)', receiver: 'pointer' }] },
          { name: 'Upper', methods: [{ sig: 'Write(p []byte) (n int, err error)', receiver: 'value' }] },
          { name: 'Counter', methods: [{ sig: 'Write(p []byte) int', receiver: 'value' }] },
        ],
      },
    },
  },
  { title: 'HTTP — REST routes with logging + auth + DB', spec: { kind: 'http', props: { routes: ['GET /users/{id}', 'GET /users/me', 'POST /users', 'DELETE /users/{id}', 'GET /static/{path...}', 'GET /{$}'], middleware: ['logging', 'auth'], withDB: true } } },
  { title: 'HTTP — subtree patterns, no DB', spec: { kind: 'http', props: { routes: ['/static/', 'GET /api/items', 'PUT /api/items/{id}', 'GET /api/items/{id}', 'GET /{$}'], middleware: ['requestid', 'recover', 'cors'], withDB: false } } },
  { title: 'GC — basic reachability', spec: { kind: 'gc', props: { preset: 'basic' } } },
  { title: 'GC — unreachable cycle', spec: { kind: 'gc', props: { preset: 'cycle' } } },
  { title: 'GC — subslice keeps a big array alive', spec: { kind: 'gc', props: { preset: 'slice-leak' } } },
  { title: 'DB — pool with SetMaxOpenConns(3)', spec: { kind: 'db', props: { maxOpen: 3, scenario: 'pool' } } },
  { title: 'DB — transaction commit / rollback', spec: { kind: 'db', props: { scenario: 'transaction' } } },
  { title: 'HTTP — authenticate identifies, requireUser enforces', spec: { kind: 'http', props: { routes: ['GET /news', 'GET /me'], middleware: ['logging', 'auth'], withDB: false, auth: 'identify', protected: ['GET /me'] } } },
  // newer Go-track kinds, kept in their own file
  ...galleryD,
]
