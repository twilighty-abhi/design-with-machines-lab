/**
 * Validates every config snippet in the course with the real tool for its kind.
 *
 *   node scripts/validate-snippets.ts               # validate everything
 *   node scripts/validate-snippets.ts b6-           # only snippets whose id contains "b6-"
 *   node scripts/validate-snippets.ts --list        # list snippets and their kinds, run nothing
 *   node scripts/validate-snippets.ts --online      # also check GitHub Action refs and inputs
 *                                                   # against each action's real action.yml
 *
 * Sources:
 *  - fenced blocks in every string of the lessons, projects, challenges, glossary and reference
 *    (the data src/content/index.ts loads), and the `right` code of common mistakes;
 *  - lab data: the files in src/labs/cloud/snippets, top-level string constants of the cloud
 *    lab scenarios that look like config, and the generators listed in LAB_GENERATORS below.
 *
 * Skipped on purpose: `wrong` mistake code and quiz code (often deliberately broken), and
 * shell / SQL / Go / protobuf blocks (Go is checked by verify-content).
 *
 * Fragments: a block that is deliberately partial (a container spec, one job, a single
 * Dockerfile stage) is marked in its fence info string, e.g. ```yaml fragment. Fragments are
 * still checked: Kubernetes and Actions fragments are wrapped into a minimal complete document,
 * Dockerfile fragments skip the stage-order rules, HCL fragments get `terraform fmt` only.
 * A block that looks partial but is not marked is reported as an error. See docs/CONTENT-GUIDE.md.
 *
 * Tools (found on PATH; a missing tool is reported and its checks are skipped):
 *   kubeconform, actionlint (+ shellcheck), hadolint, terraform, nginx, caddy, promtool,
 *   otelcol, docker (only `docker compose config`, no daemon needed), yamllint, nft.
 * Exit code 1 if any snippet is invalid.
 */
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks, stripTypeScriptTypes } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { challenges, glossary, lessonList, projects, reference } from '../src/content/index.ts'

const here = dirname(fileURLToPath(import.meta.url))
const web = resolve(here, '..')
// schema and provider caches (the AWS provider alone is ~800 MB); override with SNIPPETS_CACHE
const cacheDir = process.env.SNIPPETS_CACHE ?? resolve(here, '../../.cache/snippets')
const K8S_VERSION = '1.38.0'
const CRD_SCHEMAS = 'https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json'

const args = process.argv.slice(2)
const online = args.includes('--online')
const listOnly = args.includes('--list')
const filter = args.find((a) => !a.startsWith('--')) ?? ''

// ----- snippets ---------------------------------------------------------------

type Kind =
  | 'kubernetes' | 'actions' | 'compose' | 'dockerfile' | 'terraform' | 'nginx' | 'caddy'
  | 'prometheus-rules' | 'otel-collector' | 'dependabot' | 'openapi' | 'buf' | 'kustomize'
  | 'yaml' | 'json' | 'ini' | 'nftables' | 'toml'

interface Snippet {
  id: string
  lang: string
  kind: Kind
  fragment: boolean
  /** The fence was not marked as a fragment but the code is partial. */
  unmarkedFragment?: string
  code: string
}

const CONFIG_LANGS = new Set(['yaml', 'yml', 'dockerfile', 'hcl', 'terraform', 'tf', 'nginx', 'caddy', 'caddyfile', 'json', 'ini', 'toml', 'nft'])

const topKeys = (code: string) => [...code.matchAll(/^([A-Za-z_][\w.-]*):/gm)].map((m) => m[1])
const has = (code: string, key: string) => new RegExp(`^${key}:`, 'm').test(code)

const K8S_CONTAINER_KEYS = new Set(['name', 'image', 'command', 'args', 'env', 'envFrom', 'ports', 'resources', 'lifecycle', 'livenessProbe', 'readinessProbe', 'startupProbe', 'volumeMounts', 'securityContext', 'workingDir', 'imagePullPolicy'])
const K8S_POD_SPEC_KEYS = new Set(['containers', 'initContainers', 'volumes', 'terminationGracePeriodSeconds', 'securityContext', 'serviceAccountName', 'nodeSelector', 'affinity', 'tolerations', 'restartPolicy'])
const ACTIONS_JOB_KEYS = new Set(['runs-on', 'steps', 'needs', 'services', 'env', 'strategy', 'permissions', 'environment', 'container', 'if', 'outputs'])

/** How a YAML fragment is wrapped into a complete document, or undefined if it isn't a known shape. */
type Wrap = { kind: 'kubernetes' | 'actions'; wrap: (code: string) => string }

const indent = (code: string, n: number) => code.split('\n').map((l) => (l.trim() ? ' '.repeat(n) + l : l)).join('\n')

function yamlFragmentWrap(code: string): Wrap | undefined {
  const keys = topKeys(code)
  const firstItem = /^- /m.test(code) && !keys.length
  if (keys.length === 1 && keys[0] === 'spec')
    return { kind: 'kubernetes', wrap: (c) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: fragment\n${c}` }
  if (keys.length && keys.every((k) => K8S_POD_SPEC_KEYS.has(k)))
    return { kind: 'kubernetes', wrap: (c) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: fragment\nspec:\n${indent(c, 2)}` }
  if (keys.length && keys.every((k) => K8S_CONTAINER_KEYS.has(k)) && !keys.includes('steps'))
    return {
      kind: 'kubernetes',
      wrap: (c) => `apiVersion: v1\nkind: Pod\nmetadata:\n  name: fragment\nspec:\n  containers:\n    - ${keys.includes('name') ? '' : 'name: fragment\n      '}${keys.includes('image') ? '' : 'image: registry.example.com/fragment:1.0.0\n      '}${indent(c, 6).trimStart()}`,
    }
  if (keys.includes('jobs') && !keys.includes('on')) return { kind: 'actions', wrap: (c) => `on: push\n${c}` }
  // one or more jobs: `name:` keys whose children are job keys
  if (keys.length && keys.every((k) => new RegExp(`^${k}:\\s*\\n(?:\\s*#.*\\n)*  (${[...ACTIONS_JOB_KEYS].join('|')}):`, 'm').test(code)))
    return { kind: 'actions', wrap: (c) => `on: push\njobs:\n${indent(c, 2)}` }
  if (keys.length && keys.every((k) => ACTIONS_JOB_KEYS.has(k)))
    return { kind: 'actions', wrap: (c) => `on: push\njobs:\n  fragment:\n${keys.includes('runs-on') ? '' : '    runs-on: ubuntu-latest\n'}${indent(c, 4)}` }
  if (firstItem && /^- (uses|run|name|id):/m.test(code))
    return { kind: 'actions', wrap: (c) => `on: push\njobs:\n  fragment:\n    runs-on: ubuntu-latest\n    steps:\n${indent(c, 6)}` }
  return undefined
}

function classifyYaml(code: string): Kind | undefined {
  if (has(code, 'apiVersion') && has(code, 'kind')) return 'kubernetes'
  if (has(code, 'on') && has(code, 'jobs')) return 'actions'
  if (has(code, 'services') && topKeys(code).every((k) => ['services', 'volumes', 'networks', 'configs', 'secrets', 'name', 'version', 'include'].includes(k) || k.startsWith('x-'))) return 'compose'
  if (has(code, 'groups') && /^\s+rules:/m.test(code)) return 'prometheus-rules'
  if (has(code, 'receivers') && has(code, 'service')) return 'otel-collector'
  if (/^version: 2\s*$/m.test(code) && has(code, 'updates')) return 'dependabot'
  if (has(code, 'openapi')) return 'openapi'
  if (/^version: v[12]\s*$/m.test(code)) return 'buf'
  if (topKeys(code).every((k) => ['resources', 'images', 'patches', 'namespace', 'namePrefix', 'nameSuffix', 'labels', 'configMapGenerator', 'secretGenerator', 'components'].includes(k)) && topKeys(code).length) return 'kustomize'
  return undefined
}

/** Classify by fence language and content; null = not a config snippet. */
function classify(lang: string, code: string, fragment: boolean): Omit<Snippet, 'id' | 'code'> | null {
  const l = lang.toLowerCase()
  if (l === 'dockerfile' || (/^\s*FROM\s+\S/m.test(code) && /^(FROM|RUN|COPY|ENTRYPOINT|CMD|WORKDIR)\s/m.test(code) && !/^\s*(SELECT|WITH)\b/im.test(code))) {
    const partial = dockerfilePartial(code)
    return { lang: l || 'dockerfile', kind: 'dockerfile', fragment, unmarkedFragment: !fragment && partial ? partial : undefined }
  }
  if (['hcl', 'terraform', 'tf'].includes(l) || /^(resource|module|terraform|provider|variable|output|moved)\s+("|\{)/m.test(code)) {
    const partial = /source\s*=\s*"\.\.?\//.test(code) ? 'uses a local module that is not part of the snippet' : undefined
    return { lang: l || 'hcl', kind: 'terraform', fragment, unmarkedFragment: !fragment && partial ? partial : undefined }
  }
  if (l === 'nginx') return { lang: l, kind: 'nginx', fragment }
  if (l === 'caddy' || l === 'caddyfile') return { lang: l, kind: 'caddy', fragment }
  if (l === 'json') return { lang: l, kind: 'json', fragment }
  if (l === 'ini') return { lang: l, kind: 'ini', fragment }
  if (l === 'toml') return { lang: l, kind: 'toml', fragment }
  if (l === 'nft') return { lang: l, kind: 'nftables', fragment }
  if (l === 'yaml' || l === 'yml' || (!l && (/^(apiVersion|kind|on|jobs|services|groups|receivers):/m.test(code) || /^- (uses|run):/m.test(code)))) {
    const k = classifyYaml(code)
    if (k === 'actions') {
      const partial = actionsPartial(code)
      return { lang: l || 'yaml', kind: k, fragment, unmarkedFragment: !fragment && partial ? partial : undefined }
    }
    if (k && !fragment) return { lang: l || 'yaml', kind: k, fragment }
    const w = yamlFragmentWrap(code)
    if (w) return { lang: l || 'yaml', kind: w.kind, fragment, unmarkedFragment: fragment ? undefined : `looks like a partial ${w.kind === 'kubernetes' ? 'Kubernetes object' : 'GitHub Actions workflow'}` }
    return { lang: l || 'yaml', kind: k ?? 'yaml', fragment }
  }
  return null
}

/** Why a workflow with on: and jobs: is partial: a job without steps (or a reusable-workflow `uses:`). */
function actionsPartial(code: string): string | undefined {
  const jobs = /^jobs:\s*\n([\s\S]*?)(?=^\S|$(?![\s\S]))/m.exec(code)?.[1] ?? ''
  const blocks = jobs.split(/^(?=  [\w-]+:)/m).filter((b) => /^  [\w-]+:/.test(b))
  for (const b of blocks) if (!/^    (steps|uses):/m.test(b)) return `job ${/^  ([\w-]+):/.exec(b)![1]} has no steps`
  return undefined
}

/** Why a Dockerfile is partial, or undefined if it is a complete Dockerfile. */
function dockerfilePartial(code: string): string | undefined {
  const instr = code.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  const first = instr[0]?.split(/\s+/)[0]?.toUpperCase()
  if (first !== 'FROM' && first !== 'ARG') return 'does not start with FROM'
  const stages = new Set([...code.matchAll(/^\s*FROM\s+(?:--\S+\s+)*\S+\s+AS\s+(\S+)/gim)].map((m) => m[1].toLowerCase()))
  for (const m of code.matchAll(/--from=(\S+)/g)) {
    const ref = m[1].toLowerCase()
    if (!stages.has(ref) && !/^\d+$/.test(ref) && !/[/:]/.test(ref)) return `COPY --from=${m[1]} names a stage that is not in the snippet`
  }
  return undefined
}

const snippets: Snippet[] = []
const skipped: Record<string, number> = {}
const bump = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1 }

/** Strip the common leading indentation (an excerpt of a nested block). */
function dedent(code: string): string {
  const ind = Math.min(...code.split('\n').filter((l) => l.trim()).map((l) => /^ */.exec(l)![0].length))
  return ind > 0 && Number.isFinite(ind) ? code.split('\n').map((l) => l.slice(ind)).join('\n') : code
}

function addSnippet(id: string, lang: string, code: string, fragment: boolean, forceFragment = false) {
  code = dedent(code)
  const c = classify(lang, code, fragment)
  if (!c) { bump(`${lang || 'untagged'} blocks (not config)`); return }
  // mistake `right` code has no fence to mark: treat partial code there as a fragment
  // (Terraform there usually refers to resources declared elsewhere in the lesson)
  if (forceFragment && (c.unmarkedFragment || c.kind === 'terraform')) { c.fragment = true; c.unmarkedFragment = undefined }
  snippets.push({ id, code, ...c })
}

/** Fenced blocks exactly as src/components/Markdown.tsx parses them: ``` at column 0. */
function fences(s: string, where: string) {
  const lines = s.replace(/\r/g, '').split('\n')
  let n = 0
  for (let i = 0; i < lines.length; i++) {
    const m = /^```(.*)$/.exec(lines[i])
    if (!m) continue
    const body: string[] = []
    let j = i + 1
    while (j < lines.length && !lines[j].startsWith('```')) body.push(lines[j++])
    i = j
    n++
    const info = m[1].trim().split(/\s+/)
    const lang = info[0] ?? ''
    if (lang && !CONFIG_LANGS.has(lang.toLowerCase())) { bump(`${lang} blocks (not config)`); continue }
    addSnippet(`${where}#${n}`, lang, body.join('\n'), info.slice(1).includes('fragment'))
  }
}

function walk(v: unknown, path: string) {
  if (typeof v === 'string') { if (v.includes('```')) fences(v, path) }
  else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`))
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (k === 'wrong' || (k === 'code' && /quiz\[\d+\]$/.test(path))) {
        if (typeof x === 'string' && classify('', x, false)) bump('mistake `wrong` / quiz code (deliberately flawed)')
        continue
      }
      if (k === 'right' && typeof x === 'string' && /mistakes\[\d+\]$/.test(path)) { addSnippet(`${path}.right`, '', x, false, true); continue }
      walk(x, `${path}.${k}`)
    }
  }
}

for (const l of lessonList) walk(l, l.id)
walk(projects, 'projects')
walk(challenges, 'challenges')
walk(glossary, 'glossary')
walk(reference, 'reference')

// ----- lab data ---------------------------------------------------------------

const labDir = join(web, 'src/labs/cloud')
const fileLang: Record<string, string> = { Dockerfile: 'dockerfile', Caddyfile: 'caddy', 'nginx.conf': 'nginx', 'main.tf': 'hcl' }
for (const f of readdirSync(join(labDir, 'snippets')).sort()) {
  const lang = fileLang[f] ?? (/\.ya?ml$/.test(f) ? 'yaml' : '')
  if (!lang) { bump('lab snippet files (not config)'); continue }
  // nginx.conf is a server-block excerpt (the lab says it goes inside http { }): the wrapper adds that
  addSnippet(`labs/cloud/snippets/${f}`, lang, readFileSync(join(labDir, 'snippets', f), 'utf8'), false)
}

// `?raw` imports (snip.ts) resolve to the file text, as in Vite.
registerHooks({
  resolve(spec, ctx, next) {
    if (!spec.endsWith('?raw')) return next(spec, ctx)
    const r = next(spec.slice(0, -4), ctx)
    return { ...r, url: r.url + '?raw', format: 'module', shortCircuit: true }
  },
  load(url, ctx, next) {
    if (!url.endsWith('?raw')) return next(url, ctx)
    return { format: 'module', source: 'export default ' + JSON.stringify(readFileSync(fileURLToPath(url.slice(0, -4)), 'utf8')), shortCircuit: true }
  },
})

type LabModule = Record<string, unknown>

/**
 * Loads the top-level declarations of a scenario .tsx without React: statements that contain
 * JSX are dropped, imports of .ts modules are kept, types are stripped. Enough to evaluate
 * the module-level config strings and the pure functions that generate them.
 */
async function loadTopLevel(file: string): Promise<LabModule> {
  const src = readFileSync(file, 'utf8')
  const pieces = src.split(/\n(?=(?:export\s+)?(?:const|let|function|type|interface|import|class|enum)\b)/)
  const stmts: string[] = []
  let acc = ''
  for (const p of pieces) {
    acc = acc ? acc + '\n' + p : p
    if ((acc.match(/(?<!\\)`/g) ?? []).length % 2 === 0) { stmts.push(acc); acc = '' }
  }
  if (acc) stmts.push(acc)
  const keep: string[] = []
  const names: string[] = []
  for (let s of stmts) {
    if (/^import\b/.test(s)) {
      const m = /from\s+'(\.[^']+\.ts)'/.exec(s)
      if (m && !/^import\s+type\b/.test(s)) keep.push(s.replace(m[1], pathToFileURL(resolve(dirname(file), m[1])).href))
      continue
    }
    if (/<\/|\/>|<>/.test(s)) continue
    s = s.replace(/^export\s+(default\s+)?/, '')
    const n = /^(?:const|let|function)\s+([A-Za-z_$][\w$]*)/.exec(s)
    if (n) names.push(n[1])
    keep.push(s)
  }
  const code = stripTypeScriptTypes(keep.join('\n') + `\nexport { ${names.join(', ')} }\n`)
  return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64')) as Promise<LabModule>
}

type Gen = (m: LabModule, snip: LabModule) => [string, string, string][] // [name, lang, code]
const fn = (m: LabModule, name: string) => m[name] as (...a: unknown[]) => string

/** Config generated at runtime by the labs, with representative inputs. Keep in step with the scenarios. */
const LAB_GENERATORS: Record<string, Gen> = {
  'DeploymentRollout.tsx': (m) => [
    ...(['blue', 'green'] as const).map((c): [string, string, string] => [`BG_SVC(${c})`, 'yaml', fn(m, 'BG_SVC')(c)]),
    ...[0, 10, 100].map((w): [string, string, string] => [`HTTPROUTE(${w})`, 'yaml', fn(m, 'HTTPROUTE')(w)]),
  ],
  'Services.tsx': (m) => [
    ...['ClusterIP', 'NodePort', 'LoadBalancer'].map((t): [string, string, string] => [`svcYaml(${t})`, 'yaml', fn(m, 'svcYaml')(t)]),
    ['sliceYaml(pods)', 'yaml', fn(m, 'sliceYaml')([
      { app: 'hello', ip: '10.244.1.7', ready: true, node: 'node-a', name: 'hello-7c9d-abcde' },
      { app: 'hello', ip: '10.244.2.9', ready: false, node: 'node-b', name: 'hello-7c9d-fghij' },
    ])],
    ['sliceYaml([])', 'yaml', fn(m, 'sliceYaml')([])],
  ],
  'Iac.tsx': (m) => {
    const out: [string, string, string][] = []
    for (let b = 0; b < 8; b++) {
      const e = { rename: !!(b & 1), owner: !!(b & 2), suspend: !!(b & 4) }
      out.push([`hcl(${JSON.stringify(e)})`, 'hcl', fn(m, 'hcl')(e)])
    }
    return out
  },
  // Ingress.tsx switches pathType inside the component: ingressYaml.replace('pathType: Prefix', 'pathType: Exact')
  'Ingress.tsx': (_m, snip) => [['ingressYaml (Exact)', 'yaml', (snip.ingressYaml as string).replace('pathType: Prefix', 'pathType: Exact')]],
}

const scenarioDir = join(labDir, 'scenarios')
const snipMod = (await import(pathToFileURL(join(labDir, 'snip.ts')).href)) as LabModule
for (const f of readdirSync(scenarioDir).filter((f) => f.endsWith('.tsx')).sort()) {
  let m: LabModule
  try { m = await loadTopLevel(join(scenarioDir, f)) } catch (e) {
    console.error(`FAIL  labs/cloud/scenarios/${f}: could not load top-level declarations: ${String(e).split('\n')[0]}`)
    process.exitCode = 1
    continue
  }
  for (const [name, v] of Object.entries(m)) {
    if (typeof v !== 'string' || !/^[A-Z][A-Z0-9_]*$/.test(name)) continue
    const lang = classifyYaml(v) ? 'yaml' : ''
    if (lang) addSnippet(`labs/cloud/scenarios/${f}:${name}`, lang, v, false)
  }
  const gen = LAB_GENERATORS[f]
  if (gen) for (const [name, lang, code] of gen(m, snipMod)) addSnippet(`labs/cloud/scenarios/${f}:${name}`, lang, code, false)
}

// ----- tools ------------------------------------------------------------------

const which = (cmd: string) => (process.env.PATH ?? '').split(delimiter).map((d) => join(d, cmd)).find((p) => existsSync(p))

type Res = { code: number; out: string }
function run(cmd: string, argv: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv; timeout?: number; input?: string } = {}): Promise<Res> {
  return new Promise((res) => {
    const p = execFile(cmd, argv, { cwd: opts.cwd, env: { ...process.env, ...opts.env }, timeout: opts.timeout ?? 120_000, maxBuffer: 16 << 20 }, (err, stdout, stderr) => {
      res({ code: err ? (typeof (err as { code?: unknown }).code === 'number' ? (err as { code: number }).code : 1) : 0, out: (stdout + stderr).trim() })
    })
    if (opts.input !== undefined) p.stdin?.end(opts.input)
  })
}

const tools: Record<string, string | undefined> = {}
for (const t of ['kubeconform', 'actionlint', 'shellcheck', 'hadolint', 'terraform', 'nginx', 'caddy', 'promtool', 'otelcol', 'docker', 'yamllint', 'nft', 'openssl']) tools[t] = which(t)

async function toolVersion(t: string): Promise<string> {
  const p = tools[t]
  if (!p) return 'not found'
  const a: Record<string, string[]> = { kubeconform: ['-v'], nginx: ['-v'], docker: ['compose', 'version', '--short'], caddy: ['version'], openssl: ['version'], terraform: ['version'], otelcol: ['--version'] }
  const r = await run(p, a[t] ?? ['--version'])
  return r.out.split('\n').find((l) => /\d/.test(l))?.trim() ?? r.out.split('\n')[0]
}

// ----- checks -----------------------------------------------------------------

type Outcome = { status: 'ok' | 'fail' | 'skip'; detail: string; checks: string[] }

const tmpRoot = mkdtempSync(join(process.env.SNIPPETS_TMPDIR ?? tmpdir(), 'snippets-'))
mkdirSync(cacheDir, { recursive: true })
let seq = 0
const workdir = () => { const d = join(tmpRoot, String(++seq)); mkdirSync(d, { recursive: true }); return d }

const YAMLLINT_CONFIG = JSON.stringify({
  extends: 'default',
  rules: {
    'document-start': 'disable', 'line-length': 'disable', comments: { 'min-spaces-from-content': 1 }, 'comments-indentation': 'disable',
    truthy: { 'check-keys': false }, indentation: { spaces: 'consistent', 'indent-sequences': 'whatever' }, 'new-line-at-end-of-file': 'disable',
    'trailing-spaces': 'enable', 'key-duplicates': 'enable', braces: { 'max-spaces-inside': 1 }, brackets: { 'max-spaces-inside': 1 },
  },
})

async function yamllint(code: string): Promise<Res | null> {
  if (!tools.yamllint) return null
  const r = await run(tools.yamllint, ['-f', 'parsable', '-d', YAMLLINT_CONFIG, '-'], { input: code.endsWith('\n') ? code : code + '\n' })
  return r
}

async function kubeconform(code: string): Promise<Res | null> {
  if (!tools.kubeconform) return null
  const d = workdir()
  writeFileSync(join(d, 'm.yaml'), code)
  const cache = join(cacheDir, 'kubeconform')
  mkdirSync(cache, { recursive: true })
  return run(tools.kubeconform, ['-strict', '-summary', '-kubernetes-version', K8S_VERSION, '-cache', cache, '-schema-location', 'default', '-schema-location', CRD_SCHEMAS, join(d, 'm.yaml')])
}

/** owner/repo[/path]@ref → raw action.yml text, cached per run. */
const actionMeta = new Map<string, Promise<string | null>>()
function fetchAction(uses: string): Promise<string | null> {
  if (!actionMeta.has(uses))
    actionMeta.set(uses, (async () => {
      const [repoPath, ref] = uses.split('@')
      const [owner, repo, ...rest] = repoPath.split('/')
      for (const f of ['action.yml', 'action.yaml']) {
        const url = `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${[...rest, f].join('/')}`
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(20_000) })
          if (r.ok) return await r.text()
        } catch { /* network error: treated as not found below */ }
      }
      return null
    })())
  return actionMeta.get(uses)!
}

async function actionlint(code: string, fragment: boolean): Promise<{ res: Res | null; notes: string[] }> {
  if (!tools.actionlint) return { res: null, notes: [] }
  const d = workdir()
  mkdirSync(join(d, '.git'))
  mkdirSync(join(d, '.github/workflows'), { recursive: true })
  const notes: string[] = []
  let wf = code
  if (online) {
    // Replace each remote action with a local copy of its real action.yml, so actionlint checks
    // the inputs against the version the snippet names (its built-in data covers older versions).
    const refs = [...new Set([...code.matchAll(/uses:\s*([\w.-]+\/[\w./-]+@[\w.-]+)/g)].map((m) => m[1]))]
    for (const u of refs) {
      const meta = await fetchAction(u)
      if (!meta) { notes.push(`${u}: no action.yml at that ref (does the version exist?)`); continue }
      const local = `./.actions/${u.replace(/[@/]/g, '_')}`
      mkdirSync(join(d, local), { recursive: true })
      writeFileSync(join(d, local, 'action.yml'), meta)
      wf = wf.split(u).join(local)
    }
  }
  writeFileSync(join(d, '.github/workflows/snippet.yml'), wf)
  // shellcheck info/style notes (e.g. SC2035 on `sha256sum *`) are not errors
  const r = await run(tools.actionlint, ['-no-color', '-oneline', '.github/workflows/snippet.yml'], { cwd: d, env: { SHELLCHECK_OPTS: '--severity=warning' } })
  // the downloaded action.yml points at JavaScript files we did not download
  const lines = r.out.split('\n').filter((l) => l && !/does not exist in ".*\.actions\/.*it is specified at "(main|pre|post)" key/.test(l))
    // a fragment may elide required keys (a job body shown as `image: ...`, a service's image)
    .filter((l) => !(fragment && /"[\w-]+" (section )?is missing in /.test(l)))
  if (notes.length) return { res: { code: 1, out: [...notes, ...lines].join('\n') }, notes }
  return { res: { code: lines.length ? 1 : 0, out: lines.join('\n') }, notes }
}

async function hadolint(code: string, fragment: boolean): Promise<Res | null> {
  if (!tools.hadolint) return null
  // DL3022: COPY --from an alias the fragment doesn't show; DL3061: fragment doesn't start with FROM.
  const ignore = fragment ? ['--ignore', 'DL3022', '--ignore', 'DL3061'] : []
  return run(tools.hadolint, ['--no-color', '--failure-threshold', 'warning', ...ignore, '-'], { input: code + '\n' })
}

async function terraform(code: string, fragment: boolean | 'fmt-only'): Promise<Res[]> {
  if (!tools.terraform) return []
  const d = workdir()
  writeFileSync(join(d, 'main.tf'), code.endsWith('\n') ? code : code + '\n')
  const env = {
    TF_IN_AUTOMATION: '1',
    TF_PLUGIN_CACHE_DIR: join(cacheDir, 'terraform-plugins'),
    TF_PLUGIN_CACHE_MAY_BREAK_DEPENDENCY_LOCK_FILE: 'true',
    CHECKPOINT_DISABLE: '1',
  }
  mkdirSync(env.TF_PLUGIN_CACHE_DIR, { recursive: true })
  const out: Res[] = []
  const fmt = await run(tools.terraform, ['fmt', '-check', '-diff', '-no-color'], { cwd: d, env })
  out.push({ code: fmt.code, out: fmt.code ? 'terraform fmt -check:\n' + fmt.out : '' })
  if (fragment === 'fmt-only') return out
  const init = await run(tools.terraform, ['init', '-backend=false', '-input=false', '-no-color'], { cwd: d, env, timeout: 600_000 })
  if (init.code) { out.push({ code: init.code, out: 'terraform init:\n' + init.out }); return out }
  const v = await run(tools.terraform, ['validate', '-no-color'], { cwd: d, env, timeout: 300_000 })
  // a fragment may refer to resources and variables declared elsewhere
  const errors = v.out.split(/\n(?=Error: )/).filter((e) => e.startsWith('Error: '))
  const real = fragment ? errors.filter((e) => !/^Error: Reference to undeclared (resource|input variable|local value)/.test(e)) : errors
  out.push({ code: v.code && (real.length || !fragment) ? v.code : 0, out: v.code && real.length ? 'terraform validate:\n' + real.join('\n') : '' })
  return out
}

let certs: { crt: string; key: string } | null | undefined
async function selfSigned(): Promise<{ crt: string; key: string } | null> {
  if (certs !== undefined) return certs
  certs = null
  if (!tools.openssl) return certs
  const d = workdir()
  const r = await run(tools.openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=snippet.test', '-keyout', join(d, 'key.pem'), '-out', join(d, 'crt.pem')])
  if (r.code === 0) certs = { crt: join(d, 'crt.pem'), key: join(d, 'key.pem') }
  return certs
}

async function nginx(code: string): Promise<Res | null> {
  if (!tools.nginx) return null
  const d = workdir()
  let conf = code
  // certificate paths in snippets point at files that don't exist here: use a throwaway cert
  if (/ssl_certificate/.test(conf)) {
    const c = await selfSigned()
    if (c) conf = conf.replace(/^(\s*ssl_certificate\s+)\S+;/gm, `$1${c.crt};`).replace(/^(\s*ssl_certificate_key\s+)\S+;/gm, `$1${c.key};`)
  }
  const temps = ['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi'].map((t) => `  ${t}_temp_path ${join(d, t)};`).join('\n') + `\n  access_log ${join(d, 'access.log')};`
  if (/^\s*http\s*\{/m.test(conf)) conf = conf.replace(/^(\s*http\s*\{)/m, `$1\n${temps}`)
  else if (/^\s*(server|upstream|map|log_format)\b/m.test(conf)) conf = `http {\n${temps}\n${conf}\n}`
  else conf = `http {\n${temps}\nserver {\n${conf}\n}\n}`
  // nginx -t binds the listen sockets: move privileged ports up (80 -> 20080, 443 -> 20443)
  conf = conf.replace(/^(\s*listen\s+(?:[\d.]+:|\[[^\]]*\]:)?)(\d+)\b/gm, (m, pre: string, port: string) => (Number(port) < 1024 ? pre + String(20000 + Number(port)) : m))
  if (!/^\s*events\s*\{/m.test(conf)) conf = `events {}\n${conf}`
  const mime = join(dirname(dirname(tools.nginx)), '..', 'etc/nginx/mime.types')
  if (existsSync(mime)) writeFileSync(join(d, 'mime.types'), readFileSync(mime))
  writeFileSync(join(d, 'nginx.conf'), `pid ${join(d, 'nginx.pid')};\n${conf}\n`)
  return run(tools.nginx, ['-t', '-q', '-p', d, '-c', join(d, 'nginx.conf'), '-e', 'stderr'])
}

async function check(s: Snippet): Promise<Outcome> {
  const checks: string[] = []
  const fails: string[] = []
  const ok = (name: string, r: Res | null, failText?: string) => {
    if (!r) return
    checks.push(name)
    if (r.code !== 0) fails.push(`${name}: ${failText ?? r.out}`)
  }
  if (s.unmarkedFragment) fails.push(`partial snippet (${s.unmarkedFragment}): complete it, or mark the fence \`${s.lang} fragment\``)
  const isYaml = ['kubernetes', 'actions', 'compose', 'prometheus-rules', 'otel-collector', 'dependabot', 'openapi', 'buf', 'kustomize', 'yaml'].includes(s.kind)
  if (isYaml) ok('yamllint', await yamllint(s.code))
  const wrap = (s.fragment || s.unmarkedFragment) && isYaml ? yamlFragmentWrap(s.code) : undefined
  const doc = wrap ? wrap.wrap(s.code) : s.code
  switch (s.kind) {
    case 'kubernetes': if (!(s.fragment || s.unmarkedFragment) || wrap) ok(`kubeconform (k8s ${K8S_VERSION}${wrap ? ', wrapped fragment' : ''})`, await kubeconform(doc)); break
    case 'actions': if (!(s.fragment || s.unmarkedFragment) || wrap) { const { res } = await actionlint(doc, s.fragment || !!s.unmarkedFragment); ok(`actionlint${online ? ' --online' : ''}${wrap ? ' (wrapped fragment)' : ''}`, res) } break
    case 'compose': if (tools.docker && !s.fragment) {
      const d = workdir(); writeFileSync(join(d, 'compose.yaml'), s.code)
      ok('docker compose config', await run(tools.docker, ['compose', '-f', join(d, 'compose.yaml'), 'config', '-q'], { cwd: d }))
    } break
    case 'prometheus-rules': if (tools.promtool) {
      const d = workdir(); writeFileSync(join(d, 'rules.yml'), s.code)
      ok('promtool check rules', await run(tools.promtool, ['check', 'rules', join(d, 'rules.yml')]))
    } break
    case 'otel-collector': if (tools.otelcol && !s.fragment) {
      const d = workdir(); writeFileSync(join(d, 'config.yaml'), s.code)
      ok('otelcol validate', await run(tools.otelcol, ['validate', '--config', join(d, 'config.yaml')]))
    } break
    case 'dockerfile': ok(`hadolint${s.fragment ? ' (fragment)' : ''}`, await hadolint(s.code, s.fragment || !!s.unmarkedFragment)); break
    case 'terraform': {
      const fmtOnly = /source\s*=\s*"\.\.?\//.test(s.code)
      for (const r of await terraform(s.code, fmtOnly ? 'fmt-only' : s.fragment)) ok('terraform', r)
      if (tools.terraform) checks.splice(0, checks.length, fmtOnly ? 'terraform fmt (local module: no validate)' : `terraform fmt + validate${s.fragment ? ' (fragment)' : ''}`)
      break
    }
    case 'nginx': ok('nginx -t', await nginx(s.code)); break
    case 'caddy': if (tools.caddy) {
      const d = workdir(); writeFileSync(join(d, 'Caddyfile'), s.code)
      ok('caddy validate', await run(tools.caddy, ['validate', '--adapter', 'caddyfile', '--config', join(d, 'Caddyfile')], { env: { XDG_DATA_HOME: d, XDG_CONFIG_HOME: d, HOME: d } }))
    } break
    case 'json': if (!s.fragment) {
      checks.push('JSON.parse')
      try { JSON.parse(s.code) } catch (e) {
        // JSON Lines (one value per line, e.g. a message stream) is fine too
        const lines = s.code.split('\n').filter((l) => l.trim())
        const bad = lines.findIndex((l) => { try { JSON.parse(l); return false } catch { return true } })
        if (lines.length < 2 || bad >= 0) fails.push(`JSON.parse: ${(e as Error).message}`)
        else checks[checks.length - 1] = 'JSON.parse (JSON Lines)'
      }
    } break
    case 'nftables': if (tools.nft) {
      const d = workdir(); writeFileSync(join(d, 'rules.nft'), s.code)
      const r = await run(tools.nft, ['-c', '-f', join(d, 'rules.nft')])
      if (/Operation not permitted/.test(r.out)) return { status: 'skip', detail: 'nft -c needs CAP_NET_ADMIN', checks }
      ok('nft -c', r)
    } break
    default: break
  }
  if (fails.length) return { status: 'fail', detail: fails.join('\n'), checks }
  if (!checks.length) return { status: 'skip', detail: noToolReason(s), checks }
  return { status: 'ok', detail: '', checks }
}

function noToolReason(s: Snippet): string {
  const need: Partial<Record<Kind, string>> = {
    kubernetes: 'kubeconform', actions: 'actionlint', compose: 'docker compose', 'prometheus-rules': 'promtool', 'otel-collector': 'otelcol',
    dockerfile: 'hadolint', terraform: 'terraform', nginx: 'nginx', caddy: 'caddy', nftables: 'nft',
  }
  if (s.kind === 'ini' || s.kind === 'toml') return `no validator for ${s.kind} snippets`
  if (s.fragment && ['compose', 'otel-collector', 'json'].includes(s.kind)) return 'fragment: nothing to check'
  return `${need[s.kind] ?? 'yamllint'} not found`
}

// ----- main -------------------------------------------------------------------

const selected = snippets.filter((s) => s.id.includes(filter))
if (listOnly) {
  for (const s of selected) console.log(`${s.kind.padEnd(16)} ${s.fragment ? 'fragment ' : '         '}${s.id}`)
  process.exit(0)
}

console.log(`kubernetes schemas: ${K8S_VERSION} (strict), CRDs from datreeio/CRDs-catalog${online ? '; --online: action refs checked against GitHub' : ''}`)
for (const t of Object.keys(tools)) console.log(`  ${t.padEnd(12)} ${await toolVersion(t)}`)
console.log('')

const byKind: Record<string, { ok: number; fail: number; skip: number; fragments: number }> = {}
let failures = 0
const queue = [...selected]
const results = new Map<Snippet, Outcome>()
// terraform init/validate is memory hungry: run it alone; the rest with a little parallelism
const tf = queue.filter((s) => s.kind === 'terraform')
const rest = queue.filter((s) => s.kind !== 'terraform')
await Promise.all(Array.from({ length: 4 }, async () => { for (let s = rest.shift(); s; s = rest.shift()) results.set(s, await check(s)) }))
for (const s of tf) results.set(s, await check(s))

for (const s of selected) {
  const r = results.get(s)!
  const k = (byKind[s.kind] ??= { ok: 0, fail: 0, skip: 0, fragments: 0 })
  k[r.status]++
  if (s.fragment) k.fragments++
  const tag = r.status === 'ok' ? 'ok   ' : r.status === 'fail' ? 'FAIL ' : 'skip '
  console.log(`${tag} ${s.kind.padEnd(16)} ${s.id}${s.fragment ? ' (fragment)' : ''}${r.checks.length ? '  [' + r.checks.join(', ') + ']' : ''}${r.status === 'skip' ? '  — ' + r.detail : ''}`)
  if (r.status === 'fail') {
    failures++
    console.log(r.detail.split('\n').map((l) => '        ' + l).join('\n'))
  }
}

console.log('\nsnippets by kind:')
for (const [k, v] of Object.entries(byKind).sort()) console.log(`  ${k.padEnd(16)} ${String(v.ok + v.fail + v.skip).padStart(3)} total, ${v.ok} ok, ${v.fail} failed, ${v.skip} skipped${v.fragments ? `, ${v.fragments} fragments` : ''}`)
console.log('not validated:')
for (const [k, v] of Object.entries(skipped).sort()) console.log(`  ${String(v).padStart(4)}  ${k}`)
const missing = Object.entries(tools).filter(([t, p]) => !p && t !== 'openssl').map(([t]) => t)
if (missing.length) console.log(`tools not found (their checks were skipped): ${missing.join(', ')}`)

rmSync(tmpRoot, { recursive: true, force: true })
console.log(`\n${selected.length} snippets, ${failures} invalid`)
if (failures) process.exitCode = 1
