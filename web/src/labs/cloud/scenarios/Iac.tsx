/**
 * Infrastructure as Code — Terraform's three views of the world: the
 * configuration (desired state), the state file (what Terraform last
 * recorded), and the real infrastructure. plan = refresh + diff; apply makes
 * real match config and records it; changes made outside Terraform show up as
 * drift. The world is derived by folding an action list (tour or free play).
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { Btn, ConfigPanel, ControlBar, KindLegend, Narration, Region, Scenario, Seg, Tag, Toggle, cx, noLig, type Tone } from '../ui.tsx'
import { mainTf } from '../snip.ts'

interface Bucket { name: string; tags: Record<string, string>; versioning: 'Enabled' | 'Suspended' }
interface Edits { owner: boolean; rename: boolean; suspend: boolean }
type Action =
  | { t: 'edit'; key: keyof Edits; on: boolean }
  | { t: 'plan' }
  | { t: 'apply' }
  | { t: 'drift'; kind: 'tag' | 'versioning' }
interface World {
  edits: Edits
  real: Bucket | null
  state: Bucket | null
  serial: number
  output: string
  title: string
  why: string
  tone?: Tone
}

const BASE = 'example-hello-assets-staging'
const RENAMED = 'example-hello-assets-v2'

function desired(e: Edits): Bucket {
  return { name: e.rename ? RENAMED : BASE, tags: { env: 'staging', ...(e.owner ? { owner: 'platform' } : {}) }, versioning: e.suspend ? 'Suspended' : 'Enabled' }
}

function hcl(e: Edits) {
  let s = mainTf
  if (e.rename) s = s.replace(`bucket = "${BASE}"`, `bucket = "${RENAMED}"`)
  if (e.owner) s = s.replace('    env = "staging"\n', '    env   = "staging"\n    owner = "platform"\n')
  if (e.suspend) s = s.replace('status = "Enabled"', 'status = "Suspended"')
  return s
}

const q = (s: string) => `"${s}"`

function tagDiff(from: Record<string, string>, to: Record<string, string>) {
  const lines: string[] = []
  let same = 0
  for (const k of new Set([...Object.keys(from), ...Object.keys(to)])) {
    if (from[k] === to[k]) same++
    else if (from[k] === undefined) lines.push(`          + ${q(k)} = ${q(to[k])}`)
    else if (to[k] === undefined) lines.push(`          - ${q(k)} = ${q(from[k])} -> null`)
    else lines.push(`          ~ ${q(k)} = ${q(from[k])} -> ${q(to[k])}`)
  }
  if (same) lines.push(`            # (${same} unchanged element${same > 1 ? 's' : ''} hidden)`)
  return lines
}

interface Plan { text: string[]; add: number; change: number; destroy: number; drift: string[] }
function plan(cfg: Bucket, state: Bucket | null, real: Bucket | null): Plan {
  const p: Plan = { text: [], add: 0, change: 0, destroy: 0, drift: [] }
  // drift: what changed between the recorded state and reality
  if (state && real) {
    if (JSON.stringify(state.tags) !== JSON.stringify(real.tags))
      p.drift.push('  # aws_s3_bucket.assets has changed', '  ~ resource "aws_s3_bucket" "assets" {', `        id   = ${q(real.name)}`, '      ~ tags = {', ...tagDiff(state.tags, real.tags), '        }', '        # (unchanged attributes hidden)', '    }')
    if (state.versioning !== real.versioning)
      p.drift.push('  # aws_s3_bucket_versioning.assets has changed', '  ~ resource "aws_s3_bucket_versioning" "assets" {', `        id     = ${q(real.name)}`, '      ~ versioning_configuration {', `          ~ status     = ${q(state.versioning)} -> ${q(real.versioning)}`, '            # (1 unchanged attribute hidden)', '        }', '    }')
  }
  if (!real) {
    p.add = 2
    p.text.push(
      '  # aws_s3_bucket.assets will be created', '  + resource "aws_s3_bucket" "assets" {', '      + arn    = (known after apply)', `      + bucket = ${q(cfg.name)}`, '      + id     = (known after apply)', '      + tags   = {', ...Object.entries(cfg.tags).map(([k, v]) => `          + ${q(k)} = ${q(v)}`), '        }', '      + (other attributes known after apply)', '    }', '',
      '  # aws_s3_bucket_versioning.assets will be created', '  + resource "aws_s3_bucket_versioning" "assets" {', '      + bucket = (known after apply)', '      + id     = (known after apply)', '', '      + versioning_configuration {', `          + status     = ${q(cfg.versioning)}`, '        }', '    }',
    )
    return p
  }
  if (real.name !== cfg.name) {
    p.add = 2
    p.destroy = 2
    p.text.push(
      '  # aws_s3_bucket.assets must be replaced', '-/+ resource "aws_s3_bucket" "assets" {', `      ~ arn    = "arn:aws:s3:::${real.name}" -> (known after apply)`, `      ~ bucket = ${q(real.name)} -> ${q(cfg.name)} # forces replacement`, `      ~ id     = ${q(real.name)} -> (known after apply)`, '        # (unchanged attributes hidden)', '    }', '',
      '  # aws_s3_bucket_versioning.assets must be replaced', '-/+ resource "aws_s3_bucket_versioning" "assets" {', `      ~ bucket = ${q(real.name)} -> (known after apply) # forces replacement`, `      ~ id     = ${q(real.name)} -> (known after apply)`, '        # (1 unchanged block hidden)', '    }',
    )
    return p
  }
  if (JSON.stringify(real.tags) !== JSON.stringify(cfg.tags)) {
    p.change++
    const d = tagDiff(real.tags, cfg.tags)
    p.text.push('  # aws_s3_bucket.assets will be updated in-place', '  ~ resource "aws_s3_bucket" "assets" {', `        id       = ${q(real.name)}`, '      ~ tags     = {', ...d, '        }', '      ~ tags_all = {', ...d, '        }', '        # (unchanged attributes hidden)', '    }', '')
  }
  if (real.versioning !== cfg.versioning) {
    p.change++
    p.text.push('  # aws_s3_bucket_versioning.assets will be updated in-place', '  ~ resource "aws_s3_bucket_versioning" "assets" {', `        id     = ${q(real.name)}`, '        # (2 unchanged attributes hidden)', '', '      ~ versioning_configuration {', `          ~ status     = ${q(real.versioning)} -> ${q(cfg.versioning)}`, '            # (1 unchanged attribute hidden)', '        }', '    }')
  }
  return p
}

function render(p: Plan, cmd: 'plan' | 'apply') {
  const out: string[] = [`$ terraform ${cmd}`]
  if (cmd === 'apply') out.push('Acquiring state lock. This may take a few moments...')
  out.push('aws_s3_bucket.assets: Refreshing state...')
  if (p.drift.length) {
    out.push('', 'Note: Objects have changed outside of Terraform', '', 'Terraform detected the following changes made outside of Terraform since the', 'last "terraform apply" which may have affected this plan:', '', ...p.drift, '', 'Unless you have made equivalent changes to your configuration, or ignored the', 'relevant attributes using ignore_changes, the following plan may include', 'actions to undo or respond to these changes.')
  }
  if (!p.text.length) {
    out.push('', 'No changes. Your infrastructure matches the configuration.')
    return out
  }
  out.push('', 'Terraform will perform the following actions:', '', ...p.text, '', `Plan: ${p.add} to add, ${p.change} to change, ${p.destroy} to destroy.`)
  return out
}

function initial(): World {
  return { edits: { owner: false, rename: false, suspend: false }, real: null, state: null, serial: 0, output: '$ terraform init\n\nInitializing the backend...\nInitializing provider plugins...\n- Installing hashicorp/aws v6.x...\n\nTerraform has been successfully initialized!', title: 'Nothing exists yet', why: 'The configuration describes a bucket with versioning. The state file is empty and the cloud account has no such bucket.' }
}

function apply(w0: World, a: Action): World {
  const w: World = { ...w0, tone: undefined }
  const cfg = desired(w.edits)
  switch (a.t) {
    case 'edit': {
      w.edits = { ...w.edits, [a.key]: a.on }
      w.title = 'Configuration edited'
      w.why = 'Editing .tf files changes nothing in the cloud. Only plan/apply compare the files with reality.'
      w.output = `# main.tf edited: ${a.key === 'owner' ? 'tag owner = "platform"' : a.key === 'rename' ? 'bucket renamed' : 'versioning status changed'} ${a.on ? 'added' : 'reverted'}`
      return w
    }
    case 'drift': {
      if (!w.real) { w.title = 'Nothing to change'; w.why = 'The bucket does not exist yet.'; w.output = '# (no bucket in the account)'; return w }
      if (a.kind === 'tag') {
        w.real = { ...w.real, tags: { ...w.real.tags, 'cost-center': '1234' } }
        w.output = '# Someone adds a tag in the AWS console:\n#   cost-center = 1234'
      } else {
        w.real = { ...w.real, versioning: w.real.versioning === 'Enabled' ? 'Suspended' : 'Enabled' }
        w.output = '$ aws s3api put-bucket-versioning --bucket ' + w.real.name + ` --versioning-configuration Status=${w.real.versioning}`
      }
      w.title = 'Drift: reality changed behind Terraform\'s back'
      w.why = 'The state file still records the old values. Nothing notices until the next plan refreshes from the provider API.'
      w.tone = 'warn'
      return w
    }
    case 'plan': {
      const p = plan(cfg, w.state, w.real)
      w.output = render(p, 'plan').join('\n')
      w.title = p.text.length ? `Plan: ${p.add} to add, ${p.change} to change, ${p.destroy} to destroy` : 'No changes'
      w.why = p.drift.length
        ? 'Refresh read the real bucket, found drift, and the plan proposes to put it back to what the configuration says.'
        : p.destroy
          ? 'A bucket name cannot be changed in place, so Terraform must destroy and recreate it (and the versioning resource that references it). Read plans carefully: this would delete data.'
          : p.text.length
            ? 'plan is read-only: it refreshes, diffs desired vs actual, and shows the actions apply would take.'
            : 'Desired, recorded and real state all agree.'
      w.tone = p.destroy ? 'err' : p.drift.length ? 'warn' : p.text.length ? undefined : 'ok'
      return w
    }
    case 'apply': {
      const p = plan(cfg, w.state, w.real)
      const out = render(p, 'apply')
      if (p.text.length) {
        out.push('', 'Do you want to perform these actions?', '  Enter a value: yes', '')
        if (p.destroy) out.push(`aws_s3_bucket_versioning.assets: Destroying... [id=${w.real!.name}]`, `aws_s3_bucket.assets: Destroying... [id=${w.real!.name}]`)
        if (p.add) out.push('aws_s3_bucket.assets: Creating...', `aws_s3_bucket.assets: Creation complete after 2s [id=${cfg.name}]`, 'aws_s3_bucket_versioning.assets: Creating...', `aws_s3_bucket_versioning.assets: Creation complete after 1s [id=${cfg.name}]`)
        if (p.change) out.push(`aws_s3_bucket.assets: Modifying... [id=${cfg.name}]`, `aws_s3_bucket.assets: Modifications complete after 1s [id=${cfg.name}]`)
        out.push('Releasing state lock. This may take a few moments...', '', `Apply complete! Resources: ${p.add} added, ${p.change} changed, ${p.destroy} destroyed.`)
        w.serial++
      }
      w.output = out.join('\n')
      w.real = { ...cfg, tags: { ...cfg.tags } }
      w.state = { ...cfg, tags: { ...cfg.tags } }
      w.title = p.text.length ? 'Applied' : 'Apply: nothing to do'
      w.why = p.text.length ? 'apply calls the provider\'s API to make reality match the configuration, then writes the result to the state file (serial +1) under a lock so two applies cannot race.' : 'Applying is idempotent: running it again with no changes does nothing.'
      w.tone = 'ok'
      return w
    }
  }
}

const TOUR: Action[] = [
  { t: 'plan' }, { t: 'apply' }, { t: 'plan' },
  { t: 'edit', key: 'owner', on: true }, { t: 'plan' }, { t: 'apply' },
  { t: 'drift', kind: 'versioning' }, { t: 'plan' }, { t: 'apply' },
  { t: 'edit', key: 'rename', on: true }, { t: 'plan' },
]

function stateJson(w: World) {
  if (!w.state) return '{\n  "version": 4,\n  "terraform_version": "1.17.3",\n  "serial": 0,\n  "resources": []\n}'
  const s = w.state
  const tags = Object.entries(s.tags).map(([k, v]) => `              "${k}": "${v}"`).join(',\n')
  return `{
  "version": 4,
  "terraform_version": "1.17.3",
  "serial": ${w.serial},
  "lineage": "8a1c2f4e-…",
  "resources": [
    {
      "mode": "managed",
      "type": "aws_s3_bucket",
      "name": "assets",
      "provider": "provider[\\"registry.terraform.io/hashicorp/aws\\"]",
      "instances": [
        {
          "attributes": {
            "arn": "arn:aws:s3:::${s.name}",
            "bucket": "${s.name}",
            "id": "${s.name}",
            "tags": {
${tags}
            },
            "…": "…"
          }
        }
      ]
    },
    {
      "mode": "managed",
      "type": "aws_s3_bucket_versioning",
      "name": "assets",
      "instances": [
        {
          "attributes": {
            "bucket": "${s.name}",
            "versioning_configuration": [{ "status": "${s.versioning}" }],
            "…": "…"
          }
        }
      ]
    }
  ]
}`
}

function BucketCard({ label, b, compare, kind }: { label: string; b: Bucket | null; compare?: Bucket | null; kind: 'config' | 'state' | 'workload' }) {
  const diff = (k: keyof Bucket) => compare !== undefined && b && compare && JSON.stringify(b[k]) !== JSON.stringify(compare[k])
  const row = (k: keyof Bucket, label2: string, v: string) => (
    <li className={cx('flex flex-wrap items-baseline gap-1', diff(k) && 'font-semibold text-ink')}>
      <span className="text-ink-3">{label2}</span>
      <span className="break-all font-mono text-[11px]" style={noLig}>{v}</span>
      {diff(k) && <Tag tone="warn" icon="≠">differs from desired</Tag>}
    </li>
  )
  return (
    <Region label={label} tone={kind}>
      {b ? (
        <ul className="space-y-1 text-xs text-ink-2">
          {row('name', 'bucket', b.name)}
          {row('tags', 'tags', Object.entries(b.tags).map(([k, v]) => `${k}=${v}`).join(', '))}
          {row('versioning', 'versioning', b.versioning)}
        </ul>
      ) : (
        <p className="text-xs text-ink-3">(nothing)</p>
      )}
    </Region>
  )
}

export default function Iac() {
  const [mode, setMode] = useState<'tour' | 'free'>('tour')
  const [free, setFree] = useState<Action[]>([])
  const st = useStepper(TOUR.length + 1, 1800)
  const actions = mode === 'tour' ? TOUR.slice(0, st.index) : free
  const w = useMemo(() => actions.reduce(apply, initial()), [actions])
  const cfg = desired(w.edits)
  const act = (a: Action) => {
    if (mode === 'tour') { setFree([...TOUR.slice(0, st.index), a]); setMode('free'); st.setPlaying(false) }
    else setFree((f) => [...f, a])
  }
  const code = hcl(w.edits)
  const base = mainTf.split('\n')
  const marks = code.split('\n').flatMap((l, i) => (!base.includes(l) ? [i + 1] : []))

  return (
    <Scenario
      title="Infrastructure as Code: plan, apply, state and drift"
      intro={<>With IaC you <b>declare</b> the infrastructure you want in versioned files. Terraform compares three things: the <b>configuration</b> (desired), the <b>state file</b> (what it last created) and the <b>real resources</b> (refreshed from the cloud API), and proposes the minimal set of actions.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Seg label="Mode" value={mode} onChange={(m) => { setMode(m); if (m === 'free' && free.length === 0) setFree(TOUR.slice(0, st.index)) }} options={[{ value: 'tour', label: 'Guided tour' }, { value: 'free', label: 'Free play' }]} />
            {mode === 'tour' ? <StepControls s={st} label="Tour steps" /> : <Btn onClick={() => setFree([])}>⟲ Reset</Btn>}
          </ControlBar>
          <ControlBar>
            <Btn variant="primary" onClick={() => act({ t: 'plan' })}>terraform plan</Btn>
            <Btn onClick={() => act({ t: 'apply' })}>terraform apply</Btn>
            <Btn variant="danger" onClick={() => act({ t: 'drift', kind: 'versioning' })} disabled={!w.real}>console: toggle versioning</Btn>
            <Btn variant="danger" onClick={() => act({ t: 'drift', kind: 'tag' })} disabled={!w.real || 'cost-center' in w.real.tags}>console: add a tag</Btn>
          </ControlBar>
          <ControlBar>
            <span className="text-xs font-medium text-ink-3">Edit main.tf:</span>
            <Toggle label={<>add tag <code className="font-mono text-xs">owner</code></>} checked={w.edits.owner} onChange={(on) => act({ t: 'edit', key: 'owner', on })} />
            <Toggle label="rename the bucket" checked={w.edits.rename} onChange={(on) => act({ t: 'edit', key: 'rename', on })} />
            <Toggle label={<>versioning <code className="font-mono text-xs">Suspended</code></>} checked={w.edits.suspend} onChange={(on) => act({ t: 'edit', key: 'suspend', on })} />
          </ControlBar>
        </div>
      }
      main={
        <>
          <Narration title={w.title} tone={w.tone}>{w.why}</Narration>
          <div className="grid gap-2 @lg:grid-cols-3">
            <BucketCard label="1 · Configuration (desired)" b={cfg} kind="config" />
            <BucketCard label={`2 · State file (serial ${w.serial})`} b={w.state} compare={cfg} kind="state" />
            <BucketCard label="3 · Real cloud resources" b={w.real} compare={cfg} kind="workload" />
          </div>
          <ConfigPanel label="Terminal" files={[{ name: 'terminal', lang: 'shell', code: w.output, note: 'Plan text follows Terraform\'s format, abridged (computed attributes hidden).' }]} />
        </>
      }
      side={
        <ConfigPanel
          label="Terraform files"
          files={[
            { name: 'main.tf', lang: 'hcl', code, mark: marks, note: 'Highlighted: your edits. The S3 backend stores state remotely; use_lockfile (Terraform ≥ 1.10) locks it during apply.' },
            { name: 'terraform.tfstate', lang: 'json', code: stateJson(w), note: 'Abridged. Real state contains every attribute (including secrets in plain text), so store it in a protected remote backend, never in git.' },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'config', label: 'desired (code)' }, { kind: 'state', label: 'recorded (state)' }, { kind: 'workload', label: 'actual (cloud)' }]} />}
      guide={[
        { try: 'Play the tour to step 3 (plan, apply, plan).', observe: 'First plan: 2 to add. After apply, state and reality match the config, and the next plan says "No changes".', why: 'Declarative: you describe the end state, Terraform works out the actions. Re-running is safe (idempotent).' },
        { try: 'Free play: tick "add tag owner", then plan.', observe: 'An in-place update (~) touching only tags/tags_all.', why: 'Terraform diffs attribute by attribute and does the smallest change the provider allows.' },
        { try: 'Click "console: toggle versioning" and plan.', observe: '"Objects have changed outside of Terraform", then a plan to set it back to Enabled.', why: 'Drift detection comes from refresh: Terraform reads real resources before diffing. Fix drift by applying, or change the config if the manual change was intended.' },
        { try: 'Tick "rename the bucket" and plan.', observe: '-/+ must be replaced, 2 to destroy. The narration turns red.', why: 'Some attributes cannot change in place (# forces replacement). Always read the plan before apply; in CI, save it with -out and apply exactly that plan.' },
      ]}
      assumptions={
        <ul>
          <li>Terraform 1.17 with the hashicorp/aws provider v6. Output is abridged and attribute lists are shortened; real plans show more computed attributes.</li>
          <li>Destroying a bucket that still contains objects fails unless <code>force_destroy = true</code>; the model ignores bucket contents.</li>
          <li>The <code>-refresh-only</code> mode (accept drift into state without changing resources), workspaces, modules and <code>import</code> blocks are not modelled.</li>
          <li>State locking uses the S3 backend's native lock file (<code>use_lockfile = true</code>); older setups used a DynamoDB table.</li>
          <li>OpenTofu, Pulumi, CloudFormation and Crossplane follow the same desired-vs-actual idea with different tooling.</li>
        </ul>
      }
      docs={[
        { label: 'Terraform: core workflow', url: 'https://developer.hashicorp.com/terraform/intro/core-workflow' },
        { label: 'terraform plan', url: 'https://developer.hashicorp.com/terraform/cli/commands/plan' },
        { label: 'terraform apply', url: 'https://developer.hashicorp.com/terraform/cli/commands/apply' },
        { label: 'Terraform state', url: 'https://developer.hashicorp.com/terraform/language/state' },
        { label: 'S3 backend (use_lockfile)', url: 'https://developer.hashicorp.com/terraform/language/backend/s3' },
        { label: 'Refresh-only mode and drift', url: 'https://developer.hashicorp.com/terraform/tutorials/state/refresh' },
        { label: 'aws_s3_bucket_versioning', url: 'https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_versioning' },
      ]}
    />
  )
}
