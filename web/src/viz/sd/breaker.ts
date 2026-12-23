/**
 * Circuit breaker model: one call per tick from a client to a dependency whose
 * health follows a scenario schedule (plus user overrides). Consecutive-failure
 * breaker with closed → open → half-open → closed, matching the breakers built
 * in the B7 and L7 lessons. Pure TS: tested with `node breaker.test.ts`.
 */
import type { BreakerScenario } from '../../types/viz.ts'

export type Health = 'up' | 'down' | 'slow'
export type BState = 'closed' | 'open' | 'half-open'
export type Outcome = 'ok' | 'error' | 'timeout' | 'fast-fail'

export interface BreakerCfg {
  scenario: BreakerScenario
  threshold: number
  cooldown: number
  probes: number
  disabled: boolean
  ticks: number
}

export interface Override {
  t: number
  health: Health
}

export interface BreakerStep {
  t: number
  health: Health
  /** State when the call arrived (after any open → half-open timeout). */
  state: BState
  /** State after the call's outcome is recorded. */
  after: BState
  /** What the breaker did with the call. */
  action: 'call' | 'probe' | 'reject'
  outcome: Outcome
  /** Consecutive failures counted after this call (closed state). */
  fails: number
  /** Successful probes so far in half-open. */
  probeOk: number
  /** Ticks left before the next probe while open (0 when not open). */
  cooldownLeft: number
  /** Latency seen by the caller, in ms (model numbers). */
  latencyMs: number
  note: string
  totals: { sent: number; sentWhileUnhealthy: number; failed: number; fastFail: number; ok: number; waitedMs: number }
}

/** Model latencies (ms): a healthy call, a fast error, a timeout, a breaker rejection. */
export const LAT = { ok: 40, error: 40, timeout: 1000, fastFail: 1 } as const

export const SCENARIO_TEXT: Record<BreakerScenario, string> = {
  outage: 'The dependency fails every call from t=6 to t=21, then recovers.',
  flapping: 'The dependency fails from t=6, recovers briefly at t=16–17, fails again until t=27, then recovers.',
  'slow-calls': 'From t=6 to t=21 the dependency hangs: each call runs into the 1 s client timeout, which counts as a failure.',
}

export function scheduled(s: BreakerScenario, t: number): Health {
  switch (s) {
    case 'outage':
      return t >= 6 && t <= 21 ? 'down' : 'up'
    case 'flapping':
      return (t >= 6 && t <= 15) || (t >= 18 && t <= 27) ? 'down' : 'up'
    case 'slow-calls':
      return t >= 6 && t <= 21 ? 'slow' : 'up'
  }
}

export function healthAt(cfg: BreakerCfg, overrides: Override[], t: number): Health {
  let h = scheduled(cfg.scenario, t)
  let best = -1
  for (const o of overrides) if (o.t <= t && o.t >= best) { best = o.t; h = o.health }
  return h
}

export function simulate(cfg: BreakerCfg, overrides: Override[] = []): BreakerStep[] {
  const steps: BreakerStep[] = []
  let state: BState = 'closed'
  let fails = 0
  let openedAt = 0
  let probeOk = 0
  const totals = { sent: 0, sentWhileUnhealthy: 0, failed: 0, fastFail: 0, ok: 0, waitedMs: 0 }
  for (let t = 0; t < cfg.ticks; t++) {
    const health = healthAt(cfg, overrides, t)
    const callOutcome: Outcome = health === 'up' ? 'ok' : health === 'down' ? 'error' : 'timeout'
    let note = ''
    if (!cfg.disabled && state === 'open' && t - openedAt >= cfg.cooldown) {
      state = 'half-open'
      probeOk = 0
      note = `Cooldown of ${cfg.cooldown} ticks is over: half-open, this call is a probe. `
    }
    const before: BState = state
    let action: BreakerStep['action']
    let outcome: Outcome
    if (cfg.disabled) {
      action = 'call'
      outcome = callOutcome
      if (outcome !== 'ok') { fails++; note += 'No breaker: the call goes to the failing dependency and the caller waits for the error.' }
      else { fails = 0; note += 'No breaker: the call succeeds.' }
    } else if (state === 'open') {
      action = 'reject'
      outcome = 'fast-fail'
      note += `Open: rejected at once (fallback), the dependency gets no traffic. Probe in ${cfg.cooldown - (t - openedAt)} tick(s).`
    } else if (state === 'half-open') {
      action = 'probe'
      outcome = callOutcome
      if (outcome === 'ok') {
        probeOk++
        if (probeOk >= cfg.probes) {
          state = 'closed'
          fails = 0
          note += `Probe succeeded (${probeOk}/${cfg.probes}): the breaker closes and traffic flows again.`
        } else note += `Probe succeeded (${probeOk}/${cfg.probes}); still half-open, the next call is another probe.`
      } else {
        state = 'open'
        openedAt = t
        note += `Probe ${outcome === 'timeout' ? 'timed out' : 'failed'}: the breaker opens again with a fresh cooldown.`
      }
    } else {
      action = 'call'
      outcome = callOutcome
      if (outcome === 'ok') {
        if (fails > 0) note += `Success resets the consecutive-failure count (was ${fails}).`
        else note += 'Closed: the call goes through and succeeds.'
        fails = 0
      } else {
        fails++
        if (fails >= cfg.threshold) {
          state = 'open'
          openedAt = t
          note += `${outcome === 'timeout' ? 'Timeout' : 'Error'} #${fails} in a row reaches the threshold (${cfg.threshold}): the breaker OPENS.`
        } else note += `${outcome === 'timeout' ? 'Timeout' : 'Error'}: ${fails} consecutive failure(s), threshold ${cfg.threshold}.`
      }
    }
    if (action !== 'reject') {
      totals.sent++
      if (health !== 'up') totals.sentWhileUnhealthy++
    }
    if (outcome === 'ok') totals.ok++
    else if (outcome === 'fast-fail') totals.fastFail++
    else totals.failed++
    const latencyMs = outcome === 'ok' ? LAT.ok : outcome === 'error' ? LAT.error : outcome === 'timeout' ? LAT.timeout : LAT.fastFail
    totals.waitedMs += latencyMs
    steps.push({
      t,
      health,
      state: before,
      after: state,
      action,
      outcome,
      fails: state === 'closed' || cfg.disabled ? fails : 0,
      probeOk: state === 'half-open' ? probeOk : 0,
      cooldownLeft: state === 'open' ? Math.max(0, cfg.cooldown - (t - openedAt)) : 0,
      latencyMs,
      note: note.trim(),
      totals: { ...totals },
    })
  }
  return steps
}
