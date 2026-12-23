import type { VizSpec } from '../types/viz.ts'

/** Demo specs for the newer Go-track kinds (modgraph, visibility, structjson, ifacelayout), rendered on the /lab page. */
export const galleryD: { title: string; spec: VizSpec }[] = [
  { title: 'Module graph: rsc.io/quote (MVS)', spec: { kind: 'modgraph', props: { preset: 'quote' } } },
  { title: 'Module graph: highest of the minimums', spec: { kind: 'modgraph', props: { preset: 'basic' } } },
  { title: 'Module graph: major version paths', spec: { kind: 'modgraph', props: { preset: 'major' } } },
  { title: 'Visibility: exported vs unexported', spec: { kind: 'visibility', props: { preset: 'exported' } } },
  { title: 'Visibility: internal packages', spec: { kind: 'visibility', props: { preset: 'internal' } } },
  { title: 'Struct ⇄ JSON: tags', spec: { kind: 'structjson', props: { preset: 'tags' } } },
  { title: 'Struct ⇄ JSON: omitempty vs omitzero', spec: { kind: 'structjson', props: { preset: 'omit' } } },
  { title: 'Struct ⇄ JSON: Unmarshal key matching', spec: { kind: 'structjson', props: { preset: 'decode' } } },
  { title: 'Interface layout: eface and iface', spec: { kind: 'ifacelayout', props: { preset: 'eface-iface' } } },
  { title: 'Interface layout: nil pointer in an interface', spec: { kind: 'ifacelayout', props: { preset: 'nil-pointer' } } },
]
