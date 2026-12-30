/** Packet looks (screen space, centred on 0,0) and how fast each kind travels. */
import type { PacketKind } from '../../types/story.ts'

const LIFT = -4 // packets ride just above the wire

export const packetSvg: Record<PacketKind | 'back', string> = {
  req: `<rect x="-5.5" y="${LIFT - 3.5}" width="11" height="7" rx="3.5"/>`,
  res: `<rect x="-5.5" y="${LIFT - 3.5}" width="11" height="7" rx="3.5"/>`,
  back: `<rect x="-5.5" y="${LIFT - 3.5}" width="11" height="7" rx="3.5"/>`,
  heavy: `<rect x="-6.5" y="${LIFT - 6.5}" width="13" height="13" rx="2.5"/><path class="pk-ln" d="M-3 ${LIFT - 2}h6M-3 ${LIFT + 1.5}h6"/>`,
  slow: `<rect x="-5.5" y="${LIFT - 3.5}" width="11" height="7" rx="3.5"/><path class="pk-ln" d="M0 ${LIFT - 1.8}v1.8l1.4 1"/>`,
  write: `<path d="M0 ${LIFT - 6}L6 ${LIFT}L0 ${LIFT + 6}L-6 ${LIFT}Z"/>`,
  msg: `<rect x="-6.5" y="${LIFT - 4.5}" width="13" height="9" rx="1.5"/><path class="pk-ln" d="M-6 ${LIFT - 4}L0 ${LIFT + 0.5}L6 ${LIFT - 4}"/>`,
  ping: `<circle cx="0" cy="${LIFT}" r="3.6"/>`,
  fail: `<circle cx="0" cy="${LIFT}" r="4.2"/><path class="pk-x" d="M-1.8 ${LIFT - 1.8}l3.6 3.6M1.8 ${LIFT - 1.8}l-3.6 3.6"/>`,
  retry: `<rect x="-5.5" y="${LIFT - 3.5}" width="11" height="7" rx="3.5"/>`,
  mine: `<circle class="pk-glow" cx="0" cy="${LIFT}" r="9.5"/><circle cx="0" cy="${LIFT}" r="5.2"/><circle class="pk-dot" cx="0" cy="${LIFT}" r="1.7"/>`,
  poison: `<rect x="-5.5" y="${LIFT - 5.5}" width="11" height="11" rx="1.5"/><path class="pk-x" d="M-2.4 ${LIFT - 2.4}l4.8 4.8M2.4 ${LIFT - 2.4}l-4.8 4.8"/>`,
}

/** Speed multiplier per kind (1 = normal). */
export const packetSpeed: Record<PacketKind, number> = {
  req: 1, res: 1, heavy: 0.72, slow: 0.4, write: 0.9, msg: 0.85, ping: 1.2, fail: 1, retry: 1, mine: 0.75, poison: 0.8,
}

export const packetLabel: Record<PacketKind, string> = {
  req: 'request', res: 'response', heavy: 'heavy request', slow: 'slow request', write: 'write', msg: 'message',
  ping: 'health check', fail: 'failed request', retry: 'retry', mine: 'the request we follow', poison: 'poison message',
}

/** Inline SVG for the legend (a small standalone icon). */
export function packetIcon(kind: PacketKind): string {
  return `<svg viewBox="-10 -14 20 20" width="18" height="18" aria-hidden="true"><g class="pk pk-${kind}">${packetSvg[kind]}</g></svg>`
}
