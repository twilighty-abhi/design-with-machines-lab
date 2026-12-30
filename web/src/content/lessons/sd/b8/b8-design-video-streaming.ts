import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-video-streaming',
  moduleId: 'b8-m4-storage-media-search',
  title: 'Designing video streaming',
  minutes: 22,
  glossary: ['sd-adaptive-bitrate', 'sd-bitrate-ladder', 'sd-hls-dash', 'sd-cdn', 'sd-object-storage'],
  objectives: [
    'Estimate the egress of a video service and explain why a CDN is the core of the design, not an add-on',
    'Design the upload → transcode → package pipeline as idempotent, queue-driven jobs',
    'Explain bitrate ladders, segments and HLS/DASH playlists, and how adaptive bitrate (ABR) players switch quality',
    'Decide where metadata, raw uploads, renditions and view counts live and why',
    'Implement a buffer-aware ABR rule and generate an HLS master playlist in Go',
  ],
  skills: ['system-design', 'architecture', 'scalability'],
  intro: md(
    "A video platform looks like a website with a big file attached. The numbers say otherwise: one popular service can push more bytes in an hour than a typical web app does in a year, and every upload must be turned into many versions before anyone can watch it. The web pages are the easy part.",
    "Three problems shape the design. **Bytes**: viewers pull terabits per second, so video must be served from caches close to them (a CDN), and the origin must be protected from the long tail of cache misses. **Compute**: each upload is transcoded into a *bitrate ladder* (several resolutions and bitrates) and cut into short segments; that is slow, CPU-heavy and failure-prone, so it runs as retryable jobs off a queue. **Variable networks**: a phone on a train cannot sustain the 1080p bitrate, so the player measures throughput and picks a rendition per segment (**adaptive bitrate streaming**).",
    "This lesson works the method from `b8-sd-method` for video on demand (the reference for the `ch-video-streaming` challenge), then builds an ABR decision rule and an HLS master playlist in Go.",
  ),
  analogy: md(
    "A publisher prints a new book in several formats (large print, paperback, pocket edition) at a central printing plant, then ships boxes of each to bookshops in every town. Readers buy from the shop around the corner; only if the shop has run out does it reorder from the regional warehouse, and only rarely from the plant. And a reader on a bumpy bus switches from the large hardback to the pocket edition mid-chapter without losing their place, because every edition has the same page numbers. Segments are the pages; the ladder is the formats; the bookshops are the CDN.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'cdn' } },
    caption: md(
      "The CDN is where a video service actually serves its traffic. Requests go to a nearby edge; hits are served there, misses travel to a regional or shield cache and only then to the origin. Segments are immutable files with unique names, so they cache perfectly; playlists for on-demand video are immutable too. Watch how the hit ratio decides how much traffic reaches the origin.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'scale', props: { scenario: 'queue-backpressure' } },
      caption: md(
        "Transcoding is a queue-and-workers problem. Uploads arrive in bursts; the job queue absorbs them and workers drain it at the speed the fleet allows. Increase the arrival rate past what the workers can process and watch the queue (and \"time until ready\") grow without bound: that is when you autoscale workers or prioritize. A queueing simulation with stated assumptions.",
      ),
    },
  ],
  internals: md(
    "### From upload to playable",
    "1. **Upload**: the creator's client uploads the source file directly to object storage with presigned (multipart) URLs, so a dropped connection only re-sends one part (same pattern as `b8-design-file-storage`).\n2. **Transcode**: workers decode the source and encode each rung of the **bitrate ladder**, e.g. 240p at 0.4 Mbit/s up to 1080p at 5 Mbit/s (illustrative values; real ladders depend on codec and content). Tools like [FFmpeg](https://ffmpeg.org/documentation.html) do the encoding; your Go code orchestrates them.\n3. **Segment and package**: each rendition is cut into short segments (a few seconds each) aligned at the same timestamps across renditions, so the player can switch between renditions at any segment boundary. Packaging writes playlists: a **media playlist** per rendition listing its segments, and a **master playlist** listing the renditions with their bandwidth and resolution.\n4. **Publish**: segments and playlists go to the media bucket (the CDN's origin); the video's status becomes `ready`.",
    "### HLS and DASH",
    "**HLS** (HTTP Live Streaming) is specified in [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216): playlists are text files starting with `#EXTM3U`; in a master playlist each variant is an `#EXT-X-STREAM-INF` tag with a required `BANDWIDTH` attribute (bits per second) and optional ones such as `RESOLUTION` and `CODECS`, followed by the variant's URI. **MPEG-DASH** describes the same idea with an XML manifest (MPD). Both deliver media as ordinary HTTP GETs of small files, which is exactly why any HTTP cache or CDN can serve them. Many services package both, or use a common segment format (CMAF) for both manifests.",
    fence(`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720
720p/index.m3u8`, 'text'),
    "### Adaptive bitrate",
    "The player, not the server, decides quality. Before each segment it estimates throughput (from how fast recent segments downloaded) and looks at its **buffer** (seconds of video downloaded but not yet played). A typical rule: choose the highest rendition whose bitrate is below a safety fraction of estimated throughput, and be more conservative when the buffer is low. If the buffer empties, playback **stalls** (rebuffering), which viewers hate more than lower quality. In browsers, players feed segments to the video element through [Media Source Extensions](https://developer.mozilla.org/en-US/docs/Web/API/Media_Source_Extensions_API).",
  ),
  deepDive: md(
    "### Worked design (the ch-video-streaming challenge at teaching pace)",
    "**1. Requirements.** Functional: creators upload videos up to a few GB; the platform transcodes and packages them; viewers stream with adaptive quality on phones, laptops and TVs; creators see processing status; approximate view counts; automatic thumbnails. Non-functional: playback starts in about 2 s and rarely stalls; very high read availability; uploads survive flaky connections; processing finishes in minutes, not seconds (it is asynchronous); egress cost is a first-class concern. Out of scope: live streaming, recommendations, comments.",
    "**2. Estimates** (assumptions stated): 100K uploads/day averaging 7 minutes and 500 MB source; 100M views/day watching 10 minutes on average at 2.5 Mbit/s delivered; peak factor 3; CDN hit ratio 98%.",
    "- Viewer egress: 100M × 600 s × 2.5 Mbit/s ≈ 1.7 Tbit/s average, ≈ 5 Tbit/s at peak (this lesson's predict quiz computes it). No origin serves that: a CDN is mandatory.\n- Origin traffic: 2% of peak egress ≈ 100 Gbit/s. Still large: add a shield (mid-tier) cache layer so each segment is fetched from origin once per region, not once per edge.\n- Ingest: 100K × 500 MB = 50 TB/day of sources, ≈ 4.6 Gbit/s average: direct-to-object-storage uploads.\n- Renditions: a ladder summing to ~10 Mbit/s × 420 s ≈ 525 MB per video per codec, ≈ 53 TB/day. Storage grows by roughly 20 PB per year: lifecycle rules matter (move cold renditions to cheaper tiers, drop rarely watched high rungs and re-transcode on demand).\n- Transcoding (assumption: one worker encodes one rung at 2× real time): 100K × 420 s × 5 rungs ÷ 2 ≈ 105M worker-seconds/day ≈ 1,200 workers busy on average. Measure your encoder; this number swings by 10× with codec and preset.",
    "**3. API.**",
    fence(`POST /v1/videos                 {"title": "...", "size": 524288000} → 201 {"id": "v_42", "upload": {multipart presigned URLs}}
POST /v1/videos/v_42/complete   → 202 {"status": "processing"}      (idempotent)
GET  /v1/videos/v_42            → {"title", "status", "playback_url": "https://cdn.example.com/v_42/master.m3u8?sig=…"}
GET  <cdn>/v_42/master.m3u8, /v_42/720p/index.m3u8, /v_42/720p/seg_00017.ts   (plain HTTP GETs, cacheable)
POST /v1/videos/v_42/views      (player beacon; counted asynchronously)`, 'text'),
    "**4. Data model.** Metadata DB: `videos(id, owner_id, title, status, duration, source_key, created_at)`, `renditions(video_id, name, width, height, bitrate, playlist_key)`, `jobs(video_id, rendition, state, attempts, lease_until)`. Object storage: `raw/{video_id}/source` and `media/{video_id}/{rendition}/seg_NNNNN.ts` plus playlists. View counts: aggregated from events into `video_stats(video_id, day, views)`; exact counts are not required.",
    "**5. High-level design.** See the architecture diagram: an API service for metadata and playback URLs; uploads straight to a raw bucket; a job queue feeding transcode/package workers; a media bucket as the CDN origin; view beacons flowing through the event log to an aggregator.",
    "**6. Deep dives.** *Parallel transcoding*: split the source into chunks at keyframes and transcode chunks of every rung in parallel, then stitch: a 2-hour film finishes in minutes instead of hours. *Idempotent jobs*: a job is (video, rendition, chunk) and writes to a deterministic key, so a retried or duplicated job overwrites identical output; the video becomes `ready` only when every rendition is complete (a count check in one transaction). *Publish order*: write segments first and playlists last, so a player never sees a playlist that points at missing segments. *Access control*: playback URLs are signed and short-lived for private videos; public video segments are cacheable for a long time.",
    "**7. Bottlenecks and failures.** A viral video's first minutes after release cause a burst of misses for the same segments: request collapsing at the shield cache turns thousands of misses into one origin fetch. Encoder crashes on malformed inputs: retry with a cap, then mark the video `failed` with a reason (a dead-letter queue). A full region's CDN capacity is out of your hands: multi-CDN with DNS or client-side switching. The metadata DB is small and read-heavy: cache video metadata, replicate.",
    "**8. Trade-offs.** Pre-transcode the full ladder (fast start, high storage) vs transcode lower-demand rungs on first request (cheaper, slower first view). HLS and DASH both (widest device support, more packaging) vs one. Longer segments (fewer requests, better compression, slower switching and start) vs shorter (faster adaptation, more requests and overhead).",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Video on demand: upload, processing pipeline and CDN delivery',
        design: {
          nodes: [
            { id: 'creator', kind: 'client', label: 'Creators', x: 70, y: 120 },
            { id: 'viewer', kind: 'client', label: 'Viewers (ABR players)', x: 70, y: 450 },
            { id: 'lb', kind: 'load-balancer', label: 'Load balancer (TLS)', x: 240, y: 280, replicas: 2 },
            { id: 'api', kind: 'go-service', label: 'Video API', x: 420, y: 280, replicas: 3, config: { serves: 'metadata, signed playback URLs' } },
            { id: 'pg', kind: 'postgres', label: 'Metadata DB', x: 620, y: 280, replicas: 2, config: { tables: 'videos, renditions, jobs, video_stats' } },
            { id: 'raw', kind: 'object-storage', label: 'Raw uploads bucket', x: 420, y: 70 },
            { id: 'media', kind: 'object-storage', label: 'Media bucket (segments + playlists)', x: 620, y: 520 },
            { id: 'cdn', kind: 'cdn', label: 'CDN edges + shield', x: 240, y: 520, replicas: 3 },
            { id: 'log', kind: 'kafka', label: 'Jobs + view events', x: 620, y: 110, replicas: 3, config: { topics: 'transcode-jobs, views' } },
            { id: 'tx', kind: 'worker', label: 'Transcode + package workers', x: 840, y: 160, replicas: 20, config: { encoder: 'ffmpeg subprocess', autoscale: 'on queue depth' } },
            { id: 'views', kind: 'worker', label: 'View-count aggregator', x: 840, y: 330, replicas: 2 },
            { id: 'mon', kind: 'monitoring', label: 'Metrics, QoE beacons', x: 840, y: 500 },
          ],
          edges: [
            { id: 'cr-lb', from: 'creator', to: 'lb', protocol: 'https' },
            { id: 'cr-raw', from: 'creator', to: 'raw', protocol: 's3', label: 'multipart PUT (presigned)' },
            { id: 'v-lb', from: 'viewer', to: 'lb', protocol: 'https', label: 'video page, beacons' },
            { id: 'v-cdn', from: 'viewer', to: 'cdn', protocol: 'https', label: 'playlists + segments' },
            { id: 'lb-api', from: 'lb', to: 'api', protocol: 'http' },
            { id: 'api-pg', from: 'api', to: 'pg', protocol: 'sql' },
            { id: 'api-raw', from: 'api', to: 'raw', protocol: 's3', label: 'verify upload' },
            { id: 'api-log', from: 'api', to: 'log', protocol: 'kafka', async: true, label: 'job / view event' },
            { id: 'log-tx', from: 'log', to: 'tx', protocol: 'kafka', async: true },
            { id: 'tx-raw', from: 'tx', to: 'raw', protocol: 's3', label: 'read source' },
            { id: 'tx-media', from: 'tx', to: 'media', protocol: 's3', label: 'write segments, then playlists' },
            { id: 'tx-pg', from: 'tx', to: 'pg', protocol: 'sql', label: 'job state, status=ready' },
            { id: 'cdn-media', from: 'cdn', to: 'media', protocol: 'https', label: 'origin fetch on miss' },
            { id: 'log-views', from: 'log', to: 'views', protocol: 'kafka', async: true },
            { id: 'views-pg', from: 'views', to: 'pg', protocol: 'sql', label: 'upsert daily counts' },
            { id: 'api-mon', from: 'api', to: 'mon', protocol: 'otlp', async: true },
            { id: 'tx-mon', from: 'tx', to: 'mon', protocol: 'otlp', async: true },
            { id: 'views-mon', from: 'views', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'upload', name: 'Upload and process', steps: [
                { edge: 'cr-lb', note: 'POST /videos' },
                { edge: 'lb-api' },
                { edge: 'api-pg', note: 'insert video, status=uploading' },
                { edge: 'api-pg', reverse: true },
                { edge: 'lb-api', reverse: true },
                { edge: 'cr-lb', reverse: true, note: 'id + presigned multipart URLs' },
                { edge: 'cr-raw', note: 'upload parts directly; retry only failed parts' },
                { edge: 'cr-raw', reverse: true },
                { edge: 'cr-lb', note: 'POST /videos/v_42/complete' },
                { edge: 'lb-api' },
                { edge: 'api-raw', note: 'object present and complete?' },
                { edge: 'api-raw', reverse: true },
                { edge: 'api-log', note: 'one job per rendition (async)' },
                { edge: 'lb-api', reverse: true },
                { edge: 'cr-lb', reverse: true, note: '202 processing' },
                { edge: 'log-tx', note: 'worker picks up v_42/720p' },
                { edge: 'tx-raw', note: 'read source' },
                { edge: 'tx-raw', reverse: true },
                { edge: 'tx-media', note: 'segments first, playlist last' },
                { edge: 'tx-media', reverse: true },
                { edge: 'tx-pg', note: 'rendition done; all done → status=ready' },
              ],
            },
            {
              id: 'watch', name: 'Watch a video', steps: [
                { edge: 'v-lb', note: 'GET /videos/v_42' },
                { edge: 'lb-api' },
                { edge: 'api-pg', note: 'metadata (cacheable)' },
                { edge: 'api-pg', reverse: true },
                { edge: 'lb-api', reverse: true },
                { edge: 'v-lb', reverse: true, note: 'signed master.m3u8 URL' },
                { edge: 'v-cdn', note: 'master.m3u8, then 720p/seg_00017.ts …' },
                { edge: 'cdn-media', note: 'only on a miss at the shield' },
                { edge: 'cdn-media', reverse: true },
                { edge: 'v-cdn', reverse: true, note: 'segments; the player picks a rung per segment' },
                { edge: 'v-lb', note: 'view beacon' },
                { edge: 'lb-api' },
                { edge: 'api-log', note: 'view event (async)' },
                { edge: 'log-views', note: 'aggregate per video per day' },
                { edge: 'views-pg' },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Two very different paths share one diagram. The **watch path** is almost entirely CDN: the API answers one small metadata request, then the player fetches playlists and segments from the edge, and the media bucket only sees shield misses. The **processing path** is asynchronous: the upload completes with `202`, and workers fed by the job log transcode and publish in the background. The validator reports one info finding: creators upload to the raw bucket without a CDN. That is intended: the CDN is for reads, and presigned direct uploads are the recommended pattern (some providers also offer edge-accelerated uploads, e.g. [S3 Transfer Acceleration](https://docs.aws.amazon.com/AmazonS3/latest/userguide/transfer-acceleration.html)).",
    ),
  },
  tradeoffs: md(
    "- **Full ladder up front vs on demand.** Encoding every rung for every upload gives instant playback at all qualities but spends compute and storage on videos nobody watches. Encoding a few rungs first and the rest when a video gets popular saves money at the cost of a slower path for the first viewers. Many platforms mix both by popularity.\n- **Segment length.** Short segments (2 s) let the player adapt quickly and start fast but mean more requests, more playlist entries and slightly worse compression; long segments (6–10 s) are the opposite.\n- **Own CDN vs commercial CDN.** A commercial CDN is the default; very large services may place their own caches inside ISP networks, which pays off only at enormous scale and needs a dedicated team.\n- **Push vs pull to the CDN.** Pull (the CDN fetches on miss) is simple and caches only what is watched; pre-positioning (push) popular content off-peak reduces origin load at release time but costs transfer for content that may not be watched.\n- **Exact vs approximate view counts.** Exact, real-time counts on a hot row cause contention; aggregating events per minute or per day is far cheaper and good enough for display (fraud filtering also needs a delay).",
  ),
  example: {
    runnable: true,
    code: `package main

import "fmt"

type Rendition struct {
	Name string
	Kbps float64 // video bitrate, kilobits per second
}

// A bitrate ladder: every upload is transcoded into all of these.
var ladder = []Rendition{
	{"240p", 400}, {"360p", 800}, {"480p", 1400}, {"720p", 2800}, {"1080p", 5000},
}

const segSec = 4.0 // every segment holds 4 s of video

// choose picks the highest rendition that fits a fraction of the estimated
// throughput, and is more cautious when little video is buffered.
func choose(estimateKbps, bufferSec float64) int {
	safety := 0.8
	if bufferSec < 8 {
		safety = 0.5
	}
	best := 0
	for i, r := range ladder {
		if r.Kbps <= estimateKbps*safety {
			best = i
		}
	}
	return best
}

func main() {
	// Throughput the network delivers while each segment downloads (kbps).
	network := []float64{6000, 6000, 8000, 8000, 1500, 1500, 1500, 4000, 8000, 8000}
	buffer, estimate, stalled := 0.0, 1000.0, 0.0
	for i, bw := range network {
		r := ladder[choose(estimate, buffer)]
		fetch := r.Kbps * segSec / bw // seconds to download this segment
		if i > 0 && fetch > buffer {
			stalled += fetch - buffer // the buffer ran dry: playback froze
		}
		buffer = max(buffer-fetch, 0) + segSec
		estimate = 0.5*estimate + 0.5*bw // smoothed throughput estimate
		fmt.Printf("seg %d  %-5s  net %4.0f  fetch %.1fs  buffer %4.1fs\\n", i, r.Name, bw, fetch, buffer)
	}
	fmt.Printf("stalled %.1fs\\n", stalled)
}`,
    expectedOutput: `seg 0  240p   net 6000  fetch 0.3s  buffer  4.0s
seg 1  480p   net 6000  fetch 0.9s  buffer  7.1s
seg 2  480p   net 8000  fetch 0.7s  buffer 10.4s
seg 3  1080p  net 8000  fetch 2.5s  buffer 11.9s
seg 4  1080p  net 1500  fetch 13.3s  buffer  4.0s
seg 5  480p   net 1500  fetch 3.7s  buffer  4.3s
seg 6  480p   net 1500  fetch 3.7s  buffer  4.5s
seg 7  360p   net 4000  fetch 0.8s  buffer  7.7s
seg 8  480p   net 8000  fetch 0.7s  buffer 11.0s
seg 9  720p   net 8000  fetch 1.4s  buffer 13.6s
stalled 1.5s`,
  },
  walkthrough: [
    { lines: [5, 15], text: "A **bitrate ladder** of five renditions (illustrative numbers) and a 4-second segment length. Every rendition is cut at the same 4-second boundaries, so the player can switch rendition between any two segments." },
    { lines: [17, 31], text: "`choose` is a simple throughput rule with a buffer guard: use 80% of the estimated throughput as the budget, only 50% when less than 8 s is buffered, and pick the highest rung under the budget. Rung 0 is the fallback when nothing fits." },
    { lines: [33, 36], text: "The simulation input is the throughput the network delivers during each segment: good at first, a sharp drop at segment 4 (entering a tunnel), then recovery. The player starts with a cautious 1,000 kbps guess and an empty buffer." },
    { lines: [37, 43], text: "For each segment: pick a rendition, compute how long its download takes (`bits ÷ throughput`), and update the buffer: playback consumes `fetch` seconds while downloading, then the new segment adds 4 s. If the download takes longer than the buffer holds, playback stalls for the difference." },
    { lines: [44, 47], text: "The throughput estimate is an exponentially weighted moving average, so one fast or slow segment does not swing the choice too far." },
    { lines: [1, 48], text: "Read the output: the player climbs from 240p to 1080p as the estimate and buffer grow, but segment 4 was chosen at 1080p just before the drop and takes 13.3 s at 1.5 Mbit/s with only about 11.9 s buffered: a stall of about 1.5 s (the printed values are rounded). It then falls back to 480p (low buffer → cautious) and climbs again. Real players also abandon a slow download mid-segment and refetch it at a lower rung." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'retries' } },
    instructions: md(
      "**Simulation: retrying failed work.** Transcode jobs fail: workers get preempted, encoders crash on odd inputs. Use the retries experiment to compare immediate retries with capped exponential backoff and jitter while a dependency is degraded. Notice how unbounded immediate retries add load exactly when the system is struggling. For the pipeline, that means: back off, cap attempts, then park the job in a dead-letter queue and mark the video `failed`.",
      "**Try it in Go:**\n1. Change the safety factor from 0.8 to 1.0 and rerun. Does quality go up? How long does it stall?\n2. Replace the moving average with `estimate = bw` (last sample only). How does the player react around the drop?\n3. Add a sixth rung, 4K at 15,000 kbps, and give the network 20,000 kbps for the last segments. When is it picked? What does that rung cost in storage for every video, watched or not?",
    ),
  },
  production: md(
    "- **Quality of experience (QoE) metrics** come from players, not servers: startup time, rebuffering ratio, average bitrate, playback failures, broken down by device, ISP and CDN. Players send beacons; aggregate them like view events.\n- **CDN operations**: track hit ratio per tier and origin egress; set long `Cache-Control` lifetimes on immutable segments; purge only playlists when something changes. Multi-CDN needs health-based steering.\n- **Pipeline operations**: queue depth and age per priority, job failure rate by error class, time from upload to ready (an SLO creators feel), autoscaling workers on queue depth; use preemptible/spot capacity for batch transcoding where retries are cheap.\n- **Security and rights**: signed, expiring URLs for private videos; DRM for licensed content is a separate system (license servers, encrypted segments). Scan uploads for malware and policy violations before publishing.\n- **Cost**: egress (CDN) and storage dominate; encoding efficiency (better codecs, per-title ladders) reduces both and is often worth heavy one-time compute.",
  ),
  mistakes: [
    {
      title: 'Serving video from the application servers or straight from the bucket',
      explanation: "At terabits per second, any path that is not a CDN fails on cost and capacity, and a single region adds latency for distant viewers. Serve segments through a CDN with a shield tier, and keep origin traffic to cache misses.",
    },
    {
      title: 'Transcoding synchronously in the upload request',
      explanation: "Encoding takes minutes to hours and fails often. Doing it inside the request ties up servers, times out clients and loses work on every deploy. Acknowledge the upload with `202 Accepted`, enqueue jobs and let workers process them with retries.",
    },
    {
      title: 'Non-idempotent jobs',
      wrong: `out := fmt.Sprintf("media/%s/%s/%d.ts", videoID, rendition, time.Now().UnixNano())`,
      right: `out := fmt.Sprintf("media/%s/%s/seg_%05d.ts", videoID, rendition, segment)`,
      explanation: "Queues deliver at least once, so a job can run twice. With deterministic output keys a rerun overwrites the same objects with the same bytes; with random or time-based keys it leaves duplicates and playlists that point at the wrong files.",
    },
    {
      title: 'Publishing the playlist before its segments',
      explanation: "If the playlist lands first, players (and CDN caches) may request segments that do not exist yet and cache the 404. Write all segments, then the media playlists, then the master playlist, and flip the status last.",
    },
  ],
  bestPractices: [
    "Estimate egress first: it decides that the CDN, not the app tier, is the heart of the design.",
    "Upload directly to object storage; acknowledge, then process asynchronously with queue-driven, idempotent jobs.",
    "Transcode to a ladder of renditions with aligned segments so players can switch at any boundary.",
    "Make segments immutable with unique names and cache them for a long time; protect the origin with a shield tier.",
    "Measure playback from the client (startup time, rebuffering, bitrate) and treat it as the real SLO.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Egress estimate for the worked example. What does this print?',
      code: `package main

import "fmt"

func main() {
	const views = 100e6    // views per day
	const watchSec = 600.0 // 10 minutes watched per view
	const bitrate = 2.5e6  // average bits per second delivered
	bitsPerDay := views * watchSec * bitrate
	avgTbps := bitsPerDay / 86400 / 1e12
	fmt.Printf("%.2f Tbit/s average\\n", avgTbps)
	fmt.Printf("%.2f PB/day\\n", bitsPerDay/8/1e15)
	peakOriginGbps := avgTbps * 1000 * 3 * (1 - 0.98)
	fmt.Printf("%.0f Gbit/s at origin at 3x peak with a 98%% CDN hit ratio\\n", peakOriginGbps)
}`,
      answer: `1.74 Tbit/s average
18.75 PB/day
104 Gbit/s at origin at 3x peak with a 98% CDN hit ratio`,
      explanation: "100M × 600 s × 2.5 × 10^6 bit/s = 1.5 × 10^17 bits/day; ÷ 86,400 ≈ 1.74 × 10^12 bit/s. In bytes that is 1.875 × 10^16 ≈ 18.75 PB per day. Even with 98% of peak traffic served by the CDN, about 104 Gbit/s still reaches the origin, which is why a shield tier and request collapsing matter.",
    },
    {
      kind: 'mcq',
      prompt: 'Why are HLS and DASH delivered as many small segment files over plain HTTP?',
      options: [
        'Because HTTP/1.1 cannot transfer files larger than a few megabytes',
        'So that ordinary HTTP caches and CDNs can serve them, and so the player can switch rendition at every segment boundary',
        'Because video codecs require each file to be shorter than 10 seconds',
        'So that the server can push the next segment before the player asks',
      ],
      answer: 1,
      explanation: "Small immutable files fetched with GET are exactly what HTTP caching infrastructure handles well, and aligned segment boundaries across renditions let the client-side ABR logic change quality per segment.",
    },
    {
      kind: 'mcq',
      prompt: 'A transcode worker crashes after writing half of the 720p segments, and the queue redelivers the job to another worker. What makes this safe?',
      options: [
        'Nothing: the job must be cancelled and the creator asked to re-upload',
        'Writing segments to deterministic keys (same video, rendition and index) and publishing the playlist only after all segments exist',
        'Using a random file name for every segment so the two workers never collide',
        'Running only one transcode worker in the whole system',
      ],
      answer: 1,
      explanation: "Idempotent output means the second attempt overwrites the same objects with identical content; publishing the playlist last means no viewer ever sees the half-finished rendition.",
    },
    {
      kind: 'findbug',
      prompt: 'This ABR rule should fall back to the lowest rendition when the network is too slow for all of them (ladder sorted ascending). Which line is wrong?',
      code: `func choose(ladder []Rendition, estimateKbps float64) int {
	budget := estimateKbps * 0.8
	best := len(ladder) - 1
	for i, r := range ladder {
		if r.Kbps <= budget {
			best = i
		}
	}
	return best
}`,
      bugLines: [3],
      explanation: "`best` starts at the top rung, so if no rendition fits the budget the loop never updates it and the player requests the highest bitrate exactly when the network is worst, guaranteeing stalls. Start from `best := 0`.",
    },
  ],
  exercises: [
    {
      id: 'b8-video-abr-playlist',
      title: 'Choose a rendition and write the master playlist',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two halves of adaptive streaming:",
        "- `Choose(ladder, estimateKbps, bufferSec)` (player side): the budget is `estimateKbps` × **0.5** when `bufferSec < 8`, × **0.8** when `8 <= bufferSec < 20`, and × **1.0** when `bufferSec >= 20`. Return the index of the highest rendition whose `Kbps` is **at most** the budget (the ladder is sorted ascending); if none fits, return 0.\n- `MasterPlaylist(ladder)` (packager side): return an HLS master playlist: the line `#EXTM3U`, then for each rendition `#EXT-X-STREAM-INF:BANDWIDTH=<bits per second>,RESOLUTION=<W>x<H>` followed by the line `<name>/index.m3u8`. Every line ends with `\\n`. Note that `BANDWIDTH` is in **bits** per second (RFC 8216), so 800 kbps is `800000`.",
      ),
      starter: `package main

import (
	"fmt"
	"strings"
)

type Rendition struct {
	Name          string // also the folder of its media playlist
	Width, Height int
	Kbps          int // peak bitrate in kilobits per second
}

// Choose returns the index of the highest rendition (ladder is sorted by
// ascending Kbps) whose bitrate fits the budget: estimateKbps times 0.5 when
// bufferSec < 8, 0.8 when 8 <= bufferSec < 20, and 1.0 when bufferSec >= 20.
// If nothing fits, return 0 (the lowest rung).
func Choose(ladder []Rendition, estimateKbps, bufferSec float64) int {
	return len(ladder) - 1 // TODO: always picks the top rung
}

// MasterPlaylist renders an HLS master playlist: #EXTM3U, then for every
// rendition an #EXT-X-STREAM-INF line (BANDWIDTH in bits per second,
// RESOLUTION as WxH) followed by the URI "<name>/index.m3u8".
func MasterPlaylist(ladder []Rendition) string {
	var b strings.Builder
	b.WriteString("#EXTM3U\\n")
	// TODO: one #EXT-X-STREAM-INF line and one URI line per rendition
	return b.String()
}

func main() {
	ladder := []Rendition{{"360p", 640, 360, 800}, {"720p", 1280, 720, 2800}}
	fmt.Print(MasterPlaylist(ladder))
	fmt.Println(ladder[Choose(ladder, 4000, 5)].Name, ladder[Choose(ladder, 4000, 12)].Name)
}`,
      solution: `package main

import (
	"fmt"
	"strings"
)

type Rendition struct {
	Name          string // also the folder of its media playlist
	Width, Height int
	Kbps          int // peak bitrate in kilobits per second
}

// Choose returns the index of the highest rendition (ladder is sorted by
// ascending Kbps) whose bitrate fits the budget: estimateKbps times 0.5 when
// bufferSec < 8, 0.8 when 8 <= bufferSec < 20, and 1.0 when bufferSec >= 20.
// If nothing fits, return 0 (the lowest rung).
func Choose(ladder []Rendition, estimateKbps, bufferSec float64) int {
	factor := 1.0
	switch {
	case bufferSec < 8:
		factor = 0.5
	case bufferSec < 20:
		factor = 0.8
	}
	best := 0
	for i, r := range ladder {
		if float64(r.Kbps) <= estimateKbps*factor {
			best = i
		}
	}
	return best
}

// MasterPlaylist renders an HLS master playlist: #EXTM3U, then for every
// rendition an #EXT-X-STREAM-INF line (BANDWIDTH in bits per second,
// RESOLUTION as WxH) followed by the URI "<name>/index.m3u8".
func MasterPlaylist(ladder []Rendition) string {
	var b strings.Builder
	b.WriteString("#EXTM3U\\n")
	for _, r := range ladder {
		fmt.Fprintf(&b, "#EXT-X-STREAM-INF:BANDWIDTH=%d,RESOLUTION=%dx%d\\n", r.Kbps*1000, r.Width, r.Height)
		fmt.Fprintf(&b, "%s/index.m3u8\\n", r.Name)
	}
	return b.String()
}

func main() {
	ladder := []Rendition{{"360p", 640, 360, 800}, {"720p", 1280, 720, 2800}}
	fmt.Print(MasterPlaylist(ladder))
	fmt.Println(ladder[Choose(ladder, 4000, 5)].Name, ladder[Choose(ladder, 4000, 12)].Name)
}`,
      hints: [
        "A `switch { case bufferSec < 8: …; case bufferSec < 20: … }` picks the factor; default to 1.0.",
        "Loop over the ascending ladder and remember the last index that fits; start from 0 so 'nothing fits' returns the lowest rung.",
        "`fmt.Fprintf(&b, \"#EXT-X-STREAM-INF:BANDWIDTH=%d,RESOLUTION=%dx%d\\n\", r.Kbps*1000, r.Width, r.Height)` writes into a `strings.Builder`.",
      ],
      check: { type: 'test', testCode: `package main

import "testing"

var ladder = []Rendition{
	{"240p", 426, 240, 400},
	{"360p", 640, 360, 800},
	{"480p", 854, 480, 1400},
	{"720p", 1280, 720, 2800},
	{"1080p", 1920, 1080, 5000},
}

func TestChoose(t *testing.T) {
	cases := []struct {
		est, buf float64
		want     string
	}{
		{4000, 5, "480p"},   // budget 2000: 1400 fits, 2800 does not
		{4000, 12, "720p"},  // budget 3200
		{4000, 25, "720p"},  // budget 4000
		{6000, 20, "1080p"}, // budget 6000 (20 s counts as a full buffer)
		{3500, 8, "720p"},   // budget 2800, exactly fits (8 s is not "low")
		{300, 30, "240p"},   // nothing fits: lowest rung
		{0, 0, "240p"},
	}
	for _, c := range cases {
		if got := ladder[Choose(ladder, c.est, c.buf)].Name; got != c.want {
			t.Errorf("Choose(est=%v, buffer=%v) = %s, want %s", c.est, c.buf, got, c.want)
		}
	}
}

func TestMasterPlaylist(t *testing.T) {
	got := MasterPlaylist(ladder[:2])
	want := "#EXTM3U\\n" +
		"#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=426x240\\n" +
		"240p/index.m3u8\\n" +
		"#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\\n" +
		"360p/index.m3u8\\n"
	if got != want {
		t.Fatalf("MasterPlaylist =\\n%s\\nwant\\n%s", got, want)
	}
}` },
      expectedOutputDescription: 'Choose respects the buffer-dependent budget and the lowest-rung fallback; the playlist matches the HLS format exactly.',
    },
  ],
  realWorld: md(
    "- **HLS** is specified in [RFC 8216](https://www.rfc-editor.org/rfc/rfc8216), and Apple publishes the [HLS authoring specification](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices) with concrete requirements for ladders, segment durations and codecs on its devices. **MPEG-DASH** is the ISO standard alternative ([overview](https://en.wikipedia.org/wiki/Dynamic_Adaptive_Streaming_over_HTTP)).\n- Netflix runs its own CDN, **Open Connect**, placing caching appliances inside and near ISP networks ([Open Connect](https://openconnect.netflix.com/en/)). It is an example of the \"own CDN\" end of the trade-off, justified by a very large share of internet traffic; most services use commercial CDNs. Netflix has also written on its tech blog about per-title encoding, tuning the ladder to each title's complexity instead of using one fixed ladder.\n- Encoding is usually done with established encoders such as [FFmpeg](https://ffmpeg.org/documentation.html), orchestrated by a job system; the design work is in the pipeline, not the codec.",
  ),
  goConnection: {
    lessons: ['l3-strings-building', 'l5-background-jobs', 'l5-message-queues', 'l4-worker-pool-errors', 'l4-context-cancel', 'l3-table-tests'],
    note: md(
      "The Go parts of a video platform are the control plane: an API that signs URLs, a worker that consumes jobs and runs the encoder with `exec.CommandContext` (so a cancelled context kills a stuck encode), and packaging code that writes playlists, which is text building with `strings.Builder` and `fmt.Fprintf`, as in the exercise. Worker pools with bounded concurrency (`l4-worker-pool-errors`) map directly to \"N encodes per machine\".",
    ),
  },
  summary: [
    'Egress decides the design: viewers are served by a CDN with a shield tier; the origin only sees misses.',
    'Uploads go directly to object storage; processing is asynchronous, queue-driven and idempotent.',
    'Each upload becomes a bitrate ladder of renditions cut into aligned segments, described by HLS/DASH playlists.',
    'The player chooses a rendition per segment from estimated throughput and buffer level; stalls are worse than lower quality.',
    'Storage, egress and encoding efficiency dominate cost; measure quality of experience from the client.',
  ],
  furtherReading: [
    { title: 'RFC 8216: HTTP Live Streaming', url: 'https://www.rfc-editor.org/rfc/rfc8216', kind: 'spec' },
    { title: 'Apple: HLS authoring specification for Apple devices', url: 'https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices', kind: 'official' },
    { title: 'Adaptive bitrate streaming (overview)', url: 'https://en.wikipedia.org/wiki/Adaptive_bitrate_streaming', kind: 'tutorial' },
    { title: 'MDN: Media Source Extensions API', url: 'https://developer.mozilla.org/en-US/docs/Web/API/Media_Source_Extensions_API', kind: 'official' },
    { title: 'Netflix Open Connect', url: 'https://openconnect.netflix.com/en/', kind: 'official' },
    { title: 'FFmpeg documentation', url: 'https://ffmpeg.org/documentation.html', kind: 'official' },
  ],
  thinking: {
    model: 'A video service is a bandwidth business with a small website attached. Make every segment an immutable, uniquely named file so the CDN can serve almost all of the traffic, and run transcoding as a factory of retryable jobs behind it.',
    questions: [
      'What is peak egress, and what cache hit ratio keeps the origin alive?',
      'Which files never change, and can they therefore be cached indefinitely?',
      'Which steps are slow or CPU-heavy, and can each be retried safely?',
      'When is a video ready to publish, and what must exist before a playlist points at it?',
      'What does a viewer on a weak or changing network see?',
    ],
    approach: [
      'Estimate egress first (concurrent viewers times average bitrate); it shows the CDN is the core of the design.',
      'Land raw uploads in object storage and enqueue one transcode job per rendition.',
      'Make each job idempotent: deterministic output names, write the output, then mark the job done.',
      'Publish the playlist only after every segment it lists exists.',
      'Let the player pick a rendition per segment from measured throughput and its buffer level.',
    ],
    rulesOfThumb: [
      'Origin traffic is total requests times the miss ratio; moving the hit ratio from 95% to 98% cuts origin load by more than half.',
      'Versioned, immutable names beat cache invalidation: change the URL, not the content.',
      'Anything that takes minutes belongs on a queue, never inside a request.',
      'Switch quality down early and up cautiously; viewers forgive a softer picture far more than a stall.',
    ],
    misconceptions: [
      {
        myth: 'A CDN is an optimisation you can add later.',
        reality: 'At video bitrates the egress is the system; without edge caches the origin and its network cannot carry the load at any sensible cost.',
      },
      {
        myth: 'The server decides which quality each viewer gets.',
        reality: 'With HLS and DASH the player chooses each segment\'s rendition; the server only publishes the ladder of options.',
      },
    ],
    models: ['estimate-first', 'first-principles-physics', 'assume-it-happens-twice'],
  },
}
