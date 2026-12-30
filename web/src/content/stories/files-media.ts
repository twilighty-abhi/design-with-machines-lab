import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// An online school: teachers upload lecture videos, enrolled students watch them.
const teacher = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'phone', x: -9, y: -8, label: 'Teacher', sub: 'uploads lectures', ...extra,
})
const students = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'users', x: 9, y: -8, count: 8, label: 'Students', sub: 'watch lectures', ...extra,
})
const api = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 0, y: -3, label: 'Course API', sub: 'Go service', go: 'http.Server', load, ...extra,
})
const db = (load: number, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: -6, y: 3, label: 'Postgres', sub: 'lecture rows', load, ...extra,
})
const obj = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'storage', x: 6, y: 3, label: 'Object storage', sub: 'bucket: lectures', ...extra,
})
const queue = (count = 3, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'queue', x: 12, y: -1, label: 'Upload events', count, capacity: 8, ...extra,
})
const workers = (load = 0.5, extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'worker', x: 12, y: 6, label: 'Media workers', sub: 'goroutine pool', load, ...extra,
})
const cdn = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'cdn', x: 6, y: -3, label: 'CDN', sub: 'origin: the bucket', load: 0.35, ...extra,
})

// The pipeline once uploads go direct: teacher → bucket, events → workers → new files.
const pipeLinks: Record<string, SceneLink> = {
  ta: { from: 'teacher', to: 'api' },
  ad: { from: 'api', to: 'db' },
  to: { from: 'teacher', to: 'obj', via: [[-9, 0], [3, 0]] },
  oq: { from: 'obj', to: 'queue', style: 'dashed' },
  qw: { from: 'queue', to: 'workers' },
  wo: { from: 'workers', to: 'obj' },
}

const deliveryLinks: Record<string, SceneLink> = {
  ...pipeLinks,
  sc: { from: 'students', to: 'cdn' },
  co: { from: 'cdn', to: 'obj' },
  sa: { from: 'students', to: 'api' },
}

export const story: Story = {
  id: 'files-media',
  part: 'data',
  title: 'Files & Media',
  summary: 'Keep blobs out of the database: object storage, direct uploads, thumbnails in the background, a CDN in front.',
  minutes: 9,
  level: 'beginner',
  metrics: [
    { id: 'growth', label: 'DB growth per day', unit: 'bytes', good: 'low' },
    { id: 'api', label: 'API busy', unit: 'pct', good: 'low' },
    { id: 'failed', label: 'Failed uploads', unit: 'pct', good: 'low' },
    { id: 'bill', label: 'Storage bill / month', unit: 'usd', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'file bytes' },
    { kind: 'write', label: 'metadata row' },
    { kind: 'msg', label: 'event or job' },
    { kind: 'retry', label: 'part sent again' },
    { kind: 'fail', label: 'failed or deleted' },
  ],
  goals: [
    { text: 'Why bytes go to object storage and facts to the database', step: 1 },
    { text: 'Direct uploads with presigned URLs, in parts', step: 3 },
    { text: 'Processing uploads in the background', step: 5 },
    { text: 'Private delivery through a CDN, and adaptive video', step: 6 },
    { text: 'Keeping rows and files in step, and paying less for old files', step: 8 },
  ],
  steps: [
    {
      short: 'Blobs in DB',
      chapter: 'problem',
      title: 'Lecture videos in a database column',
      body: [
        'Our online school started simply: each uploaded lecture went into a `bytea` column next to its title, course and teacher. One database, one backup, nothing else to run.',
        'Then teachers began uploading about 1,000 lectures a day at around 1 GB each. Postgres grows by a terabyte a day, and so do its replica and every backup. Video pages push the small, hot rows out of memory, and course pages slow down.',
      ],
      callout: { kind: 'insight', text: 'A lecture is a gigabyte of opaque bytes; the facts about it are a few hundred bytes. They need very different storage.' },
      metrics: { growth: 1e12, api: 85, failed: 6, bill: 60000 },
      scene: {
        entities: {
          teacher: teacher(),
          students: students(),
          api: api(0.85, { state: 'hot' }),
          db: db(0.95, { state: 'hot', tags: [{ text: '+1 TB a day', tone: 'red', icon: 'trend' }] }),
        },
        links: { ta: { from: 'teacher', to: 'api' }, sa: { from: 'students', to: 'api' }, ad: { from: 'api', to: 'db' } },
        flows: [
          { route: ['ta', 'ad'], rate: 0.6, kind: 'heavy', speed: 0.5 },
          { route: ['sa', 'ad'], rate: 1.6, kind: 'heavy', speed: 0.6 },
        ],
      },
    },
    {
      short: 'Split it',
      chapter: 'solution',
      title: 'Bytes in a bucket, facts in a row',
      body: [
        'Move the bytes to **object storage**: Amazon S3, Google Cloud Storage, Azure Blob Storage or a self-hosted store like MinIO. It is a huge, durable map from a key such as `lectures/9k2f.mp4` to a file, with `PUT`, `GET` and `DELETE` over HTTP.',
        'Postgres keeps one small row per lecture: the object key, size, type, owner and status. Queries stay fast and backups stay small, while the provider keeps copies of each object across several machines or sites.',
      ],
      callout: { kind: 'tip', text: 'Object stores are not file systems: no rename, no partial overwrite, no locking. You write whole objects and read them back, often in ranges.' },
      changes: ['+ Object storage for the bytes', '~ Postgres keeps a ~1 KB row per lecture', '~ DB growth 1 TB → 0.5 GB a day'],
      metrics: { growth: 5e8, api: 70, failed: 6, bill: 9000 },
      scene: {
        entities: {
          teacher: teacher(),
          students: students(),
          api: api(0.7),
          db: db(0.2),
          obj: obj({ state: 'new' }),
        },
        links: {
          ta: { from: 'teacher', to: 'api' },
          sa: { from: 'students', to: 'api' },
          ad: { from: 'api', to: 'db' },
          ao: { from: 'api', to: 'obj' },
        },
        flows: [
          { route: ['ta', 'ao'], rate: 0.6, kind: 'heavy', speed: 0.5 },
          { route: ['ad'], rate: 0.6, kind: 'write' },
          { route: ['sa', 'ao'], rate: 1.6, kind: 'heavy', speed: 0.6 },
        ],
      },
    },
    {
      short: 'Middleman',
      chapter: 'problem',
      title: 'The API is just carrying bytes',
      body: [
        'Every upload still streams *through* the Go API on its way to the bucket. A 1.5 GB lecture over hotel Wi-Fi takes twenty minutes, holding a connection, buffers and a slot in our timeouts the whole time. A deploy in the middle cuts it off.',
        'Goroutines are cheap; bandwidth is not. The API fleet ends up sized for shovelling video, not for the logic it actually runs, and one long upload that drops at 95% has to start again from zero.',
      ],
      callout: { kind: 'warn', text: 'If a server only relays bytes it never looks at, it is an expensive middleman.' },
      changes: ['+ Large uploads over slow links', '~ API busy 70% → 92%', '~ Failed uploads 6% → 9%'],
      metrics: { growth: 5e8, api: 92, failed: 9, bill: 9000 },
      scene: {
        entities: {
          teacher: teacher({ tags: [{ text: '1.5 GB · 20 min', tone: 'amber', icon: 'hourglass' }] }),
          api: api(0.92, { state: 'hot', tags: [{ text: 'relaying bytes', tone: 'red', icon: 'alert' }] }),
          db: db(0.2),
          obj: obj(),
        },
        links: { ta: { from: 'teacher', to: 'api', fail: 0.15 }, ad: { from: 'api', to: 'db' }, ao: { from: 'api', to: 'obj' } },
        flows: [{ route: ['ta', 'ao'], rate: 1.2, kind: 'heavy', speed: 0.35 }],
      },
    },
    {
      short: 'Presigned',
      chapter: 'solution',
      title: 'Hand out permission, not bandwidth',
      body: [
        'Now the app asks the API, "may I upload a 1.5 GB video?" The API checks who is asking, inserts a `pending` row and returns a **presigned URL**: a URL for one key, signed with the API\'s credentials, valid for 15 minutes.',
        'The app sends the bytes straight to the bucket. When the object lands, storage emits an event and the row moves to `uploaded`. The API only handled two tiny requests.',
      ],
      callout: { kind: 'tip', text: 'The signature can pin the method, key, content type and expiry, so the URL cannot be reused to drop anything else into the bucket.' },
      changes: ['+ API issues presigned upload URLs', '+ Teacher uploads straight to storage', '+ Storage emits "object created"', '~ API busy 92% → 25%'],
      metrics: { growth: 5e8, api: 25, failed: 9, bill: 9000 },
      scene: {
        entities: {
          teacher: teacher(),
          api: api(0.25),
          db: db(0.2, { tags: [{ text: 'status: pending', icon: 'clock' }] }),
          obj: obj(),
          queue: queue(1),
        },
        links: { ta: pipeLinks.ta, ad: pipeLinks.ad, to: pipeLinks.to, oq: pipeLinks.oq },
        flows: [
          { route: ['ta'], rate: 0.6, back: true },
          { route: ['ad'], rate: 0.6, kind: 'write' },
          { route: ['to'], rate: 1, kind: 'heavy', speed: 0.5 },
          { route: ['oq'], rate: 0.5, kind: 'msg' },
        ],
      },
      go: {
        code: `func (s *Server) startUpload(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name string
		Size int64
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Size > 5<<30 {
		http.Error(w, "bad upload request", http.StatusBadRequest)
		return
	}
	key := "lectures/" + rand.Text() + ".mp4" // crypto/rand
	if err := s.db.InsertPending(r.Context(), key, in.Name, in.Size); err != nil {
		http.Error(w, "try again", http.StatusInternalServerError)
		return
	}
	url, err := s.store.PresignPut(r.Context(), key, "video/mp4", 15*time.Minute)
	if err != nil {
		http.Error(w, "try again", http.StatusInternalServerError)
		return
	}
	json.NewEncoder(w).Encode(map[string]string{"key": key, "url": url})
}`,
        caption: 'The handler never touches the video. `s.store` is your own interface; cloud SDKs provide the presigning (for example the AWS SDK for Go v2 has a presign client). Authentication middleware has already checked the teacher.',
        lesson: 'l5-request-json',
      },
    },
    {
      short: 'Multipart',
      chapter: 'technique',
      title: 'Big files travel in parts',
      body: [
        'One 1.5 GB request over flaky Wi-Fi rarely makes it in one go. A **multipart upload** splits the file into parts, say 16 MB each, and sends several at once, each to its own presigned URL.',
        'A failed part is simply sent again, and a dropped connection resumes from the last part that arrived. A final "complete" call stitches the parts into one object.',
      ],
      callout: { kind: 'warn', text: 'Unfinished multipart uploads keep their parts, and you pay for them. Add a bucket rule that aborts incomplete uploads after a few days.' },
      changes: ['~ 1.5 GB → about 94 parts of 16 MB', '+ 4 parts in flight at once', '+ Failed parts retried alone', '~ Failed uploads 9% → 0.5%'],
      metrics: { growth: 5e8, api: 25, failed: 0.5, bill: 9000 },
      scene: {
        entities: {
          teacher: teacher({ tags: [{ text: 'part 37 of 94', icon: 'layers' }] }),
          api: api(0.25),
          db: db(0.2),
          obj: obj({ tags: [{ text: 'parts → one object', icon: 'merge' }] }),
          queue: queue(1),
        },
        links: { ta: pipeLinks.ta, ad: pipeLinks.ad, to: { ...pipeLinks.to, fail: 0.08 }, oq: pipeLinks.oq },
        flows: [
          { route: ['ta'], rate: 0.4, back: true },
          { route: ['to'], rate: 3, pattern: ['heavy', 'heavy', 'heavy', 'retry'] },
          { route: ['oq'], rate: 0.4, kind: 'msg' },
        ],
      },
    },
    {
      short: 'Processing',
      chapter: 'technique',
      title: 'Make the files people actually watch',
      body: [
        'Nobody streams the raw upload. Each "object created" event goes onto a queue, and a pool of Go workers turns it into what the app needs: a thumbnail, several resolutions of the video, and a cleaned copy with camera and location metadata stripped.',
        'Workers also check the upload is what it claims to be, by looking at the bytes, and run a malware scan. When they finish they write the new files back to the bucket and mark the row `ready`. Until then the course page shows "processing".',
      ],
      callout: { kind: 'warn', text: 'Never trust an upload. The file name and the client\'s content type are claims; check the real type, size and contents on the server.' },
      changes: ['+ Upload events → queue → workers', '+ Thumbnails and renditions', '+ Type check, metadata strip, malware scan', '~ Row status: uploaded → ready'],
      metrics: { growth: 5e8, api: 25, failed: 0.5, bill: 11000 },
      scene: {
        entities: {
          teacher: teacher(),
          api: api(0.25),
          db: db(0.2, { tags: [{ text: 'status: ready', tone: 'green', icon: 'check' }] }),
          obj: obj(),
          queue: queue(4),
          workers: workers(0.6, { state: 'new', go: 'go worker(jobs)' }),
        },
        links: pipeLinks,
        flows: [
          { route: ['to'], rate: 0.8, kind: 'heavy', speed: 0.5 },
          { route: ['oq', 'qw'], rate: 0.8, kind: 'msg' },
          { route: ['wo'], rate: 1.2, kind: 'heavy' },
        ],
      },
      go: {
        code: `func (w *Worker) handle(ctx context.Context, key string) error {
	f, err := w.store.Open(ctx, key)
	if err != nil {
		return err
	}
	defer f.Close()
	head := make([]byte, 512)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return err
	}
	// Trust the bytes, not the name or the header the client sent.
	if ct := http.DetectContentType(head[:n]); ct != "video/mp4" {
		return w.db.MarkRejected(ctx, key, ct)
	}
	return w.transcode(ctx, key) // renditions, segments, thumbnail
}`,
        caption: '`http.DetectContentType` sniffs at most the first 512 bytes. It is a first filter, not a full validation: transcoding the file is the real proof that it is a video.',
        lesson: 'l4-worker-pool',
      },
    },
    {
      short: 'Private CDN',
      chapter: 'case',
      title: 'Case: the bucket anyone could list',
      body: [
        'To "just get videos playing", someone made the bucket public. Months later a student finds they can **list** it, and download every lecture from every course, paid or not, plus the raw uploads.',
        'The fix: block public access on the bucket. Students watch through a **CDN** whose origin is the bucket, and the API hands enrolled students **signed URLs** that expire in minutes. Give each service credentials for only the paths it needs.',
      ],
      callout: { kind: 'warn', text: 'A random object name is not access control. If a URL alone grants access to a private file, that URL must expire.' },
      changes: ['− Public, listable bucket', '+ Bucket private, CDN in front', '+ Short-lived signed URLs per student', '+ Least-privilege keys per service'],
      metrics: { growth: 5e8, api: 22, failed: 0.5, bill: 11000 },
      scene: {
        entities: {
          teacher: teacher(),
          students: students(),
          api: api(0.22, { tags: [{ text: 'signs URLs', icon: 'key' }] }),
          db: db(0.2),
          obj: obj({ tags: [{ text: 'private', tone: 'green', icon: 'lock' }] }),
          cdn: cdn({ state: 'new' }),
          queue: queue(2),
          workers: workers(0.4),
        },
        links: deliveryLinks,
        flows: [
          { route: ['sa'], rate: 0.6, back: true },
          { route: ['sc'], rate: 2.4, kind: 'heavy', back: true },
          { route: ['co'], rate: 0.4, kind: 'heavy' },
          { route: ['oq', 'qw'], rate: 0.4, kind: 'msg' },
        ],
      },
      go: {
        code: `func signedURL(base, path string, secret []byte, ttl time.Duration) string {
	exp := strconv.FormatInt(time.Now().Add(ttl).Unix(), 10)
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(path + "?exp=" + exp))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return base + path + "?exp=" + exp + "&sig=" + sig
}`,
        caption: 'The idea behind a signed URL: an expiry plus an HMAC over the path, which the edge can check without calling you. Each CDN and object store defines its own exact format, so use its signer in production.',
        lesson: 'l7-security-crypto',
      },
    },
    {
      short: 'Adaptive video',
      chapter: 'technique',
      title: 'Let the player pick the quality',
      body: [
        'A lecture is too big to download before playing, and a student\'s connection changes from minute to minute. So workers cut each video into segments of a few seconds and encode every segment at several qualities, plus a small **manifest** that lists them (HLS or DASH).',
        'The player reads the manifest, fetches one segment at a time from the CDN, and picks the next quality from how fast the last segment arrived. On a train in a tunnel the picture drops to 360p instead of freezing.',
      ],
      callout: { kind: 'insight', text: 'Small, separate segments are also ideal for a CDN: the popular parts of popular lectures end up cached at every busy edge.' },
      changes: ['+ 6-second segments', '+ 4 qualities, 360p to 1080p', '+ Manifest per lecture', '~ Player switches quality per segment'],
      metrics: { growth: 5e8, api: 22, failed: 0.5, bill: 13000 },
      scene: {
        entities: {
          teacher: teacher(),
          students: students({ tags: [{ text: '1080p → 360p → 720p', icon: 'activity' }] }),
          api: api(0.22),
          db: db(0.2),
          obj: obj({ tags: [{ text: 'segments × 4 qualities', icon: 'layers' }] }),
          cdn: cdn({ load: 0.45 }),
          queue: queue(2),
          workers: workers(0.55, { tags: [{ text: 'transcoding', icon: 'refresh' }] }),
        },
        links: deliveryLinks,
        flows: [
          { route: ['sc'], rate: 3, pattern: ['heavy', 'req', 'req', 'heavy'], back: true },
          { route: ['co'], rate: 0.4, kind: 'heavy' },
          { route: ['oq', 'qw'], rate: 0.4, kind: 'msg' },
          { route: ['wo'], rate: 0.8, kind: 'heavy' },
        ],
      },
    },
    {
      short: 'Orphans',
      chapter: 'case',
      title: 'Case: rows without files, files without rows',
      body: [
        'Two stores can disagree. A teacher gets an upload URL, then closes the laptop: the row says `pending` for ever. A teacher deletes a lecture: the row goes, but the original and its renditions stay, still billed and still reachable by anyone holding an old link.',
        'Treat it like any update across two systems. Give every row a **status** that storage events move forward. On delete, mark or remove the row first, then queue the file deletions. A nightly **sweep** job removes old `pending` rows and objects no row points to.',
      ],
      callout: { kind: 'tip', text: 'Deleting a user\'s data often has legal weight. Make sure deletion reaches every copy: renditions, thumbnails, CDN caches and, on their schedule, backups.' },
      changes: ['+ Status: pending → uploaded → ready → deleted', '+ Deletes queue file removal', '+ Nightly sweep of orphans'],
      metrics: { growth: 5e8, api: 22, failed: 0.5, bill: 12000 },
      scene: {
        entities: {
          teacher: teacher(),
          api: api(0.22),
          db: db(0.2, { tags: [{ text: '12 stale pending', tone: 'amber', icon: 'clock' }] }),
          obj: obj({ tags: [{ text: '340 orphans', tone: 'amber', icon: 'file' }] }),
          sweep: { kind: 'job', x: -1, y: 9, label: 'Nightly sweep', sub: 'rows ↔ objects', go: 'time.Ticker', state: 'new' },
          queue: queue(2),
          workers: workers(0.3),
        },
        links: {
          ...pipeLinks,
          jd: { from: 'sweep', to: 'db' },
          jo: { from: 'sweep', to: 'obj' },
        },
        flows: [
          { route: ['ta', 'ad'], rate: 0.5, kind: 'write' },
          { route: ['jd'], rate: 0.6, kind: 'write' },
          { route: ['jo'], rate: 0.8, kind: 'fail' },
          { route: ['oq', 'qw'], rate: 0.4, kind: 'msg' },
        ],
      },
    },
    {
      short: 'Lifecycle',
      chapter: 'tradeoff',
      title: 'Old lectures can live somewhere cheaper',
      body: [
        'Most lectures are watched heavily during their course and rarely after. Object stores sell **storage classes**: a standard class for hot data, cheaper "infrequent access" classes that charge per read, and archive classes that cost a small fraction but take minutes to hours to read back.',
        'A **lifecycle rule** moves objects on a schedule: raw uploads go to archive after 30 days, since the renditions are what students watch. The renditions stay in the standard class.',
      ],
      callout: { kind: 'warn', text: 'Cheap storage with expensive or slow reads is a trap for data you still read. Check real access patterns before moving anything.' },
      changes: ['+ Lifecycle: raw uploads → archive after 30 days', '+ Abort incomplete uploads after 7 days', '~ Storage bill down about 60%'],
      metrics: { growth: 5e8, api: 22, failed: 0.5, bill: 4800 },
      scene: {
        entities: {
          students: students(),
          api: api(0.22),
          db: db(0.2),
          obj: obj({ tags: [{ text: 'renditions: standard', tone: 'green', icon: 'zap' }] }),
          archive: { kind: 'storage', x: 0, y: 9, label: 'Archive class', sub: 'raw uploads > 30 days', state: 'new', tags: [{ text: 'slow to read', tone: 'amber', icon: 'clock' }] },
          cdn: cdn(),
        },
        links: {
          sc: deliveryLinks.sc,
          co: deliveryLinks.co,
          sa: deliveryLinks.sa,
          ad: deliveryLinks.ad,
          oa: { from: 'obj', to: 'archive', style: 'dashed', label: 'lifecycle rule' },
        },
        flows: [
          { route: ['sa'], rate: 0.6, back: true },
          { route: ['sc'], rate: 2.4, kind: 'heavy', back: true },
          { route: ['co'], rate: 0.4, kind: 'heavy' },
          { route: ['oa'], rate: 0.4, kind: 'heavy', speed: 0.4 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Bytes go to object storage, facts go to a database row with a status. Clients upload directly with presigned URLs, in parts for big files. Workers check, convert and segment each upload in the background. A CDN with signed URLs serves private media from a private bucket, a sweep keeps rows and files in step, and lifecycle rules move cold files somewhere cheaper.',
        'That row with a status lives in a database, and choosing that database is its own decision. The story **SQL vs NoSQL** compares the options.',
      ],
      metrics: { growth: 5e8, api: 22, failed: 0.5, bill: 4800 },
      scene: {
        entities: {
          teacher: teacher(),
          students: students(),
          api: api(0.22),
          db: db(0.2),
          obj: obj({ tags: [{ text: 'private', tone: 'green', icon: 'lock' }] }),
          cdn: cdn(),
          queue: queue(2),
          workers: workers(0.4),
        },
        links: deliveryLinks,
        flows: [
          { route: ['ta'], rate: 0.4, back: true },
          { route: ['to'], rate: 0.6, kind: 'heavy', speed: 0.5 },
          { route: ['oq', 'qw'], rate: 0.4, kind: 'msg' },
          { route: ['sc'], rate: 2.4, kind: 'heavy', back: true },
        ],
      },
    },
  ],
  lessons: ['b6-cloud-storage', 'b8-design-file-storage', 'b8-design-video-streaming', 'b5-cache-cdn-http', 'l4-worker-pool', 'l5-background-jobs'],
  goTakeaway:
    'In Go, keep file bytes out of your handlers as much as you can: the API validates the user, writes a `pending` row through `database/sql` and returns a presigned URL from your cloud SDK behind a small interface. When a server must touch bytes, stream them with `io.Copy` and an `io.Reader` instead of reading whole files into memory, cap sizes with `http.MaxBytesReader`, and sniff types with `http.DetectContentType`. Background work is a queue consumer feeding a bounded pool of worker goroutines, each with a `context.Context` deadline, and cleanup is a scheduled job, not something a request handler remembers to do.',
  modelNote: 'A conceptual model: upload volumes, sizes, failure rates and bills are illustrative, not real prices; packets are slowed; and storage events are shown as one queue although providers deliver them in different ways.',
}
