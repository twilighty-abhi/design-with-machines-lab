/**
 * VizSpec 'scale': the scalability simulator preset to one scenario, for lessons.
 * Synthetic numbers from a queueing model (badge 'model'); see ASSUMPTIONS.
 */
import type { ScaleVizProps } from '../../types/viz.ts'
import { Simulator } from './Simulator.tsx'

export default function ScaleViz({ scenario, initial }: ScaleVizProps) {
  return <Simulator key={scenario + JSON.stringify(initial ?? {})} scenario={scenario} initial={initial} />
}
