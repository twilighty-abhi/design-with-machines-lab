import type { Scene, SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
type Over = Record<string, Partial<SceneEntity>>

const base: Record<string, SceneEntity> = {
  dev: { kind: 'user', x: -11, y: 1, label: 'Developer', sub: 'go get, git push' },
  proxy: { kind: 'storage', x: -6, y: -7, label: 'Module proxy', sub: 'proxy.golang.org' },
  sumdb: { kind: 'log', x: 3, y: -12, label: 'Checksum database', sub: 'sum.golang.org' },
  evil: { kind: 'storage', x: -14, y: -6, label: 'Look-alike module', sub: 'one letter off' },
  ci: { kind: 'ci', x: -4, y: 1, label: 'CI build', sub: 'go build, go test', go: 'go build' },
  reg: { kind: 'storage', x: 4.5, y: 1, label: 'Image registry', sub: 'checkout:1.42' },
  gate: { kind: 'firewall', x: 9.5, y: 1, label: 'Admission policy', sub: 'verify before run' },
  prod: { kind: 'server', x: 16.5, y: 1, label: 'checkout', sub: 'Go service in prod', go: 'http.Server', load: 0.4 },
  attacker: { kind: 'server', x: 15, y: -8, label: 'Unknown host', sub: 'attacker controlled' },
  vault: { kind: 'vault', x: -4, y: 8, label: 'CI credentials', sub: 'deploy rights' },
  sbom: { kind: 'storage', x: 2, y: 9.5, label: 'SBOM + provenance', sub: 'stored per image' },
}

const allLinks: Record<string, SceneLink> = {
  dc: { from: 'dev', to: 'ci' },
  pc: { from: 'proxy', to: 'ci' },
  sc: { from: 'sumdb', to: 'ci', style: 'dashed' },
  ec: { from: 'evil', to: 'ci' },
  cr: { from: 'ci', to: 'reg' },
  rp: { from: 'reg', to: 'prod' },
  rg: { from: 'reg', to: 'gate' },
  gp: { from: 'gate', to: 'prod' },
  pa: { from: 'prod', to: 'attacker' },
  ar: { from: 'attacker', to: 'reg', via: [[4.5, -8]] },
  vc: { from: 'vault', to: 'ci', style: 'dashed' },
  cs: { from: 'ci', to: 'sbom', style: 'dashed', via: [[2, 1]] },
}

const ents = (ids: string[], over: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...over[id] }]))
const links = (ids: string[], over: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...over[id] }]))

const pipeline = ['dev', 'proxy', 'ci', 'reg', 'prod']
const pipeLinks = ['dc', 'pc', 'cr', 'rp']
const buildFlows = [
  { route: ['dc'], kind: 'write' as const, rate: 0.5 },
  { route: ['pc'], kind: 'msg' as const, rate: 1 },
  { route: ['cr', 'rp'], kind: 'heavy' as const, rate: 0.5 },
]

// The "secured" pipeline used from step 8 on: signed images go through the admission gate.
const secured = (over: Over = {}, extra: string[] = [], extraLinks: string[] = []): Scene => ({
  entities: ents(['dev', 'proxy', 'sumdb', 'ci', 'reg', 'gate', 'prod', ...extra], over),
  links: links(['dc', 'pc', 'sc', 'cr', 'rg', 'gp', ...extraLinks]),
  flows: [
    { route: ['dc'], kind: 'write', rate: 0.5 },
    { route: ['pc'], kind: 'msg', rate: 1 },
    { route: ['sc'], kind: 'ping', bounce: true, rate: 0.5 },
    { route: ['cr', 'rg', 'gp'], kind: 'heavy', rate: 0.5 },
  ],
})

export const story: Story = {
  id: 'supply-chain',
  part: 'engineering',
  title: 'Dependencies & Supply Chain',
  summary: 'Every import is code you run: pinning, go.sum, vulnerability scanning, minimal images, signed builds and provenance.',
  minutes: 10,
  level: 'intermediate',
  metrics: [
    { id: 'mods', label: 'Modules in build', unit: 'count', good: 'low' },
    { id: 'vulns', label: 'Reachable vulns', unit: 'none', good: 'low' },
    { id: 'image', label: 'Image size', unit: 'bytes', good: 'low' },
    { id: 'signed', label: 'Verified deploys', unit: 'pct', good: 'high' },
  ],
  legend: [
    { kind: 'msg', label: 'module download' },
    { kind: 'write', label: 'commit' },
    { kind: 'heavy', label: 'container image' },
    { kind: 'ping', label: 'checksum lookup' },
    { kind: 'poison', label: 'malicious code' },
    { kind: 'fail', label: 'blocked' },
  ],
  goals: [
    { text: 'Why every dependency runs with your service\'s permissions', step: 0 },
    { text: 'What go.sum and the checksum database guarantee, and what they do not', step: 2 },
    { text: 'How minimal version selection picks versions', step: 3 },
    { text: 'Reachability-based scanning with govulncheck', step: 4 },
    { text: 'Minimal images, SBOMs, signatures and provenance', step: 6 },
    { text: 'Keeping CI credentials out of reach', step: 9 },
  ],
  steps: [
    {
      short: 'Code you run',
      chapter: 'setup',
      title: 'Nine imports, 143 modules',
      body: [
        'Our Go `checkout` service lists 9 modules in `go.mod`. `go list -m all` prints 143: every dependency brings its own. CI downloads them, compiles them into one binary, puts it in an image and ships it to production.',
        'All 143 run inside our process with our permissions. They can read the environment (and the database password in it), open network connections and touch the filesystem. An import is not a reference to someone else\'s code; it is someone else\'s code, running as us.',
      ],
      callout: { kind: 'insight', text: 'In 2024 a backdoor was found in xz, a compression library shipped on many Linux systems, planted by a maintainer who had spent about two years earning trust. Supply-chain attacks target the trust, not the code review.' },
      metrics: { mods: 143, vulns: '?', image: 1100000000, signed: 0 },
      scene: {
        entities: ents(pipeline, { ci: { tags: [{ text: '9 direct', icon: 'list' }, { text: '143 total', icon: 'layers' }] } }),
        links: links(pipeLinks),
        flows: buildFlows,
      },
    },
    {
      short: 'Typosquat',
      chapter: 'problem',
      title: 'A look-alike module ships to production',
      body: [
        'A developer needs a UUID package and pastes an import path from a forum answer. It is one letter off from the popular one. It works perfectly, and it also has an `init` function that reads `os.Environ()` and posts it to a remote host.',
        'Nothing calls the bad code from our handlers. It does not need to.',
      ],
      callout: { kind: 'tip', text: 'Before adding a module, check the exact path on pkg.go.dev, who maintains it, how many projects import it and how active it is. Stars are not trust. A little copying can beat a little dependency.' },
      changes: ['+ Look-alike module in go.mod', '~ Secrets leave production on startup'],
      metrics: { mods: 144, vulns: '?', image: 1100000000, signed: 0 },
      predict: {
        question: 'None of our handlers ever call the malicious package. When does its code run?',
        hint: 'What runs before main?',
      },
      scene: {
        entities: ents([...pipeline, 'evil', 'attacker'], {
          evil: { state: 'hot', tags: [{ text: 'func init()', tone: 'red', icon: 'bug' }] },
          prod: { state: 'hot', tags: [{ text: 'env vars leaked', tone: 'red', icon: 'alert' }] },
          attacker: { state: 'new' },
        }),
        links: links([...pipeLinks, 'ec', 'pa']),
        flows: [...buildFlows, { route: ['ec'], kind: 'poison', rate: 0.5 }, { route: ['pa'], kind: 'poison', rate: 0.6 }],
      },
    },
    {
      short: 'go.sum',
      chapter: 'technique',
      title: 'go.sum and the checksum database',
      body: [
        '`go.sum` holds a cryptographic hash of every module version the build uses. The `go` command checks each download against it, and for a version it has never seen it asks the **checksum database**, a public append-only log, for the hash everyone else got. A module that is re-tagged or tampered with after release no longer matches, and the build stops.',
        'The **module proxy** caches published versions, so a deleted repository does not break builds. For private modules set `GOPRIVATE` so their paths go neither to the public proxy nor to the checksum database.',
      ],
      callout: { kind: 'warn', text: 'go.sum proves you got the same bytes as everyone else, not good bytes. The look-alike module had a perfectly valid checksum. Removing it took a review, not a hash.' },
      changes: ['− Look-alike module removed in review', '+ Checksums verified on every download', '~ CI builds with go.sum committed'],
      metrics: { mods: 143, vulns: '?', image: 1100000000, signed: 0 },
      scene: {
        entities: ents([...pipeline, 'sumdb', 'evil'], {
          evil: { state: 'ghost', tags: [{ text: 'removed', tone: 'gray', icon: 'ban' }] },
          ci: { tags: [{ text: 'go.sum verified', tone: 'green', icon: 'check' }] },
          sumdb: { state: 'new' },
        }),
        links: links([...pipeLinks, 'sc', 'ec'], { ec: { style: 'off' } }),
        flows: [...buildFlows, { route: ['sc'], kind: 'ping', bounce: true, rate: 0.6 }],
      },
    },
    {
      short: 'MVS',
      chapter: 'technique',
      title: 'Minimal version selection: no surprise upgrades',
      body: [
        'Each `go.mod` states the *minimum* version it needs. Go picks, for every module, the highest of those minimums, and never something newer just because it was published. That is **minimal version selection**: the same `go.mod` builds the same versions next year, with no separate lock file.',
        'Upgrades are explicit: `go get example.com/lib@v1.5.0` for one module, `go get -u ./...` for everything, then `go mod tidy` to drop what you no longer import. A new major version (`/v2`) is a different import path, so it never sneaks in.',
      ],
      callout: { kind: 'insight', text: 'MVS makes builds boring and reproducible. The cost is that nothing updates unless you update it, so updating has to be a habit.' },
      changes: ['~ Versions come from go.mod minimums', '~ Upgrades only through go get'],
      metrics: { mods: 143, vulns: '?', image: 1100000000, signed: 0 },
      predict: {
        question: 'Our go.mod requires lib v1.2.0, a dependency requires lib v1.4.0, and v1.9.0 is the latest release. Which version gets built?',
        hint: 'Highest of the minimums.',
      },
      scene: {
        entities: ents([...pipeline, 'sumdb'], {
          proxy: { tags: [{ text: 'v1.2 · v1.4 · v1.9', icon: 'list' }] },
          ci: { tags: [{ text: 'lib v1.4.0 selected', tone: 'blue', icon: 'check' }] },
        }),
        links: links([...pipeLinks, 'sc']),
        flows: [...buildFlows, { route: ['sc'], kind: 'ping', bounce: true, rate: 0.5 }],
      },
    },
    {
      short: 'govulncheck',
      chapter: 'technique',
      title: 'Scan for what you actually call',
      body: [
        'A scanner that only matches module versions against advisories reports every known issue in all 143 modules, and the team learns to ignore it. `govulncheck` uses the Go vulnerability database and analyses the call graph, so it reports a vulnerability only when our code can reach the vulnerable *function*. Imported-but-unreached issues are listed separately at lower priority.',
        'Today: 3 advisories in our modules, 1 reachable from a handler. That one gets fixed this week; the other two ride the next routine update.',
      ],
      callout: { kind: 'tip', text: 'Run it in CI on every pull request **and** on a daily schedule. New advisories appear for code that has not changed.' },
      changes: ['+ govulncheck in CI and nightly', '~ 3 advisories, 1 reachable', '~ Reachable one fixed first'],
      metrics: { mods: 143, vulns: 1, image: 1100000000, signed: 0 },
      scene: {
        entities: ents([...pipeline, 'sumdb'], {
          ci: { tags: [{ text: '3 known', icon: 'search' }, { text: '1 reachable', tone: 'red', icon: 'bug' }] },
        }),
        links: links([...pipeLinks, 'sc']),
        flows: [...buildFlows, { route: ['sc'], kind: 'ping', bounce: true, rate: 0.5 }],
      },
    },
    {
      short: 'Update habit',
      chapter: 'technique',
      title: 'Pinned is not frozen',
      body: [
        'Stale dependencies collect advisories, and a two-year jump is far scarier than fifty small ones. Let a bot open update pull requests weekly, grouped by risk, with CI and govulncheck on each. Read changelogs for major bumps. Many teams wait a few days after a release before adopting it, because malicious versions are often caught and pulled quickly.',
        '`go mod vendor` copies dependency source into the repo. You gain builds without network access and dependency changes visible in code review; you pay with a bigger repo, and you still have to update. Either way, prune: `go mod tidy` plus deleting imports you barely use took us from 143 to 131 modules.',
      ],
      callout: { kind: 'tip', text: 'Treat a new direct dependency like hiring: someone should ask "do we need it, and who maintains it?"' },
      changes: ['+ Weekly grouped update PRs', '+ Short cooldown before new releases', '~ Modules 143 → 131', '~ Reachable vulns 1 → 0'],
      metrics: { mods: 131, vulns: 0, image: 1100000000, signed: 0 },
      scene: {
        entities: ents([...pipeline, 'sumdb'], {
          dev: { tags: [{ text: 'update PR weekly', icon: 'refresh' }] },
          ci: { tags: [{ text: '131 modules', icon: 'layers' }, { text: '0 reachable', tone: 'green', icon: 'check' }] },
        }),
        links: links([...pipeLinks, 'sc']),
        flows: [...buildFlows, { route: ['sc'], kind: 'ping', bounce: true, rate: 0.5 }],
      },
    },
    {
      short: 'Small image',
      chapter: 'technique',
      title: 'Ship the binary, not an operating system',
      body: [
        'Our image was built on a full Linux distribution: a shell, a package manager and hundreds of packages we never use. Each one is scanner noise and a tool for an attacker who gets in.',
        'A Go binary built with `CGO_ENABLED=0` is static, so a multi-stage build can copy it into a **distroless** static image (or even `scratch`). The image shrinks from about 1.1 GB to about 14 MB, has no shell, runs as a non-root user and can use a read-only filesystem. Pin the base image by digest, not by a moving tag.',
      ],
      callout: { kind: 'warn', text: '`scratch` has no CA certificates and no time zone data. Copy the certificates in, and import `time/tzdata` if you load time zones.' },
      changes: ['~ Base: full distro → distroless static', '~ Image 1.1 GB → 14 MB', '+ Non-root, read-only filesystem'],
      metrics: { mods: 131, vulns: 0, image: 14000000, signed: 0 },
      scene: {
        entities: ents([...pipeline, 'sumdb'], {
          reg: { sub: 'checkout:1.43', tags: [{ text: '14 MB', tone: 'green', icon: 'box' }] },
          prod: { tags: [{ text: 'no shell', icon: 'lock' }, { text: 'non-root', icon: 'user' }] },
        }),
        links: links([...pipeLinks, 'sc']),
        flows: [...buildFlows, { route: ['sc'], kind: 'ping', bounce: true, rate: 0.5 }],
      },
      go: {
        code: `// Built with: CGO_ENABLED=0 go build -trimpath -o /out/checkout ./cmd/checkout
package main

import (
	"log/slog"
	_ "time/tzdata" // scratch has no zoneinfo; embed it (adds about 450 KB)
)

func main() {
	slog.Info("starting checkout")
}`,
        caption: 'A static, trimmed binary needs almost nothing from the image. Embedding `time/tzdata` removes one of the few files a bare image would otherwise lack.',
        lesson: 'l7-container-images',
      },
    },
    {
      short: 'SBOM',
      chapter: 'technique',
      title: 'Know what is inside every image',
      body: [
        'A **software bill of materials** (SBOM) lists every component and version in an artifact, in a standard format such as SPDX or CycloneDX. CI generates one per image and stores it next to the image.',
        'The payoff comes on the bad day: "which of our 40 images contain library X below version Y?" becomes a query that takes minutes, not a week of grepping repositories. Go makes this easy because every binary already embeds its module list and commit.',
      ],
      callout: { kind: 'tip', text: '`go version -m ./checkout` prints the modules compiled into a binary. SBOM generators read the same information.' },
      changes: ['+ SBOM generated per image', '+ Stored beside the image', '+ Binary logs its modules at startup'],
      metrics: { mods: 131, vulns: 0, image: 14000000, signed: 0 },
      scene: {
        entities: ents([...pipeline, 'sumdb', 'sbom'], { sbom: { state: 'new', tags: [{ text: '131 components', icon: 'list' }] } }),
        links: links([...pipeLinks, 'sc', 'cs']),
        flows: [...buildFlows, { route: ['sc'], kind: 'ping', bounce: true, rate: 0.5 }, { route: ['cs'], kind: 'write', rate: 0.5 }],
      },
      go: {
        code: `func logBuildInfo(log *slog.Logger) {
	bi, ok := debug.ReadBuildInfo()
	if !ok {
		log.Warn("binary has no build info")
		return
	}
	for _, s := range bi.Settings {
		if s.Key == "vcs.revision" {
			log.Info("build", "go", bi.GoVersion, "commit", s.Value)
		}
	}
	for _, m := range bi.Deps {
		log.Info("module", "path", m.Path, "version", m.Version, "sum", m.Sum)
	}
}`,
        caption: '`runtime/debug.ReadBuildInfo` returns the Go version, VCS settings and every module (with its go.sum hash) compiled into the running binary: an inventory you get for free.',
        lesson: 'l6-linker-flags',
      },
    },
    {
      short: 'Sign it',
      chapter: 'solution',
      title: 'Only run what our pipeline built',
      body: [
        'Someone steals a registry password and pushes their own `checkout:1.43`. Without a check, production pulls it happily. So CI **signs** each image digest and records **provenance**: which repository, commit and builder produced it. An **admission policy** in the cluster refuses any image without a valid signature from our pipeline.',
        'Sigstore tools can sign "keyless", tying the signature to the CI job\'s identity and recording it in a public transparency log. SLSA describes levels of build integrity, from "provenance exists" up to builds on hardened, isolated builders that are hard to forge.',
      ],
      callout: { kind: 'insight', text: 'A digest pins exact bytes. A signature says who produced those bytes. You need both.' },
      changes: ['+ CI signs images and writes provenance', '+ Admission policy verifies before run', '− Unsigned image rejected'],
      metrics: { mods: 131, vulns: 0, image: 14000000, signed: 100 },
      predict: {
        question: 'An attacker pushes an image to our registry with stolen credentials. What stops it from running?',
      },
      scene: {
        entities: ents(['dev', 'proxy', 'sumdb', 'ci', 'reg', 'gate', 'prod', 'attacker'], {
          gate: { state: 'new', tags: [{ text: 'signature required', icon: 'shield' }] },
          attacker: { sub: 'stolen registry login', tags: [{ text: 'unsigned image', tone: 'red', icon: 'alert' }] },
          reg: { tags: [{ text: 'signed digest', tone: 'green', icon: 'key' }] },
        }),
        links: links(['dc', 'pc', 'sc', 'cr', 'rg', 'gp', 'ar']),
        flows: [
          { route: ['dc'], kind: 'write', rate: 0.5 },
          { route: ['pc'], kind: 'msg', rate: 1 },
          { route: ['cr', 'rg', 'gp'], kind: 'heavy', rate: 0.5 },
          { route: ['ar', 'rg'], kind: 'poison', rate: 0.4 },
          { route: ['rg'], kind: 'fail', rate: 0.4 },
        ],
      },
      go: {
        code: `// verifyArtifact checks that blob is exactly what our pipeline signed.
func verifyArtifact(blob, sig []byte, pub ed25519.PublicKey, wantDigest string) error {
	sum := sha256.Sum256(blob)
	got := "sha256:" + hex.EncodeToString(sum[:])
	if got != wantDigest {
		return fmt.Errorf("digest mismatch: got %s, want %s", got, wantDigest)
	}
	if !ed25519.Verify(pub, sum[:], sig) {
		return errors.New("signature does not verify with the pipeline key")
	}
	return nil
}`,
        caption: 'The principle in stdlib terms: the hash pins the bytes, the signature proves the signer. In production use an established signing tool and admission controller rather than hand-rolled checks.',
        lesson: 'b7-sec-supply-chain',
      },
    },
    {
      short: 'CI secrets',
      chapter: 'technique',
      title: 'CI is the softest target',
      body: [
        'Our pipeline can push images and deploy to production, so an attacker who controls a CI job controls production. Replace long-lived cloud keys in CI settings with **short-lived credentials** issued per job through OIDC federation. Give each job only the permissions it needs, and keep deploy rights away from jobs that run pull requests from forks.',
        'Third-party CI steps are dependencies too. Pin them to a full commit hash, not a tag: real incidents have re-pointed a popular action\'s tags at malicious code that printed secrets into build logs.',
      ],
      callout: { kind: 'tip', text: 'Protect the main branch, require review for workflow changes, and rotate any secret that ever appeared in a log.' },
      changes: ['− Long-lived cloud keys in CI', '+ Short-lived OIDC credentials per job', '+ Third-party steps pinned by commit hash'],
      metrics: { mods: 131, vulns: 0, image: 14000000, signed: 100 },
      scene: secured({
        vault: { state: 'new', sub: 'short-lived, per job', tags: [{ text: 'OIDC, 15 min', tone: 'green', icon: 'timer' }] },
        ci: { tags: [{ text: 'steps pinned by hash', icon: 'lock' }] },
      }, ['vault'], ['vc']),
    },
    {
      short: 'Next CVE',
      chapter: 'case',
      title: 'Case: a critical advisory on a Friday',
      body: [
        'A critical advisory lands for a widely used parsing module. The SBOM query finds it in 3 of our 40 images within ten minutes. govulncheck says only `checkout` can reach the vulnerable function.',
        'One `go get` bump, CI green, a signed image, a canary, then a rolling deploy: fixed in about three hours. The other two services get the bump in Monday\'s routine update. No all-hands panic, because every step was already a habit.',
      ],
      callout: { kind: 'insight', text: 'Supply-chain work pays off as speed on the bad day: know what you run, know what is reachable, and have a fast, trusted path to production.' },
      changes: ['~ SBOM query: 3 of 40 images affected', '~ 1 reachable, patched in about 3 h', '~ 2 unreachable, patched Monday'],
      metrics: { mods: 131, vulns: 0, image: 14000000, signed: 100 },
      scene: secured({
        sbom: { tags: [{ text: '3 of 40 images', tone: 'amber', icon: 'search' }] },
        ci: { tags: [{ text: '1 reachable', tone: 'red', icon: 'bug' }, { text: 'bump + rebuild', icon: 'refresh' }] },
        prod: { sub: 'checkout:1.44', tags: [{ text: 'patched', tone: 'green', icon: 'check' }] },
      }, ['sbom'], ['cs']),
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Every module is code you run. Review new dependencies, let go.sum and the checksum database guarantee identical bytes, rely on minimal version selection for reproducible builds and update on a schedule. Scan with govulncheck for what is reachable, ship small static images, record an SBOM, sign images with provenance and verify before running, and give CI short-lived, minimal credentials.',
        'How that trusted path to production is built and rolled out is the subject of **CI/CD & Deployments**.',
      ],
      metrics: { mods: 131, vulns: 0, image: 14000000, signed: 100 },
      scene: secured({}, ['vault', 'sbom'], ['vc', 'cs']),
    },
  ],
  lessons: ['b7-sec-supply-chain', 'l7-govulncheck', 'l7-dependency-hygiene', 'l2-modules-versions', 'l7-container-images', 'l7-secrets'],
  goTakeaway:
    'Go gives you much of the supply-chain toolkit out of the box: `go.mod` with minimal version selection for reproducible builds, `go.sum` plus the checksum database for tamper-evident downloads, `GOPRIVATE` for internal modules, `go mod tidy` and `go mod vendor` for hygiene, and `govulncheck` for reachability-aware scanning. A `CGO_ENABLED=0` build gives a static binary that fits in a distroless image, and `runtime/debug.ReadBuildInfo` (or `go version -m`) tells you exactly which modules and commit went into it.',
  modelNote: 'A conceptual model: module counts, image sizes and timings are illustrative. Signing, SBOM and admission tools vary by platform; the story names the ideas rather than one product.',
  thinking: {
    model: 'Every dependency, base image and CI step is code that runs with your permissions. Supply-chain security means knowing exactly what you run, being able to prove where it came from, and being able to replace it fast.',
    questions: [
      'What exactly is in this artifact, down to the transitive modules and base image?',
      'Who could change those bytes between the author and production, and would we notice?',
      'Which known vulnerabilities can our code actually reach?',
      'If a dependency turned malicious today, what could it read or reach from inside our process?',
      'How long would it take us to ship a patched, verified build?',
    ],
    approach: [
      'Inventory: list direct and transitive dependencies, the base image and CI steps, and record an SBOM per artifact.',
      'Pin and verify: commit go.sum, pin images and CI steps by digest or commit hash.',
      'Shrink: remove unused modules and ship a minimal image so there is less to trust and scan.',
      'Scan for reachability on every change and on a schedule, and fix reachable issues first.',
      'Sign builds with provenance, verify at deploy time, and give CI short-lived, least-privilege credentials.',
    ],
    rulesOfThumb: [
      'A checksum proves sameness, not safety. Review is still needed for new dependencies.',
      'Small, frequent updates are safer than rare, big ones.',
      'If it is not pinned by digest or hash, it can change under you.',
      'Treat CI as production: it holds the keys to production.',
    ],
    misconceptions: [
      { myth: 'Code we never call cannot hurt us.', reality: 'Package `init` functions run at startup for every imported package, called or not.' },
      { myth: 'A vulnerability scanner with zero findings means we are safe.', reality: 'Scanners only know published advisories; they say nothing about malicious or unreviewed code.' },
    ],
    models: ['think-like-an-attacker', 'blast-radius', 'short-feedback-loops'],
  },
}
