import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-file-storage',
  moduleId: 'b8-m4-storage-media-search',
  title: 'Designing file storage and sync',
  minutes: 22,
  glossary: ['sd-object-storage', 'sd-presigned-url', 'sd-content-defined-chunking', 'sd-last-writer-wins'],
  objectives: [
    'Separate a file-sync system into a metadata plane (small, transactional) and a block plane (huge, immutable)',
    'Design chunked, resumable, deduplicated uploads that go straight to object storage with presigned URLs',
    'Keep many devices in sync with a per-namespace change journal, cursors and lightweight notifications',
    'Detect concurrent edits with optimistic concurrency and choose a conflict policy',
    'Implement content-addressed chunking and upload deltas in Go',
  ],
  skills: ['system-design', 'architecture', 'cloud'],
  intro: md(
    "\"Design Dropbox / Google Drive\" sounds like \"store some files\", but the hard parts are elsewhere: a 2 GB video must upload over a flaky phone connection, a one-line edit to a large file should not re-upload the whole file, a laptop that was offline for a week must catch up, and two devices editing the same file must not silently lose one person's work.",
    "The key move is to split the system in two. **File contents** are cut into blocks, named by the hash of their bytes and stored in object storage, where they are never modified. **Metadata** (which files exist, which version is current, which blocks make up each version, who may see them) is small, relational and transactional. Uploads stream blocks directly to object storage; the app servers only handle metadata.",
    "This lesson walks the method from `b8-sd-method` for a file storage and sync service, then implements the core in Go: content-addressed chunking, computing the upload delta, and a version-checked commit that detects conflicts.",
  ),
  analogy: md(
    "Think of a library that stores books as loose pages. Every unique page goes into a giant warehouse, filed under a fingerprint of its text; identical pages are stored once. The catalogue at the front desk only says \"*Book X, edition 8* = pages #a1, #f3, #c9 in this order\". Publishing a new edition with one changed page means sending one new page to the warehouse and one new catalogue card. And if two editors both bring a new edition 8, the desk accepts the first and asks the second to file theirs as a separate copy.",
  ),
  visual: {
    spec: { kind: 'dblab', props: { scenario: 'sharding' } },
    caption: md(
      "Metadata grows with the number of files, not their size, but billions of rows still outgrow one database. File metadata is sharded by **namespace** (a user's root folder or a shared folder), so every query a sync client makes (\"what changed in my namespace since cursor 812?\") hits exactly one shard. Try sharding by a hash of the key and watch where a range or per-namespace query has to go.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dist', props: { experiment: 'idempotency' } },
      caption: md(
        "Resumable uploads rely on idempotency: retrying `PUT block a1f3…` after a dropped connection stores the same bytes under the same name, so a retry can never create a duplicate or a corrupted block. Try retrying a non-idempotent operation in the simulator and compare. (A simulation.)",
      ),
    },
  ],
  internals: md(
    "### Two planes",
    "- **Block plane**: immutable blocks in object storage, key = SHA-256 of the content. Immutable plus content-addressed means blocks can be cached forever, served by a CDN, uploaded in parallel, retried safely, and deduplicated for free (same bytes → same key).\n- **Metadata plane**: a relational database with files, versions, block lists, sharing and a change journal. It is small per row, needs transactions (commit a new version atomically) and is where consistency matters.",
    "### Chunking",
    "Clients split files into blocks (commonly a few MiB). **Fixed-size** chunking is simple, but inserting one byte near the start shifts every later block boundary, so every later block gets a new hash. **Content-defined chunking** places boundaries where a rolling hash over a small window hits a pattern, so boundaries move with the content and an insert only changes the blocks around it. The rsync algorithm uses a rolling checksum for a related purpose: finding matching blocks at any offset ([rsync technical report](https://rsync.samba.org/tech_report/)). Start with fixed-size blocks; adopt content-defined chunking if your files are edited in the middle (documents, archives) rather than replaced (photos, video).",
    "### Upload protocol",
    "1. The client chunks the file and sends the list of block hashes.\n2. The metadata service answers which hashes are **missing** and returns a **presigned URL** for each: a time-limited URL that lets the client `PUT` exactly that object without holding storage credentials ([Amazon S3: presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)).\n3. The client uploads missing blocks directly to object storage, in parallel, retrying each independently. A dropped connection costs one block, not the file: that is what makes the upload **resumable**.\n4. The client **commits** the new version: `{path, base_version, blocks}`. The server checks every block exists and that `base_version` is still current, then writes the version and appends to the change journal in one transaction.",
    "For very large single objects, object stores also offer multipart upload, where parts are uploaded independently and assembled at the end ([S3 multipart upload](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)). Block-level storage gives you the same resumability plus dedup across versions.",
    "### Sync",
    "Every namespace has an append-only **journal** with a sequence number per change. A device stores a **cursor** (the last sequence it applied) and asks \"changes since cursor\". To avoid polling, devices keep a WebSocket (or long-poll) open to a notification service that only says \"namespace N changed\": a tiny message that triggers a normal pull. The notification can be lost or duplicated without harm, because the pull with a cursor is the source of truth.",
    "### Conflicts",
    "Two devices both edit version 7. The first commit wins and becomes version 8. The second commit says `base_version = 7`, the server sees the file is now at 8 and refuses (a compare-and-set, like `UPDATE … WHERE version = 7`). The client then applies a **conflict policy**: save its copy as \"file (conflicted copy)\" and let the human merge, which is what general-purpose file sync typically does because it cannot understand arbitrary file formats. Last-writer-wins would silently drop one edit; real-time co-editing (operational transforms, CRDTs) is a different product with format-aware merging.",
  ),
  deepDive: md(
    "### Worked design (challenge-style walkthrough)",
    "**1. Requirements.** Functional: upload, download, delete and rename files and folders; sync across a user's devices; share a folder with other users; keep version history for 30 days. Non-functional: never lose an acknowledged file (durability first); never silently overwrite a concurrent edit; uploads resume after disconnects; a change appears on other online devices within seconds; large files (up to tens of GB) work. Out of scope: real-time co-editing, full-text search, previews.",
    "**2. Estimates** (assumptions, not facts): 50M users, 10M daily active; each active user commits 10 changes/day; after chunking and dedup an average change uploads 500 KB of new blocks; 200 files per user; peak factor 3.",
    "- Commits: 10M × 10 / 86,400 ≈ 1,160/s average, ≈ 3,500/s peak. Each is a small transaction: fine for a sharded relational database.\n- New block data: 100M × 500 KB = 50 TB/day ≈ 580 MB/s ≈ 4.6 Gbit/s average ingress. This must not flow through app servers: presigned direct uploads.\n- Block storage: ≈ 18 PB/year before the object store's own redundancy. Cost is dominated by storage: lifecycle old versions, dedup, cold tiers.\n- Metadata: 50M × 200 files = 10B file rows; at ~1 KB per row with block lists that is ~10 TB. Too big for one primary: shard by namespace.",
    "**3. API.**",
    fence(`POST /v1/blocks/check   {"hashes": ["a1f3…", "c9e0…"]}
                        → 200 {"missing": ["c9e0…"], "upload_urls": {"c9e0…": "https://blobs.example.com/…?X-Amz-Signature=…"}}
PUT  <presigned url>    (client → object storage directly; idempotent, retry freely)
POST /v1/files/commit   {"namespace": "ns_42", "path": "/book.txt", "base_version": 7, "blocks": [...]}
                        → 200 {"version": 8}  |  409 {"current_version": 8}
GET  /v1/changes?namespace=ns_42&cursor=812   → {"entries": [...], "cursor": 830, "has_more": false}
GET  /v1/blocks/{hash}  → 302 to a short-lived signed CDN URL
WS   /v1/notify         ← {"namespace": "ns_42"}   (a hint to pull, never the data)`, 'text'),
    "**4. Data model** (metadata DB, sharded by `namespace_id`):",
    fence(`files(namespace_id, path, file_id, current_version, deleted)     PK (namespace_id, path)
versions(file_id, version, blocks text[], size, device_id, created_at)  PK (file_id, version)
journal(namespace_id, seq, file_id, version, op)               PK (namespace_id, seq)
blocks(namespace_id, hash, size, stored_at)                    PK (namespace_id, hash)`, 'text'),
    "Blocks are tracked per namespace here on purpose: global cross-user dedup saves more space but lets an attacker learn whether *someone else* already stored a given file (the upload is suspiciously instant). Decide this explicitly.",
    "**5. High-level design.** See the architecture diagram: clients talk HTTPS to a metadata service and a WebSocket notification service behind a load balancer; block bytes go directly to object storage with presigned URLs and come back through a CDN; commits publish change events that the notification service fans out to connected devices.",
    "**6. Deep dives.** *Commit atomicity*: insert the version row, update `files.current_version` with a compare-and-set on the old version, and append to the journal in one transaction on the namespace's shard. *Garbage collection*: blocks uploaded for a commit that then failed (conflict, crash) are orphans; a scheduled job deletes unreferenced blocks older than a grace period (say 7 days), never immediately, because a client may be about to commit them. *Download*: the client fetches the version's block list, skips blocks it already has locally (same hash), and downloads the rest in parallel from the CDN.",
    "**7. Bottlenecks and failures.** A huge shared folder (a company drive) makes one namespace hot: split very large namespaces or rate-limit their journals. A notification-service node dying drops its WebSockets; clients reconnect to another node and pull with their cursor, so nothing is lost. A metadata shard failing over blocks commits for that shard only. Object storage is regional: decide on cross-region replication for disaster recovery.",
    "**8. Trade-offs.** Presigned direct uploads (no app-server bandwidth, more complex client) over proxying bytes. Fixed-size blocks first (simple) with content-defined chunking as a later optimization. Conflicted copies over last-writer-wins (no silent data loss, some user annoyance). Per-namespace dedup over global dedup (privacy over storage savings).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'File storage and sync: metadata plane, block plane and notifications',
        design: {
          nodes: [
            { id: 'client', kind: 'client', label: 'Desktop / mobile clients', x: 80, y: 300 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (TLS)', x: 260, y: 300, replicas: 2 },
            { id: 'meta', kind: 'go-service', label: 'Metadata service', x: 470, y: 200, replicas: 3, config: { peakCommits: '3.5K/s', presign: 'PUT URLs, 15 min' } },
            { id: 'notify', kind: 'go-service', label: 'Notification service (WebSocket)', x: 470, y: 420, replicas: 3, config: { message: 'namespace changed (hint only)' } },
            { id: 'pg', kind: 'postgres', label: 'Metadata DB (sharded by namespace)', x: 720, y: 200, replicas: 2, config: { tables: 'files, versions, journal, blocks' } },
            { id: 'kafka', kind: 'kafka', label: 'Change events', x: 720, y: 420, replicas: 3 },
            { id: 'blob', kind: 'object-storage', label: 'Block store (key = SHA-256)', x: 470, y: 60 },
            { id: 'cdn', kind: 'cdn', label: 'CDN (signed URLs)', x: 260, y: 90, replicas: 2 },
            { id: 'gc', kind: 'worker', label: 'Orphan block GC', x: 900, y: 90, config: { schedule: 'daily, 7-day grace period' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics & traces', x: 900, y: 520 },
          ],
          edges: [
            { id: 'c-lb', from: 'client', to: 'lb', protocol: 'https', label: 'check / commit / changes' },
            { id: 'c-ws', from: 'client', to: 'lb', protocol: 'websocket', label: 'notify channel' },
            { id: 'lb-meta', from: 'lb', to: 'meta', protocol: 'http' },
            { id: 'lb-notify', from: 'lb', to: 'notify', protocol: 'websocket' },
            { id: 'meta-pg', from: 'meta', to: 'pg', protocol: 'sql' },
            { id: 'meta-blob', from: 'meta', to: 'blob', protocol: 's3', label: 'verify blocks on commit' },
            { id: 'c-blob', from: 'client', to: 'blob', protocol: 's3', label: 'PUT block (presigned)' },
            { id: 'c-cdn', from: 'client', to: 'cdn', protocol: 'https', label: 'GET block' },
            { id: 'cdn-blob', from: 'cdn', to: 'blob', protocol: 'https', label: 'origin fetch on miss' },
            { id: 'meta-kafka', from: 'meta', to: 'kafka', protocol: 'kafka', async: true, label: 'namespace changed' },
            { id: 'kafka-notify', from: 'kafka', to: 'notify', protocol: 'kafka', async: true },
            { id: 'notify-pg', from: 'notify', to: 'pg', protocol: 'sql', label: 'namespace membership' },
            { id: 'gc-pg', from: 'gc', to: 'pg', protocol: 'sql', label: 'find unreferenced' },
            { id: 'gc-blob', from: 'gc', to: 'blob', protocol: 's3', label: 'delete orphans' },
            { id: 'meta-mon', from: 'meta', to: 'mon', protocol: 'otlp', async: true },
            { id: 'notify-mon', from: 'notify', to: 'mon', protocol: 'otlp', async: true },
            { id: 'gc-mon', from: 'gc', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'upload', name: 'Upload a changed file', steps: [
                { edge: 'c-lb', note: 'POST /blocks/check with 3 hashes' },
                { edge: 'lb-meta' },
                { edge: 'meta-pg', note: 'which hashes does this namespace already have?' },
                { edge: 'meta-pg', reverse: true },
                { edge: 'lb-meta', reverse: true, note: 'missing: [c9e0…] + presigned PUT URL' },
                { edge: 'c-lb', reverse: true },
                { edge: 'c-blob', note: 'PUT the one new block straight to object storage' },
                { edge: 'c-blob', reverse: true },
                { edge: 'c-lb', note: 'POST /files/commit base_version=7' },
                { edge: 'lb-meta' },
                { edge: 'meta-blob', note: 'HEAD c9e0…: block really stored?' },
                { edge: 'meta-blob', reverse: true },
                { edge: 'meta-pg', note: 'one tx: insert version 8, CAS current_version 7→8, append journal' },
                { edge: 'meta-pg', reverse: true },
                { edge: 'meta-kafka', note: 'namespace ns_42 changed (async)' },
                { edge: 'lb-meta', reverse: true },
                { edge: 'c-lb', reverse: true, note: '200 {version: 8}' },
              ],
            },
            {
              id: 'sync', name: 'Another device catches up', steps: [
                { edge: 'kafka-notify', note: 'ns_42 changed' },
                { edge: 'notify-pg', note: 'which connected devices see ns_42?' },
                { edge: 'notify-pg', reverse: true },
                { edge: 'lb-notify', reverse: true, note: 'hint: pull ns_42' },
                { edge: 'c-ws', reverse: true },
                { edge: 'c-lb', note: 'GET /changes?cursor=812' },
                { edge: 'lb-meta' },
                { edge: 'meta-pg', note: 'journal rows with seq > 812' },
                { edge: 'meta-pg', reverse: true },
                { edge: 'lb-meta', reverse: true },
                { edge: 'c-lb', reverse: true, note: 'book.txt is now v8 = [a1f3, c9e0, 77b2]' },
                { edge: 'c-cdn', note: 'GET only c9e0… (the others are already local)' },
                { edge: 'cdn-blob', note: 'cache miss → origin' },
                { edge: 'cdn-blob', reverse: true },
                { edge: 'c-cdn', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Follow the bytes: block data never passes through the load balancer or the Go services. It goes client → object storage on upload and object storage → CDN → client on download, which is why 4.6 Gbit/s of ingress does not dictate the size of the app fleet. The metadata service does small transactional work (3.5K commits/s at peak across shards). Play both flows and notice that the notification carries no data: if it is lost, the next pull with a cursor still finds the change. This design is the reference for the file-sync part of the storage module; the ch-video-streaming challenge reuses the same presigned-upload pattern.",
    ),
  },
  tradeoffs: md(
    "- **Direct-to-storage uploads vs proxying through app servers.** Presigned URLs remove the bandwidth from your fleet and use the object store's scale, but the client becomes more complex and you must verify on commit that the blocks exist and match. Proxying is simpler, enables inline virus scanning or encryption, and is fine at small scale; it turns app servers into a bandwidth bottleneck at large scale.\n- **Whole files vs blocks.** Uploading whole files (one presigned PUT, or multipart for big ones) is perfect when files are replaced, not edited: photo backup, video upload. Blocks pay off when files are edited in place and when the same content appears repeatedly.\n- **Fixed vs content-defined chunking.** Fixed is simple and fast; content-defined survives inserts but costs CPU and a more complex client.\n- **Conflict policy.** Conflicted copies never lose data but push merging to humans. Last-writer-wins is simple and silently loses edits. Format-aware merging (OT/CRDTs) is the best experience for one document type and far more work.\n- **Global vs per-namespace dedup.** Global saves more storage; per-namespace avoids leaking whether someone else has a file and keeps deletion and encryption per tenant.\n- **Push hints vs polling.** WebSocket hints give second-level freshness at the cost of many long-lived connections; polling every N minutes is trivial to run and fine for backup-style products.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
)

// Split cuts data into fixed-size blocks named by the SHA-256 of their bytes.
// Real clients use blocks of a few MiB; 16 bytes keeps the output readable.
func Split(data []byte, size int) []string {
	var hashes []string
	for start := 0; start < len(data); start += size {
		sum := sha256.Sum256(data[start:min(start+size, len(data))])
		hashes = append(hashes, hex.EncodeToString(sum[:]))
	}
	return hashes
}

// Server is the metadata service (file -> version + block list) plus the
// set of blocks already in object storage.
type Server struct {
	blocks map[string]bool
	files  map[string]File
}

type File struct {
	Version int
	Blocks  []string
}

var ErrConflict = errors.New("conflict: file changed since your base version")

// Missing tells the client which blocks it must upload (each hash once).
func (s *Server) Missing(hashes []string) []string {
	var out []string
	seen := map[string]bool{}
	for _, h := range hashes {
		if !s.blocks[h] && !seen[h] {
			seen[h] = true
			out = append(out, h)
		}
	}
	return out
}

// Commit publishes a new version only if the client edited the latest one
// (optimistic concurrency), and only once every block is stored.
func (s *Server) Commit(path string, base int, hashes []string) (int, error) {
	cur := s.files[path]
	if cur.Version != base {
		return cur.Version, ErrConflict
	}
	if len(s.Missing(hashes)) > 0 {
		return cur.Version, errors.New("blocks not uploaded yet")
	}
	s.files[path] = File{Version: base + 1, Blocks: hashes}
	return base + 1, nil
}

// round is one client round: ask what is missing, "upload" it, commit.
func round(s *Server, device, path string, base int, data []byte) {
	hashes := Split(data, 16)
	missing := s.Missing(hashes)
	for _, h := range missing {
		s.blocks[h] = true // PUT to object storage via a presigned URL
	}
	v, err := s.Commit(path, base, hashes)
	fmt.Printf("%s: %d blocks, uploaded %d, ", device, len(hashes), len(missing))
	if err != nil {
		fmt.Printf("%v (server has v%d)\\n", err, v)
		return
	}
	fmt.Printf("committed v%d\\n", v)
}

func main() {
	s := &Server{blocks: map[string]bool{}, files: map[string]File{}}
	v1 := []byte("chapter one.....chapter two.....chapter three...")
	round(s, "laptop", "book.txt", 0, v1)

	// The phone edits chapter two only: 1 new block, 2 reused.
	v2 := []byte("chapter one.....CHAPTER TWO!....chapter three...")
	round(s, "phone ", "book.txt", 1, v2)

	// The laptop was offline and still thinks v1 is current.
	v2b := []byte("chapter one.....chapter two.....chapter three...epilogue........")
	round(s, "laptop", "book.txt", 1, v2b)

	// Same content under another name: nothing to upload (dedup).
	round(s, "laptop", "book (laptop's conflicted copy).txt", 0, v2b)
}`,
    expectedOutput: `laptop: 3 blocks, uploaded 3, committed v1
phone : 3 blocks, uploaded 1, committed v2
laptop: 4 blocks, uploaded 1, conflict: file changed since your base version (server has v2)
laptop: 4 blocks, uploaded 0, committed v1`,
  },
  walkthrough: [
    { lines: [10, 19], text: "`Split` is content addressing: each block is named by the SHA-256 of its bytes. Equal bytes give equal names, wherever and whenever they appear, which is what makes dedup and safe retries possible. `min` (a builtin since Go 1.21) handles the short last block." },
    { lines: [21, 33], text: "The `Server` models the two planes: `blocks` stands for object storage (which hashes are stored), `files` for the metadata DB (current version and block list per path). `ErrConflict` is a sentinel error the client can test for." },
    { lines: [35, 46], text: "`Missing` is the `/blocks/check` endpoint: it returns only the hashes the server lacks, each once, so a file with repeated content uploads each distinct block one time." },
    { lines: [48, 60], text: "`Commit` is the compare-and-set: it succeeds only if the client's `base` is still the current version, and only if every referenced block exists. In a real service this is one database transaction with `UPDATE files SET current_version = $new WHERE path = $p AND current_version = $base`." },
    { lines: [62, 76], text: "`round` plays one client sync: chunk, ask what is missing, upload it (here: mark it stored), commit, print the result. Uploading happens before commit, so a failed commit can leave orphan blocks behind; that is why the design has a garbage collector." },
    { lines: [78, 85], text: "The laptop uploads 3 blocks and commits v1. The phone changes only chapter two: 1 new block, 2 reused, committed as v2. That is the delta-sync saving." },
    { lines: [87, 92], text: "The laptop, which still believes v1 is current, uploads its one new block (the epilogue), commits with `base = 1` and is rejected: no silent overwrite. That block is now stored but referenced by no version, the orphan case the garbage collector exists for. The laptop then saves its version as a conflicted copy, which uploads **nothing**: all four blocks already exist (dedup)." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'eventual-consistency' } },
    instructions: md(
      "**Simulation: devices that see changes late.** Partition one replica, write to another, and read from the partitioned one. That stale replica is an offline laptop: it keeps working with what it has and must reconcile later. Heal the partition and watch it converge. Then ask what the right merge is for *files*: the simulator's last-writer-wins converges, but one write disappears.",
      "**Try it in Go:**\n1. In `round`, ignore `ErrConflict` and commit anyway (set the version unconditionally in `Commit`). Run it: the phone's edit to chapter two is silently lost. That is last-writer-wins.\n2. Change the block size from 16 to 8. How many blocks does the phone upload now? Smaller blocks mean better dedup but more hashes, more metadata and more requests.\n3. Insert one character at the *start* of `v2`. With fixed-size blocks, how many blocks change? This is the shifting problem content-defined chunking solves.",
    ),
  },
  production: md(
    "- **Integrity**: the client sends the hash, and the server (or the object store's checksum feature) must verify the stored bytes match it; never trust a client-declared hash blindly, or one client can poison a block others reference.\n- **Security**: presigned URLs are short-lived and scoped to one object and one method. Download URLs are signed per request after an authorization check on the namespace ([CloudFront private content](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/PrivateContent.html) is one example). Encrypt at rest; consider per-tenant keys.\n- **Deletion and retention**: deleting a file only removes metadata; block GC with reference checks and a grace period actually frees storage. Legal holds and \"right to erasure\" requests need a path that really deletes blocks.\n- **Metrics**: commit latency and 409 rate, journal lag per namespace, notification connections per node, upload retries, orphan bytes, storage growth by tier.\n- **Cost**: storage dominates. Lifecycle old versions to cheaper tiers, cap version history, and count CDN egress for downloads.",
  ),
  mistakes: [
    {
      title: 'Streaming file bytes through the app servers',
      explanation: "At gigabits per second of uploads the API fleet becomes a very expensive proxy, and every deploy or crash breaks in-flight uploads. Let clients upload directly to object storage with presigned URLs and keep the app servers on metadata.",
    },
    {
      title: 'Overwriting on save (last-writer-wins by accident)',
      wrong: `UPDATE files SET blocks = $1 WHERE path = $2`,
      right: `UPDATE files SET blocks = $1, version = version + 1
WHERE path = $2 AND version = $3   -- the base version the client edited
-- 0 rows updated → 409 Conflict`,
      explanation: "Without a version check two devices that edited the same base silently overwrite each other. A compare-and-set on the version turns a lost update into a detectable conflict.",
    },
    {
      title: 'Deleting blocks as soon as no version references them',
      explanation: "A client may have just uploaded a block and be about to commit it, or a concurrent commit may be adding a reference. Garbage-collect only blocks that have been unreferenced for longer than a grace period, and re-check references at delete time.",
    },
    {
      title: 'Putting file contents in the notification',
      explanation: "Pushing data over WebSockets couples delivery to a connection that may drop. Send a small hint (\"namespace changed\") and let the client pull from the journal with its cursor; lost or duplicated hints are then harmless.",
    },
  ],
  bestPractices: [
    "Split metadata (transactional, sharded by namespace) from content (immutable, content-addressed blocks in object storage).",
    "Upload directly to object storage with short-lived presigned URLs; verify blocks exist and match on commit.",
    "Make every upload step idempotent so any step can be retried after a disconnect.",
    "Commit with optimistic concurrency on a base version and pick an explicit conflict policy.",
    "Sync with a journal and cursors; use notifications only as hints to pull.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Block counts with 4 MiB blocks. What does this print?',
      code: `package main

import "fmt"

func blocks(size, block int64) int64 { return (size + block - 1) / block }

func main() {
	const MiB = 1 << 20
	fmt.Println(blocks(10*MiB, 4*MiB))
	fmt.Println(blocks(8*MiB, 4*MiB))
	fmt.Println(blocks(1, 4*MiB))
	// A 1 GiB file where one byte in the middle changed in place:
	fmt.Println(blocks(1<<30, 4*MiB), "blocks, re-upload", 1)
}`,
      answer: `3
2
1
256 blocks, re-upload 1`,
      explanation: "Ceiling division: 10 MiB needs 3 blocks (4 + 4 + 2), 8 MiB exactly 2, and even a 1-byte file needs 1. A 1 GiB file is 256 blocks of 4 MiB; changing one byte in place changes exactly one block's hash, so only that block is re-uploaded.",
    },
    {
      kind: 'mcq',
      prompt: 'Why does the client upload blocks to object storage with presigned URLs instead of sending them to the metadata service?',
      options: [
        'Presigned URLs encrypt the data, which the metadata service cannot do',
        'It keeps multi-gigabit upload bandwidth off the app servers while the service still controls exactly which object may be written and for how long',
        'Object storage is faster at running SQL transactions',
        'It removes the need for the commit step',
      ],
      answer: 1,
      explanation: "The service authorizes the upload by signing a URL for one object, one method and a short lifetime; the bytes then flow straight to the object store. The commit step is still required to make the new version visible atomically.",
    },
    {
      kind: 'mcq',
      prompt: 'A user inserts one paragraph at the beginning of a 100 MB document. With **fixed-size** 4 MiB blocks, roughly how many blocks must be uploaded?',
      options: ['Only the first block', 'Two blocks', 'Almost all of them, because every later boundary shifts', 'None: dedup handles it'],
      answer: 2,
      explanation: "Fixed boundaries are at byte offsets 0, 4 MiB, 8 MiB… An insert shifts all following bytes, so every later block has new content and a new hash. Content-defined chunking chooses boundaries from the content itself, so only the blocks around the insert change.",
    },
    {
      kind: 'findbug',
      prompt: 'This commit handler is meant to publish a new version only when it is safe. Which lines are wrong?',
      code: `func (s *Server) Commit(path string, base int, hashes []string) (int, error) {
	cur := s.files[path]
	if cur.Version != base {
		return cur.Version, ErrConflict
	}
	for _, h := range hashes {
		s.blocks[h] = true // the client said it uploaded them
	}
	s.files[path] = File{Version: base + 1, Blocks: hashes}
	return base + 1, nil
}`,
      bugLines: [6, 7, 9],
      explanation: "The version check is correct, but the handler records the blocks as stored just because the client listed them, and publishes the version without checking that every block was actually uploaded. Other devices would then download a version whose blocks do not exist. Verify the blocks (the `Missing` check) before writing the new version, and never mark blocks stored on the client's word.",
    },
  ],
  exercises: [
    {
      id: 'b8-file-storage-chunk-delta',
      title: 'Content-addressed chunks and the upload delta',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the client side of delta sync:",
        "- `Chunk(data, size)` splits `data` into blocks of `size` bytes (the last block may be shorter) and returns the lowercase hex SHA-256 of each block, in order. Empty input gives no blocks.\n- `Delta(local, server)` returns the **indexes** of the blocks in `local` that must be uploaded: hashes the server does not have, and only the **first** occurrence of a hash that appears several times in the file.",
        "The tests also check the real use: after uploading version 1, editing only the second 16-byte block of a file must produce a delta of exactly `[1]`.",
      ),
      starter: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
)

// Chunk splits data into blocks of size bytes (the last block may be
// shorter) and returns the hex SHA-256 of each block, in order.
func Chunk(data []byte, size int) []string {
	// TODO: walk data in steps of size; hash each block with sha256.Sum256
	// and encode it with hex.EncodeToString.
	_ = sha256.Sum256
	_ = hex.EncodeToString
	return nil
}

// Delta returns the indexes of the blocks in local that must be uploaded:
// blocks the server does not have, and only the first occurrence of a hash
// that appears more than once.
func Delta(local []string, server map[string]bool) []int {
	return nil // TODO
}

func main() {
	local := Chunk([]byte("aaaabbbbaaaacc"), 4)
	server := map[string]bool{}
	if len(local) > 1 {
		server[local[1]] = true
	}
	fmt.Println(len(local), Delta(local, server))
}`,
      solution: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
)

// Chunk splits data into blocks of size bytes (the last block may be
// shorter) and returns the hex SHA-256 of each block, in order.
func Chunk(data []byte, size int) []string {
	var hashes []string
	for start := 0; start < len(data); start += size {
		end := min(start+size, len(data))
		sum := sha256.Sum256(data[start:end])
		hashes = append(hashes, hex.EncodeToString(sum[:]))
	}
	return hashes
}

// Delta returns the indexes of the blocks in local that must be uploaded:
// blocks the server does not have, and only the first occurrence of a hash
// that appears more than once.
func Delta(local []string, server map[string]bool) []int {
	var idx []int
	queued := map[string]bool{}
	for i, h := range local {
		if server[h] || queued[h] {
			continue
		}
		queued[h] = true
		idx = append(idx, i)
	}
	return idx
}

func main() {
	local := Chunk([]byte("aaaabbbbaaaacc"), 4)
	server := map[string]bool{local[1]: true}
	fmt.Println(len(local), Delta(local, server))
}`,
      hints: [
        "`for start := 0; start < len(data); start += size` with `end := min(start+size, len(data))`.",
        "`sum := sha256.Sum256(block)` returns a `[32]byte`; `hex.EncodeToString(sum[:])` gives the 64-character name.",
        "In `Delta`, keep a `queued` set next to the server set so a repeated hash is only uploaded once.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"testing"
)

func h(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func TestChunk(t *testing.T) {
	got := Chunk([]byte("abcdefghij"), 4)
	want := []string{h("abcd"), h("efgh"), h("ij")}
	if !slices.Equal(got, want) {
		t.Fatalf("Chunk(\\"abcdefghij\\", 4) = %v, want %v (last block is the 2-byte remainder)", got, want)
	}
	if got := Chunk([]byte("abcdefgh"), 4); len(got) != 2 {
		t.Fatalf("exact multiple: got %d blocks, want 2", len(got))
	}
	if got := Chunk(nil, 4); len(got) != 0 {
		t.Fatalf("empty input: got %d blocks, want 0", len(got))
	}
}

func TestDelta(t *testing.T) {
	local := []string{h("a"), h("b"), h("a"), h("c"), h("b")}
	server := map[string]bool{h("b"): true}
	got := Delta(local, server)
	want := []int{0, 3} // "a" once (first occurrence), "c"; "b" is already stored
	if !slices.Equal(got, want) {
		t.Fatalf("Delta = %v, want %v", got, want)
	}
	if got := Delta(local, map[string]bool{h("a"): true, h("b"): true, h("c"): true}); len(got) != 0 {
		t.Fatalf("everything stored: Delta = %v, want none", got)
	}
}

func TestDedupAcrossVersions(t *testing.T) {
	v1 := Chunk([]byte("chapter one.....chapter two....."), 16)
	server := map[string]bool{}
	for _, i := range Delta(v1, server) {
		server[v1[i]] = true
	}
	v2 := Chunk([]byte("chapter one.....CHAPTER TWO!...."), 16)
	if got := Delta(v2, server); !slices.Equal(got, []int{1}) {
		t.Fatalf("after editing block 1 only, Delta = %v, want [1]", got)
	}
}` },
      expectedOutputDescription: 'Chunking matches SHA-256 of each block (including the short last block), and the delta skips stored and repeated hashes.',
    },
  ],
  realWorld: md(
    "- Dropbox has written publicly about rebuilding its desktop sync engine (\"Nucleus\") and why sync is hard: concurrent edits, offline devices and the need for a clear model of local, remote and synced state ([Rewriting the heart of our sync engine](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)). Its block storage system, Magic Pocket, stores immutable blocks addressed by hash ([Inside the Magic Pocket](https://dropbox.tech/infrastructure/inside-the-magic-pocket)). Read both as examples of the metadata/block split, not as a blueprint for your scale.\n- The [rsync algorithm](https://rsync.samba.org/tech_report/) is the classic treatment of sending only the differences between two versions of a file over a slow link, using a rolling checksum plus a strong hash.\n- Object stores expose the building blocks this design uses: [presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html), [multipart upload](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html) and [event notifications](https://docs.aws.amazon.com/AmazonS3/latest/userguide/EventNotifications.html) (useful for triggering processing when an object lands).",
  ),
  goConnection: {
    lessons: ['l7-security-crypto', 'l2-maps-idioms', 'l2-sentinel-errors', 'l5-websockets', 'l5-transactions', 'l3-table-tests'],
    note: md(
      "Content addressing is a few lines of Go: `crypto/sha256` plus `encoding/hex`, with a `map[string]bool` as the set of stored hashes. The conflict check is a sentinel error (`ErrConflict`) the client detects with `errors.Is`, and the server side is a SQL transaction with a compare-and-set `UPDATE` (see `l5-transactions`). The notification service is the WebSocket hub pattern from `l5-websockets`, carrying only hints.",
    ),
  },
  summary: [
    'Split file sync into a transactional metadata plane and an immutable, content-addressed block plane.',
    'Clients upload only missing blocks, directly to object storage with presigned URLs; each block upload is idempotent and resumable.',
    'Commits are atomic compare-and-sets on a base version; conflicts become conflicted copies, not lost edits.',
    'Devices sync from a per-namespace journal with cursors; notifications are just hints to pull.',
    'Orphan blocks are garbage-collected after a grace period; metadata is sharded by namespace.',
  ],
  furtherReading: [
    { title: 'Dropbox: Rewriting the heart of our sync engine', url: 'https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine', kind: 'blog' },
    { title: 'Dropbox: Inside the Magic Pocket', url: 'https://dropbox.tech/infrastructure/inside-the-magic-pocket', kind: 'blog' },
    { title: 'The rsync algorithm (technical report)', url: 'https://rsync.samba.org/tech_report/', kind: 'spec' },
    { title: 'Amazon S3: Sharing objects with presigned URLs', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html', kind: 'official' },
    { title: 'Amazon S3: Multipart upload overview', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html', kind: 'official' },
    { title: 'crypto/sha256 package', url: 'https://pkg.go.dev/crypto/sha256', kind: 'package' },
  ],
  thinking: {
    model: 'Two systems in one coat: a vast pile of immutable blocks named by their hash, and a small transactional catalogue saying which blocks make which version of which file. File bytes never pass through the app servers; only the catalogue needs careful concurrency.',
    questions: [
      'Which data is huge and immutable, and which is small and must be transactional?',
      'What happens when an upload dies at 80% on a phone connection?',
      'Which of this file\'s blocks does the server already have?',
      'How does a device that was offline for a week learn what changed?',
      'When two devices save the same file from the same base version, what happens to the second save?',
    ],
    approach: [
      'Split bytes from metadata and choose a store for each: object storage for blocks, a relational database for metadata.',
      'Chunk and hash on the client, ask which hashes are missing, and upload only those, directly to object storage with presigned URLs.',
      'Commit the new version only if its base version is still current; on a mismatch, keep both as a conflict copy.',
      'Append every commit to a per-namespace journal; clients sync with a cursor, and notifications only say that something changed.',
      'Garbage-collect unreferenced blocks after a grace period, never immediately.',
    ],
    rulesOfThumb: [
      'When content is named by its hash it can never change, so it caches, dedups and retries for free.',
      'Shard metadata by the unit clients query (the namespace), so a sync query touches one shard.',
      'Never overwrite on save without a version check; surface conflicts instead of losing someone\'s work.',
      'Delete lazily: a block that looks unreferenced may belong to an upload that is about to commit.',
    ],
    misconceptions: [
      {
        myth: 'The app servers should receive each file and forward it to storage.',
        reality: 'That doubles bandwidth and ties up servers for minutes; clients upload straight to object storage with short-lived presigned URLs and the server only commits metadata.',
      },
      {
        myth: 'Dedup means spotting identical whole files.',
        reality: 'Block-level hashing shares chunks across versions and users, which is what makes a small edit to a large file cheap to upload and store.',
      },
    ],
    models: ['where-is-the-state', 'invariants-first', 'assume-it-happens-twice'],
  },
}
