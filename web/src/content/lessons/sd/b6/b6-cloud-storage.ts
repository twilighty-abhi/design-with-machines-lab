import type { Lesson } from '../../../../types/content.ts'
import { md } from './md.ts'

const exampleCode = `package main

import (
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
)

var (
	ErrNotFound           = errors.New("404 Not Found")
	ErrPreconditionFailed = errors.New("412 Precondition Failed")
)

type object struct {
	data []byte
	etag string
}

// Store is a toy object store: a flat map from key to an immutable blob.
type Store struct{ objects map[string]object }

// PutOpts mirrors the HTTP conditional headers. IfMatch: write only if the
// current ETag equals it. IfNoneMatch "*": write only if the key is absent.
type PutOpts struct{ IfMatch, IfNoneMatch string }

func etagOf(b []byte) string {
	sum := md5.Sum(b)
	return hex.EncodeToString(sum[:4]) // shortened for display
}

func (s *Store) Get(key string) ([]byte, string, error) {
	o, ok := s.objects[key]
	if !ok {
		return nil, "", ErrNotFound
	}
	return o.data, o.etag, nil
}

// Put replaces the whole object; there is no partial update.
func (s *Store) Put(key string, data []byte, opt PutOpts) (string, error) {
	cur, exists := s.objects[key]
	if opt.IfNoneMatch == "*" && exists {
		return "", ErrPreconditionFailed
	}
	if opt.IfMatch != "" && (!exists || cur.etag != opt.IfMatch) {
		return "", ErrPreconditionFailed
	}
	o := object{data: append([]byte(nil), data...), etag: etagOf(data)}
	s.objects[key] = o
	return o.etag, nil
}

func main() {
	s := &Store{objects: map[string]object{}}
	tag, err := s.Put("flags.json", []byte(\`{"beta":false}\`), PutOpts{IfNoneMatch: "*"})
	fmt.Println("create:", tag, err)
	_, err = s.Put("flags.json", []byte(\`{}\`), PutOpts{IfNoneMatch: "*"})
	fmt.Println("create again:", err)

	// Two writers read the same version.
	_, etagA, _ := s.Get("flags.json")
	_, etagB, _ := s.Get("flags.json")

	tagA, err := s.Put("flags.json", []byte(\`{"beta":true}\`), PutOpts{IfMatch: etagA})
	fmt.Println("writer A:", tagA, err)
	_, err = s.Put("flags.json", []byte(\`{"beta":false,"dark":true}\`), PutOpts{IfMatch: etagB})
	fmt.Println("writer B:", err)

	// B re-reads, re-applies its change to the new version, and retries.
	cur, etagB, _ := s.Get("flags.json")
	fmt.Println("B re-reads:", string(cur))
	tagB, err := s.Put("flags.json", []byte(\`{"beta":true,"dark":true}\`), PutOpts{IfMatch: etagB})
	fmt.Println("writer B retry:", tagB, err)

	_, _, err = s.Get("missing.json")
	fmt.Println("get missing:", err)
}`

const listStarter = `package main

import (
	"fmt"
)

// List returns the keys that start with prefix, grouped like S3's
// ListObjectsV2: if delimiter is not empty and the rest of a key after
// prefix contains it, the key is rolled up into a common prefix (prefix +
// rest up to and including the first delimiter). Both results are sorted
// and contain no duplicates.
func List(keys []string, prefix, delimiter string) (objects, commonPrefixes []string) {
	// TODO
	return keys, nil
}

func main() {
	keys := []string{"a.txt", "photos/2026/01/x.jpg", "photos/z.jpg", "videos/v.mp4"}
	fmt.Println(List(keys, "", "/"))
	fmt.Println(List(keys, "photos/", "/"))
}
`

const listSolution = `package main

import (
	"fmt"
	"slices"
	"strings"
)

// List returns the keys that start with prefix, grouped like S3's
// ListObjectsV2: if delimiter is not empty and the rest of a key after
// prefix contains it, the key is rolled up into a common prefix (prefix +
// rest up to and including the first delimiter). Both results are sorted
// and contain no duplicates.
func List(keys []string, prefix, delimiter string) (objects, commonPrefixes []string) {
	for _, k := range keys {
		rest, ok := strings.CutPrefix(k, prefix)
		if !ok {
			continue
		}
		if delimiter != "" {
			if i := strings.Index(rest, delimiter); i >= 0 {
				cp := prefix + rest[:i+len(delimiter)]
				if !slices.Contains(commonPrefixes, cp) {
					commonPrefixes = append(commonPrefixes, cp)
				}
				continue
			}
		}
		objects = append(objects, k)
	}
	slices.Sort(objects)
	slices.Sort(commonPrefixes)
	return objects, commonPrefixes
}

func main() {
	keys := []string{"a.txt", "photos/2026/01/x.jpg", "photos/z.jpg", "videos/v.mp4"}
	fmt.Println(List(keys, "", "/"))
	fmt.Println(List(keys, "photos/", "/"))
}
`

const listTest = `package main

import (
	"slices"
	"testing"
)

var keys = []string{
	"videos/v.mp4",
	"photos/2026/02/y.jpg",
	"a.txt",
	"photos/2026/01/x.jpg",
	"photos/z.jpg",
	"photos/2025/w.jpg",
}

func TestList(t *testing.T) {
	tests := []struct {
		prefix, delim string
		objs, cps     []string
	}{
		{"", "/", []string{"a.txt"}, []string{"photos/", "videos/"}},
		{"photos/", "/", []string{"photos/z.jpg"}, []string{"photos/2025/", "photos/2026/"}},
		{"photos/2026/", "", []string{"photos/2026/01/x.jpg", "photos/2026/02/y.jpg"}, nil},
		{"ph", "/", nil, []string{"photos/"}},
		{"photos/2026/0", "/", nil, []string{"photos/2026/01/", "photos/2026/02/"}},
		{"nope/", "/", nil, nil},
		{"", "", []string{"a.txt", "photos/2025/w.jpg", "photos/2026/01/x.jpg", "photos/2026/02/y.jpg", "photos/z.jpg", "videos/v.mp4"}, nil},
	}
	for _, tt := range tests {
		objs, cps := List(slices.Clone(keys), tt.prefix, tt.delim)
		if !slices.Equal(objs, tt.objs) || !slices.Equal(cps, tt.cps) {
			t.Errorf("List(prefix=%q, delimiter=%q) = %q, %q; want %q, %q", tt.prefix, tt.delim, objs, cps, tt.objs, tt.cps)
		}
	}
}
`

const updateStarter = `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound           = errors.New("404 Not Found")
	ErrPreconditionFailed = errors.New("412 Precondition Failed")
)

// PutOpts mirrors the HTTP conditional headers.
type PutOpts struct{ IfMatch, IfNoneMatch string }

// ObjectStore is the part of an object storage client Update needs.
type ObjectStore interface {
	Get(key string) (data []byte, etag string, err error)
	Put(key string, data []byte, opt PutOpts) (etag string, err error)
}

// Update performs a read-modify-write of one object without losing
// concurrent updates: read the object and its ETag, compute the new content
// with fn, and write it only if the ETag is unchanged (If-Match). On
// ErrPreconditionFailed, start over from a fresh read. Give up after
// maxAttempts writes with an error that wraps ErrPreconditionFailed.
// Any other error (including ErrNotFound) is returned as is.
// It returns the new ETag.
func Update(s ObjectStore, key string, maxAttempts int, fn func(old []byte) []byte) (string, error) {
	// TODO: read, apply fn, write with If-Match; retry on conflict.
	old, _, err := s.Get(key)
	if err != nil {
		return "", err
	}
	return s.Put(key, fn(old), PutOpts{}) // unconditional: loses concurrent updates
}

func main() {
	fmt.Println("see the tests")
}
`

const updateSolution = `package main

import (
	"errors"
	"fmt"
)

var (
	ErrNotFound           = errors.New("404 Not Found")
	ErrPreconditionFailed = errors.New("412 Precondition Failed")
)

// PutOpts mirrors the HTTP conditional headers.
type PutOpts struct{ IfMatch, IfNoneMatch string }

// ObjectStore is the part of an object storage client Update needs.
type ObjectStore interface {
	Get(key string) (data []byte, etag string, err error)
	Put(key string, data []byte, opt PutOpts) (etag string, err error)
}

// Update performs a read-modify-write of one object without losing
// concurrent updates: read the object and its ETag, compute the new content
// with fn, and write it only if the ETag is unchanged (If-Match). On
// ErrPreconditionFailed, start over from a fresh read. Give up after
// maxAttempts writes with an error that wraps ErrPreconditionFailed.
// Any other error (including ErrNotFound) is returned as is.
// It returns the new ETag.
func Update(s ObjectStore, key string, maxAttempts int, fn func(old []byte) []byte) (string, error) {
	for range maxAttempts {
		old, etag, err := s.Get(key)
		if err != nil {
			return "", err
		}
		newTag, err := s.Put(key, fn(old), PutOpts{IfMatch: etag})
		if err == nil {
			return newTag, nil
		}
		if !errors.Is(err, ErrPreconditionFailed) {
			return "", err
		}
	}
	return "", fmt.Errorf("update %s: %d attempts: %w", key, maxAttempts, ErrPreconditionFailed)
}

func main() {
	fmt.Println("see the tests")
}
`

const updateTest = `package main

import (
	"errors"
	"fmt"
	"testing"
)

// fakeStore is an in-memory store whose ETag is a version counter.
// Before each of the first \`interfere\` Puts it lets a competing writer
// append "+other" to the object, as if another process got there first.
type fakeStore struct {
	data      map[string]string
	ver       map[string]int
	interfere int
	puts      int
}

func newFake(interfere int) *fakeStore {
	return &fakeStore{data: map[string]string{"n": "x"}, ver: map[string]int{"n": 1}, interfere: interfere}
}

func (f *fakeStore) tag(k string) string { return fmt.Sprint("v", f.ver[k]) }

func (f *fakeStore) Get(k string) ([]byte, string, error) {
	d, ok := f.data[k]
	if !ok {
		return nil, "", ErrNotFound
	}
	return []byte(d), f.tag(k), nil
}

func (f *fakeStore) Put(k string, b []byte, opt PutOpts) (string, error) {
	f.puts++
	if f.interfere > 0 {
		f.interfere--
		f.data[k] += "+other"
		f.ver[k]++
	}
	// An unconditional write (no IfMatch) always succeeds and overwrites.
	if opt.IfMatch != "" && opt.IfMatch != f.tag(k) {
		return "", ErrPreconditionFailed
	}
	f.data[k] = string(b)
	f.ver[k]++
	return f.tag(k), nil
}

func appendMe(old []byte) []byte { return append(old, "+me"...) }

func TestNoConflict(t *testing.T) {
	f := newFake(0)
	tag, err := Update(f, "n", 3, appendMe)
	if err != nil || tag != "v2" || f.data["n"] != "x+me" {
		t.Fatalf("Update = %q, %v; object = %q; want v2, nil, %q", tag, err, f.data["n"], "x+me")
	}
}

func TestRetriesKeepBothUpdates(t *testing.T) {
	f := newFake(2)
	_, err := Update(f, "n", 3, appendMe)
	if err != nil {
		t.Fatalf("Update error = %v, want nil after retrying", err)
	}
	if want := "x+other+other+me"; f.data["n"] != want {
		t.Fatalf("object = %q, want %q (the concurrent updates must not be lost)", f.data["n"], want)
	}
	if f.puts != 3 {
		t.Fatalf("Put called %d times, want 3", f.puts)
	}
}

func TestGivesUp(t *testing.T) {
	f := newFake(100)
	_, err := Update(f, "n", 3, appendMe)
	if !errors.Is(err, ErrPreconditionFailed) {
		t.Fatalf("Update error = %v, want one wrapping ErrPreconditionFailed", err)
	}
	if f.puts != 3 {
		t.Fatalf("Put called %d times, want exactly maxAttempts (3)", f.puts)
	}
}

func TestNotFound(t *testing.T) {
	f := newFake(0)
	if _, err := Update(f, "missing", 3, appendMe); !errors.Is(err, ErrNotFound) {
		t.Fatalf("Update error = %v, want ErrNotFound", err)
	}
}
`

export const lesson: Lesson = {
  id: 'b6-cloud-storage',
  moduleId: 'b6-m7-cloud-building-blocks',
  title: 'Storage: block, file and object',
  minutes: 14,
  glossary: ['sd-object-storage', 'sd-presigned-url', 'sd-etag'],
  objectives: [
    'Distinguish block, file and object storage by access model, sharing, scope and durability',
    'Explain object storage semantics: whole-object writes, a flat key space, ETags, strong read-after-write consistency',
    'Use conditional writes (If-Match / If-None-Match) to update objects without losing concurrent changes',
    'Pick the right storage for database files, shared configuration and user uploads',
  ],
  skills: ['cloud', 'databases'],
  intro: md(
    "A container's filesystem disappears with the container, so every service that keeps data needs storage that outlives it. Clouds offer three kinds, and they are not interchangeable.",
    "- **Block storage** (Amazon EBS, Persistent Disk, Azure Managed Disks) is a virtual disk: an array of blocks you attach to one VM and format with a filesystem. Databases live here.\n- **File storage** (Amazon EFS, Filestore, Azure Files) is a managed network filesystem (NFS/SMB) that many machines mount at once.\n- **Object storage** (Amazon S3, Google Cloud Storage, Azure Blob Storage) is an HTTP API that stores whole blobs under keys. It is the default home for anything large or user-uploaded: images, backups, logs, build artifacts, data-lake files.",
    "This lesson compares the three, then looks closely at object storage, because its semantics (no partial writes, no real directories, ETags and conditional requests) shape how a Go service must use it.",
  ),
  analogy: md(
    "**Block storage** is your own desk drawer: fast, organised however you like, but it sits at one desk (one machine, one zone). **File storage** is a shared filing cabinet in the office: everyone can open the same folders, and people must take care not to edit the same sheet at once. **Object storage** is a warehouse with a counter: you hand over a sealed box and get a receipt (the key and an ETag); you can get a box back or replace it with a new box, but you cannot open it on the shelf and change one page. The warehouse is enormous, cheap per box and very unlikely to lose anything, but every visit is a trip across town (an HTTP request).",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'latency-numbers' } },
    caption: md(
      "Model, using the widely shared ~2012 latency figures. Compare a random 4 KB SSD read with a round trip inside a data centre: block storage behaves like a (network-attached) disk, with sub-millisecond to millisecond latency per I/O; object storage is an HTTP request per operation, with latency typically in the tens of milliseconds for the first byte. That is why databases sit on block storage and why object storage favours few, large requests over many tiny ones.",
    ),
  },
  internals: md(
    "### Three access models",
    "- **Block**: the OS sees a device and reads/writes fixed-size blocks at offsets. A filesystem (ext4, xfs) or a database manages the layout. A volume is usually attached to **one instance** and lives in **one availability zone**; it is replicated within that zone, and snapshots (stored in object storage) are the way to copy it elsewhere. Performance is provisioned: IOPS and throughput depend on volume type and size.\n- **File**: POSIX-like semantics over the network: directories, rename, append, byte-range locks. Many clients mount the same tree. Managed NFS services such as EFS can be regional (replicated across zones). Latency per operation is higher than local block storage, and metadata-heavy workloads (millions of small files) are slow.\n- **Object**: a flat namespace of **buckets** and **keys**; operations are HTTP `PUT`, `GET` (optionally a byte range), `HEAD`, `DELETE` and `LIST`. An object is written whole and is immutable: to change one byte you upload a new object under the same key. Large uploads use **multipart upload** (parts uploaded in parallel, then combined). Data is regional and replicated across zones.",
    "### Object storage semantics that matter in code",
    "- **Keys are flat.** `photos/2026/a.jpg` is one key; `/` is just a character. \"Folders\" are a listing convenience: `LIST` with `prefix=photos/` and `delimiter=/` rolls deeper keys up into **common prefixes** (S3 ListObjectsV2 docs). Renaming a \"folder\" therefore means copying and deleting every object under it.\n- **Consistency**: Amazon S3 provides strong read-after-write consistency for PUTs and DELETEs, including LIST after write (since December 2020, per AWS). Google Cloud Storage documents strong global consistency for object writes, reads and listings. Older material that says \"S3 is eventually consistent\" is out of date.\n- **ETag**: an opaque version identifier returned with each object. For a simple single-part S3 upload it is often the MD5 of the content, but do not depend on that: multipart and encrypted objects differ. Treat it as \"changes whenever the content changes\".\n- **Conditional requests**: `If-None-Match: *` makes a `PUT` succeed only if the key does not exist (create-only); `If-Match: <etag>` makes it succeed only if the object has not changed since you read it. Otherwise the store answers `412 Precondition Failed` (S3 conditional writes docs; GCS uses generation numbers, Azure Blob uses ETags for the same idea). That turns a read-modify-write into **optimistic concurrency control** without any lock server.\n- **Durability vs availability**: Amazon S3 Standard is designed for 99.999999999% (eleven nines) durability by storing data redundantly across devices and zones (S3 data durability docs). Durability (not losing data) is not availability (being able to read it right now), and neither protects you from your own `DELETE`: enable **versioning** and lifecycle rules for that.",
  ),
  deepDive: md(
    "### Storage classes and lifecycle",
    "Object stores price by GB-month, by request and by data transferred out. Colder classes (infrequent access, archive) cost less per GB but charge more per retrieval and may add retrieval delay or a minimum storage duration (see the GCS storage classes page for one provider's version). **Lifecycle rules** move or expire objects by age or prefix: logs to a cold class after 30 days, deleted after a year. A bucket full of tiny objects can cost more in request fees than in storage.",
    "### Direct uploads with presigned URLs",
    "Do not stream a 2 GB video through your Go API. The API authenticates the user, then returns a **presigned URL**: a URL signed with the service's credentials that allows exactly one operation (say, `PUT` to one key) until it expires. The browser uploads straight to object storage; an event notification (or the client calling back) tells the API the upload finished. The API stays small and the upload bandwidth bypasses it entirely.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Uploads: metadata on block storage, blobs in object storage',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Browser', x: 80, y: 300 },
            { id: 'cdn', kind: 'cdn', label: 'CDN', x: 300, y: 110, config: { origin: 'media bucket', caches: 'GET /media/*' } },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer', x: 300, y: 300, config: { zones: 'a, b' } },
            { id: 'api', kind: 'go-service', label: 'media API', x: 520, y: 300, replicas: 2, config: { zones: 'a, b', disk: 'ephemeral only' } },
            { id: 'db', kind: 'postgres', label: 'Managed PostgreSQL', x: 780, y: 420, replicas: 2, config: { storage: 'block volume per instance', primary: 'zone a', standby: 'zone b (sync replica)' } },
            { id: 's3', kind: 'object-storage', label: 'media bucket', x: 780, y: 170, config: { scope: 'regional, multi-zone', versioning: true, lifecycle: 'originals → cold class after 90 days' } },
          ],
          edges: [
            { id: 'e1', from: 'client', to: 'lb', protocol: 'https', label: 'POST /uploads' },
            { id: 'e2', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'row: key, owner, status' },
            { id: 'e4', from: 'client', to: 's3', protocol: 's3', label: 'PUT via presigned URL' },
            { id: 'e5', from: 'client', to: 'cdn', protocol: 'https', label: 'GET media' },
            { id: 'e6', from: 'cdn', to: 's3', protocol: 's3', label: 'cache miss' },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Upload then view',
              steps: [
                { edge: 'e1', note: 'The client asks to upload; the API authenticates it.' },
                { edge: 'e2' },
                { edge: 'e3', note: 'Metadata (small, queried, transactional) goes to Postgres on block storage.' },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true, note: 'Response carries a presigned PUT URL that expires in minutes.' },
                { edge: 'e4', note: 'The bytes go straight to the bucket, never through the API.' },
                { edge: 'e5', note: 'Reads go through the CDN.' },
                { edge: 'e6', note: 'Only cache misses reach the bucket.' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each kind of data in its natural store: relational metadata in PostgreSQL (whose files live on zonal block volumes, with a synchronous standby in another zone), large immutable blobs in a regional object store behind a CDN. The Go replicas keep nothing on local disk, so any of them can serve any request and a zone can fail without losing data.",
    ),
  },
  tradeoffs: md(
    "### Which storage for what",
    "- **Database data files, a single VM's working disk** → block. Lowest latency per I/O, full filesystem semantics; tied to one instance and one zone, and you must plan snapshots and replication for zone failure.\n- **Shared files that existing software expects on a filesystem** (a legacy app's upload directory, ML training data read by many workers, a CMS) → file. Easiest migration path; higher latency and cost per GB than object storage, and concurrent writers still need coordination.\n- **Blobs: user uploads, backups, logs, artifacts, static sites, data-lake tables** → object. Cheapest per GB, effectively unlimited, regional durability, HTTP-accessible and CDN-friendly; no partial updates, no cheap rename, per-request latency and fees.",
    "A common anti-pattern is using the wrong one for convenience: a shared NFS mount as a message queue, an object bucket as a database of tiny frequently-updated records, or a block volume on one VM as the only copy of user uploads. Each works on day one and fails at scale or during a zone outage.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `create: f855ac22 <nil>
create again: 412 Precondition Failed
writer A: 4ec27964 <nil>
writer B: 412 Precondition Failed
B re-reads: {"beta":true}
writer B retry: 1d731e71 <nil>
get missing: 404 Not Found`,
  },
  walkthrough: [
    { lines: [15, 25], text: "A toy object store: a flat map from key to an immutable blob plus its ETag. `PutOpts` mirrors the two HTTP conditional headers a real store accepts on `PUT`." },
    { lines: [27, 30], text: "The ETag is derived from the content (here a shortened MD5, for display). Callers must treat it as opaque: it just changes whenever the object changes." },
    { lines: [40, 52], text: "`Put` replaces the whole object. `If-None-Match: *` fails if the key exists; `If-Match` fails if the current ETag differs. Both failures are `412 Precondition Failed`, and nothing is written." },
    { lines: [55, 59], text: "Create-only: the first `PUT` creates `flags.json`; the second is rejected. This is how two instances can safely race to create the same object (a lease file, an idempotent upload) without a lock." },
    { lines: [61, 68], text: "The lost-update scenario. Both writers read the same version. A writes first with `If-Match: etagA` and succeeds; B's `If-Match` now names a stale version, so the store rejects it instead of silently erasing A's change." },
    { lines: [70, 74], text: "B does what an optimistic-concurrency client must: re-read, re-apply its change to the **new** content, and write again with the new ETag. Both changes survive." },
  ],
  failureExperiment: {
    instructions: md(
      "**In the Go example (real execution):**",
      "1. On line 67, replace `PutOpts{IfMatch: etagB}` with `PutOpts{}` (an unconditional write, which is what most code does by default). Run it: writer B succeeds and the object becomes `{\"beta\":false,\"dark\":true}`. Writer A's change (`beta: true`) is silently lost; no error anywhere. That is a **lost update**.\n2. Restore line 67 and remove `IfNoneMatch: \"*\"` on line 58. The second create now overwrites the first object. If two service instances each wrote a lease file this way, both would believe they own it.\n3. Think about the zone failure case: if the only copy of uploads were on a block volume attached to one VM in zone a, what would users see when zone a fails? With the architecture above, what still works?",
      "Why: object stores give you strong consistency for each request, but they cannot know that your write was based on an old read. Only a conditional request carries that information.",
    ),
  },
  production: md(
    "- **Security**: block public access at the account/bucket level and serve public content through a CDN; grant services the minimum permissions (for example `PutObject` on one prefix); encrypt at rest (on by default with provider-managed keys on major clouds, check yours) and use TLS in transit.\n- **Protect against yourself**: enable versioning on important buckets, use lifecycle rules to expire old versions, and keep backups in another account or region for disaster recovery. Snapshot block volumes on a schedule and test restores.\n- **Cost**: watch request counts and egress, not just GB stored. Use gateway/private endpoints so traffic from your VPC to object storage does not go through a NAT gateway (next lesson).\n- **Go clients**: stream with `io.Reader` rather than loading objects into memory; set timeouts with `context`; use the SDK's multipart uploader for large files; handle `412` explicitly when you use conditions.\n- **Key design**: choose keys you can list by (`tenant/2026/12/23/<id>.json`); avoid relying on renames.",
  ),
  mistakes: [
    {
      title: 'Read-modify-write without a condition',
      wrong: `data, _, err := store.Get(key)
if err != nil {
	return err
}
_, err = store.Put(key, modify(data), PutOpts{})`,
      right: `data, etag, err := store.Get(key)
if err != nil {
	return err
}
_, err = store.Put(key, modify(data), PutOpts{IfMatch: etag})
if errors.Is(err, ErrPreconditionFailed) {
	// someone else wrote first: re-read and retry
}`,
      explanation: "Two instances updating the same object concurrently will silently overwrite each other. Strong consistency does not help: each request is consistent, the race is between your read and your write. Send `If-Match` with the ETag you read and retry on `412`.",
    },
    {
      title: 'Treating object storage as a filesystem',
      explanation: "Mounting a bucket with a FUSE adapter or emulating directories in code leads to surprises: \"renaming a folder\" is a copy and delete per object and is not atomic, appends rewrite the whole object, and thousands of tiny reads cost thousands of HTTP requests. Design for whole-object writes, key prefixes and few large requests, or use file storage when you truly need POSIX semantics.",
    },
    {
      title: 'Keeping the only copy on one block volume',
      explanation: "A block volume lives in one availability zone and is attached to one instance. If uploads, SQLite files or generated reports live only there, a zone outage or a terminated instance loses or strands them. Put blobs in object storage and databases on a managed service with a standby in another zone, or snapshot and replicate yourself.",
    },
    {
      title: 'Confusing durability with backup',
      explanation: "Eleven nines of durability means the provider is very unlikely to lose an object you stored. It does nothing about an application bug or an operator that deletes or overwrites objects: the store will durably keep the wrong data. Versioning, deletion protection and independent backups protect against that.",
    },
  ],
  bestPractices: [
    "Put large and user-supplied blobs in object storage, relational data in a database on block storage, and use file storage only when software needs a shared POSIX filesystem.",
    "Use `If-None-Match: *` for create-only writes and `If-Match` for read-modify-write; retry from a fresh read on `412`.",
    "Upload and download large objects directly between clients and the bucket with presigned URLs, and serve public reads through a CDN.",
    "Design keys for listing by prefix; never depend on renaming \"folders\".",
    "Enable versioning and lifecycle rules, snapshot block volumes, and test restores.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Match each workload to storage: (1) PostgreSQL data files, (2) millions of user-uploaded photos, (3) a legacy CMS that expects a shared upload directory on several servers.",
      options: [
        '(1) object, (2) block, (3) file',
        '(1) block, (2) object, (3) file',
        '(1) file, (2) object, (3) block',
        '(1) block, (2) file, (3) object',
      ],
      answer: 1,
      explanation: "Databases need low-latency random I/O on a disk: block. Photos are large immutable blobs read over HTTP: object. Software that expects a shared POSIX directory on several machines needs a network filesystem: file.",
    },
    {
      kind: 'predict',
      prompt: "Object keys are flat. How many objects must be copied (and deleted) to \"rename\" `logs/2026/`, and what are the keys afterwards?",
      code: `package main

import (
	"fmt"
	"strings"
)

func main() {
	keys := []string{"logs/2026/12/22.gz", "logs/2026/12/23.gz", "logs/readme.txt"}
	// "Renaming the logs/2026/ directory" in an object store:
	moved := 0
	for i, k := range keys {
		if rest, ok := strings.CutPrefix(k, "logs/2026/"); ok {
			keys[i] = "archive/2026/" + rest // really: copy, then delete the old key
			moved++
		}
	}
	fmt.Println(moved)
	fmt.Println(keys)
}`,
      answer: `2
[archive/2026/12/22.gz archive/2026/12/23.gz logs/readme.txt]`,
      explanation: "There is no directory to rename: each key under the prefix is its own object. A real store needs one copy plus one delete per object, so renaming a prefix with a million objects is a million-object batch job, and it is not atomic: readers can see a half-moved state.",
    },
    {
      kind: 'findbug',
      prompt: "Two instances of this job run at the same time and sometimes a counter increment is lost. Which line is the bug?",
      code: `func increment(s ObjectStore, key string) error {
	data, etag, err := s.Get(key)
	if err != nil {
		return err
	}
	n, _ := strconv.Atoi(string(data))
	_ = etag
	_, err = s.Put(key, []byte(strconv.Itoa(n+1)), PutOpts{})
	return err
}`,
      bugLines: [8],
      explanation: "The `PUT` on line 8 is unconditional, so when both instances read `41`, both write `42`. Pass `PutOpts{IfMatch: etag}` and retry from a fresh `Get` on `412 Precondition Failed`.",
    },
    {
      kind: 'mcq',
      prompt: "Which statement about Amazon S3 today is correct?",
      options: [
        'A GET right after a successful PUT may return the old object for a while (eventual consistency)',
        'A GET or LIST after a successful PUT reflects the write (strong read-after-write consistency)',
        'Objects can be appended to in place with a byte-range PUT',
        'Eleven nines of durability means deleted objects can always be recovered',
      ],
      answer: 1,
      explanation: "Since December 2020 S3 provides strong read-after-write consistency for PUT, DELETE and LIST. Objects are replaced whole, not patched. Durability protects against the provider losing data, not against your own deletes; that is what versioning is for.",
    },
  ],
  exercises: [
    {
      id: 'b6-storage-ex1',
      title: 'List with prefix and delimiter',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "Implement `List(keys, prefix, delimiter)` with the semantics of S3's `ListObjectsV2`:",
        "- only keys that start with `prefix` are considered;\n- if `delimiter` is not empty and the part of a key **after** the prefix contains the delimiter, the key is not returned itself; instead `prefix + rest[:first delimiter + len(delimiter)]` is returned once as a **common prefix**;\n- other matching keys are returned as objects;\n- both slices are sorted and have no duplicates (the input is not sorted).",
        "This is how a console shows \"folders\" in a flat key space.",
      ),
      starter: listStarter,
      solution: listSolution,
      hints: [
        "`strings.CutPrefix(k, prefix)` gives you the rest and whether the key matched.",
        "`strings.Index(rest, delimiter)` finds the first delimiter; slice up to and including it.",
        "`slices.Contains` to avoid duplicate prefixes, then `slices.Sort` both results.",
      ],
      check: { type: 'test', testCode: listTest },
      expectedOutputDescription: "`go test` passes `TestList`.",
    },
    {
      id: 'b6-storage-ex2',
      title: 'Optimistic read-modify-write with If-Match',
      kind: 'challenge',
      difficulty: 'medium',
      prompt: md(
        "Implement `Update(s, key, maxAttempts, fn)`: read the object and its ETag, compute `fn(old)`, and write it with `If-Match`. On `ErrPreconditionFailed` start again from a fresh read. After `maxAttempts` writes, give up with an error wrapping `ErrPreconditionFailed`; return any other error (such as `ErrNotFound`) as is.",
        "The test store simulates another writer that sneaks in before your `PUT`. The starter's unconditional write \"succeeds\" but loses that writer's change.",
      ),
      starter: updateStarter,
      solution: updateSolution,
      hints: [
        "Loop `for range maxAttempts { ... }`: each iteration does one `Get` and one `Put`.",
        "Use `errors.Is(err, ErrPreconditionFailed)` to decide whether to retry.",
        "After the loop: `fmt.Errorf(\"...: %w\", ErrPreconditionFailed)`.",
      ],
      check: { type: 'test', testCode: updateTest },
      expectedOutputDescription: "`go test` passes `TestNoConflict`, `TestRetriesKeepBothUpdates`, `TestGivesUp` and `TestNotFound`.",
    },
  ],
  realWorld: md(
    "- **Consistency**: AWS announced strong read-after-write consistency for all S3 operations in December 2020 (S3 consistency page); Google documents strong consistency for Cloud Storage object operations and listings.\n- **Conditional writes**: Amazon S3 supports `If-None-Match` and `If-Match` on uploads (S3 conditional writes docs); Google Cloud Storage offers the same through generation preconditions, and Azure Blob Storage through ETags. Systems such as table formats and lock-free coordinators build on exactly these primitives.\n- **Durability claims** are published by providers as design targets: S3's eleven nines is documented on its data durability page, with the explicit advice to use versioning and replication to protect against accidental deletion.\n- **Listing**: the S3 API reference defines `prefix`, `delimiter` and `CommonPrefixes`, which the exercise reproduces.",
  ),
  goConnection: {
    lessons: ['l5-responses-streaming', 'l5-caching-strategies', 'l4-context-cancel', 'l7-hexagonal-ports-adapters'],
    note: md(
      "In Go, wrap the vendor SDK behind a small interface such as `ObjectStore` (exercise 2): it keeps conditional-write handling in one place and makes the code testable with a fake. Stream objects with `io.Reader`/`io.Copy` instead of `[]byte` for large files, bound every request with a `context`, and compare errors with `errors.Is` as in the example.",
    ),
  },
  summary: [
    'Block storage is a zonal virtual disk for one machine; file storage is a shared network filesystem; object storage is a regional HTTP key-value store for whole blobs.',
    'Object keys are flat: prefixes and delimiters make "folders" for listing, and renames are copy-and-delete per object.',
    'S3 and GCS provide strong read-after-write consistency, but only conditional writes (If-Match, If-None-Match) prevent lost updates.',
    'Durability is not backup: use versioning, lifecycle rules, snapshots and tested restores.',
    'Keep Go services stateless: metadata in a database, blobs in object storage, uploads via presigned URLs.',
  ],
  furtherReading: [
    { title: 'Amazon S3: conditional writes', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html', kind: 'official' },
    { title: 'Amazon S3 strong consistency', url: 'https://aws.amazon.com/s3/consistency/', kind: 'official' },
    { title: 'Amazon S3: data durability', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/DataDurability.html', kind: 'official' },
    { title: 'Amazon S3 API: ListObjectsV2 (prefix, delimiter)', url: 'https://docs.aws.amazon.com/AmazonS3/latest/API/API_ListObjectsV2.html', kind: 'spec' },
    { title: 'Cloud Storage consistency', url: 'https://cloud.google.com/storage/docs/consistency', kind: 'official' },
    { title: 'Amazon EBS volumes', url: 'https://docs.aws.amazon.com/ebs/latest/userguide/ebs-volumes.html', kind: 'official' },
    { title: 'What is Amazon EFS?', url: 'https://docs.aws.amazon.com/efs/latest/ug/whatisefs.html', kind: 'official' },
  ],
  thinking: {
    model:
      'Block storage is a disk for one machine, file storage is a shared drive, and object storage is a giant key-value store of whole files spoken to over HTTP. Choose by who needs to read it, whether it changes in place, and what happens when the machine dies.',
    questions: [
      'Does one machine, several machines, or the whole world need to read this data?',
      'Is data updated in place, or written once and read many times?',
      "Can two writers update the same object, and what stops one from losing the other's write?",
      'If a volume, zone or account is lost, where is the other copy?',
      'When did we last restore from backup and time it?',
    ],
    approach: [
      'Put metadata in a database, blobs in object storage, and only scratch or database files on block volumes.',
      'Design object keys for listing by prefix, and avoid workflows that depend on renames.',
      'Use conditional writes (If-Match with an ETag, or If-None-Match) for read-modify-write on objects.',
      'Enable versioning, lifecycle rules and snapshots, and copy backups to another account or region.',
      'Use presigned URLs for uploads and downloads, so files bypass your Go service.',
    ],
    rulesOfThumb: [
      'Object storage is not a filesystem; there are no real folders, appends or atomic renames.',
      'Durability protects against hardware loss, not against your own delete.',
      'A block volume lives in one zone; snapshot it elsewhere.',
      'Untested backups are hopes.',
    ],
    misconceptions: [
      {
        myth: 'Strong read-after-write consistency prevents lost updates.',
        reality: 'It means reads see the latest write; two concurrent read-modify-write cycles still overwrite each other without conditional writes.',
      },
      {
        myth: 'Eleven nines of durability means no backups are needed.',
        reality: 'Durability covers hardware failure; deletes, bugs and attackers still destroy data.',
      },
    ],
    models: ['where-is-the-state', 'data-outlives-code', 'what-if-it-fails'],
  },
}
