import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7c.ts'

export const lesson: Lesson = {
  id: 'l7-github-actions-release',
  moduleId: 'l7-m20-github-actions',
  title: 'Release and image workflows',
  minutes: 12,
  glossary: ['sd-provenance', 'sd-sigstore', 'sd-slsa', 'sd-image-digest', 'sd-sbom', 'cross-compilation', 'sd-oidc'],
  objectives: [
    'Trigger a release workflow from a semver Git tag',
    'Build and push a multi-platform image to GitHub Container Registry with semver tags',
    'Scope GITHUB_TOKEN permissions per job: packages, contents, id-token, attestations',
    'Publish binaries with a checksums file and a signed build-provenance attestation',
  ],
  skills: ['production', 'security'],
  intro: md(
    "CI runs on every push; a **release** runs when you decide a commit is a version. The usual trigger is pushing a Git tag such as `v1.4.2`. The release workflow then builds the artifacts (a container image, maybe binaries), tags them consistently with the version, publishes them, and records **provenance**: verifiable evidence of which workflow, repository and commit produced them.",
    "Releases are where supply-chain attacks pay off, so this is also where permissions matter most. The job that pushes images needs `packages: write`; the job that signs attestations needs `id-token: write`. Nothing else in the repository should have those.",
  ),
  analogy: md(
    "A release is a notarized shipment. Tagging `v1.4.2` is signing the order form. The workflow packs the goods (image, binaries), labels every box with the same order number (tags), seals them with a tamper-evident seal (digest and checksums), and the notary (Sigstore, via GitHub's attestation) stamps a certificate saying who packed it, where and when. The receiver checks the seal and the certificate before unpacking.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'cicd' } },
    caption: md(
      "The delivery half of the pipeline in a conceptual model. A tag push starts the release: build once, push to the registry with version tags, attach provenance, then hand the digest to deployment. Compare with the CI half, which runs on every commit and publishes nothing.",
    ),
  },
  internals: md(
    "### Triggering on tags",
    "`on: push: tags: ['v*']` runs the workflow when a matching tag is pushed. Inside it, `github.ref` is `refs/tags/v1.4.2` and `github.ref_name` is `v1.4.2`. Tag only commits that already passed CI on `main`, so a release never ships untested code.",
    "### Image tags from the Git tag",
    "`docker/metadata-action` computes image tags and OCI labels from the event. With `type=semver` patterns, tag `v1.4.2` produces `1.4.2`, `1.4` and (with a `{{major}}` pattern) `1`, plus `latest` by default. Pre-releases such as `v2.0.0-rc.1` get only their exact version: users pinned to `1.4` or `latest` never receive a release candidate. The floating tags (`1.4`, `1`) let consumers opt into patch or minor updates; the exact tag and the digest stay immutable.",
    "### Registry authentication",
    "For `ghcr.io`, the job logs in with the workflow's own `GITHUB_TOKEN` (no long-lived personal token), which needs `packages: write` to push. `docker/build-push-action` builds with BuildKit; with `platforms: linux/amd64,linux/arm64` and the cross-compiling Dockerfile from the multi-stage lesson, both images build natively and are pushed as one multi-platform index. Its `digest` output identifies exactly what was pushed.",
    "### Provenance and attestations",
    "`actions/attest` (and its wrapper `actions/attest-build-provenance`) creates a SLSA build-provenance attestation for a subject (an image digest or files), signed with a short-lived Sigstore certificate obtained through the workflow's OIDC token. That needs `id-token: write` and `attestations: write`. Consumers verify with `gh attestation verify`. Artifact attestations are available for public repositories on all current plans; private repositories need GitHub Enterprise Cloud.",
  ),
  deepDive: md(
    "### .github/workflows/release.yml",
    fence(`name: release

on:
  push:
    tags: ['v*']

permissions:
  contents: read

jobs:
  image:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
    steps:
      - uses: actions/checkout@v7
      - uses: docker/setup-buildx-action@v4
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: \${{ github.actor }}
          password: \${{ secrets.GITHUB_TOKEN }}
      - id: meta
        uses: docker/metadata-action@v6
        with:
          images: ghcr.io/\${{ github.repository }}
          tags: |
            type=semver,pattern={{version}}
            type=semver,pattern={{major}}.{{minor}}
            type=semver,pattern={{major}},enable=\${{ !startsWith(github.ref, 'refs/tags/v0.') }}
      - id: push
        uses: docker/build-push-action@v7
        with:
          context: .
          platforms: linux/amd64,linux/arm64
          push: true
          tags: \${{ steps.meta.outputs.tags }}
          labels: \${{ steps.meta.outputs.labels }}
          build-args: VERSION=\${{ steps.meta.outputs.version }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
      - uses: actions/attest@v4
        with:
          subject-name: ghcr.io/\${{ github.repository }}
          subject-digest: \${{ steps.push.outputs.digest }}
          push-to-registry: true

  binaries:
    runs-on: ubuntu-latest
    permissions:
      contents: write   # create the GitHub release
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-go@v7
        with:
          go-version-file: go.mod
      - name: Build
        run: |
          mkdir dist
          for target in linux/amd64 linux/arm64 darwin/arm64 windows/amd64; do
            os=\${target%/*}; arch=\${target#*/}
            out="dist/orders-api_\${GITHUB_REF_NAME#v}_\${os}_\${arch}"
            [ "$os" = windows ] && out="$out.exe"
            CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath \\
              -ldflags "-X main.version=\${GITHUB_REF_NAME#v}" -o "$out" ./cmd/api
          done
          (cd dist && sha256sum * > checksums.txt)
      - name: Publish release
        env:
          GH_TOKEN: \${{ github.token }}
        run: gh release create "$GITHUB_REF_NAME" dist/* --generate-notes --verify-tag`, 'yaml'),
    "Notes:",
    "- The `{{major}}` tag is disabled for `v0.x` releases: a bare `0` tag would promise compatibility that 0.x semver doesn't.\n- GHCR image names must be lowercase. `metadata-action` lowercases its output, but `github.repository` in `subject-name` does not; for repositories with capitals, compute a lowercase name first.\n- `cache-from/cache-to: type=gha` stores BuildKit's layer cache in the GitHub Actions cache. Go's own caches live in the Dockerfile's cache mounts.\n- Tools such as GoReleaser bundle the binaries job (cross-builds, archives, checksums, changelog) into one step, if you'd rather not script it.",
    "### Verifying what you published",
    fence(`gh attestation verify oci://ghcr.io/acme/orders-api:1.4.2 --owner acme
sha256sum --check --ignore-missing checksums.txt`, 'sh'),
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"maps"
	"slices"
	"strings"
)

// checksums renders a sha256sum-style file: "<hex>  <name>" per line, sorted.
func checksums(artifacts map[string][]byte) string {
	var b strings.Builder
	for _, name := range slices.Sorted(maps.Keys(artifacts)) {
		sum := sha256.Sum256(artifacts[name])
		fmt.Fprintf(&b, "%s  %s\\n", hex.EncodeToString(sum[:]), name)
	}
	return b.String()
}

// verify checks a downloaded artifact against the published checksums file.
func verify(sums, name string, data []byte) error {
	sc := bufio.NewScanner(strings.NewReader(sums))
	for sc.Scan() {
		want, file, ok := strings.Cut(sc.Text(), "  ")
		if !ok || file != name {
			continue
		}
		got := sha256.Sum256(data)
		if hex.EncodeToString(got[:]) != want {
			return fmt.Errorf("%s: checksum mismatch", name)
		}
		return nil
	}
	return fmt.Errorf("%s: not listed in checksums", name)
}

func main() {
	artifacts := map[string][]byte{
		"orders-api_1.4.2_linux_arm64": []byte("pretend arm64 binary"),
		"orders-api_1.4.2_linux_amd64": []byte("pretend amd64 binary"),
	}
	sums := checksums(artifacts)
	fmt.Print(sums)

	fmt.Println(verify(sums, "orders-api_1.4.2_linux_amd64", []byte("pretend amd64 binary")))
	fmt.Println(verify(sums, "orders-api_1.4.2_linux_amd64", []byte("tampered binary")))
	fmt.Println(verify(sums, "orders-api_1.4.2_darwin_arm64", nil))
}`,
    expectedOutput: `f18a58c164119fa52cc8af0b8667cf2bf89d154076c650b26f193f096ba43d4b  orders-api_1.4.2_linux_amd64
05436ab689d0774c7a1935ddd0cb1416e53e3b83c30ddd3a5b43ffa0916980bd  orders-api_1.4.2_linux_arm64
<nil>
orders-api_1.4.2_linux_amd64: checksum mismatch
orders-api_1.4.2_darwin_arm64: not listed in checksums`,
  },
  walkthrough: [
    { lines: [13, 21], text: "`checksums` produces the same format as `sha256sum`: hex digest, **two spaces**, file name. The names are sorted so the file is reproducible. This is the `checksums.txt` attached to a GitHub release." },
    { lines: [23, 30], text: "`verify` scans the published file for the artifact's line. `strings.Cut` on the two-space separator splits digest from name." },
    { lines: [31, 37], text: "Recompute the digest of the downloaded bytes and compare. A mismatch means corruption or tampering; a missing line means the file wasn't part of the release." },
    { lines: [40, 50], text: "Two fake artifacts (byte strings standing in for binaries), then three checks: the genuine file, a tampered one, and a platform that wasn't built. A checksum only proves the file matches the list; the provenance attestation is what proves who built the list." },
  ],
  mistakes: [
    {
      title: 'Granting write permissions to the whole workflow',
      wrong: `permissions: write-all

jobs:
  lint: ...
  image: ...`,
      right: `permissions:
  contents: read

jobs:
  image:
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write`,
      explanation: "Every job and every action in it would hold a token that can push code, publish packages and mint OIDC tokens. Keep the workflow default read-only and grant each scope only to the job that needs it.",
    },
    {
      title: 'Using a personal access token to push images',
      wrong: `password: \${{ secrets.MY_PAT }}`,
      right: `password: \${{ secrets.GITHUB_TOKEN }}
# with permissions: packages: write on the job`,
      explanation: "A personal token is long-lived, tied to a person, and usually broader than needed. The `GITHUB_TOKEN` expires when the job ends and is scoped by the `permissions` block.",
    },
    {
      title: 'Moving latest (or 1.x) to a release candidate',
      wrong: `tags: |
  type=raw,value=latest
  type=ref,event=tag`,
      right: `tags: |
  type=semver,pattern={{version}}
  type=semver,pattern={{major}}.{{minor}}`,
      explanation: "With `type=raw,value=latest`, pushing `v2.0.0-rc.1` repoints `latest` at a release candidate, and everyone tracking `latest` gets it. `type=semver` patterns leave pre-releases out of the floating tags.",
    },
    {
      title: 'Rebuilding the image in the deploy job',
      explanation: "If the deploy job rebuilds from source instead of using the digest the release job pushed, the deployed image isn't the attested one. Pass `steps.push.outputs.digest` to the deployment (for example in the GitOps PR) and deploy by digest.",
    },
  ],
  bestPractices: [
    "Release from semver tags on commits that already passed CI on main.",
    "Default `permissions: contents: read`; grant `packages`, `id-token`, `attestations` or `contents: write` only to the jobs that need them.",
    "Generate image tags with metadata-action semver patterns so pre-releases never move floating tags.",
    "Push multi-platform images built natively via cross-compilation, and record the digest.",
    "Publish checksums and a provenance attestation, and document how consumers verify them.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'The image job pushes to ghcr.io with `GITHUB_TOKEN` but the push is rejected with a `denied` error. The workflow has `permissions: contents: read` at the top and none on the job. What\'s missing?',
      options: [
        '`id-token: write`',
        '`packages: write` on the job',
        '`contents: write` on the job',
        'A personal access token',
      ],
      answer: 1,
      explanation: "Pushing to GitHub Container Registry with the workflow token requires the `packages: write` scope. `id-token` is for OIDC (attestations, cloud login), `contents: write` is for releases and pushes to the repo.",
    },
    {
      kind: 'mcq',
      prompt: 'With the semver patterns `{{version}}`, `{{major}}.{{minor}}` and `{{major}}`, which image tags does pushing Git tag `v2.0.0-rc.1` produce?',
      options: [
        '2.0.0-rc.1, 2.0, 2, latest',
        '2.0.0-rc.1 only',
        '2.0.0, 2.0, 2',
        'v2.0.0-rc.1 and latest',
      ],
      answer: 1,
      explanation: "metadata-action only extends `{{version}}` for pre-releases, so floating tags and `latest` keep pointing at the last stable release.",
    },
    {
      kind: 'findbug',
      prompt: 'This step should sign a provenance attestation for the pushed image but fails to obtain a signing certificate. Click the line responsible.',
      code: `jobs:
  image:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      packages: write
      attestations: write
    steps:
      - uses: actions/checkout@v7
      - id: push
        uses: docker/build-push-action@v7
        with:
          push: true
          tags: ghcr.io/acme/orders-api:1.4.2
      - uses: actions/attest@v4
        with:
          subject-name: ghcr.io/acme/orders-api
          subject-digest: \${{ steps.push.outputs.digest }}`,
      bugLines: [4, 5, 6, 7],
      explanation: "The permissions block lacks `id-token: write`. Without it the action can't request the OIDC token it exchanges for a short-lived Sigstore signing certificate. (A real job would also need to log in to ghcr.io before pushing.)",
    },
    {
      kind: 'predict',
      prompt: 'What does this print?',
      code: `package main

import (
	"crypto/sha256"
	"fmt"
)

func main() {
	a := sha256.Sum256([]byte("orders-api"))
	b := sha256.Sum256([]byte("orders-api "))
	fmt.Println(len(a), a == b, fmt.Sprintf("%x", a)[:8] == fmt.Sprintf("%x", b)[:8])
}`,
      answer: `32 false false`,
      explanation: "A SHA-256 digest is 32 bytes. Arrays are comparable, and one extra space changes the whole digest, including (almost certainly, and in this case) its first 8 hex characters.",
    },
  ],
  exercises: [
    {
      id: 'l7-github-actions-release-ex1',
      title: 'Image tags from a release tag',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `imageTags(gitTag)` with the same rules as the release workflow:",
        "- The tag must be `vMAJOR.MINOR.PATCH` with numeric parts, optionally followed by `-PRERELEASE` (non-empty).\n- Stable `v1.4.2` → `1.4.2`, `1.4`, `1`, `latest`, in that order.\n- For major version 0, omit the bare major tag: `v0.9.1` → `0.9.1`, `0.9`, `latest`.\n- Pre-release `v2.0.0-rc.1` → just `2.0.0-rc.1`.\n- Anything else is an error.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

// imageTags returns the image tags to push for a release Git tag.
//
//	v1.4.2        -> 1.4.2, 1.4, 1, latest
//	v0.9.1        -> 0.9.1, 0.9, latest      (no bare "0")
//	v2.0.0-rc.1   -> 2.0.0-rc.1              (pre-release: exact tag only)
func imageTags(gitTag string) ([]string, error) {
	// TODO: strip the "v", split off a pre-release, validate three
	// numeric parts, and build the tag list described above.
	return []string{strings.TrimPrefix(gitTag, "v")}, nil
}

func main() {
	for _, t := range []string{"v1.4.2", "v0.9.1", "v2.0.0-rc.1", "1.4.2", "v1.4"} {
		tags, err := imageTags(t)
		fmt.Println(t, tags, err)
	}
}`,
      solution: `package main

import (
	"fmt"
	"strconv"
	"strings"
)

// imageTags returns the image tags to push for a release Git tag.
//
//	v1.4.2        -> 1.4.2, 1.4, 1, latest
//	v0.9.1        -> 0.9.1, 0.9, latest      (no bare "0")
//	v2.0.0-rc.1   -> 2.0.0-rc.1              (pre-release: exact tag only)
func imageTags(gitTag string) ([]string, error) {
	v, ok := strings.CutPrefix(gitTag, "v")
	if !ok {
		return nil, fmt.Errorf("tag %q must start with v", gitTag)
	}
	core, pre, isPre := strings.Cut(v, "-")
	parts := strings.Split(core, ".")
	if len(parts) != 3 || (isPre && pre == "") {
		return nil, fmt.Errorf("tag %q is not vMAJOR.MINOR.PATCH[-PRERELEASE]", gitTag)
	}
	for _, p := range parts {
		if _, err := strconv.ParseUint(p, 10, 64); err != nil {
			return nil, fmt.Errorf("tag %q: bad number %q", gitTag, p)
		}
	}
	if isPre {
		return []string{v}, nil
	}
	tags := []string{v, parts[0] + "." + parts[1]}
	if parts[0] != "0" {
		tags = append(tags, parts[0])
	}
	return append(tags, "latest"), nil
}

func main() {
	for _, t := range []string{"v1.4.2", "v0.9.1", "v2.0.0-rc.1", "1.4.2", "v1.4"} {
		tags, err := imageTags(t)
		fmt.Println(t, tags, err)
	}
}`,
      hints: [
        "`strings.CutPrefix(gitTag, \"v\")` (Go 1.20) tells you whether the prefix was there.",
        "`strings.Cut(v, \"-\")` separates the core version from a pre-release; then split the core on `.` and require exactly 3 parts.",
        "`strconv.ParseUint(p, 10, 64)` rejects empty strings and non-digits, which covers `v1..2` and `vx.y.z`.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestImageTags(t *testing.T) {
	tests := []struct {
		tag  string
		want []string
	}{
		{"v1.4.2", []string{"1.4.2", "1.4", "1", "latest"}},
		{"v10.0.3", []string{"10.0.3", "10.0", "10", "latest"}},
		{"v0.9.1", []string{"0.9.1", "0.9", "latest"}},
		{"v2.0.0-rc.1", []string{"2.0.0-rc.1"}},
		{"v1.5.0-beta.2", []string{"1.5.0-beta.2"}},
	}
	for _, tt := range tests {
		got, err := imageTags(tt.tag)
		if err != nil {
			t.Errorf("imageTags(%q) error: %v", tt.tag, err)
			continue
		}
		if !slices.Equal(got, tt.want) {
			t.Errorf("imageTags(%q) = %q, want %q", tt.tag, got, tt.want)
		}
	}
}

func TestImageTagsInvalid(t *testing.T) {
	for _, tag := range []string{"", "1.4.2", "v1.4", "v1.4.2.1", "vx.y.z", "v1.4.2-", "v1..2", "release-1"} {
		if got, err := imageTags(tag); err == nil {
			t.Errorf("imageTags(%q) = %q, want an error", tag, got)
		}
	}
}` },
      expectedOutputDescription: '`TestImageTags` and `TestImageTagsInvalid` pass.',
    },
  ],
  summary: [
    'Release workflows run on semver tag pushes and publish artifacts built once from that commit.',
    'metadata-action semver patterns give 1.4.2, 1.4, 1 and latest for stable releases and only the exact tag for pre-releases.',
    'Use GITHUB_TOKEN with per-job permissions: packages: write to push, id-token and attestations: write to attest, contents: write to create releases.',
    'Publish checksums for binaries and provenance attestations for images and files; consumers verify with sha256sum and gh attestation verify.',
  ],
  furtherReading: [
    { title: 'GitHub Docs: Publishing Docker images', url: 'https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images', kind: 'official' },
    { title: 'docker/metadata-action', url: 'https://github.com/docker/metadata-action', kind: 'repo' },
    { title: 'docker/build-push-action', url: 'https://github.com/docker/build-push-action', kind: 'repo' },
    { title: 'actions/attest', url: 'https://github.com/actions/attest', kind: 'repo' },
    { title: 'GitHub Docs: Using artifact attestations to establish provenance for builds', url: 'https://docs.github.com/en/actions/security-guides/using-artifact-attestations-to-establish-provenance-for-builds', kind: 'official' },
  ],
  thinking: {
    model:
      'A release is the one moment a commit becomes something other people will trust and run. Treat the release job like a notary: it builds once from the tagged commit, stamps every artifact with the version, signs a record of how and where it was made, and holds publishing rights only for the minutes it needs them.',
    questions: [
      'What exactly triggers a release, and can someone without release rights cause one?',
      'Which jobs need `packages`, `contents`, `id-token` or `attestations` write access, and do only those jobs have it?',
      'Which tags will this version receive, and is a pre-release kept away from `latest`?',
      'How will a consumer check that an artifact came from this repository and commit?',
      'Is any later job rebuilding instead of reusing the digest that was published?',
    ],
    approach: [
      'Trigger on pushes of semver tags, and restrict who can create them.',
      'Derive image tags from the Git tag with `metadata-action` and build the multi-platform image once.',
      'Push with a `GITHUB_TOKEN` scoped to that job, not a personal access token.',
      'Publish checksums, and generate build-provenance attestations for images and binaries.',
      'As a final step, verify the published artifacts with `sha256sum` and `gh attestation verify`.',
    ],
    rulesOfThumb: [
      'Permissions are set per job; no workflow-wide write scopes.',
      'Pre-releases get only their exact tag; never move `latest` or a major alias to a release candidate.',
      'Deploy jobs reference the digest the build job produced; they never rebuild.',
    ],
    misconceptions: [
      {
        myth: 'Signing or attesting an artifact proves it is safe.',
        reality: 'It proves where and how it was built. That defends against tampering and impostor artifacts, not against bugs or a malicious commit.',
      },
      {
        myth: 'A personal access token is the simplest way to push images.',
        reality: 'It carries a person\'s broad, long-lived permissions. `GITHUB_TOKEN` is scoped to the repository and expires when the job ends.',
      },
    ],
    models: ['think-like-an-attacker', 'blast-radius', 'reversible-decisions'],
  },
}
