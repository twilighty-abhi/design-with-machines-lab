import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from './md.ts'

const exampleCode = "package main\n\nimport (\n\t\"crypto/sha256\"\n\t\"encoding/hex\"\n\t\"encoding/json\"\n\t\"fmt\"\n)\n\n// digest is how OCI names every blob: the hash of its exact bytes.\nfunc digest(b []byte) string {\n\tsum := sha256.Sum256(b)\n\treturn \"sha256:\" + hex.EncodeToString(sum[:])\n}\n\ntype Descriptor struct {\n\tMediaType string `json:\"mediaType\"`\n\tDigest    string `json:\"digest\"`\n\tSize      int64  `json:\"size\"`\n}\n\ntype Manifest struct {\n\tSchemaVersion int          `json:\"schemaVersion\"`\n\tMediaType     string       `json:\"mediaType\"`\n\tConfig        Descriptor   `json:\"config\"`\n\tLayers        []Descriptor `json:\"layers\"`\n}\n\n// Registry is a toy content-addressed blob store plus a tag table.\ntype Registry struct {\n\tblobs map[string][]byte\n\ttags  map[string]string // \"orders:1.4.2\" -> manifest digest\n}\n\nfunc (r *Registry) put(b []byte) (d string, uploaded bool) {\n\td = digest(b)\n\tif _, ok := r.blobs[d]; ok {\n\t\treturn d, false // already there: nothing to upload\n\t}\n\tr.blobs[d] = b\n\treturn d, true\n}\n\n// push uploads the layers, the config and the manifest, then points tag at it.\nfunc (r *Registry) push(tag string, config []byte, layers ...[]byte) string {\n\tm := Manifest{SchemaVersion: 2, MediaType: \"application/vnd.oci.image.manifest.v1+json\"}\n\tsent := 0\n\tfor _, l := range layers {\n\t\td, up := r.put(l)\n\t\tif up {\n\t\t\tsent++\n\t\t}\n\t\tm.Layers = append(m.Layers, Descriptor{\"application/vnd.oci.image.layer.v1.tar+gzip\", d, int64(len(l))})\n\t}\n\tcd, _ := r.put(config)\n\tm.Config = Descriptor{\"application/vnd.oci.image.config.v1+json\", cd, int64(len(config))}\n\tmb, _ := json.Marshal(m)\n\tmd, _ := r.put(mb)\n\tr.tags[tag] = md\n\tfmt.Printf(\"push %-13s %d of %d layers uploaded, manifest %s\\n\", tag, sent, len(layers), md[:19])\n\treturn md\n}\n\nfunc main() {\n\treg := &Registry{blobs: map[string][]byte{}, tags: map[string]string{}}\n\tbase := []byte(\"distroless/static: ca-certificates, tzdata, /etc/passwd (nonroot)\")\n\tv1 := []byte(\"/server built from commit a1b2c3\")\n\tv2 := []byte(\"/server built from commit d4e5f6\")\n\n\td1 := reg.push(\"orders:1.4.2\", []byte(`{\"entrypoint\":[\"/server\"],\"v\":\"1.4.2\"}`), base, v1)\n\treg.push(\"orders:1.4.3\", []byte(`{\"entrypoint\":[\"/server\"],\"v\":\"1.4.3\"}`), base, v2)\n\n\t// Same bytes, same digest: rebuilding identical content changes nothing.\n\td1again := reg.push(\"orders:1.4.2\", []byte(`{\"entrypoint\":[\"/server\"],\"v\":\"1.4.2\"}`), base, v1)\n\tfmt.Println(\"identical rebuild has the same digest:\", d1 == d1again)\n\n\t// Tags are mutable pointers; digests are not.\n\treg.tags[\"orders:latest\"] = reg.tags[\"orders:1.4.2\"]\n\tfmt.Println(\"latest ->\", reg.tags[\"orders:latest\"][:19])\n\treg.tags[\"orders:latest\"] = reg.tags[\"orders:1.4.3\"]\n\tfmt.Println(\"latest ->\", reg.tags[\"orders:latest\"][:19], \"(moved)\")\n\tfmt.Println(\"blobs stored:\", len(reg.blobs))\n}"

const sharedStarter = "package main\n\nimport (\n\t\"errors\"\n\t\"fmt\"\n)\n\nvar ErrUnsupported = errors.New(\"unsupported manifest\")\n\ntype Descriptor struct {\n\tMediaType string `json:\"mediaType\"`\n\tDigest    string `json:\"digest\"`\n\tSize      int64  `json:\"size\"`\n}\n\ntype Manifest struct {\n\tSchemaVersion int          `json:\"schemaVersion\"`\n\tMediaType     string       `json:\"mediaType\"`\n\tConfig        Descriptor   `json:\"config\"`\n\tLayers        []Descriptor `json:\"layers\"`\n}\n\n// ParseManifest decodes an OCI image manifest. It returns an error wrapping\n// ErrUnsupported unless schemaVersion is 2 and mediaType is\n// \"application/vnd.oci.image.manifest.v1+json\".\nfunc ParseManifest(b []byte) (Manifest, error) {\n\t// TODO: json.Unmarshal, then validate\n\treturn Manifest{}, nil\n}\n\n// SharedLayers returns the digests of layers that appear in both images (in\n// the order they appear in a, each once) and the total size of those layers:\n// the bytes a node that already has image a does not download to run b.\nfunc SharedLayers(a, b []byte) (shared []string, saved int64, err error) {\n\t// TODO\n\treturn nil, 0, nil\n}\n\nconst v1 = `{\"schemaVersion\":2,\"mediaType\":\"application/vnd.oci.image.manifest.v1+json\",\n \"config\":{\"mediaType\":\"application/vnd.oci.image.config.v1+json\",\"digest\":\"sha256:c1\",\"size\":900},\n \"layers\":[{\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:base\",\"size\":2000000},\n           {\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:app1\",\"size\":9000000}]}`\n\nconst v2 = `{\"schemaVersion\":2,\"mediaType\":\"application/vnd.oci.image.manifest.v1+json\",\n \"config\":{\"mediaType\":\"application/vnd.oci.image.config.v1+json\",\"digest\":\"sha256:c2\",\"size\":900},\n \"layers\":[{\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:base\",\"size\":2000000},\n           {\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:app2\",\"size\":9100000}]}`\n\nfunc main() {\n\tfmt.Println(SharedLayers([]byte(v1), []byte(v2)))\n}\n"

const sharedSolution = "package main\n\nimport (\n\t\"encoding/json\"\n\t\"errors\"\n\t\"fmt\"\n)\n\nvar ErrUnsupported = errors.New(\"unsupported manifest\")\n\ntype Descriptor struct {\n\tMediaType string `json:\"mediaType\"`\n\tDigest    string `json:\"digest\"`\n\tSize      int64  `json:\"size\"`\n}\n\ntype Manifest struct {\n\tSchemaVersion int          `json:\"schemaVersion\"`\n\tMediaType     string       `json:\"mediaType\"`\n\tConfig        Descriptor   `json:\"config\"`\n\tLayers        []Descriptor `json:\"layers\"`\n}\n\n// ParseManifest decodes an OCI image manifest. It returns an error wrapping\n// ErrUnsupported unless schemaVersion is 2 and mediaType is\n// \"application/vnd.oci.image.manifest.v1+json\".\nfunc ParseManifest(b []byte) (Manifest, error) {\n\tvar m Manifest\n\tif err := json.Unmarshal(b, &m); err != nil {\n\t\treturn Manifest{}, err\n\t}\n\tif m.SchemaVersion != 2 || m.MediaType != \"application/vnd.oci.image.manifest.v1+json\" {\n\t\treturn Manifest{}, fmt.Errorf(\"%w: schemaVersion %d, mediaType %q\", ErrUnsupported, m.SchemaVersion, m.MediaType)\n\t}\n\treturn m, nil\n}\n\n// SharedLayers returns the digests of layers that appear in both images (in\n// the order they appear in a, each once) and the total size of those layers:\n// the bytes a node that already has image a does not download to run b.\nfunc SharedLayers(a, b []byte) (shared []string, saved int64, err error) {\n\tma, err := ParseManifest(a)\n\tif err != nil {\n\t\treturn nil, 0, err\n\t}\n\tmb, err := ParseManifest(b)\n\tif err != nil {\n\t\treturn nil, 0, err\n\t}\n\tinB := make(map[string]bool)\n\tfor _, l := range mb.Layers {\n\t\tinB[l.Digest] = true\n\t}\n\tseen := make(map[string]bool)\n\tfor _, l := range ma.Layers {\n\t\tif inB[l.Digest] && !seen[l.Digest] {\n\t\t\tseen[l.Digest] = true\n\t\t\tshared = append(shared, l.Digest)\n\t\t\tsaved += l.Size\n\t\t}\n\t}\n\treturn shared, saved, nil\n}\n\nconst v1 = `{\"schemaVersion\":2,\"mediaType\":\"application/vnd.oci.image.manifest.v1+json\",\n \"config\":{\"mediaType\":\"application/vnd.oci.image.config.v1+json\",\"digest\":\"sha256:c1\",\"size\":900},\n \"layers\":[{\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:base\",\"size\":2000000},\n           {\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:app1\",\"size\":9000000}]}`\n\nconst v2 = `{\"schemaVersion\":2,\"mediaType\":\"application/vnd.oci.image.manifest.v1+json\",\n \"config\":{\"mediaType\":\"application/vnd.oci.image.config.v1+json\",\"digest\":\"sha256:c2\",\"size\":900},\n \"layers\":[{\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:base\",\"size\":2000000},\n           {\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:app2\",\"size\":9100000}]}`\n\nfunc main() {\n\tfmt.Println(SharedLayers([]byte(v1), []byte(v2)))\n}\n"

const sharedTest = "package main\n\nimport (\n\t\"errors\"\n\t\"fmt\"\n\t\"slices\"\n\t\"strings\"\n\t\"testing\"\n)\n\nfunc manifest(layers ...string) string {\n\tvar ls []string\n\tfor _, l := range layers {\n\t\tname, size, _ := strings.Cut(l, \"=\")\n\t\tls = append(ls, fmt.Sprintf(`{\"mediaType\":\"application/vnd.oci.image.layer.v1.tar+gzip\",\"digest\":\"sha256:%s\",\"size\":%s}`, name, size))\n\t}\n\treturn `{\"schemaVersion\":2,\"mediaType\":\"application/vnd.oci.image.manifest.v1+json\",` +\n\t\t`\"config\":{\"mediaType\":\"application/vnd.oci.image.config.v1+json\",\"digest\":\"sha256:cfg\",\"size\":512},` +\n\t\t`\"layers\":[` + strings.Join(ls, \",\") + `]}`\n}\n\nfunc TestSharedLayers(t *testing.T) {\n\ttests := []struct {\n\t\ta, b   string\n\t\tshared []string\n\t\tsaved  int64\n\t}{\n\t\t{manifest(\"base=100\", \"deps=50\", \"app1=10\"), manifest(\"base=100\", \"deps=50\", \"app2=11\"), []string{\"sha256:base\", \"sha256:deps\"}, 150},\n\t\t{manifest(\"base=100\", \"app1=10\"), manifest(\"other=100\", \"app2=10\"), nil, 0},\n\t\t{manifest(\"x=7\", \"base=100\", \"x=7\"), manifest(\"base=100\", \"x=7\"), []string{\"sha256:x\", \"sha256:base\"}, 107},\n\t}\n\tfor i, tt := range tests {\n\t\tshared, saved, err := SharedLayers([]byte(tt.a), []byte(tt.b))\n\t\tif err != nil || !slices.Equal(shared, tt.shared) || saved != tt.saved {\n\t\t\tt.Errorf(\"case %d: got %v, %d, %v; want %v, %d, nil\", i, shared, saved, err, tt.shared, tt.saved)\n\t\t}\n\t}\n}\n\nfunc TestRejects(t *testing.T) {\n\tgood := manifest(\"base=1\")\n\tindex := strings.Replace(good, \"application/vnd.oci.image.manifest.v1+json\", \"application/vnd.oci.image.index.v1+json\", 1)\n\tv1 := strings.Replace(good, `\"schemaVersion\":2`, `\"schemaVersion\":1`, 1)\n\tfor _, bad := range []string{index, v1} {\n\t\tif _, _, err := SharedLayers([]byte(good), []byte(bad)); !errors.Is(err, ErrUnsupported) {\n\t\t\tt.Errorf(\"SharedLayers(good, %.60s...) error = %v, want ErrUnsupported\", bad, err)\n\t\t}\n\t\tif _, _, err := SharedLayers([]byte(bad), []byte(good)); !errors.Is(err, ErrUnsupported) {\n\t\t\tt.Errorf(\"SharedLayers(%.60s..., good) error = %v, want ErrUnsupported\", bad, err)\n\t\t}\n\t}\n\tif _, _, err := SharedLayers([]byte(\"{\"), []byte(good)); err == nil {\n\t\tt.Error(\"invalid JSON accepted\")\n\t}\n}\n"

const refStarter = String.raw`package main

import "fmt"

type Ref struct {
	Registry   string
	Repository string
	Tag        string
	Digest     string
}

// ParseRef splits an image reference the way Docker and containerd do:
//
//	[registry/]repository[:tag][@digest]
//
//   - The first path component is a registry only if it contains "." or ":"
//     or is "localhost"; otherwise the registry is "docker.io".
//   - On docker.io, a one-component repository gets the "library/" prefix.
//   - A ":" is a tag separator only after the last "/" (before it, it is a
//     registry port).
//   - With no tag and no digest, the tag is "latest".
func ParseRef(s string) Ref {
	// TODO
	return Ref{Repository: s}
}

func main() {
	fmt.Printf("%+v\n", ParseRef("golang:1.27"))
	fmt.Printf("%+v\n", ParseRef("registry.example.com:5000/team/orders@sha256:4f1c"))
}
`

const refSolution = String.raw`package main

import (
	"fmt"
	"strings"
)

type Ref struct {
	Registry   string
	Repository string
	Tag        string
	Digest     string
}

// ParseRef splits an image reference the way Docker and containerd do:
//
//	[registry/]repository[:tag][@digest]
//
//   - The first path component is a registry only if it contains "." or ":"
//     or is "localhost"; otherwise the registry is "docker.io".
//   - On docker.io, a one-component repository gets the "library/" prefix.
//   - A ":" is a tag separator only after the last "/" (before it, it is a
//     registry port).
//   - With no tag and no digest, the tag is "latest".
func ParseRef(s string) Ref {
	var r Ref
	s, r.Digest, _ = strings.Cut(s, "@")
	if i := strings.LastIndex(s, ":"); i > strings.LastIndex(s, "/") {
		s, r.Tag = s[:i], s[i+1:]
	}
	first, rest, found := strings.Cut(s, "/")
	if found && (strings.ContainsAny(first, ".:") || first == "localhost") {
		r.Registry, r.Repository = first, rest
	} else {
		r.Registry, r.Repository = "docker.io", s
	}
	if r.Registry == "docker.io" && !strings.Contains(r.Repository, "/") {
		r.Repository = "library/" + r.Repository
	}
	if r.Tag == "" && r.Digest == "" {
		r.Tag = "latest"
	}
	return r
}

func main() {
	fmt.Printf("%+v\n", ParseRef("golang:1.27"))
	fmt.Printf("%+v\n", ParseRef("registry.example.com:5000/team/orders@sha256:4f1c"))
}
`

const refTest = String.raw`package main

import "testing"

func TestParseRef(t *testing.T) {
	tests := []struct {
		in   string
		want Ref
	}{
		{"golang", Ref{"docker.io", "library/golang", "latest", ""}},
		{"golang:1.27", Ref{"docker.io", "library/golang", "1.27", ""}},
		{"bitnami/redis:7.4", Ref{"docker.io", "bitnami/redis", "7.4", ""}},
		{"gcr.io/distroless/static-debian13:nonroot", Ref{"gcr.io", "distroless/static-debian13", "nonroot", ""}},
		{"localhost/orders", Ref{"localhost", "orders", "latest", ""}},
		{"localhost:5000/orders:1.4.2", Ref{"localhost:5000", "orders", "1.4.2", ""}},
		{"registry.example.com:5000/team/orders", Ref{"registry.example.com:5000", "team/orders", "latest", ""}},
		{"registry.example.com/team/orders@sha256:4f1c", Ref{"registry.example.com", "team/orders", "", "sha256:4f1c"}},
		{"orders:1.4.2@sha256:4f1c", Ref{"docker.io", "library/orders", "1.4.2", "sha256:4f1c"}},
	}
	for _, tt := range tests {
		if got := ParseRef(tt.in); got != tt.want {
			t.Errorf("ParseRef(%q) = %+v, want %+v", tt.in, got, tt.want)
		}
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cont-images',
  moduleId: 'b6-m2-containers',
  title: 'Images, layers and registries',
  minutes: 14,
  glossary: ['sd-container-image', 'sd-oci-manifest', 'sd-image-digest', 'sd-multi-stage-build', 'sd-distroless'],
  objectives: [
    'Describe an OCI image: index, manifest, config and layers, all addressed by digest',
    'Explain how registries deduplicate layers and what push and pull actually transfer',
    'Choose between tags and digests and explain why mutable tags break rollbacks',
    'Build small, multi-architecture images for Go and keep the build cache effective',
  ],
  skills: ['cloud', 'production'],
  intro: md(
    "The previous lesson treated an image as \"a stack of layers\". This lesson opens the box. An image is a few small JSON documents and some tar archives, each named by the **SHA-256 digest of its bytes**. That one design choice explains most of what you see in practice: why a second push uploads almost nothing, why two services built on the same base share disk space on a node, why `:latest` is a trap, and why pinning a digest is the only way to know exactly what runs in production.",
    "We also cover what makes a **good image for Go**: small, static, non-root, built for every CPU architecture you deploy on, and built fast thanks to the cache.",
  ),
  analogy: md(
    "Think of a library that stores books by the fingerprint of their exact text instead of by title. Two identical copies have the same fingerprint, so the library keeps only one. A **manifest** is a reading list: \"chapters with fingerprints A, B and C, in that order\". The reading list itself has a fingerprint too.",
    "A **tag** is a sticky note on the shelf saying \"the current edition of orders is reading list X\". Anyone can move the sticky note to another list. A **digest** is the fingerprint of the list itself: if you ask for that, you get exactly that list or nothing.",
  ),
  visual: {
    spec: { kind: 'cloud', props: { scenario: 'containers' } },
    caption: md(
      "Simulation (model). Switch to the \"Image layers + build cache\" view. Each Dockerfile instruction that changes the filesystem produces a read-only layer; a container adds one writable layer on top. Change a source file or `go.mod` and rebuild: every step before the first changed input is a cache hit, every step after it runs again. Those cached, unchanged layers are also the ones a registry and a node already have.",
    ),
  },
  internals: md(
    "### What an OCI image is",
    "The Open Container Initiative image specification defines four kinds of content, each stored as a **blob** and referenced by a **descriptor** (`mediaType`, `digest`, `size`):",
    "- **Layers**: tar archives (usually gzip- or zstd-compressed) of filesystem changes. Deleting a file in a later layer adds a \"whiteout\" entry; the bytes stay in the earlier layer.\n- **Config**: JSON with the runtime defaults (`Entrypoint`, `Cmd`, `Env`, `User`, `WorkingDir`), the target OS and architecture, and the digests of the uncompressed layers.\n- **Manifest**: JSON listing the config and the ordered layers for **one** platform.\n- **Index** (\"manifest list\" in Docker terms): JSON listing one manifest per platform (`linux/amd64`, `linux/arm64`, ...). A runtime picks the entry for its own platform.",
    fence(`{
  "schemaVersion": 2,
  "mediaType": "application/vnd.oci.image.manifest.v1+json",
  "config": {
    "mediaType": "application/vnd.oci.image.config.v1+json",
    "digest": "sha256:b5b2b2c507a0944348e0303114d8d93aaaa081732b86451d9bce1f432a537bc7",
    "size": 7023
  },
  "layers": [
    {
      "mediaType": "application/vnd.oci.image.layer.v1.tar+gzip",
      "digest": "sha256:9834876dcfb05cb167a5c24953eba58c4ac89b1adf57f28f2f9d09af107ee8f0",
      "size": 32654
    }
  ]
}`, 'json'),
    "The digest of a blob is `sha256:` + the hex SHA-256 of its exact bytes. Because the manifest names its config and layers by digest, and the image's own identity is the digest of the manifest (or index), **changing any byte anywhere changes the image digest**. That makes images content-addressed and tamper-evident.",
    "### Registries and the distribution protocol",
    "A registry implements the OCI distribution specification, an HTTP API: `GET /v2/<name>/manifests/<tag-or-digest>` returns a manifest, `GET /v2/<name>/blobs/<digest>` returns a blob, and a push uploads blobs first and the manifest last. Before uploading a blob, the client asks whether the registry already has that digest (`HEAD .../blobs/<digest>`); if it does, nothing is sent. A node pulling an image does the same in reverse: it downloads only the layers it does not already have. A **tag** is just a name in the registry that points to a manifest digest, and pushing the same tag again moves it.",
    "### Tags vs digests",
    "- `orders:1.4.2` is readable, but mutable: someone (or a CI job) can push a different image under the same tag.\n- `orders@sha256:5c31…` is immutable: the registry can only return content with that digest, and the client verifies it.\n- `orders:latest` (and an omitted tag, which means `latest`) is just a tag that happens to be the default. Nothing guarantees it is the newest build.",
    "In Kubernetes, `imagePullPolicy` defaults to `Always` when the tag is `:latest` or omitted and to `IfNotPresent` otherwise. So with a reused tag, different nodes can keep running different cached images under the same name.",
    "### Reproducible builds",
    "Content addressing pays off most when identical inputs produce identical bytes. Docker builds are not byte-for-byte reproducible by default (timestamps in layers and in the config's `created` field). Go helps: `-trimpath` removes local paths from the binary, and the Go toolchain itself is built reproducibly. Build tools can pin timestamps with `SOURCE_DATE_EPOCH`. Even without full reproducibility, layer **caching** still reuses unchanged layers by digest.",
  ),
  deepDive: md(
    "### Multi-architecture images for Go",
    "Go cross-compiles without an emulator, so a multi-platform build can run the compiler natively on the build machine (`$BUILDPLATFORM`) and only target the output platform (`TARGETOS`/`TARGETARCH`, set automatically by BuildKit):",
    fence(`# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM golang:1.27 AS build
ARG TARGETOS
ARG TARGETARCH
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod \\
    --mount=type=cache,target=/root/.cache/go-build \\
    CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH \\
    go build -trimpath -o /out/server ./cmd/server

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/server /server
ENTRYPOINT ["/server"]`, 'dockerfile'),
    fence(`docker buildx build --platform linux/amd64,linux/arm64 \\
  -t registry.example.com/team/orders:1.4.2 --push .`, 'bash'),
    "The result is an **index** with two manifests. The cache mounts keep the module and build caches between builds without putting them into a layer. Tools such as `ko` build Go images without a Dockerfile at all: they compile the binary and append it as a single layer on a small base image.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Build once, pull by digest',
        design: {
          nodes: [
            { id: 'ci', kind: 'worker', label: 'CI builder', x: 140, y: 300, config: { builds: 'linux/amd64 + linux/arm64', output: 'index sha256:5c31…' } },
            { id: 'reg', kind: 'object-storage', label: 'Container registry', x: 480, y: 300, config: { stores: 'blobs by digest', tags: 'orders:1.4.3 → sha256:5c31…' } },
            { id: 'nodeA', kind: 'go-service', label: 'Node A (amd64)', x: 820, y: 180, replicas: 2, config: { cached: 'base layer' } },
            { id: 'nodeB', kind: 'go-service', label: 'Node B (arm64)', x: 820, y: 420, replicas: 2, config: { cached: 'nothing yet' } },
          ],
          edges: [
            { id: 'e1', from: 'ci', to: 'reg', protocol: 'https', label: 'push: missing blobs, then manifest' },
            { id: 'e2', from: 'nodeA', to: 'reg', protocol: 'https', label: 'pull amd64 manifest + new layer' },
            { id: 'e3', from: 'nodeB', to: 'reg', protocol: 'https', label: 'pull arm64 manifest + all layers' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Release 1.4.3',
              steps: [
                { edge: 'e1', note: 'CI uploads only the blobs the registry lacks (the new app layers, configs, manifests and index), then tags the index.' },
                { edge: 'e2', note: 'Node A resolves the digest, picks the amd64 manifest from the index and downloads only the app layer: it already has the base.' },
                { edge: 'e2', reverse: true },
                { edge: 'e3', note: 'Node B has nothing cached for arm64, so it downloads every layer of the arm64 manifest.' },
                { edge: 'e3', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "One build produces one index digest. Every environment deploys that digest, nodes fetch only the layers they lack for their own architecture, and the tag is only a convenient name for humans.",
    ),
  },
  tradeoffs: md(
    "### Base image choice for Go",
    "- **scratch**: empty. Smallest possible, nothing to patch, but you must add CA certificates (for outbound TLS), time zone data (or `import _ \"time/tzdata\"`) and a non-root user yourself, and there is no shell.\n- **distroless/static**: CA certificates, tzdata, `/etc/passwd` with a `nonroot` user, nothing else. The usual default for `CGO_ENABLED=0` Go binaries.\n- **distroless/base or a slim distribution**: glibc for cgo binaries; distribution images (Debian slim, Alpine) add a shell and package manager, which help debugging and add attack surface and CVE-scanner noise. Alpine uses musl libc, a frequent source of surprises for cgo binaries built against glibc.",
    "### Few layers or many?",
    "Fewer, larger layers pull with fewer requests; more, smaller layers share and cache better. What matters most is **order**: put what changes rarely (base, dependencies) first and the binary last. For Go the final image is usually just base + one binary layer.",
    "### Tags or digests in deployment manifests?",
    "Digests give exact, verifiable deploys and meaningful rollbacks, but are unreadable and need tooling to update (CI writes them, or a GitOps tool resolves them). Version tags are readable and fine **if** your registry enforces tag immutability (many managed registries offer this). `:latest` belongs only in local experiments.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `push orders:1.4.2  2 of 2 layers uploaded, manifest sha256:bfed104b469c
push orders:1.4.3  1 of 2 layers uploaded, manifest sha256:5c31705eebcd
push orders:1.4.2  0 of 2 layers uploaded, manifest sha256:bfed104b469c
identical rebuild has the same digest: true
latest -> sha256:bfed104b469c
latest -> sha256:5c31705eebcd (moved)
blobs stored: 7`,
  },
  walkthrough: [
    { lines: [11, 14], text: "A digest is `sha256:` plus the hex hash of the exact bytes. This is the only identity a blob has in a registry." },
    { lines: [16, 28], text: "Go structs for the OCI descriptor and manifest, with the same JSON field names as the specification." },
    { lines: [30, 43], text: "A toy registry: blobs keyed by digest, and a tag table mapping names to manifest digests. `put` stores a blob only if its digest is new, like the `HEAD` check a real client makes before uploading." },
    { lines: [45, 62], text: "`push` stores the layers, then the config, then a manifest that refers to both by digest, and finally moves the tag. The manifest's own digest identifies the image." },
    { lines: [64, 71], text: "Two releases share the base layer. The second push uploads only one of its two layers: the base is already there. This is why pushing a new version of a service is fast and cheap." },
    { lines: [73, 75], text: "Pushing identical bytes again uploads nothing and produces the same manifest digest. (Real builds need pinned timestamps for this; see Reproducible builds.)" },
    { lines: [77, 82], text: "Moving `latest` is just rewriting one entry in the tag table: the same name now means a different image. The 7 stored blobs are 3 layers, 2 configs and 2 manifests; nothing was duplicated." },
  ],
  failureExperiment: {
    spec: { kind: 'cloud', props: { scenario: 'containers' } },
    instructions: md(
      "**In the simulation:** in the image view, edit only a `.go` file and rebuild, then edit `go.mod` and rebuild. Note which steps are cache hits each time. Then imagine the Dockerfile with `COPY . .` before `go mod download`: every code change would invalidate the dependency layer, and every node would download it again.",
      "**In the Go example (real execution):**",
      "1. On line 71, replace `base` with a slightly different base (for example `[]byte(\"distroless/static: ca-certificates, tzdata, /etc/passwd (nonroot)!\")`), as if the base image had been patched. Now the 1.4.3 push uploads 2 of 2 layers and 8 blobs are stored: a base-image update invalidates everything above it, which is why patched base images mean full downloads.\n2. Add `reg.tags[\"orders:1.4.2\"] = reg.tags[\"orders:1.4.3\"]` before the last print and look up `orders:1.4.2`: the old version is gone from that tag. A rollback to \"1.4.2\" would now deploy 1.4.3. Only the digest (`d1`) still identifies the old image.",
      "Why: everything in an image is addressed by the hash of its content, so sharing and verification come for free, while tags are mutable pointers with none of those guarantees.",
    ),
  },
  production: md(
    "- **Deploy by digest.** Let CI record the image digest it built and write it into the deployment (`image: registry.example.com/team/orders@sha256:…`), or turn on tag immutability in the registry.\n- **Build once, promote.** Test, stage and release the *same* digest; never rebuild per environment (CI/CD lesson, `b6-delivery-cicd`).\n- **Keep images small and boring**: distroless/static or scratch, one binary layer, non-root, no secrets in any layer (a later `rm` does not remove a file from an earlier layer).\n- **Scan and rebuild**: scan images for OS package CVEs, run `govulncheck` for Go modules, and rebuild on base image updates even when your code has not changed.\n- **Sign and attest**: tools such as Sigstore's cosign sign image digests and attach SBOMs and build provenance, so a cluster admission policy can refuse unsigned images (security level B7).\n- **Registry operations**: put a registry (or a pull-through cache) close to your clusters, since pulls are on the critical path of scaling up; set retention policies so untagged blobs are garbage-collected; watch for registry rate limits on public images (Docker Hub limits anonymous pulls).",
  ),
  mistakes: [
    {
      title: 'Deploying :latest (or reusing a version tag)',
      wrong: `containers:
  - name: orders
    image: registry.example.com/team/orders:latest`,
      right: `containers:
  - name: orders
    image: registry.example.com/team/orders@sha256:5c31705eebcd1e4f9a2b7c3d8e6f0a1b2c3d4e5f60718293a4b5c6d7e8f90a1b`,
      explanation: "With a moving tag, `kubectl rollout undo` restores the same string, not the same image; nodes may run different images under one name; and you cannot tell from the manifest what is deployed. Pin the digest (or use immutable version tags).",
    },
    {
      title: 'Deleting a secret in a later layer',
      wrong: `COPY .npmrc /root/.npmrc
RUN npm ci && rm /root/.npmrc`,
      right: `RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci`,
      explanation: "Each instruction is a layer. The `COPY` layer still contains the token; the later `rm` only adds a whiteout. Anyone who can pull the image can extract it. Use BuildKit secret mounts (or multi-stage builds that never copy the secret into the final stage).",
    },
    {
      title: 'Single-architecture image on mixed nodes',
      explanation: "An image built on an amd64 laptop and pushed without `--platform` has only an amd64 manifest. Scheduled onto an arm64 node (many clouds offer cheaper ARM instances), the container fails at start with `exec format error`. Build an index with every platform you run on; for Go this is just cross-compilation.",
    },
  ],
  bestPractices: [
    "Identify releases by digest; treat tags as human-friendly, mutable names.",
    "Order Dockerfile steps from least to most frequently changing, and use cache mounts for Go module and build caches.",
    "Use distroless/static or scratch for CGO_ENABLED=0 Go binaries; run as non-root.",
    "Build multi-platform images (index) for every architecture in your fleet; Go cross-compiles natively.",
    "Never put secrets in any layer; use build secret mounts.",
    "Scan, sign and rebuild images regularly, even when application code is unchanged.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "You push `orders:1.4.3`, which differs from `orders:1.4.2` only in the final binary layer. What does the push transfer?",
      options: [
        'The whole image, because it is a new tag',
        'Only the new binary layer, plus the new config and manifest',
        'Only the manifest; the registry rebuilds layers itself',
        'Nothing, because the base image is the same',
      ],
      answer: 1,
      explanation: "The client checks each blob's digest; the registry already has the unchanged layers. The new layer, the new config (it lists layer digests) and the new manifest are uploaded, then the tag is pointed at the manifest.",
    },
    {
      kind: 'predict',
      prompt: "What does this program print?",
      code: `package main

import (
	"crypto/sha256"
	"fmt"
)

func main() {
	a := sha256.Sum256([]byte("layer"))
	b := sha256.Sum256([]byte("layer"))
	c := sha256.Sum256([]byte("layer "))
	fmt.Println(a == b, a == c)
	fmt.Println(len(fmt.Sprintf("%x", a)))
}`,
      answer: `true false
64`,
      explanation: "Identical bytes always hash to the same digest, and a single extra byte gives a completely different one: that is content addressing. A SHA-256 digest is 32 bytes, 64 hex characters, which is the hex part of `sha256:…` in every OCI descriptor.",
    },
    {
      kind: 'mcq',
      prompt: "A Deployment uses `image: orders:1.4.2` with the default pull policy. CI accidentally pushes a different build under `1.4.2`. What happens on existing nodes?",
      options: [
        'Every pod is updated immediately',
        'Nothing changes until pods are recreated; then nodes that still have the old image cached keep using it (IfNotPresent) and new nodes pull the new one',
        'Kubernetes rejects the image because the digest changed',
        'All nodes pull the new image on the next health check',
      ],
      answer: 1,
      explanation: "For a non-`latest` tag the default `imagePullPolicy` is `IfNotPresent`, so nodes reuse whatever they cached under that name. The same tag now means different images on different nodes, a very confusing incident. Pin digests or make tags immutable.",
    },
    {
      kind: 'findbug',
      prompt: "This Dockerfile builds a Go service. Which line makes every build re-download all modules even when only a `.go` file changed?",
      code: `FROM golang:1.27 AS build
WORKDIR /src
COPY . .
RUN go mod download
RUN CGO_ENABLED=0 go build -trimpath -o /out/server ./cmd/server

FROM gcr.io/distroless/static-debian13:nonroot
COPY --from=build /out/server /server
ENTRYPOINT ["/server"]`,
      bugLines: [3],
      explanation: "`COPY . .` copies every source file, so any change invalidates its cache key and every step after it, including `go mod download`. Copy `go.mod` and `go.sum` first, download, then copy the rest.",
    },
  ],
  exercises: [
    {
      id: 'b6-cont-images-ex1',
      title: 'Shared layers between two images',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `ParseManifest(b)` and `SharedLayers(a, b)`.",
        "- `ParseManifest` decodes an OCI image manifest and returns an error wrapping `ErrUnsupported` unless `schemaVersion` is 2 and `mediaType` is `application/vnd.oci.image.manifest.v1+json` (an image **index** has a different media type and must be resolved to a manifest first).\n- `SharedLayers` parses both manifests and returns the digests of layers present in both, in the order they appear in `a`, each once, plus their total `size`: the bytes a node that already runs image `a` does not need to download to run image `b`.",
      ),
      starter: sharedStarter,
      solution: sharedSolution,
      hints: [
        "`json.Unmarshal` into the `Manifest` struct; the JSON tags are already there.",
        "Put b's layer digests in a `map[string]bool`, then walk a's layers in order.",
        "Use a second map to skip a digest you have already counted.",
      ],
      check: { type: 'test', testCode: sharedTest },
      expectedOutputDescription: "`go test` passes `TestSharedLayers` and `TestRejects`.",
    },
    {
      id: 'b6-cont-images-ex2',
      title: 'Parse an image reference',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Image references have a compact grammar with defaults that surprise people: `golang` means `docker.io/library/golang:latest`, and in `localhost:5000/orders` the `:5000` is a port, not a tag. Implement `ParseRef(s)` following the rules in the doc comment:",
        "- split off `@digest` first;\n- a `:` is a tag separator only if it comes after the last `/`;\n- the first path component is a registry only if it contains `.` or `:` or is `localhost`, otherwise the registry is `docker.io`;\n- on `docker.io`, a single-component repository gets `library/`;\n- with neither tag nor digest, the tag is `latest`.",
      ),
      starter: refStarter,
      solution: refSolution,
      hints: [
        "`strings.Cut(s, \"@\")` separates the digest.",
        "Compare `strings.LastIndex(s, \":\")` with `strings.LastIndex(s, \"/\")`.",
        "`strings.Cut(s, \"/\")` gives the first component; `strings.ContainsAny(first, \".:\")` tests it.",
      ],
      check: { type: 'test', testCode: refTest },
      expectedOutputDescription: "`go test` passes `TestParseRef`.",
    },
  ],
  realWorld: md(
    "- **Open standards**: the OCI image spec defines manifests, indexes, configs and layers; the OCI distribution spec defines the registry HTTP API. Docker Hub, GitHub Container Registry, Amazon ECR, Google Artifact Registry and Azure Container Registry all implement it, which is why any OCI client can pull from any of them.\n- **Base images for Go**: Google's distroless project publishes `static` images intended for statically linked binaries such as Go programs built with `CGO_ENABLED=0`, including a `nonroot` variant.\n- **Kubernetes pull behaviour**: the Kubernetes \"Images\" documentation describes the `imagePullPolicy` defaults and recommends against `:latest` in production because it makes it hard to track which version runs and to roll back.\n- **Go without Dockerfiles**: `ko` builds and pushes multi-platform images for Go applications directly from `go build`.",
  ),
  goConnection: {
    lessons: ['l7-docker-multistage', 'l7-container-images', 'l6-cross-compilation', 'l6-linker-flags', 'l7-govulncheck'],
    note: md(
      "The example uses `crypto/sha256` and `encoding/json` exactly as registry clients do (the containerd and go-containerregistry clients are Go programs). Level 6 covers cross-compilation (`GOOS`/`GOARCH`) and linker flags used in image builds; Level 7 builds and slims real images and scans dependencies with `govulncheck`.",
    ),
  },
  summary: [
    'An OCI image is JSON (index, manifest, config) plus tar layers, each a blob named by the SHA-256 digest of its bytes.',
    'Registries and nodes store each blob once; pushes and pulls transfer only the layers that are missing.',
    'Tags are mutable pointers; digests are immutable and verifiable. Deploy digests, or enforce tag immutability.',
    'Layer order decides cache hits: rarely-changing steps first, the Go binary last.',
    'For Go: CGO_ENABLED=0, distroless/static or scratch, non-root, and multi-platform builds via cross-compilation.',
    'Secrets written into any layer stay in the image; use build secret mounts.',
  ],
  furtherReading: [
    { title: 'OCI Image Format Specification: Image Manifest', url: 'https://github.com/opencontainers/image-spec/blob/main/manifest.md', kind: 'spec' },
    { title: 'OCI Image Format Specification: Image Index', url: 'https://github.com/opencontainers/image-spec/blob/main/image-index.md', kind: 'spec' },
    { title: 'OCI Distribution Specification', url: 'https://github.com/opencontainers/distribution-spec/blob/main/spec.md', kind: 'spec' },
    { title: 'Docker docs: Optimize cache usage in builds', url: 'https://docs.docker.com/build/cache/optimize/', kind: 'official' },
    { title: 'Docker docs: Multi-platform builds', url: 'https://docs.docker.com/build/building/multi-platform/', kind: 'official' },
    { title: 'Kubernetes docs: Images (pull policy, digests)', url: 'https://kubernetes.io/docs/concepts/containers/images/', kind: 'official' },
    { title: 'Distroless container images', url: 'https://github.com/GoogleContainerTools/distroless', kind: 'repo' },
  ],
  thinking: {
    model:
      'An image is a stack of content-addressed tarballs plus a JSON recipe. The digest is the true name and the tag is a sticky note that anyone can move. Build so that the layers that change most sit on top, and deploy by the name that cannot change.',
    questions: [
      'Which digest is actually running in production, and can we reproduce it?',
      'Which layers change on every build, and are they at the end of the Dockerfile?',
      'Does any layer contain a secret, a compiler or a shell we do not need at runtime?',
      'Which CPU architectures will pull this image?',
      'Does the container run as a non-root user?',
    ],
    approach: [
      'Order Dockerfile steps from least to most frequently changing: base image, go.mod and go.sum download, then source and build.',
      'Use a multi-stage build: compile with CGO_ENABLED=0 in a builder, copy only the binary into distroless/static or scratch.',
      'Pass build-time secrets with secret mounts, never COPY or ENV.',
      'Build multi-platform images by cross-compiling with GOOS and GOARCH rather than emulating.',
      'Push, record the digest, and deploy by digest or with immutable tags enforced in the registry.',
    ],
    rulesOfThumb: [
      'Deploy digests; treat tags as labels for humans.',
      'If a secret was ever in a layer, rotate it; deleting it in a later layer does not remove it.',
      'A smaller image means fewer packages to patch and faster pulls.',
      'Static Go binaries rarely need anything more than CA certificates and timezone data.',
    ],
    misconceptions: [
      {
        myth: 'Deleting a file in a later layer removes it from the image.',
        reality: 'Earlier layers still contain it; anyone who pulls the image can extract it.',
      },
      {
        myth: ':latest is the newest image.',
        reality: 'It is whatever was last pushed with that tag, which may not be what any node is running.',
      },
    ],
    models: ['think-like-an-attacker', 'reversible-decisions', 'short-feedback-loops'],
  },
}
