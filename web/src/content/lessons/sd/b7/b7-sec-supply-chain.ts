import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
)

// Hash1 is the "h1:" hash recorded in go.sum: SHA-256 over a sorted list of
// "<sha256 hex>  <file name>\\n" lines, one per file (the dirhash.Hash1 algorithm).
func Hash1(files map[string]string) string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	slices.Sort(names)
	h := sha256.New()
	for _, name := range names {
		fmt.Fprintf(h, "%x  %s\\n", sha256.Sum256([]byte(files[name])), name)
	}
	return "h1:" + base64.StdEncoding.EncodeToString(h.Sum(nil))
}

// less compares "vMAJOR.MINOR.PATCH" versions (no pre-release suffixes, for brevity).
func less(a, b string) bool {
	pa, pb := strings.Split(a[1:], "."), strings.Split(b[1:], ".")
	for i := range 3 {
		x, _ := strconv.Atoi(pa[i])
		y, _ := strconv.Atoi(pb[i])
		if x != y {
			return x < y
		}
	}
	return false
}

type Advisory struct{ ID, Module, Fixed string }

func main() {
	// 1. Every Go binary embeds its module graph and build settings.
	_, ok := debug.ReadBuildInfo()
	fmt.Println("this binary has build info:", ok)

	// 2. The same data, as "go version -m" prints it for a deployed binary.
	// (Sums omitted here; real output also lists each dependency's h1: hash.)
	recorded := "path\\texample.com/orders\\n" +
		"mod\\texample.com/orders\\tv1.4.0\\t\\n" +
		"dep\\tgolang.org/x/text\\tv0.3.5\\n" +
		"dep\\tgithub.com/google/uuid\\tv1.6.0\\n" +
		"build\\tCGO_ENABLED=0\\n" +
		"build\\tvcs.revision=4f1c2a9\\n"
	bi, err := debug.ParseBuildInfo(recorded)
	if err != nil {
		panic(err)
	}
	fmt.Println("main module:", bi.Main.Path, bi.Main.Version, "deps:", len(bi.Deps))

	// 3. Module-level vulnerability matching (no reachability analysis).
	advisories := []Advisory{{"GO-2021-0113", "golang.org/x/text", "v0.3.7"}}
	for _, d := range bi.Deps {
		for _, a := range advisories {
			if d.Path == a.Module && less(d.Version, a.Fixed) {
				fmt.Printf("%s: %s@%s is affected, fixed in %s\\n", a.ID, d.Path, d.Version, a.Fixed)
			}
		}
	}

	// 4. go.sum-style verification of downloaded module content.
	files := map[string]string{
		"example.com/greet@v1.0.0/go.mod":   "module example.com/greet\\n",
		"example.com/greet@v1.0.0/greet.go": "package greet\\n\\nfunc Hello() string { return \\"hi\\" }\\n",
	}
	sum := Hash1(files) // recorded in go.sum on first download
	fmt.Println("go.sum: example.com/greet v1.0.0", sum)

	files["example.com/greet@v1.0.0/greet.go"] += "// sneaky change\\n" // same version, new bytes
	if got := Hash1(files); got != sum {
		fmt.Println("verifying example.com/greet@v1.0.0: checksum mismatch")
		fmt.Println("\\tdownloaded:", got)
		fmt.Println("\\tgo.sum:    ", sum)
	}
}`

const sumStarter = `package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"slices"
	"strings"
)

// Hash1 returns "h1:" + base64(SHA-256 of the lines "<hex sha256 of file>  <name>\\n"),
// one line per file, files sorted by name. This is the go.sum hash algorithm.
func Hash1(files map[string]string) string {
	// TODO: sort the names, hash each file, write the lines into one SHA-256.
	_, _, _ = sha256.New, base64.StdEncoding, slices.Sort[[]string]
	return ""
}

// Verify checks downloaded module files against one go.sum line of the form
// "<module> <version> h1:<hash>". It returns an error when the line is not
// three fields, the module or version does not match, or the hash differs.
func Verify(line, module, version string, files map[string]string) error {
	// TODO: split the line, check module and version, compare hashes.
	_ = strings.Fields
	return nil
}

func main() {
	files := map[string]string{"m@v1.0.0/go.mod": "module m\\n"}
	line := "m v1.0.0 " + Hash1(files)
	fmt.Println(Verify(line, "m", "v1.0.0", files))
	files["m@v1.0.0/x.go"] = "package m\\n"
	fmt.Println(Verify(line, "m", "v1.0.0", files) != nil)
}
`

const sumSolution = `package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"slices"
	"strings"
)

// Hash1 returns "h1:" + base64(SHA-256 of the lines "<hex sha256 of file>  <name>\\n"),
// one line per file, files sorted by name. This is the go.sum hash algorithm.
func Hash1(files map[string]string) string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	slices.Sort(names)
	h := sha256.New()
	for _, name := range names {
		fmt.Fprintf(h, "%x  %s\\n", sha256.Sum256([]byte(files[name])), name)
	}
	return "h1:" + base64.StdEncoding.EncodeToString(h.Sum(nil))
}

// Verify checks downloaded module files against one go.sum line of the form
// "<module> <version> h1:<hash>". It returns an error when the line is not
// three fields, the module or version does not match, or the hash differs.
func Verify(line, module, version string, files map[string]string) error {
	f := strings.Fields(line)
	if len(f) != 3 {
		return fmt.Errorf("malformed go.sum line %q", line)
	}
	if f[0] != module || f[1] != version {
		return fmt.Errorf("go.sum line is for %s@%s, not %s@%s", f[0], f[1], module, version)
	}
	if got := Hash1(files); got != f[2] {
		return fmt.Errorf("verifying %s@%s: checksum mismatch: downloaded %s, go.sum %s", module, version, got, f[2])
	}
	return nil
}

func main() {
	files := map[string]string{"m@v1.0.0/go.mod": "module m\\n"}
	line := "m v1.0.0 " + Hash1(files)
	fmt.Println(Verify(line, "m", "v1.0.0", files))
	files["m@v1.0.0/x.go"] = "package m\\n"
	fmt.Println(Verify(line, "m", "v1.0.0", files) != nil)
}
`

const sumTest = `package main

import (
	"strings"
	"testing"
)

func module() map[string]string {
	return map[string]string{
		"example.com/greet@v1.0.0/greet.go": "package greet\\n\\nfunc Hello() string { return \\"hi\\" }\\n",
		"example.com/greet@v1.0.0/go.mod":   "module example.com/greet\\n",
	}
}

// Known answer, computed with the dirhash.Hash1 algorithm.
const want = "h1:QIXoYeUP19N83L1NYInfWaSVdUVH92REz+5e0pWUITA="

func TestHash1KnownAnswer(t *testing.T) {
	if got := Hash1(module()); got != want {
		t.Fatalf("Hash1 = %s, want %s (sort names; line format is \\"%%x  %%s\\\\n\\" with two spaces)", got, want)
	}
}

func TestHash1SingleGoMod(t *testing.T) {
	// The "/go.mod h1:" line in go.sum hashes one file named "go.mod".
	got := Hash1(map[string]string{"go.mod": "module example.com/greet\\n"})
	if !strings.HasPrefix(got, "h1:") || len(got) != 3+44 {
		t.Fatalf("Hash1 = %q, want h1: followed by 44 base64 characters", got)
	}
}

func TestVerify(t *testing.T) {
	line := "example.com/greet v1.0.0 " + want
	if err := Verify(line, "example.com/greet", "v1.0.0", module()); err != nil {
		t.Fatalf("Verify of untouched files: %v", err)
	}
	tampered := module()
	tampered["example.com/greet@v1.0.0/greet.go"] += "// changed\\n"
	if err := Verify(line, "example.com/greet", "v1.0.0", tampered); err == nil {
		t.Fatal("Verify accepted modified content")
	}
	added := module()
	added["example.com/greet@v1.0.0/extra.go"] = "package greet\\n"
	if err := Verify(line, "example.com/greet", "v1.0.0", added); err == nil {
		t.Fatal("Verify accepted an extra file")
	}
	if err := Verify(line, "example.com/greet", "v1.0.1", module()); err == nil {
		t.Fatal("Verify accepted a go.sum line for a different version")
	}
	if err := Verify("example.com/greet v1.0.0", "example.com/greet", "v1.0.0", module()); err == nil {
		t.Fatal("Verify accepted a malformed line")
	}
}
`

const vulnStarter = `package main

import (
	"fmt"
	"strconv"
	"strings"
)

var _, _ = strconv.Atoi, strings.Split

type Dep struct{ Path, Version string }

// Advisory: versions in [Introduced, Fixed) are affected. Empty Introduced
// means "since the beginning"; empty Fixed means "no fix yet".
type Advisory struct{ ID, Module, Introduced, Fixed string }

// Less reports whether version a < b for "vMAJOR.MINOR.PATCH" (numeric comparison).
func Less(a, b string) bool {
	return a < b // TODO: string comparison is wrong for v1.9.0 vs v1.10.0
}

// Affected returns "ID module@version" for every dependency inside an advisory's range,
// in dependency order, then advisory order.
func Affected(deps []Dep, advs []Advisory) []string {
	var out []string
	for _, d := range deps {
		for _, a := range advs {
			// TODO: honor Introduced and an empty Fixed
			if d.Path == a.Module && Less(d.Version, a.Fixed) {
				out = append(out, a.ID+" "+d.Path+"@"+d.Version)
			}
		}
	}
	return out
}

func main() {
	fmt.Println(Less("v1.9.0", "v1.10.0"))
	fmt.Println(Affected([]Dep{{"example.com/yaml", "v2.4.0"}}, []Advisory{{"GO-0000-0001", "example.com/yaml", "v2.0.0", "v2.4.1"}}))
}
`

const vulnSolution = `package main

import (
	"fmt"
	"strconv"
	"strings"
)

type Dep struct{ Path, Version string }

// Advisory: versions in [Introduced, Fixed) are affected. Empty Introduced
// means "since the beginning"; empty Fixed means "no fix yet".
type Advisory struct{ ID, Module, Introduced, Fixed string }

// Less reports whether version a < b for "vMAJOR.MINOR.PATCH" (numeric comparison).
func Less(a, b string) bool {
	pa := strings.Split(strings.TrimPrefix(a, "v"), ".")
	pb := strings.Split(strings.TrimPrefix(b, "v"), ".")
	for i := range 3 {
		x, _ := strconv.Atoi(pa[i])
		y, _ := strconv.Atoi(pb[i])
		if x != y {
			return x < y
		}
	}
	return false
}

// Affected returns "ID module@version" for every dependency inside an advisory's range,
// in dependency order, then advisory order.
func Affected(deps []Dep, advs []Advisory) []string {
	var out []string
	for _, d := range deps {
		for _, a := range advs {
			if d.Path != a.Module {
				continue
			}
			if a.Introduced != "" && Less(d.Version, a.Introduced) {
				continue
			}
			if a.Fixed != "" && !Less(d.Version, a.Fixed) {
				continue
			}
			out = append(out, a.ID+" "+d.Path+"@"+d.Version)
		}
	}
	return out
}

func main() {
	fmt.Println(Less("v1.9.0", "v1.10.0"))
	fmt.Println(Affected([]Dep{{"example.com/yaml", "v2.4.0"}}, []Advisory{{"GO-0000-0001", "example.com/yaml", "v2.0.0", "v2.4.1"}}))
}
`

const vulnTest = `package main

import (
	"slices"
	"testing"
)

func TestLess(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"v1.9.0", "v1.10.0", true},
		{"v1.10.0", "v1.9.0", false},
		{"v0.3.5", "v0.3.7", true},
		{"v2.0.0", "v2.0.0", false},
		{"v1.2.10", "v1.2.9", false},
	}
	for _, c := range cases {
		if got := Less(c.a, c.b); got != c.want {
			t.Errorf("Less(%s, %s) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}

func TestAffected(t *testing.T) {
	deps := []Dep{
		{"example.com/yaml", "v1.9.0"},
		{"example.com/text", "v0.3.5"},
		{"example.com/jwt", "v3.2.0"},
		{"example.com/zip", "v1.10.0"},
	}
	advs := []Advisory{
		{"GO-A", "example.com/yaml", "v1.4.0", "v1.10.0"}, // affected: 1.4 <= 1.9 < 1.10
		{"GO-B", "example.com/text", "", "v0.3.7"},        // affected since forever
		{"GO-C", "example.com/jwt", "v4.0.0", "v4.5.0"},   // not affected: too old
		{"GO-D", "example.com/jwt", "", ""},               // affected: no fix yet
		{"GO-E", "example.com/zip", "", "v1.9.5"},         // not affected: already fixed
	}
	got := Affected(deps, advs)
	want := []string{"GO-A example.com/yaml@v1.9.0", "GO-B example.com/text@v0.3.5", "GO-D example.com/jwt@v3.2.0"}
	if !slices.Equal(got, want) {
		t.Fatalf("Affected =\\n%v\\nwant\\n%v", got, want)
	}
}
`

export const lesson: Lesson = {
  id: 'b7-sec-supply-chain',
  moduleId: 'b7-m7-secure-design',
  title: 'Software supply-chain security',
  minutes: 14,
  glossary: ['sd-sbom', 'sd-slsa', 'sd-provenance', 'sd-sigstore', 'gosumdb', 'govulncheck'],
  objectives: [
    'Name the links of a software supply chain (source, dependencies, build, artifacts, deployment) and an attack on each',
    'Explain how go.sum, the module proxy and the checksum database make Go dependency downloads verifiable',
    'Use govulncheck results correctly: reachable vulnerabilities vs informational ones',
    'Describe SBOMs, signed artifacts with provenance, and the SLSA build levels, and where each fits in a pipeline',
  ],
  skills: ['security', 'production'],
  intro: md(
    "Your service is mostly code you did not write. A typical Go binary contains dozens of modules, was built by a CI system you configured once, and was shipped as a container image through a registry. Each of those links can be attacked: a maintainer account is taken over and a malicious version is published; a dependency is replaced on its origin server; the CI runner is compromised and injects code during the build; an image in the registry is swapped. None of these require a bug in **your** code.",
    "Supply-chain security is about being able to answer, for any artifact running in production: **what is in it, where did it come from, and has it been changed since?** Go gives you unusually good building blocks for the first two (verified module downloads and build information embedded in every binary); the rest comes from SBOMs, signatures, provenance and the SLSA framework.",
  ),
  analogy: md(
    "Food safety. A restaurant can cook carefully and still poison its guests with a contaminated ingredient. So ingredients come from known suppliers, with sealed packaging (checksums), a label listing what is inside (SBOM), a record of where and how they were made (provenance), and recalls when a batch turns out to be bad (vulnerability advisories). You need all of them because each covers a different way things go wrong.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "Simulation (model). A CI/CD pipeline from commit to deployment. For each stage ask: what could an attacker change here, and what would detect it? Source: protected branches and reviews. Dependencies: go.sum and the checksum database. Build: an isolated, hosted builder that emits provenance. Artifact: signatures. Deploy: admission checks that verify them.",
    ),
  },
  internals: md(
    "### Go modules: verifiable downloads",
    "- **go.sum** records a cryptographic hash for every module version your build uses: one line for the module's file tree and one for its `go.mod`, for example `golang.org/x/text v0.3.7 h1:...` and `golang.org/x/text v0.3.7/go.mod h1:...`. The `h1:` hash is SHA-256 over a sorted list of per-file SHA-256 hashes (the `dirhash.Hash1` algorithm the example implements). On every later download the go command recomputes it; a mismatch stops the build with a `SECURITY ERROR`.\n- **The checksum database** (`sum.golang.org`, the default `GOSUMDB`) solves the first download: before a module version enters go.sum, the go command checks its hash against a global, append-only transparency log, so everyone gets the same bits for `v1.2.3`; a server that serves you different content than everyone else is detected.\n- **The module proxy** (`proxy.golang.org`, the default `GOPROXY` is `https://proxy.golang.org,direct`) caches module versions, so a module deleted or rewritten at its origin still builds from the cached copy.\n- **Private modules**: set `GOPRIVATE` (or `GONOSUMDB` / `GONOPROXY`) to your organization's module path pattern so their names are not sent to the public proxy and checksum database.\n- **Versions are pinned** by `go.mod` (minimal version selection picks exactly the listed minimums; nothing floats to \"latest\" at build time), and build commands do not silently edit `go.mod`: they fail if it needs updating.",
    "### Know what you ship",
    "Every Go binary embeds its module graph and build settings. `go version -m ./binary` prints them, and `runtime/debug.ReadBuildInfo` returns them at run time (expose them on a `/version` endpoint). Recorded with the local Go 1.27.5 toolchain for a module with no dependencies:",
    fence(`$ go version -m orders
orders: go1.27.5
	path	example.com/orders
	mod	example.com/orders	(devel)
	build	-buildmode=exe
	build	-compiler=gc
	build	CGO_ENABLED=0
	build	GOARCH=amd64
	build	GOOS=linux
	build	GOAMD64=v1`, 'text'),
    "Real binaries add a `dep` line (path, version, `h1:` sum) per module, and `vcs.revision` / `vcs.time` / `vcs.modified` settings when built inside a Git checkout. An **SBOM** (software bill of materials) is the same idea in a standard format, **SPDX** or **CycloneDX**, covering the whole artifact (for example, OS packages in the container image too), so scanners and auditors can consume it.",
    "### Known vulnerabilities: govulncheck",
    "`govulncheck` (in `golang.org/x/vuln`, installed separately) matches your module graph against the Go vulnerability database (vuln.go.dev) **and** analyzes your call graph. Its key output distinction, shown here from the official tutorial (documented output, older govulncheck version):",
    fence(`Your code is affected by 1 vulnerability from 1 module.

Vulnerability #1: GO-2021-0113
  ...
  Module: golang.org/x/text
    Found in: golang.org/x/text@v0.3.5
    Fixed in: golang.org/x/text@v0.3.7

    Call stacks in your code:
      main.go:12:29: vuln.tutorial.main calls golang.org/x/text/language.Parse

=== Informational ===

Found 1 vulnerability in packages that you import, but there are no call
stacks leading to the use of this vulnerability. ...`, 'text'),
    "A vulnerability your code can actually reach needs action now; an informational one is in a module you use but in code you never call. Upgrade both eventually; prioritize the first. `govulncheck -mode=binary` checks a built binary using its embedded build info.",
    "### Build integrity: signatures, provenance and SLSA",
    "- **Signing** (for example with Sigstore's `cosign`) lets a deployer verify that an image was produced by your pipeline and not modified. Sigstore's keyless mode binds the signature to the CI workload's OIDC identity and records it in a public transparency log, avoiding long-lived signing keys.\n- **Provenance** is a signed statement of **how** an artifact was built: which source revision, which builder, which build parameters.\n- **SLSA** (Supply-chain Levels for Software Artifacts) defines a Build track with increasing guarantees (spec v1.2): **Build L0** no guarantees; **L1** provenance exists, showing how the package was built; **L2** hosted build platform, with provenance signed by that platform; **L3** hardened builds, where forging the provenance or evading verification requires exploiting a vulnerability beyond the capabilities of most adversaries. SLSA v1.2 also adds a Source track for the source-control side.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Controls along the supply chain',
        design: {
          nodes: [
            { id: 'dev', kind: 'client', label: 'Developer', x: 70, y: 300, config: { control: 'reviewed PRs, signed commits, MFA' } },
            { id: 'repo', kind: 'external-api', label: 'Source repo', x: 240, y: 300, config: { control: 'protected main branch, required review' } },
            { id: 'proxy', kind: 'external-api', label: 'proxy.golang.org + sum.golang.org', x: 430, y: 120, config: { control: 'go.sum + checksum DB' } },
            { id: 'ci', kind: 'worker', label: 'Hosted CI builder', x: 430, y: 300, config: { steps: 'go test, govulncheck, build, SBOM', output: 'signed provenance (SLSA Build L2/L3)' } },
            { id: 'reg', kind: 'object-storage', label: 'Image registry', x: 650, y: 300, config: { stores: 'image + signature + SBOM + provenance', reference: 'by digest' } },
            { id: 'k8s', kind: 'go-service', label: 'Cluster admission + service', x: 860, y: 300, replicas: 3, config: { control: 'verify signature and provenance before running' } },
            { id: 'mon', kind: 'monitoring', label: 'Vuln monitoring', x: 650, y: 490, config: { input: 'SBOMs / build info of deployed versions' } },
          ],
          edges: [
            { id: 'e1', from: 'dev', to: 'repo', protocol: 'https', label: 'push / PR' },
            { id: 'e2', from: 'repo', to: 'ci', protocol: 'https', label: 'trigger at a commit' },
            { id: 'e3', from: 'ci', to: 'proxy', protocol: 'https', label: 'download + verify modules' },
            { id: 'e4', from: 'ci', to: 'reg', protocol: 'https', label: 'push image by digest' },
            { id: 'e5', from: 'reg', to: 'k8s', protocol: 'https', label: 'pull + verify' },
            { id: 'e6', from: 'reg', to: 'mon', protocol: 'https', async: true, label: 'SBOMs' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'From commit to running pod',
              steps: [
                { edge: 'e1', note: 'Source integrity: changes reach main only through review.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Every module hash is checked against go.sum; new ones against the checksum database.' },
                { edge: 'e4', note: 'The builder signs the image and publishes provenance naming the exact commit and builder.' },
                { edge: 'e5', note: 'Admission refuses images without a valid signature from the expected builder identity.' },
                { edge: 'e6', note: 'When a new advisory appears, SBOMs answer "which running services contain it?" in minutes.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each link has a control: review protects the source, checksums protect dependencies, a hosted builder with provenance protects the build, signatures protect the artifact, and admission verification protects deployment. SBOMs feed continuous vulnerability monitoring of what is actually running.",
    ),
  },
  tradeoffs: md(
    "### Fewer dependencies vs reinventing",
    "Every dependency is code you trust, with its own maintainers and its own dependencies. Go's standard library makes \"a little copying is better than a little dependency\" practical for small helpers. Reimplementing cryptography, parsers or protocols is worse: use the standard library or well-maintained, widely used modules, and review what they pull in.",
    "### Upgrade cadence",
    "Upgrading often keeps security fixes cheap to apply (small diffs) and exposes you to new, less-vetted releases. Pinning for a long time looks stable until an urgent fix requires jumping many versions at once. A common balance: automated update pull requests reviewed and merged regularly, with vulnerability fixes fast-tracked based on govulncheck reachability.",
    "### How far up SLSA",
    "L1 (provenance exists) is cheap with modern CI. L2 requires a hosted build platform that signs provenance. L3 needs hardened, isolated builds and is a bigger investment, worthwhile for widely distributed artifacts and high-value systems. Verification is what turns any of it into protection: signed provenance that nobody checks at deploy time stops nothing.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `this binary has build info: true
main module: example.com/orders v1.4.0 deps: 2
GO-2021-0113: golang.org/x/text@v0.3.5 is affected, fixed in v0.3.7
go.sum: example.com/greet v1.0.0 h1:QIXoYeUP19N83L1NYInfWaSVdUVH92REz+5e0pWUITA=
verifying example.com/greet@v1.0.0: checksum mismatch
	downloaded: h1:KxU0fHOc7DyEMsgz+KMjjLZ9Q3aCLidnzT4b2vSmTNw=
	go.sum:     h1:QIXoYeUP19N83L1NYInfWaSVdUVH92REz+5e0pWUITA=`,
  },
  walkthrough: [
    { lines: [13, 26], text: "`Hash1` reproduces the go.sum `h1:` algorithm (`dirhash.Hash1` in `golang.org/x/mod`, vendored into the go command): sort the file names, write one line `\"<hex SHA-256>  <name>\\n\"` per file into an outer SHA-256, base64-encode the result. Module file names carry the `module@version/` prefix, so the hash covers names as well as contents." },
    { lines: [28, 41], text: "A minimal numeric version comparison and an advisory type. Comparing versions as strings is a classic bug (`\"v1.10.0\" < \"v1.9.0\"` as strings); exercise 2 makes you get it right. Real tools use full semantic-version rules, including pre-releases." },
    { lines: [43, 46], text: "`debug.ReadBuildInfo` returns the build information embedded in the running binary (`ok` is false only for binaries built without module support)." },
    { lines: [48, 60], text: "`debug.ParseBuildInfo` parses the text format that `go version -m` prints, here a recorded snippet for a deployed binary (the `h1:` sums are left out for brevity). This is how you inventory what is deployed without the source." },
    { lines: [62, 70], text: "Module-level matching: any dependency below the fixed version is reported. This is what an SBOM scanner does; govulncheck goes further and checks whether your code **calls** the vulnerable symbols." },
    { lines: [72, 86], text: "The go.sum check: the hash of a module version is recorded on first download. When the same version's content changes (here one appended comment), the hash no longer matches, the same way the go command refuses a modified download." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    instructions: md(
      "**In the simulation:** for each pipeline stage, name one attack and the control that detects it (for example: a compromised build step that injects code is not detected by go.sum, because the dependencies were fine; it is detected by building on an isolated hosted builder and verifying provenance).",
      "**In the Go example (real execution):**",
      "1. On line 52 change `v0.3.5` to `v0.3.7`. The advisory line disappears: upgrading to the fixed version is the remediation.\n2. On line 80, instead of appending to `greet.go`, add a new file: `files[\"example.com/greet@v1.0.0/extra.go\"] = \"package greet\\n\"`. The checksum still mismatches: the hash covers the **set** of files, not only their contents.\n3. Rename a file key (for example `greet.go` to `hello.go`) in the original map on line 75. The recorded sum changes: names are part of the hash too.",
    ),
  },
  production: md(
    "### A CI baseline for Go services",
    fence(`# in CI, on every change
go mod verify                 # module cache matches go.sum
go vet ./...
go test ./...
govulncheck ./...             # fail on reachable vulnerabilities
go build -trimpath -o app ./cmd/app

# environment
GOFLAGS=-mod=readonly          # builds never rewrite go.mod (the default for builds)
GOPRIVATE=example.com/internal # private modules bypass the public proxy and checksum DB`, 'bash'),
    "- **Commit go.sum** and review dependency changes in pull requests like any other code: a new module is new code you are trusting.\n- **Run govulncheck** in CI and on a schedule (new advisories appear for code that has not changed), and again on deployed binaries with `-mode=binary`.\n- **Produce an SBOM** for each released artifact and keep it with the artifact; it answers \"are we affected?\" when the next widely publicized vulnerability lands.\n- **Pin CI actions and base images by digest**, not by mutable tags; a tag can be moved to different content.\n- **Sign images and verify at deploy**, using the CI system's workload identity rather than long-lived keys where possible.\n- **Least privilege for CI**: separate credentials for building and for deploying; no production secrets in pull-request builds from forks.",
  ),
  mistakes: [
    {
      title: 'Deleting go.sum lines to "fix" a checksum mismatch',
      explanation: "A `SECURITY ERROR` checksum mismatch means the bits you downloaded differ from what was recorded or from what everyone else sees. Deleting the go.sum entry and re-downloading accepts whatever the server serves now. Investigate first: was the version retagged upstream (a broken release process) or was something tampered with?",
    },
    {
      title: 'Turning off the checksum database globally',
      wrong: `GOSUMDB=off     # or GONOSUMDB=*`,
      right: `GOPRIVATE=example.com/internal/*   # only your private modules skip the public services`,
      explanation: "Disabling verification for everything to make private modules build removes the protection for every public dependency too. Scope the exception to your own module paths with `GOPRIVATE`.",
    },
    {
      title: 'Treating every scanner finding the same',
      explanation: "A list of 40 CVEs from a module-level scanner, half of them in code paths your binary never calls, trains teams to ignore the list. Use reachability (govulncheck's call stacks) to prioritize what to fix today, and still upgrade the rest on a regular cadence.",
    },
    {
      title: 'Deploying by mutable tag',
      wrong: `image: registry.example.com/orders:latest`,
      right: `image: registry.example.com/orders@sha256:<digest of the verified image>`,
      explanation: "A tag can be moved to a different image after you tested or signed the old one. Deploy by digest, and verify the signature and provenance of that digest at admission.",
    },
  ],
  bestPractices: [
    "Commit go.sum, keep the default proxy and checksum database, and scope exceptions with GOPRIVATE.",
    "Review new dependencies like code; prefer the standard library and well-maintained modules with few transitive dependencies.",
    "Run govulncheck in CI and on a schedule; fix reachable vulnerabilities first.",
    "Expose build info (debug.ReadBuildInfo) and publish an SBOM for every release so you can answer \"what is running?\" quickly.",
    "Build on a hosted, isolated builder that emits signed provenance; sign artifacts; verify both at deploy time; deploy by digest.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A module's origin server is compromised and `v1.4.2` is replaced with malicious content. Your project has built with `v1.4.2` before, so go.sum has its hash. A fresh CI machine fetches modules directly from the origin (`GOPROXY=direct`). What happens?",
      options: [
        'The malicious code is downloaded and built silently',
        'The download no longer matches the hash in go.sum, and the go command stops with a checksum mismatch',
        'Go automatically upgrades to v1.4.3',
        'The build succeeds but govulncheck reports it',
      ],
      answer: 1,
      explanation: "go.sum pins the content of each version, so the modified bits fail verification and the build stops. With the default proxy (`proxy.golang.org`), the cached original would most likely be served instead and the build would use the genuine code.",
    },
    {
      kind: 'mcq',
      prompt: "govulncheck reports a vulnerability under **Informational**: it is in a module you import, but there are no call stacks to it. What does that mean?",
      options: [
        'The vulnerability is fixed',
        'Your code does not call the vulnerable functions; it is lower priority, but upgrading is still advisable',
        'The scanner failed to analyze your code',
        'You must stop deploying immediately',
      ],
      answer: 1,
      explanation: "govulncheck combines module versions with call-graph analysis. Unreachable vulnerabilities do not affect the current code, though a future change could start calling them.",
    },
    {
      kind: 'mcq',
      prompt: "Which SLSA Build level first requires that provenance is generated and signed by a **hosted build platform**?",
      options: ['Build L0', 'Build L1', 'Build L2', 'Build L3'],
      answer: 2,
      explanation: "L1: provenance exists. L2: hosted build platform with signed provenance, so forging it requires an explicit attack. L3: hardened builds, resistant to tampering even by other tenants or the build's own steps.",
    },
    {
      kind: 'predict',
      prompt: "Version strings are not numbers. What does this print?",
      code: `package main

import "fmt"

func main() {
	fmt.Println("v1.10.0" < "v1.9.0")
	fmt.Println("v0.3.5" < "v0.3.7")
}`,
      answer: `true
true`,
      explanation: "Strings compare byte by byte. In the first line the bytes differ at `1` vs `9`, so `\"v1.10.0\"` sorts **before** `\"v1.9.0\"`: wrong for versions. The second line is right only by luck (single-digit parts). A scanner using string comparison would treat v1.10.0 as older than a v1.9.0 fix and report a false positive, or miss real ones the other way round.",
    },
  ],
  exercises: [
    {
      id: 'b7-supply-ex1',
      title: 'Verify a module against go.sum',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Hash1(files)`: sort the file names; for each, write `fmt.Sprintf(\"%x  %s\\n\", sha256 of the contents, name)` (two spaces) into one SHA-256; return `\"h1:\"` plus the standard base64 encoding of the sum.",
        "Then implement `Verify(line, module, version, files)` for a go.sum line `\"<module> <version> h1:<hash>\"`: error on a malformed line (not three fields), on a module or version mismatch, and on a hash mismatch; `nil` otherwise.",
      ),
      starter: sumStarter,
      solution: sumSolution,
      hints: [
        "`slices.Sort(names)` after collecting the map keys gives a deterministic order.",
        "`sha256.Sum256([]byte(s))` returns a `[32]byte`; `%x` prints it as lowercase hex.",
        "`strings.Fields(line)` splits on whitespace; check `len == 3` before indexing.",
      ],
      check: { type: 'test', testCode: sumTest },
      expectedOutputDescription: "`go test` passes: the known-answer hash, modified and added files are rejected, wrong versions and malformed lines are errors.",
    },
    {
      id: 'b7-supply-ex2',
      title: 'Match dependencies against advisories',
      kind: 'debug',
      difficulty: 'easy',
      prompt: md(
        "The starter compares versions as **strings** and ignores half of each advisory's range. Fix it:",
        "- `Less(a, b)`: compare `vMAJOR.MINOR.PATCH` numerically, so `v1.9.0 < v1.10.0`.\n- `Affected`: a dependency is affected when `Introduced <= version < Fixed`; an empty `Introduced` means since the beginning, an empty `Fixed` means no fix exists yet (always affected from `Introduced`).",
      ),
      starter: vulnStarter,
      solution: vulnSolution,
      hints: [
        "Trim the leading `v`, split on `.`, and compare the three parts with `strconv.Atoi`.",
        "Skip the advisory when `Introduced != \"\"` and the version is below it.",
        "Skip it when `Fixed != \"\"` and the version is **not** below `Fixed`.",
      ],
      check: { type: 'test', testCode: vulnTest },
      expectedOutputDescription: "`go test` passes: numeric comparison, introduced/fixed ranges, and advisories without a fix.",
    },
  ],
  realWorld: md(
    "- **Go**: the Go team's post \"How Go Mitigates Supply Chain Attacks\" describes the design choices behind this lesson: all builds are \"locked\" by go.mod and go.sum, version contents never change (enforced by the checksum database), the VCS is the source of truth, building code does not execute it (no install scripts), and \"a little copying is better than a little dependency\". The checksum database launch is described in \"Module Mirror and Checksum Database Launched\".\n- **Vulnerability management**: the Go vulnerability database (vuln.go.dev) and govulncheck are maintained by the Go security team; govulncheck's call-graph analysis is what produces the \"Your code is affected\" vs \"Informational\" split.\n- **Industry frameworks**: SLSA is an OpenSSF project; Sigstore (cosign, Fulcio, Rekor) is an OpenSSF project used for keyless signing of container images and other artifacts; SPDX (a Linux Foundation project, also published as ISO/IEC 5962:2021) and CycloneDX (an OWASP project) are the two common SBOM formats.\n- Widely reported incidents, such as the SolarWinds build-system compromise (2020) and the xz-utils backdoor (2024), showed that attacks on the build and on maintainers, not only on code, are realistic.",
  ),
  goConnection: {
    lessons: ['l7-govulncheck', 'l7-dependency-hygiene', 'l7-cicd-pipeline', 'l7-github-actions-release', 'l7-container-images'],
    note: md(
      "The Go track's vulnerability-management lessons run govulncheck and manage `go.mod`/`go.sum` hands-on; the CI/CD and release lessons build the pipeline this lesson secures. In code, `runtime/debug.ReadBuildInfo` makes every service able to report exactly which module versions it contains, and `go version -m` does the same for any binary you find on a host.",
    ),
  },
  summary: [
    'Every link of the supply chain (source, dependencies, build, artifact, deploy) can be attacked without a bug in your code.',
    'go.sum pins module content; the checksum database makes first downloads verifiable; the proxy keeps versions available; GOPRIVATE scopes exceptions.',
    'Go binaries embed their module list (go version -m, debug.ReadBuildInfo); SBOMs (SPDX, CycloneDX) describe whole artifacts.',
    'govulncheck separates reachable vulnerabilities from informational ones; fix reachable ones first.',
    'Signed artifacts plus build provenance, verified at deploy time, protect the build and distribution; SLSA Build L1-L3 grade how strong that is.',
  ],
  furtherReading: [
    { title: 'How Go Mitigates Supply Chain Attacks (Go blog)', url: 'https://go.dev/blog/supply-chain', kind: 'blog' },
    { title: 'Go Modules Reference: checksum database', url: 'https://go.dev/ref/mod#checksum-database', kind: 'spec' },
    { title: 'Tutorial: Find and fix vulnerable dependencies with govulncheck', url: 'https://go.dev/doc/tutorial/govulncheck', kind: 'tutorial' },
    { title: 'Go vulnerability management', url: 'https://go.dev/doc/security/vuln/', kind: 'official' },
    { title: 'SLSA v1.2: Build track basics', url: 'https://slsa.dev/spec/v1.2/build-track-basics', kind: 'spec' },
    { title: 'Sigstore documentation', url: 'https://docs.sigstore.dev/', kind: 'official' },
    { title: 'OWASP Software Supply Chain Security Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Software_Supply_Chain_Security_Cheat_Sheet.html', kind: 'official' },
    { title: 'Go: runtime/debug.ReadBuildInfo', url: 'https://pkg.go.dev/runtime/debug#ReadBuildInfo', kind: 'package' },
  ],
  thinking: {
    model:
      'Picture the path from a maintainer\'s keyboard to your production pod as a **chain of hand-offs**: source, dependency, build, artifact, deploy. Each hand-off needs a seal you can check later; security is being able to say, for the exact bytes running now, what is in them, who built them, and that nothing changed since.',
    questions: [
      'For the binary in production right now, can I list every module and version inside it?',
      'Which hand-offs are verified (go.sum, checksum database, signatures) and which are trusted blindly?',
      'Who and what can change the build: CI runners, workflow files, third-party actions, base images?',
      'Is this vulnerability finding reachable from our code, or only present in the module graph?',
      'Do we deploy by digest and verify signature and provenance at admission, or by a mutable tag?',
    ],
    approach: [
      'Walk the chain link by link and write down the attack on each and the control that stops it.',
      'Commit go.sum, keep the checksum database on, scope GOPRIVATE narrowly, and review dependency diffs like code.',
      'Run govulncheck in CI and fix reachable findings first; track the rest with a deadline.',
      'Build in isolated, ephemeral CI with pinned actions and base images; emit an SBOM and signed provenance.',
      'Deploy by digest and verify signature and provenance before the workload starts.',
    ],
    rulesOfThumb: [
      'A checksum mismatch is a security event until proven otherwise; never "fix" it by deleting go.sum lines.',
      'Fewer dependencies is a security control: every module is a maintainer you are trusting.',
      'Tags move, digests do not; anything that matters is referenced by digest.',
      'Scanner noise trains people to ignore scanners; triage by reachability so the alerts that remain mean something.',
    ],
    misconceptions: [
      {
        myth: 'go.sum protects us from malicious dependencies.',
        reality: 'go.sum and the checksum database prove you got the same bytes as everyone else. They cannot tell you those bytes are benign.',
      },
      {
        myth: 'An SBOM makes us secure.',
        reality: 'An SBOM is an ingredient list. It only helps when something reads it against advisories and acts on the result.',
      },
    ],
    models: ['think-like-an-attacker', 'boundaries-and-contracts', 'blast-radius'],
  },
}
