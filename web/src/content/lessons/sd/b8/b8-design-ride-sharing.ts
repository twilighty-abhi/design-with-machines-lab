import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b2/md.ts'

export const lesson: Lesson = {
  id: 'b8-design-ride-sharing',
  moduleId: 'b8-m5-transactions-coordination',
  title: 'Designing ride sharing',
  minutes: 24,
  glossary: ['sd-geohash', 'sd-websocket', 'sd-lease', 'sd-partition-key'],
  objectives: [
    'Separate ephemeral, high-rate data (driver locations) from durable, correctness-critical data (trips) and store each accordingly',
    'Explain geospatial indexing with geohash cells, including neighbour search and the edge effects at cell borders',
    'Partition location and matching by geography so one hot city cannot take down another',
    'Make driver assignment safe: one driver, one active trip, even when two matchers race',
    'Model the trip lifecycle as a durable state machine with idempotent transitions',
  ],
  skills: ['system-design', 'distributed', 'scalability'],
  intro: md(
    "A ride-hailing backend looks like one product but is really three systems glued together. The first is a **firehose of ephemeral data**: every online driver reports a position every few seconds, and only the latest position matters. The second is a **low-latency geospatial query**: \"which available drivers are near this pickup point, right now?\" The third is a **correctness-critical state machine**: once a driver accepts, that trip drives fares, payouts and disputes, so it must never be lost or double-assigned.",
    "Treating all three the same is the classic mistake. Writing every location ping to the trips database melts it; keeping trips only in a cache loses money. This lesson works the design challenge `ch-ride-sharing` with the B8 method: requirements, estimates, API, data, architecture, then deep dives on geo-indexing, matching without double-booking, and the trip state machine. The Go program implements the geo core: geohash encoding, a cell index, ring search and a compare-and-set claim.",
  ),
  analogy: md(
    "Think of a taxi dispatcher with a city map divided into a grid. Drivers radio in their square every few minutes; the dispatcher moves a pin and forgets the old position. When a call comes in, the dispatcher looks at the caller's square and the squares around it, picks the nearest free pin, and radios that driver. The pin goes into a \"busy\" tray the moment the offer goes out, so a second dispatcher at the next desk can't send the same taxi elsewhere. The trip itself is written in the logbook, in ink, because that is what gets billed.",
    "The grid squares are geohash cells; the pins are an in-memory geo index; the busy tray is an atomic claim; the logbook is the trips database.",
  ),
  visual: {
    spec: { kind: 'concept', props: { concept: 'consistent-hashing' } },
    caption: md(
      "Geographic partitioning in miniature: map each geo cell (or city) to an index shard on a hash ring, so adding a shard moves only a slice of cells instead of reshuffling every driver. In practice ride-sharing systems often partition by **city or region** first (a natural isolation boundary), and hash cells to shards within a large city. Try adding and removing nodes and watch how few keys move.",
    ),
  },
  internals: md(
    "### Requirements",
    "**Functional:** drivers go online and report location every few seconds; riders get an estimate, then request a ride; the system offers the trip to a nearby available driver who accepts or declines within a timeout; both see each other's live location; the trip runs requested → matched → arriving → in progress → completed (or cancelled); trip history.",
    "**Non-functional:** an offer within a few seconds of the request; **a driver is never assigned two active trips and a rider never gets two drivers for one request**; per-city availability (an outage in one city must not affect another); location ingest scales with online drivers; trip records are durable, location pings are not; duplicate requests and reconnects from flaky mobile networks are normal.",
    "### Estimates (stated assumptions)",
    "- 1M drivers online at peak, one ping every 4 s → **250K location writes/s**; ~100 B each → ~25 MB/s ingest.\n- Only the latest position is needed for matching: 1M × ~100 B ≈ **100 MB** of live state. It fits in memory many times over; the challenge is write rate, not size.\n- 20M trips/day → ~230 requests/s average, **~700/s at a 3× peak**. Each request runs one nearby-drivers query plus a few writes.\n- Trip records ~2 KB → 40 GB/day, ~15 TB/year before replication: a sharded or partitioned relational store is comfortable.\n- If you kept *every* ping: 25 MB/s × 86,400 ≈ 2.2 TB/day. That is why raw location history goes to cheap append-only storage (or is sampled), never to the trips database.",
    "The numbers make the key decision for you: **location is a write-heavy, in-memory, latest-value problem; trips are a modest-rate, durable, transactional problem.** Two different stores.",
    "### Geohash in one paragraph",
    "A [geohash](https://en.wikipedia.org/wiki/Geohash) repeatedly halves the longitude and latitude ranges, writing a 1 bit for \"upper half\" and 0 for \"lower half\", alternating longitude and latitude, and packs every 5 bits into one base32 character. Nearby points usually share a prefix, so a string prefix is a rectangular cell: 6 characters is roughly 1.2 km × 0.6 km at the equator. To find nearby drivers you look up the rider's cell **and its 8 neighbours**, because a driver 50 m away can sit across a cell border with a completely different hash. Then you rank candidates by real distance (or, better, by road ETA).",
  ),
  deepDive: md(
    "### API",
    fence(`PUT  /v1/drivers/me/location   {"lat":52.52,"lon":13.41,"heading":90,"ts":...}   (or a frame on the driver's WebSocket)
POST /v1/drivers/me/status     {"status":"online"|"offline"}
POST /v1/rides                 {"pickup":{...},"dropoff":{...}}   Idempotency-Key: <uuid>  → 202 {"ride_id":"r_123","state":"requested"}
POST /v1/offers/{id}/accept    → 200 | 409 (offer expired or taken)
POST /v1/rides/{id}/cancel
WS   /v1/stream                 server pushes: offer, driver_location, state_changed`, 'text'),
    "### Data model",
    fence(`-- durable, relational (partitioned by city)
rides(id PK, city, rider_id, driver_id NULL, state, pickup, dropoff, fare, version, created_at, updated_at)
ride_events(ride_id, seq, from_state, to_state, at, PRIMARY KEY (ride_id, seq))     -- audit trail
drivers(id PK, city, status, active_ride_id NULL)                                    -- the "busy" flag lives here

-- ephemeral, in memory (per city)
geo index: driver_id -> (lat, lon, ts), searchable by area; entries expire if no ping for ~30 s`, 'sql'),
    "### High-level design",
    "Driver pings go through the gateway to a stateless **location service** that updates an in-memory geo index (for example Redis [GEOADD](https://redis.io/docs/latest/commands/geoadd/) / [GEOSEARCH](https://redis.io/docs/latest/commands/geosearch/), or a custom in-process index) and appends to an event log for consumers that need the stream (live tracking, analytics). A ride request creates a durable `requested` ride, then publishes an event; the **matching service** consumes it, queries nearby available drivers, **claims** one atomically and sends an offer through the **realtime gateway** (WebSockets), falling back to push notifications when the app is backgrounded.",
    "### Deep dive 1: the geo index",
    "Options, each with a cost:",
    "- **Geohash cells in a hash map** (this lesson's Go code): trivial, fast, shardable by cell prefix. Rectangles distort with latitude, and you must search neighbours.\n- **Redis GEO commands**: geohash-based sorted sets with radius search built in; one Redis per city or per shard. Simple to operate; per-key write rate and memory are bounded by one node per shard.\n- **Hexagonal grids such as [H3](https://h3geo.org/)** (open-sourced by Uber): every neighbour is the same distance away, which makes rings and smoothing (e.g. demand heat maps) cleaner. More complex library.\n- **[S2](http://s2geometry.io/)** (Hilbert-curve cells on a sphere) or **PostGIS**: precise and general; PostGIS shines for durable geodata and complex queries, less so for 250K updates/s of throwaway points.",
    "### Deep dive 2: matching without double-booking",
    "Two ride requests in the same block will both see driver d1 as nearest. Whatever runs matching, the assignment must be a **compare-and-set**: \"assign d1 to r_123 only if d1 has no active ride\". In SQL that is a conditional update that reports how many rows changed:",
    fence(`UPDATE drivers SET active_ride_id = $ride
WHERE id = $driver AND active_ride_id IS NULL AND status = 'online';
-- 1 row: you own the driver. 0 rows: someone else won; try the next candidate.`, 'sql'),
    "An offer that the driver ignores must **expire**: the claim is effectively a lease (say 15 s). On timeout, release the driver (same conditional pattern, `WHERE active_ride_id = $ride`) and offer to the next candidate. Partitioning matching by city with a single owner per partition (via a consumer group) reduces races but does not remove the need for the atomic claim, because rebalances and retries still overlap.",
    "### Deep dive 3: the trip state machine",
    "Allowed transitions are a fixed table; every change is `UPDATE rides SET state=$to, version=version+1 WHERE id=$id AND state=$from AND version=$v`, plus an append to `ride_events`. Retried requests (\"accept\" sent twice over a bad network) hit the same guard and become no-ops, so transitions are idempotent. Emitting the state change to other services uses the [transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) so the database and the event never disagree.",
    "### Bottlenecks and failures",
    "- **Location ingest** is the biggest load: batch pings per connection, drop stale ones (a 10 s old ping is worthless), shard the index by city/cell.\n- **Hot cells** (an airport, a stadium after a concert): split by finer precision or shard within the city.\n- **Geo index node lost**: it rebuilds itself within one ping interval because every online driver re-reports in seconds. That is why it can be in memory only.\n- **Trips DB primary fails**: new requests and transitions fail until failover; this is where you spend money on replication and tested failover.\n- **Realtime gateway restarts**: clients reconnect and resubscribe; the server must tolerate duplicate subscriptions.",
    "### Trade-offs",
    "Accept losing a few seconds of location on failure in exchange for in-memory speed; pay for strong consistency only on the assignment and the trip state. Partition by city for blast-radius isolation, at the cost of special handling for trips that cross region borders.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'Ride sharing: ephemeral locations in memory, durable trips in Postgres',
        design: {
          nodes: [
            { id: 'rider', kind: 'client', label: 'Rider app', x: 70, y: 170 },
            { id: 'driver', kind: 'client', label: 'Driver app', x: 70, y: 430 },
            { id: 'gw', kind: 'api-gateway', label: 'API gateway (per region)', x: 240, y: 300, replicas: 2 },
            { id: 'trip', kind: 'go-service', label: 'Trip service', x: 440, y: 100, replicas: 3, config: { owns: 'rides state machine', idempotency: 'Idempotency-Key on POST /rides' } },
            { id: 'ws', kind: 'go-service', label: 'Realtime gateway (WebSockets)', x: 440, y: 250, replicas: 4 },
            { id: 'loc', kind: 'go-service', label: 'Location service', x: 440, y: 480, replicas: 4, config: { peakWrites: '250K/s', staleAfter: '10s' } },
            { id: 'pg', kind: 'postgres', label: 'Trips DB (partitioned by city)', x: 720, y: 90, replicas: 2 },
            { id: 'log', kind: 'kafka', label: 'Events (rides, locations)', x: 640, y: 300, replicas: 3 },
            { id: 'match', kind: 'go-service', label: 'Matching (per-city partitions)', x: 860, y: 210, replicas: 3, config: { claim: 'conditional UPDATE', offerLease: '15s' } },
            { id: 'geo', kind: 'redis', label: 'Geo index + connection registry', x: 720, y: 490, replicas: 2, config: { role: 'store (ephemeral, TTL 30s; rebuilt from pings)' } },
            { id: 'notify', kind: 'worker', label: 'Push sender', x: 860, y: 380, replicas: 2 },
            { id: 'push', kind: 'external-api', label: 'APNs / FCM', x: 900, y: 530, config: { timeout: '2s' } },
            { id: 'mon', kind: 'monitoring', label: 'Metrics & traces', x: 240, y: 520 },
          ],
          edges: [
            { id: 'r-gw', from: 'rider', to: 'gw', protocol: 'https' },
            { id: 'r-gw-ws', from: 'rider', to: 'gw', protocol: 'websocket', label: 'live updates' },
            { id: 'd-gw', from: 'driver', to: 'gw', protocol: 'https', label: 'location every 4s' },
            { id: 'd-gw-ws', from: 'driver', to: 'gw', protocol: 'websocket', label: 'offers' },
            { id: 'gw-trip', from: 'gw', to: 'trip', protocol: 'http' },
            { id: 'gw-ws', from: 'gw', to: 'ws', protocol: 'websocket' },
            { id: 'gw-loc', from: 'gw', to: 'loc', protocol: 'http' },
            { id: 'trip-pg', from: 'trip', to: 'pg', protocol: 'sql' },
            { id: 'trip-log', from: 'trip', to: 'log', protocol: 'kafka', async: true, label: 'ride events (outbox)' },
            { id: 'loc-geo', from: 'loc', to: 'geo', protocol: 'redis', label: 'GEOADD latest position' },
            { id: 'loc-log', from: 'loc', to: 'log', protocol: 'kafka', async: true, label: 'location stream' },
            { id: 'log-match', from: 'log', to: 'match', protocol: 'kafka', async: true, label: 'ride.requested' },
            { id: 'match-geo', from: 'match', to: 'geo', protocol: 'redis', label: 'GEOSEARCH nearby' },
            { id: 'match-pg', from: 'match', to: 'pg', protocol: 'sql', label: 'claim driver (CAS)' },
            { id: 'match-log', from: 'match', to: 'log', protocol: 'kafka', async: true, label: 'offer.created' },
            { id: 'log-ws', from: 'log', to: 'ws', protocol: 'kafka', async: true, label: 'offers, trip locations' },
            { id: 'ws-geo', from: 'ws', to: 'geo', protocol: 'redis', label: 'who is connected where' },
            { id: 'log-notify', from: 'log', to: 'notify', protocol: 'kafka', async: true },
            { id: 'notify-push', from: 'notify', to: 'push', protocol: 'https' },
            { id: 'trip-mon', from: 'trip', to: 'mon', protocol: 'otlp', async: true },
            { id: 'loc-mon', from: 'loc', to: 'mon', protocol: 'otlp', async: true },
            { id: 'ws-mon', from: 'ws', to: 'mon', protocol: 'otlp', async: true },
            { id: 'match-mon', from: 'match', to: 'mon', protocol: 'otlp', async: true },
            { id: 'notify-mon', from: 'notify', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'ping', name: 'Driver location ping (hot path)', steps: [
                { edge: 'd-gw', note: 'PUT location {lat, lon, ts}' },
                { edge: 'gw-loc' },
                { edge: 'loc-geo', note: 'overwrite latest position; TTL refreshes' },
                { edge: 'loc-geo', reverse: true },
                { edge: 'loc-log', note: 'append to the stream for live tracking' },
                { edge: 'gw-loc', reverse: true },
                { edge: 'd-gw', reverse: true, note: '204' },
              ],
            },
            {
              id: 'request', name: 'Request a ride and get matched', steps: [
                { edge: 'r-gw', note: 'POST /v1/rides (Idempotency-Key)' },
                { edge: 'gw-trip' },
                { edge: 'trip-pg', note: 'INSERT ride state=requested' },
                { edge: 'trip-pg', reverse: true },
                { edge: 'trip-log', note: 'ride.requested (via outbox)' },
                { edge: 'gw-trip', reverse: true },
                { edge: 'r-gw', reverse: true, note: '202 searching…' },
                { edge: 'log-match', note: 'matching for this city picks it up' },
                { edge: 'match-geo', note: 'cell + 8 neighbours, rank by ETA' },
                { edge: 'match-geo', reverse: true },
                { edge: 'match-pg', note: 'UPDATE drivers … WHERE active_ride_id IS NULL' },
                { edge: 'match-pg', reverse: true, note: '1 row: claimed' },
                { edge: 'match-log', note: 'offer.created (expires in 15 s)' },
                { edge: 'log-ws' },
                { edge: 'gw-ws', reverse: true },
                { edge: 'd-gw-ws', reverse: true, note: 'offer shown to the driver' },
              ],
            },
            {
              id: 'push', name: 'Offer to a backgrounded app', steps: [
                { edge: 'log-notify', note: 'driver not connected' },
                { edge: 'notify-push', note: 'push with a 2 s timeout' },
                { edge: 'notify-push', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Two storage worlds. The **location** path (bottom) writes 250K/s into an in-memory index that can be rebuilt from the next round of pings; nothing there is durable. The **trip** path (top) writes a few hundred rows per second into a replicated relational store, and every transition is a guarded update. Matching sits between them, consuming ride requests per city and claiming drivers with a compare-and-set. Play the request flow, then ask: what happens if the geo Redis restarts (drivers vanish for ~4 s, then reappear), and what if matching crashes after claiming a driver but before sending the offer (the claim's lease expires and the driver is released)?",
    ),
  },
  tradeoffs: md(
    "- **Geohash vs H3 vs S2 vs PostGIS**: geohash is simplest and maps directly onto key-value stores; hexagons (H3) give uniform neighbours; S2 handles spherical geometry precisely; PostGIS gives rich queries on durable data. For a latest-position index at very high write rates, a simple grid in memory is usually enough; for analytics and pricing zones, richer indexes pay off.\n- **Push vs pull matching**: offering to one driver at a time is fair and simple but slow when drivers decline; offering to several at once and taking the first accept is faster but needs the atomic claim even more and annoys drivers who lose the race.\n- **Nearest by distance vs by ETA**: straight-line distance is cheap; road ETA needs a routing engine call per candidate. A common compromise is distance to pick the top N, ETA to rank them.\n- **Partition by city vs global**: city partitions isolate failures and keep data local, but trips near borders, airports serving several cities and global features (one account everywhere) need cross-partition handling.\n- **WebSockets vs polling for live location**: WebSockets give low latency and lower request overhead at the cost of stateful gateways and reconnect storms; polling every few seconds is simpler and often good enough for the rider's map.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"math"
	"sort"
)

const base32 = "0123456789bcdefghjkmnpqrstuvwxyz"

// Encode returns the geohash of (lat, lon) with the given number of characters.
// Bits alternate longitude, latitude, longitude...; every 5 bits form one character.
func Encode(lat, lon float64, precision int) string {
	latLo, latHi := -90.0, 90.0
	lonLo, lonHi := -180.0, 180.0
	out := make([]byte, 0, precision)
	even, bit, ch := true, 0, 0
	for len(out) < precision {
		if even {
			mid := (lonLo + lonHi) / 2
			if lon >= mid {
				ch = ch<<1 | 1
				lonLo = mid
			} else {
				ch <<= 1
				lonHi = mid
			}
		} else {
			mid := (latLo + latHi) / 2
			if lat >= mid {
				ch = ch<<1 | 1
				latLo = mid
			} else {
				ch <<= 1
				latHi = mid
			}
		}
		even = !even
		if bit++; bit == 5 {
			out = append(out, base32[ch])
			bit, ch = 0, 0
		}
	}
	return string(out)
}

// Driver is one online driver's last known position.
type Driver struct {
	ID       string
	Lat, Lon float64
}

// Index maps a geohash cell to the drivers currently inside it.
type Index struct {
	precision int
	cells     map[string][]Driver
}

func (ix *Index) Add(d Driver) {
	c := Encode(d.Lat, d.Lon, ix.precision)
	ix.cells[c] = append(ix.cells[c], d)
}

// distKm is the haversine great-circle distance.
func distKm(lat1, lon1, lat2, lon2 float64) float64 {
	const r = 6371.0
	rad := math.Pi / 180
	dLat, dLon := (lat2-lat1)*rad, (lon2-lon1)*rad
	a := math.Sin(dLat/2)*math.Sin(dLat/2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Sin(dLon/2)*math.Sin(dLon/2)
	return 2 * r * math.Asin(math.Sqrt(a))
}

// Nearby searches square rings of cells around the rider until it has k
// candidates, plus one extra ring (a driver just outside the first ring can
// be closer than one in its far corner), then ranks by real distance.
func (ix *Index) Nearby(lat, lon float64, k, maxRings int) []string {
	lonBits := (5*ix.precision + 1) / 2 // longitude gets the extra bit
	latBits := 5 * ix.precision / 2
	dLon := 360 / math.Pow(2, float64(lonBits))
	dLat := 180 / math.Pow(2, float64(latBits))
	type hit struct {
		id string
		km float64
	}
	var hits []hit
	seen := map[string]bool{}
	extra := -1
	for r := 0; r <= maxRings && extra != 0; r++ {
		for dy := -r; dy <= r; dy++ {
			for dx := -r; dx <= r; dx++ {
				c := Encode(lat+float64(dy)*dLat, lon+float64(dx)*dLon, ix.precision)
				if seen[c] {
					continue
				}
				seen[c] = true
				for _, d := range ix.cells[c] {
					hits = append(hits, hit{d.ID, distKm(lat, lon, d.Lat, d.Lon)})
				}
			}
		}
		if extra > 0 {
			extra--
		} else if extra < 0 && len(hits) >= k {
			extra = 1
		}
		fmt.Printf("ring %d: %d cells, %d candidates\\n", r, len(seen), len(hits))
	}
	sort.Slice(hits, func(i, j int) bool { return hits[i].km < hits[j].km })
	var ids []string
	for i := 0; i < len(hits) && i < k; i++ {
		ids = append(ids, fmt.Sprintf("%s %.2f km", hits[i].id, hits[i].km))
	}
	return ids
}

// Claim assigns a driver to a trip only if the driver is still free: a
// compare-and-set, like UPDATE drivers SET trip=$1 WHERE id=$2 AND trip IS NULL.
func Claim(assigned map[string]string, driver, trip string) bool {
	if _, busy := assigned[driver]; busy {
		return false
	}
	assigned[driver] = trip
	return true
}

func main() {
	fmt.Println(Encode(57.64911, 10.40744, 11)) // the classic example
	ix := &Index{precision: 6, cells: map[string][]Driver{}}
	for _, d := range []Driver{
		{"d1", 52.5205, 13.4095}, // a few hundred metres away
		{"d2", 52.5170, 13.3889},
		{"d3", 52.5251, 13.3694},
		{"d4", 52.4000, 13.0500}, // Potsdam: far away
	} {
		ix.Add(d)
	}
	rLat, rLon := 52.5186, 13.4081 // rider near Alexanderplatz
	fmt.Println("rider cell:", Encode(rLat, rLon, 6))
	for _, s := range ix.Nearby(rLat, rLon, 2, 5) {
		fmt.Println(s)
	}

	// Two requests race for the same nearest driver; exactly one wins.
	assigned := map[string]string{}
	fmt.Println("trip t1 claims d1:", Claim(assigned, "d1", "t1"))
	fmt.Println("trip t2 claims d1:", Claim(assigned, "d1", "t2"))
	fmt.Println("trip t2 claims d2:", Claim(assigned, "d2", "t2"))
}`,
    expectedOutput: `u4pruydqqvj
rider cell: u33dc0
ring 0: 1 cells, 0 candidates
ring 1: 9 cells, 1 candidates
ring 2: 25 cells, 2 candidates
ring 3: 49 cells, 2 candidates
d1 0.23 km
d2 1.31 km
trip t1 claims d1: true
trip t2 claims d1: false
trip t2 claims d2: true`,
  },
  walkthrough: [
    { lines: [9, 45], text: "`Encode` is the whole geohash algorithm: keep a longitude range and a latitude range, alternately halve one of them, record which half the point is in, and turn every 5 bits into a base32 character. The first line of output, `u4pruydqqvj`, is the well-known example from the geohash documentation, which is a good test." },
    { lines: [47, 62], text: "The index is just `map[cell][]Driver` at precision 6 (cells about 1.2 km × 0.6 km). A real index also removes a driver from their old cell when they move and expires drivers who stop pinging." },
    { lines: [64, 72], text: "Haversine distance between two coordinates. Cells only narrow the search; the ranking uses real distance (production systems usually rank by road ETA instead)." },
    { lines: [74, 115], text: "`Nearby` searches square rings of cells around the rider. Ring 0 is the rider's own cell, ring 1 adds the 8 neighbours, and so on. After it has `k` candidates it searches **one extra ring**, because a driver just outside the ring can be closer than one in the ring's far corner. The printed trace shows d1 in ring 1 and d2 in ring 2, then the safety ring." },
    { lines: [117, 125], text: "`Claim` is the double-booking guard as a compare-and-set: assign only if the driver is free. In production this is a conditional `UPDATE … WHERE active_ride_id IS NULL` (or an atomic operation in a store with CAS), and with goroutines it would need a mutex: the check and the write must be one atomic step." },
    { lines: [127, 149], text: "Four drivers, one rider near Alexanderplatz in Berlin: the two nearest are found, and the far driver in Potsdam is never even looked at. Then two trips race for d1: exactly one wins, and the loser moves on to the next candidate." },
  ],
  failureExperiment: {
    spec: { kind: 'dist', props: { experiment: 'distributed-lock' } },
    instructions: md(
      "**Simulation: two matchers, one driver.** Treat the lock in the simulator as the claim on a driver.",
      "1. Let two clients acquire the same lock concurrently. Only one should hold it: that is the single assignment you need.\n2. Pause the holder past its lease (a matcher stuck in a GC pause or a network blip). The lease expires and the other client acquires it. If the paused client now writes \"driver assigned to my trip\", you have a double booking.\n3. Turn on fencing tokens: the stale holder's write is rejected. In the ride design the equivalent is the conditional update on `drivers` (the version/active ride acts as the fence), not a separate lock service.",
      "**Try it in Go:** in the example, put two drivers on opposite sides of a cell border 50 m apart and search with `maxRings = 0`. Which driver is missed? Then call `Nearby` from two goroutines that both `Claim` the first result; run with a mutex and without, and explain why `Claim` must be atomic.",
    ),
  },
  production: md(
    "- **Per-city isolation**: separate index shards, consumer partitions and alerting per city or region, so one city's surge (New Year's Eve) cannot starve others.\n- **Freshness metrics**: alert on location age (now − last ping) per city, offer-to-accept time, match rate and the share of requests with no driver found. These are user-facing SLOs.\n- **Backpressure on ingest**: drop or coalesce pings when behind; never queue minutes of stale locations.\n- **Privacy**: precise location is personal data. Keep raw history short, restrict access, and share only coarse location before a trip is accepted.\n- **Reconciliation**: a periodic job finds drivers stuck with an `active_ride_id` whose ride is completed or cancelled (a crashed release) and frees them.\n- **Cost**: the location firehose dominates network and compute; batching pings over one WebSocket per driver is far cheaper than one HTTPS request each.",
  ),
  mistakes: [
    {
      title: 'Storing every location ping in the trips database',
      explanation: "250K writes/s of throwaway data into the transactional store crushes it and buries the rows that matter. Only the latest position is needed for matching; keep it in memory with a TTL, and send history (if needed) to append-only, cheap storage.",
    },
    {
      title: 'Searching only the rider\'s own cell',
      explanation: "A driver 30 m away across a cell border has a different geohash. Always search the 8 neighbours (or rings), and rank by real distance, not by \"same cell\".",
    },
    {
      title: 'Check-then-assign without atomicity',
      wrong: `d := nearestFree(ride)           // SELECT … WHERE active_ride_id IS NULL
assign(d, ride)                  // UPDATE drivers SET active_ride_id = …`,
      right: `n := exec("UPDATE drivers SET active_ride_id=$1 WHERE id=$2 AND active_ride_id IS NULL", ride, d)
if n == 0 { /* lost the race: try the next candidate */ }`,
      explanation: "Between the read and the write, another matcher can pick the same driver: a double booking. Make the condition part of the write and check the affected row count.",
    },
    {
      title: 'Offers that never expire',
      explanation: "If a driver's phone dies after receiving an offer, a claim without a timeout keeps the driver \"busy\" forever and the rider waits forever. Claims are leases: expire them and move on.",
    },
  ],
  bestPractices: [
    "Split data by its nature: ephemeral latest-value data in memory with TTLs; durable, money-related data in a replicated transactional store.",
    "Search neighbouring cells and rank by real distance or ETA; pick the cell size from the typical search radius.",
    "Make assignment a compare-and-set and offers leases with timeouts.",
    "Model trips as a state machine with guarded, idempotent transitions and an append-only event history.",
    "Partition by geography for both scale and blast radius, and measure freshness per partition.",
  ],
  quiz: [
    {
      kind: 'predict',
      prompt: 'Geohash precision decides the cell size. What does this print?',
      code: `package main

import (
	"fmt"
	"math"
)

func main() {
	for _, p := range []int{5, 6, 7} {
		lonBits := (5*p + 1) / 2
		latBits := 5 * p / 2
		h := 180 / math.Pow(2, float64(latBits))
		// 1 degree of latitude is about 111 km.
		fmt.Printf("precision %d: %d lon bits, %d lat bits, cell height %.2f km\\n", p, lonBits, latBits, h*111)
	}
}`,
      answer: `precision 5: 13 lon bits, 12 lat bits, cell height 4.88 km
precision 6: 15 lon bits, 15 lat bits, cell height 0.61 km
precision 7: 18 lon bits, 17 lat bits, cell height 0.15 km`,
      explanation: "Each character adds 5 bits, split alternately starting with longitude, so odd totals give longitude the extra bit. Latitude spans 180°, so the height is 180 / 2^latBits degrees × ~111 km per degree: about 4.9 km, 0.6 km and 0.15 km. Pick the precision whose cells are roughly the search radius, then search neighbours.",
    },
    {
      kind: 'mcq',
      prompt: 'Driver locations arrive at 250K/s and only the latest one per driver matters. Where should they go for matching?',
      options: [
        'An INSERT per ping into the trips Postgres database',
        'An in-memory geo index (e.g. Redis GEO or an in-process grid) with a TTL, sharded by city',
        'Object storage, one file per ping',
        'A search engine with a full re-index every minute',
      ],
      answer: 1,
      explanation: "The data is ephemeral, small in total (~100 MB) and write-heavy: an in-memory index with TTLs fits, and if it is lost it refills from the next pings within seconds. The durable database is for trips.",
    },
    {
      kind: 'mcq',
      prompt: 'Two ride requests near the same corner run matching at the same time. What guarantees the nearest driver is not assigned to both?',
      options: [
        'Running matching on fast servers',
        'Caching driver status in each matcher',
        'An atomic conditional assignment (compare-and-set on the driver\'s active ride), checked by affected rows',
        'Retrying the second request later',
      ],
      answer: 2,
      explanation: "Only an atomic check-and-write closes the race. The loser sees 0 rows updated and moves to the next candidate.",
    },
    {
      kind: 'findbug',
      prompt: 'This trip transition handler is called again when the driver app retries "start trip" over a bad network. Which line makes retries unsafe?',
      code: `func StartTrip(db DB, rideID string) error {
	r, err := db.LoadRide(rideID)
	if err != nil {
		return err
	}
	r.State = "in_progress"
	r.StartedAt = now()
	return db.Exec("UPDATE rides SET state=$1, started_at=$2 WHERE id=$3",
		r.State, r.StartedAt, rideID)
}`,
      bugLines: [8, 9],
      explanation: "The update has no guard on the current state, so a retry (or a late retry after the trip completed) silently moves the ride back to in_progress and overwrites `started_at`. Guard the transition: `WHERE id=$3 AND state='arriving'` (or check a version), and treat 0 rows as \"already done\" or \"invalid transition\".",
    },
  ],
  exercises: [
    {
      id: 'b8-ride-geohash',
      title: 'Geohash encode and neighbours',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement the two functions a nearby-drivers query needs. `Bounds` (decode a hash to its cell rectangle) is given.",
        "- `Encode(lat, lon, precision)`: standard geohash. Start with longitude in [-180, 180] and latitude in [-90, 90]; alternately halve the longitude range and the latitude range, emitting 1 when the value is `>= mid` (upper half) and 0 otherwise; every 5 bits index into `base32`.\n- `Neighbors(hash)`: the 8 surrounding cells at the same precision, in the order **N, NE, E, SE, S, SW, W, NW**. Take the cell's centre and size from `Bounds`, step one cell in each direction, and wrap longitude across ±180°. You may ignore the poles.",
        "The tests include the classic example `57.64911, 10.40744 → u4pruydqqvj` and a cell at the antimeridian.",
      ),
      starter: `package main

import "fmt"

const base32 = "0123456789bcdefghjkmnpqrstuvwxyz"

// Encode returns the geohash of (lat, lon) with precision characters.
// Interleave bits starting with longitude: halve the longitude range, emit 1
// if lon is in the upper half (>= mid), else 0; then do the same for
// latitude; repeat. Every 5 bits become one base32 character.
func Encode(lat, lon float64, precision int) string {
	return "" // TODO
}

// Bounds returns the cell's latitude and longitude ranges.
func Bounds(hash string) (latLo, latHi, lonLo, lonHi float64) {
	latLo, latHi, lonLo, lonHi = -90, 90, -180, 180
	even := true
	for i := 0; i < len(hash); i++ {
		v := -1
		for j := 0; j < len(base32); j++ {
			if base32[j] == hash[i] {
				v = j
			}
		}
		for b := 4; b >= 0; b-- {
			one := v>>b&1 == 1
			if even {
				mid := (lonLo + lonHi) / 2
				if one {
					lonLo = mid
				} else {
					lonHi = mid
				}
			} else {
				mid := (latLo + latHi) / 2
				if one {
					latLo = mid
				} else {
					latHi = mid
				}
			}
			even = !even
		}
	}
	return
}

// Neighbors returns the 8 cells around hash, same precision, in the order
// N, NE, E, SE, S, SW, W, NW. Longitude wraps at ±180; ignore the poles.
func Neighbors(hash string) []string {
	// TODO: take the cell's centre and size from Bounds, step one cell in each
	// direction, wrap longitude, and Encode at the same precision.
	return nil
}

func main() {
	fmt.Println(Encode(57.64911, 10.40744, 11))
	fmt.Println(Neighbors("u33dc0"))
	fmt.Println(Neighbors("xbpbpb"))
}`,
      solution: `package main

import "fmt"

const base32 = "0123456789bcdefghjkmnpqrstuvwxyz"

// Encode returns the geohash of (lat, lon) with precision characters.
// Interleave bits starting with longitude; 1 means "upper half".
func Encode(lat, lon float64, precision int) string {
	latLo, latHi := -90.0, 90.0
	lonLo, lonHi := -180.0, 180.0
	out := make([]byte, 0, precision)
	even, bit, ch := true, 0, 0
	for len(out) < precision {
		if even {
			mid := (lonLo + lonHi) / 2
			if lon >= mid {
				ch, lonLo = ch<<1|1, mid
			} else {
				ch, lonHi = ch<<1, mid
			}
		} else {
			mid := (latLo + latHi) / 2
			if lat >= mid {
				ch, latLo = ch<<1|1, mid
			} else {
				ch, latHi = ch<<1, mid
			}
		}
		even = !even
		if bit++; bit == 5 {
			out = append(out, base32[ch])
			bit, ch = 0, 0
		}
	}
	return string(out)
}

// Bounds returns the cell's latitude and longitude ranges.
func Bounds(hash string) (latLo, latHi, lonLo, lonHi float64) {
	latLo, latHi, lonLo, lonHi = -90, 90, -180, 180
	even := true
	for i := 0; i < len(hash); i++ {
		v := -1
		for j := 0; j < len(base32); j++ {
			if base32[j] == hash[i] {
				v = j
			}
		}
		for b := 4; b >= 0; b-- {
			one := v>>b&1 == 1
			if even {
				mid := (lonLo + lonHi) / 2
				if one {
					lonLo = mid
				} else {
					lonHi = mid
				}
			} else {
				mid := (latLo + latHi) / 2
				if one {
					latLo = mid
				} else {
					latHi = mid
				}
			}
			even = !even
		}
	}
	return
}

// Neighbors returns the 8 cells around hash, same precision, in the order
// N, NE, E, SE, S, SW, W, NW. Longitude wraps at ±180; ignore the poles.
func Neighbors(hash string) []string {
	latLo, latHi, lonLo, lonHi := Bounds(hash)
	cLat, cLon := (latLo+latHi)/2, (lonLo+lonHi)/2
	dLat, dLon := latHi-latLo, lonHi-lonLo
	steps := [][2]float64{{1, 0}, {1, 1}, {0, 1}, {-1, 1}, {-1, 0}, {-1, -1}, {0, -1}, {1, -1}}
	out := make([]string, 0, 8)
	for _, s := range steps {
		lon := cLon + s[1]*dLon
		if lon > 180 {
			lon -= 360
		} else if lon < -180 {
			lon += 360
		}
		out = append(out, Encode(cLat+s[0]*dLat, lon, len(hash)))
	}
	return out
}

func main() {
	fmt.Println(Encode(57.64911, 10.40744, 11))
	fmt.Println(Neighbors("u33dc0"))
	fmt.Println(Neighbors("xbpbpb"))
}`,
      hints: [
        "Keep `even := true` (longitude first), a bit counter and the current 5-bit value; after 5 bits append `base32[ch]` and reset.",
        "Centre = (lo+hi)/2 for each axis; cell size = hi−lo. North is centre lat + size, east is centre lon + size, and so on.",
        "If the stepped longitude is > 180, subtract 360; if < −180, add 360.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"slices"
	"testing"
)

func TestEncode(t *testing.T) {
	cases := []struct {
		lat, lon float64
		p        int
		want     string
	}{
		{57.64911, 10.40744, 11, "u4pruydqqvj"},
		{52.5186, 13.4081, 6, "u33dc0"},
		{0, 0, 1, "s"},
		{-33.8688, 151.2093, 5, "r3gx2"},
	}
	for _, c := range cases {
		if got := Encode(c.lat, c.lon, c.p); got != c.want {
			t.Errorf("Encode(%v, %v, %d) = %q, want %q", c.lat, c.lon, c.p, got, c.want)
		}
	}
}

func TestNeighbors(t *testing.T) {
	got := Neighbors("u33dc0")
	want := []string{"u33dc1", "u33dc3", "u33dc2", "u33d9r", "u33d9p", "u33d8z", "u33dbb", "u33dbc"}
	if !slices.Equal(got, want) {
		t.Fatalf("Neighbors(u33dc0) = %v, want %v (order N, NE, E, SE, S, SW, W, NW)", got, want)
	}
}

func TestNeighborsWrapAntimeridian(t *testing.T) {
	got := Neighbors("xbpbpb") // touches longitude +180
	if len(got) != 8 {
		t.Fatalf("Neighbors returned %d cells, want 8", len(got))
	}
	if got[2] != "800000" {
		t.Fatalf("east neighbour of xbpbpb = %q, want 800000 (longitude must wrap to -180)", got[2])
	}
}` },
      expectedOutputDescription: 'Encode matches known geohashes and Neighbors returns the 8 cells in order, wrapping at the antimeridian.',
    },
  ],
  realWorld: md(
    "- **H3** is a hexagonal hierarchical geospatial index open-sourced by Uber; its documentation explains why hexagons (equal-distance neighbours) suit ride-sharing analytics such as demand and pricing zones ([h3geo.org](https://h3geo.org/)). How any company's production matching works internally is not public in detail, so treat specific claims you read with care.\n- **Redis** ships geospatial commands built on geohash-encoded sorted sets, [GEOADD](https://redis.io/docs/latest/commands/geoadd/) and [GEOSEARCH](https://redis.io/docs/latest/commands/geosearch/), a common building block for \"nearby\" features.\n- **S2** (Google's spherical geometry library, [s2geometry.io](http://s2geometry.io/)) and **PostGIS** ([postgis.net/docs](https://postgis.net/docs/)) are the usual choices when you need precise geometry or durable spatial queries.\n- The generic patterns here (latest-value location in memory, atomic claims, guarded state machines, per-region cells) apply equally to food delivery, scooters and field-service dispatch.",
  ),
  goConnection: {
    lessons: ['l2-maps', 'l2-structs', 'l4-mutex', 'l5-websockets', 'l5-transactions', 'l3-table-tests'],
    note: md(
      "The geo index is a `map[string][]Driver` keyed by geohash: Go maps make a grid index a few lines of code, but they are not safe for concurrent use, so a real location service guards each shard with a `sync.Mutex` (or uses one goroutine per shard that owns the map). The claim maps to `database/sql`: run the conditional `UPDATE` with `ExecContext` and check `RowsAffected()`. Live location to riders is the WebSocket hub pattern from the Go track. Geohash encode/decode is pure, deterministic code: the ideal target for table-driven tests with known vectors.",
    ),
  },
  summary: [
    'Ride sharing combines a high-rate ephemeral firehose (locations), a low-latency geo query and a correctness-critical state machine (trips).',
    'Keep latest locations in an in-memory geo index with TTLs; keep trips in a replicated transactional store.',
    'Geohash cells turn "nearby" into key lookups: search the cell and its neighbours, then rank by distance or ETA.',
    'Assign drivers with an atomic compare-and-set and make offers expiring leases, so a driver is never double-booked.',
    'Guard every trip transition by its current state so retries are idempotent; partition by city for scale and isolation.',
  ],
  furtherReading: [
    { title: 'Geohash (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Geohash', kind: 'tutorial' },
    { title: 'H3: a hexagonal hierarchical geospatial indexing system', url: 'https://h3geo.org/', kind: 'official' },
    { title: 'Redis GEOSEARCH', url: 'https://redis.io/docs/latest/commands/geosearch/', kind: 'official' },
    { title: 'S2 Geometry', url: 'http://s2geometry.io/', kind: 'official' },
    { title: 'Pattern: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html', kind: 'tutorial' },
  ],
  thinking: {
    model: 'Three systems with different physics share one app: a firehose of positions where only the latest matters, a nearest-neighbour query that must answer in milliseconds, and a trip record that must never be lost or double-booked. Store each one like what it is.',
    questions: [
      'Which data is ephemeral and overwritable, and which is durable and billed?',
      'How many location updates arrive per second, and per city?',
      'How do I find nearby drivers, including those just across a cell border?',
      'What stops two matchers from assigning the same driver at the same moment?',
      'What happens to an offer the driver never answers?',
    ],
    approach: [
      'Classify data by lifetime and correctness: positions in memory, trips in a durable database.',
      'Estimate update rate (online drivers divided by the ping interval) to size the location store.',
      'Index positions by geohash cell; search the rider\'s cell and its neighbours, widening rings until there are enough candidates.',
      'Claim a driver with an atomic compare-and-set that expires; create the trip only after the claim succeeds.',
      'Model the trip as a state machine with idempotent transitions, partitioned by city.',
    ],
    rulesOfThumb: [
      'If only the latest value matters, overwrite it in memory; do not log every ping to the primary database.',
      'Always search neighbouring cells; a driver 50 m away can sit in the next cell.',
      'Partition by geography so a surge or outage in one city stays in that city.',
      'Every claim and offer needs an expiry, or one lost message freezes a driver indefinitely.',
    ],
    misconceptions: [
      {
        myth: 'The nearest drivers are in the rider\'s geohash cell.',
        reality: 'Cells have edges; the nearest driver may be just across one, so neighbouring cells must always be searched.',
      },
      {
        myth: 'Checking that a driver is free and then assigning them is safe.',
        reality: 'Two matchers can both read free before either writes; only an atomic claim prevents double-booking.',
      },
    ],
    models: ['where-is-the-state', 'invariants-first', 'blast-radius'],
  },
}
