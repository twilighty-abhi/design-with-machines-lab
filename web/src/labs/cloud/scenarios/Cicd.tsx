/**
 * CI/CD — one commit flowing through a GitHub Actions workflow: test job
 * (vet, race tests, vulnerability scan) → image job (build + push, tagged with
 * the commit SHA) → staging deploy + smoke check → production behind a
 * required-reviewer environment. Failures stop everything downstream.
 * The run is derived from the toggles; the stepper replays it.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Region, Scenario, Seg, Tag, Toggle, cx, noLig, type Tone } from '../ui.tsx'
import { ciYaml, linesWith } from '../snip.ts'

type Res = 'success' | 'failure' | 'skipped' | 'waiting' | 'rejected'
interface StepDef { job: JobId; label: string; needle: string; secs: number; fails?: 'test' | 'vuln' | 'smoke' }
type JobId = 'test' | 'image' | 'deploy-staging' | 'deploy-production'
const JOBS: { id: JobId; title: string; env?: string }[] = [
  { id: 'test', title: 'test' },
  { id: 'image', title: 'image' },
  { id: 'deploy-staging', title: 'deploy-staging', env: 'staging' },
  { id: 'deploy-production', title: 'deploy-production', env: 'production' },
]
const STEPS: StepDef[] = [
  { job: 'test', label: 'actions/checkout', needle: 'actions/checkout', secs: 2 },
  { job: 'test', label: 'actions/setup-go', needle: 'actions/setup-go', secs: 6 },
  { job: 'test', label: 'go vet ./...', needle: 'go vet', secs: 9 },
  { job: 'test', label: 'go test -race ./...', needle: 'go test -race', secs: 41, fails: 'test' },
  { job: 'test', label: 'govulncheck ./...', needle: 'govulncheck', secs: 14, fails: 'vuln' },
  { job: 'image', label: 'setup-buildx', needle: 'setup-buildx', secs: 4 },
  { job: 'image', label: 'login ghcr.io', needle: 'login-action', secs: 2 },
  { job: 'image', label: 'build + push :SHA', needle: 'build-push-action', secs: 48 },
  { job: 'deploy-staging', label: 'kubectl set image', needle: 'kubectl set image', secs: 3 },
  { job: 'deploy-staging', label: 'kubectl rollout status', needle: 'kubectl rollout status', secs: 35 },
  { job: 'deploy-staging', label: 'smoke: curl /readyz', needle: 'curl --fail', secs: 4, fails: 'smoke' },
  { job: 'deploy-production', label: 'approval (environment)', needle: 'environment: production', secs: 0 },
  { job: 'deploy-production', label: 'kubectl set image', needle: 'kubectl set image', secs: 3 },
  { job: 'deploy-production', label: 'kubectl rollout status', needle: 'kubectl rollout status', secs: 35 },
]

interface Opts { event: 'push' | 'pull_request'; testFails: boolean; vuln: boolean; smokeFails: boolean; approval: 'approve' | 'reject' | 'pending' }
interface Frame { results: (Res | undefined)[]; title: string; text: string; tone?: Tone; cur: number; staging: string; prod: string; image?: string }

const SHA = '9f3c2e1'
const OLD = '4b7d0aa'

function simulate(o: Opts): Frame[] {
  const res: (Res | undefined)[] = STEPS.map(() => undefined)
  const frames: Frame[] = []
  let staging = OLD
  let prod = OLD
  let image: string | undefined
  const push = (cur: number, title: string, text: string, tone?: Tone) => frames.push({ results: [...res], title, text, tone, cur, staging, prod, image })
  push(-1, o.event === 'push' ? `git push origin main (${SHA})` : `Pull request opened (${SHA})`, o.event === 'push' ? 'A push to main triggers the workflow: on.push.branches: [main].' : 'A pull request triggers the same workflow: on.pull_request. Only the test job will do work.')
  const jobFailed: Partial<Record<JobId, boolean>> = {}
  const jobSkipped: Partial<Record<JobId, string>> = {}
  const needs: Record<JobId, JobId | undefined> = { test: undefined, image: 'test', 'deploy-staging': 'image', 'deploy-production': 'deploy-staging' }

  for (const job of JOBS) {
    const idxs = STEPS.map((s, i) => (s.job === job.id ? i : -1)).filter((i) => i >= 0)
    const dep = needs[job.id]
    let skipWhy = ''
    if (job.id === 'image' && o.event === 'pull_request') skipWhy = "if: github.event_name == 'push' is false for pull requests"
    else if (dep && (jobFailed[dep] || jobSkipped[dep])) skipWhy = `needs: ${dep} did not succeed`
    if (skipWhy) {
      jobSkipped[job.id] = skipWhy
      idxs.forEach((i) => (res[i] = 'skipped'))
      push(idxs[0], `${job.title}: skipped`, skipWhy + '. Downstream jobs never start, so nothing broken can be deployed.', 'muted')
      continue
    }
    let failed = false
    for (const i of idxs) {
      const st = STEPS[i]
      if (failed) { res[i] = 'skipped'; continue }
      if (st.label.startsWith('approval')) {
        if (o.approval === 'pending') {
          res[i] = 'waiting'
          idxs.filter((j) => j > i).forEach((j) => (res[j] = undefined))
          push(i, 'Waiting for review', 'The production environment has a required-reviewers protection rule. The job pauses until a reviewer approves or rejects it.', 'warn')
          return frames
        }
        if (o.approval === 'reject') {
          res[i] = 'rejected'
          idxs.filter((j) => j > i).forEach((j) => (res[j] = 'skipped'))
          push(i, 'Deployment rejected', 'A reviewer rejected the production deployment. Staging keeps the new version; production keeps the old one.', 'err')
          return frames
        }
        res[i] = 'success'
        push(i, 'Approved', 'A reviewer approved the deployment to the production environment; its secrets become available to the job.', 'ok')
        continue
      }
      const fail = (st.fails === 'test' && o.testFails) || (st.fails === 'vuln' && o.vuln) || (st.fails === 'smoke' && o.smokeFails)
      res[i] = fail ? 'failure' : 'success'
      if (fail) {
        failed = true
        jobFailed[job.id] = true
        const why =
          st.fails === 'test'
            ? '--- FAIL: TestCreateOrder (0.02s) … the step exits non-zero, so the job fails and its remaining steps are skipped.'
            : st.fails === 'vuln'
              ? 'govulncheck found a known vulnerability in code you actually call and exits non-zero. Upgrade the module and push again.'
              : 'The new version rolled out but /readyz never returned 2xx. Staging now runs a bad build; production was protected. Roll back staging with kubectl rollout undo or push a fix.'
        push(i, `${st.label}: failed`, why, 'err')
        continue
      }
      if (job.id === 'image' && st.label.startsWith('build')) image = `ghcr.io/example/hello:${SHA}`
      if (job.id === 'deploy-staging' && st.label.includes('set image')) staging = SHA
      if (job.id === 'deploy-production' && st.label.includes('set image')) prod = SHA
      const text: Record<string, string> = {
        'go vet ./...': 'Static checks catch suspicious code (printf mismatches, copied locks…) before tests run.',
        'go test -race ./...': 'Unit tests with the race detector. Fast feedback is the point of CI: this is where most bad changes stop.',
        'govulncheck ./...': 'Checks dependencies (and the standard library) against the Go vulnerability database, reporting only vulnerabilities reachable from your code.',
        'build + push :SHA': `The image is built once and tagged with the commit SHA. Every later environment deploys this exact artifact.`,
        'kubectl rollout status': 'Waits until the Deployment\'s new pods are Ready (or times out and fails the job).',
        'smoke: curl /readyz': 'A post-deploy check against the real environment. Passing it is the gate to production.',
      }
      push(i, `${job.title}: ${st.label}`, text[st.label] ?? `${st.label} succeeded.`, 'ok')
    }
  }
  return frames
}

const icon: Record<Res, { i: string; tone: Tone; t: string }> = {
  success: { i: '✓', tone: 'ok', t: 'success' },
  failure: { i: '✕', tone: 'err', t: 'failed' },
  skipped: { i: '⊘', tone: 'muted', t: 'skipped' },
  waiting: { i: '⏸', tone: 'warn', t: 'waiting' },
  rejected: { i: '✕', tone: 'err', t: 'rejected' },
}

export default function Cicd() {
  const [o, setO] = useState<Opts>({ event: 'push', testFails: false, vuln: false, smokeFails: false, approval: 'approve' })
  const frames = useMemo(() => simulate(o), [o])
  const s = useStepper(frames.length, 1100)
  const f = frames[Math.min(s.index, frames.length - 1)]
  const set = (p: Partial<Opts>) => { setO({ ...o, ...p }); s.reset() }
  const curStep = f.cur >= 0 ? STEPS[f.cur] : undefined
  const marks = curStep ? linesWith(ciYaml, curStep.needle).filter((l) => {
    // same needle appears in two deploy jobs: pick the one in the current job
    const jobLine = linesWith(ciYaml, `  ${curStep.job}:`)[0] ?? 0
    const next = JOBS[JOBS.findIndex((j) => j.id === curStep.job) + 1]
    const end = next ? linesWith(ciYaml, `  ${next.id}:`)[0] ?? 1e9 : 1e9
    return l > jobLine && l < end
  }) : linesWith(ciYaml, 'on:', 'push:', 'branches:', 'pull_request:')
  const elapsed = f.results.reduce((a, r, i) => a + (r === 'success' || r === 'failure' ? STEPS[i].secs : 0), 0)

  return (
    <Scenario
      title="CI/CD: from commit to production"
      intro={<><b>Continuous integration</b> verifies every change automatically; <b>continuous delivery</b> turns a verified commit into one immutable artifact and promotes it through environments, with gates in between.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Seg label="Event" value={o.event} onChange={(event) => set({ event })} options={[{ value: 'push', label: 'push to main' }, { value: 'pull_request', label: 'pull request' }]} />
            <Seg label="Prod reviewer" value={o.approval} onChange={(approval) => set({ approval })} options={[{ value: 'approve', label: 'approves' }, { value: 'reject', label: 'rejects' }, { value: 'pending', label: 'hasn\'t looked yet' }]} />
          </ControlBar>
          <ControlBar>
            <Toggle label="a unit test fails" checked={o.testFails} onChange={(testFails) => set({ testFails })} />
            <Toggle label="govulncheck finds a vulnerability" checked={o.vuln} onChange={(vuln) => set({ vuln })} />
            <Toggle label="staging smoke check fails" checked={o.smokeFails} onChange={(smokeFails) => set({ smokeFails })} />
          </ControlBar>
          <StepControls s={s} label="Pipeline steps" />
        </div>
      }
      main={
        <>
          <Narration title={f.title} tone={f.tone === 'muted' ? undefined : f.tone}>{f.text}</Narration>
          <ol className="grid gap-2 @md:grid-cols-2 @2xl:grid-cols-4" aria-label="Workflow jobs">
            {JOBS.map((j, ji) => {
              const idx = STEPS.map((st, i) => (st.job === j.id ? i : -1)).filter((i) => i >= 0)
              const rs = idx.map((i) => f.results[i])
              const jobRes: Res | undefined = rs.includes('failure') ? 'failure' : rs.includes('rejected') ? 'rejected' : rs.includes('waiting') ? 'waiting' : rs.every((r) => r === 'skipped') ? 'skipped' : rs.every((r) => r === 'success') ? 'success' : undefined
              return (
                <li key={j.id}>
                  <NodeBox
                    kind={j.env ? 'gate' : 'control'}
                    title={<>{ji + 1}. {j.title}</>}
                    sub={j.env ? `environment: ${j.env}` : ji === 0 ? 'runs on every event' : 'needs: test'}
                    status={jobRes ? <Tag tone={icon[jobRes].tone} icon={icon[jobRes].i}>{icon[jobRes].t}</Tag> : rs.some((r) => r) ? <Tag tone="info" icon="●">running</Tag> : <Tag icon="○">queued</Tag>}
                    active={curStep?.job === j.id}
                  >
                    <ul className="space-y-0.5">
                      {idx.map((i) => {
                        const r = f.results[i]
                        return (
                          <li key={i} className={cx('flex items-center gap-1.5 font-mono text-[11px]', i === f.cur ? 'font-semibold text-ink' : 'text-ink-2')} style={noLig}>
                            <span aria-hidden className={cx('w-3 text-center', r === 'success' && 'text-ok', (r === 'failure' || r === 'rejected') && 'text-err', r === 'waiting' && 'text-warn', (!r || r === 'skipped') && 'text-ink-3')}>{r ? icon[r].i : '○'}</span>
                            <span className="truncate">{STEPS[i].label}</span>
                            <span className="sr-only">: {r ? icon[r].t : 'not started'}</span>
                            {r === 'success' && STEPS[i].secs > 0 && <span className="ml-auto text-ink-3">{STEPS[i].secs}s</span>}
                          </li>
                        )
                      })}
                    </ul>
                  </NodeBox>
                </li>
              )
            })}
          </ol>
          <div className="grid gap-2 @md:grid-cols-2">
            <Region label="Artifact" tone="artifact" className="@md:col-span-2">
              {f.image ? <NodeBox kind="artifact" dashed title={<span className="break-all">{f.image}</span>} sub="immutable, tagged by commit" /> : <p className="text-xs text-ink-3">No image built for {SHA} yet.</p>}
            </Region>
            <Region label="staging" tone="workload">
              <NodeBox kind="workload" title={f.staging} sub="ghcr.io/example/hello" status={f.staging === SHA ? <Tag tone={o.smokeFails && f.results[10] === 'failure' ? 'err' : 'ok'}>{o.smokeFails && f.results[10] === 'failure' ? 'unhealthy' : 'new'}</Tag> : <Tag>old</Tag>} />
            </Region>
            <Region label="production" tone="workload">
              <NodeBox kind="workload" title={f.prod} sub="ghcr.io/example/hello" status={f.prod === SHA ? <Tag tone="ok">new</Tag> : <Tag>old</Tag>} />
            </Region>
          </div>
          <p className="text-xs text-ink-3">Elapsed runner time (illustrative): {elapsed}s</p>
        </>
      }
      side={<ConfigPanel label="Workflow" files={[{ name: '.github/workflows/ci.yml', lang: 'yaml', code: ciYaml, mark: marks, note: 'Highlighted: the YAML behind the current step. Action versions checked against their GitHub releases (Dec 2026).' }]} />}
      legend={<KindLegend kinds={[{ kind: 'control', label: 'CI job' }, { kind: 'gate', label: 'deployment job with environment gate' }, { kind: 'artifact', label: 'image' }, { kind: 'workload', label: 'running environment' }]} />}
      guide={[
        { try: 'Press ▶ with the defaults.', observe: 'test → image → staging → approval → production. The same image tag (the commit SHA) reaches staging and then production.', why: 'Build once, promote the artifact. Rebuilding per environment would mean production runs something you never tested.' },
        { try: 'Tick "a unit test fails".', observe: 'The test job fails at go test; govulncheck is skipped inside the job and every later job is skipped (needs: not satisfied). Nothing is deployed.', why: 'needs: makes the pipeline a dependency graph; a failure stops propagation by default.' },
        { try: 'Switch the event to "pull request".', observe: 'Only the test job runs; image and deploy jobs are skipped by the if: condition.', why: 'PRs get fast feedback without publishing artifacts or touching environments (and without write tokens).' },
        { try: 'Tick "staging smoke check fails", then set the reviewer to "hasn\'t looked yet".', observe: 'Staging runs the broken build but production stays on the old SHA. With a pending reviewer, the run pauses at the production gate.', why: 'Each environment is a checkpoint. Gates (checks, approvals) limit the blast radius of a bad change.' },
      ]}
      assumptions={
        <ul>
          <li>GitHub-hosted runners; durations are illustrative. Jobs connected by <code>needs:</code> run in sequence; independent jobs would run in parallel.</li>
          <li>Cluster credentials for <code>kubectl</code> are assumed to be provided by your cloud's login action (omitted). The image name is lowercase on purpose: registries reject uppercase repository names.</li>
          <li>A required-reviewers protection rule is configured on the <code>production</code> environment in the repository settings; the YAML only names the environment.</li>
          <li>govulncheck is run via <code>go run …@latest</code> for brevity; pin a version for reproducible pipelines. Action major tags (<code>@v7</code>) are used; pinning to a full commit SHA is the stricter supply-chain practice.</li>
          <li>Rollback is manual here (re-run an older workflow or <code>kubectl rollout undo</code>); CD tools such as Argo Rollouts can automate it.</li>
        </ul>
      }
      docs={[
        { label: 'GitHub Actions: workflow syntax', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax' },
        { label: 'GitHub Actions: deployments and environments', url: 'https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments' },
        { label: 'GitHub Actions: building and testing Go', url: 'https://docs.github.com/en/actions/tutorials/build-and-test-code/go' },
        { label: 'GitHub Actions: publishing Docker images', url: 'https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images' },
        { label: 'docker/build-push-action', url: 'https://github.com/docker/build-push-action' },
        { label: 'govulncheck', url: 'https://pkg.go.dev/golang.org/x/vuln/cmd/govulncheck' },
        { label: 'kubectl rollout status', url: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_status/' },
      ]}
    />
  )
}
