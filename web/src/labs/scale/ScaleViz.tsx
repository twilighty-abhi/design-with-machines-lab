/**
 * VizSpec 'scale': the scalability simulator preset to one scenario, for lessons.
 * Synthetic numbers from a queueing model (badge 'model'); see ASSUMPTIONS.
 */
import type { ScaleVizProps } from '../../types/viz.ts'
import { Simulator } from './Simulator.tsx'

export default function ScaleViz({ scenario }: ScaleVizProps) {
  return <Simulator key={scenario} scenario={scenario} />
}
