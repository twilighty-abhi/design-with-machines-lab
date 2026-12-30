import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Places (static, read-heavy) along the top; drivers (moving, write-heavy) along the bottom.
const base: Record<string, SceneEntity> = {
  diners: { kind: 'users', x: -14, y: -4, count: 8, label: 'people searching', sub: '"coffee near me"' },
  lb: { kind: 'lb', x: -8, y: -4, label: 'Load balancer' },
  search: { kind: 'service', x: -2, y: -4, label: 'search-svc', sub: 'Go, stateless', go: 'http.Server', load: 0.4 },
  cache: { kind: 'cache', x: -2, y: -10, label: 'cell cache', sub: 'cell → place ids' },
  geoidx: { kind: 'index', x: 4, y: -4, label: 'geo index', sub: 'in memory, replicated', load: 0.4 },
  geo2: { kind: 'index', x: 8, y: 1, label: 'geo index: Asia', sub: 'cells of its region', load: 0.4 },
  placesdb: { kind: 'db', x: 10, y: -4, label: 'places db', sub: 'source of truth', load: 0.3 },
  builder: { kind: 'job', x: 10, y: -10, label: 'index builder', sub: 'rebuild + changes' },
  owner: { kind: 'user', x: 16, y: -8, label: 'business owner', sub: 'edits hours, moves' },
  drivers: { kind: 'phone', x: -14, y: 6, label: 'drivers', sub: 'GPS every 4 s' },
  locsvc: { kind: 'service', x: -2, y: 6, label: 'location-svc', sub: 'Go, stateless', go: 'http.Server', load: 0.4 },
  locstore: { kind: 'kv', x: 4, y: 6, label: 'driver cells', sub: 'in memory, TTL 30 s', load: 0.4 },
  stream: { kind: 'stream', x: 10, y: 6, label: 'location history', sub: 'for trips + analytics' },
}

const allLinks: Record<string, SceneLink> = {
  dl: { from: 'diners', to: 'lb' },
  ls: { from: 'lb', to: 'search' },
  sc: { from: 'search', to: 'cache' },
  sg: { from: 'search', to: 'geoidx' },
  sg2: { from: 'search', to: 'geo2' },
  sp: { from: 'search', to: 'placesdb', via: [[-2, -1], [10, -1]], label: 'details by id' },
  pb: { from: 'placesdb', to: 'builder' },
  bg: { from: 'builder', to: 'geoidx', style: 'dashed', label: 'new index' },
  op: { from: 'owner', to: 'placesdb' },
  dv: { from: 'drivers', to: 'locsvc' },
  vl: { from: 'locsvc', to: 'locstore' },
  vs: { from: 'locstore', to: 'stream', style: 'dashed' },
  sk: { from: 'search', to: 'locstore', via: [[1, -4], [1, 3], [4, 3]], label: 'drivers nearby' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const placesPath = ['diners', 'lb', 'search', 'geoidx', 'placesdb']
const placesLinks = ['dl', 'ls', 'sg', 'sp']
const searchFlow = (rate = 3) => ({ route: ['dl', 'ls', 'sg'], rate, back: true })

export const story: Story = {
  id: 'design-proximity-service',
  part: 'whole-systems',
  title: 'Design a Proximity Service',
  summary: 'Find nearby places fast: geohashes and quadtrees, read-heavy caching, moving drivers versus static businesses.',
  minutes: 13,
  level: 'advanced',
  metrics: [
    { id: 'p99', label: 'Search p99', unit: 'ms', good: 'low' },
    { id: 'scanned', label: 'Rows read / search', unit: 'count', good: 'low' },
    { id: 'locWrites', label: 'Location updates', unit: 'rps' },
  ],
  legend: [
    { kind: 'req', label: 'search' },
    'res',
    { kind: 'heavy', label: 'wide scan' },
    { kind: 'write', label: 'place edit' },
    { kind: 'msg', label: 'driver GPS update' },
    { kind: 'slow', label: 'index rebuild' },
    'fail',
  ],
  goals: [
    { text: 'Split one brief into a read-heavy and a write-heavy problem', step: 1 },
    { text: 'Why two ordinary indexes on latitude and longitude scan far too much', step: 2 },
    { text: 'Geohash: turn two dimensions into one sortable string', step: 3 },
    { text: 'Cell edges: search neighbour cells and widen the radius', step: 4 },
    { text: 'Quadtrees, S2 and H3 for uneven density', step: 5 },
    { text: 'Caching and replicating a read-mostly index', step: 6 },
    { text: 'Moving drivers in memory, not in the places database', step: 9 },
    { text: 'Sharding by region, privacy and what to monitor', step: 10 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: what is near me?',
      body: [
        'A city app has two features. People search for **places** near them: cafés, pharmacies, petrol stations within a chosen radius. And riders want the **drivers** closest to their pickup point.',
        '**Must do:** return places within 0.5–20 km, ranked by distance (and later by rating), with details; find available drivers within a few kilometres. **Must be:** search under 200 ms at p99; a new or edited business may take minutes to appear; a driver\'s position must be seconds old, not minutes.',
      ],
      callout: { kind: 'tip', text: 'Two features, two freshness promises. When one brief contains "minutes is fine" and "seconds or it is useless", expect two designs.' },
      scene: {
        entities: ents(['diners', 'search', 'drivers'], { search: { label: 'proximity svc', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: { ds: { from: 'diners', to: 'search' }, dr: { from: 'drivers', to: 'search' } },
        flows: [{ route: ['ds'], rate: 2, back: true }, { route: ['dr'], kind: 'msg', rate: 2 }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Put numbers on it',
      body: [
        '**Places:** 100 million businesses at about 1 KB each is 100 GB, and the part needed to search (id, latitude, longitude) is around 2–3 GB, which fits in one server\'s memory. Searches run at 5,000 a second on average and **20,000 at peak**. Edits are rare: tens of thousands a day, under one a second.',
        '**Drivers:** 1 million online at peak, each sending a GPS fix every 4 seconds, is **250,000 location writes a second**. Each fix is useless half a minute later.',
      ],
      callout: { kind: 'insight', text: 'Places are huge, read constantly and almost never change. Driver positions are small, written constantly and throw-away. Opposite read/write shapes need opposite storage.' },
      changes: ['+ 100M places, ~2–3 GB searchable core', '+ 20k searches/s at peak', '+ 250k driver updates/s', '+ Places: read-heavy; drivers: write-heavy'],
      metrics: { locWrites: 250000 },
      scene: {
        entities: ents(['diners', 'search', 'drivers'], {
          diners: { tags: [{ text: '20k searches/s', icon: 'trend' }] },
          search: { label: 'proximity svc', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '100M places', icon: 'database' }] },
          drivers: { tags: [{ text: '250k updates/s', icon: 'trend' }] },
        }),
        links: { ds: { from: 'diners', to: 'search' }, dr: { from: 'drivers', to: 'search' } },
        flows: [{ route: ['ds'], rate: 3, back: true }, { route: ['dr'], kind: 'msg', rate: 4 }],
      },
    },
    {
      short: 'Lat/lng',
      chapter: 'problem',
      title: 'First draft: a box query on lat and lng',
      predict: {
        question: 'The table has one B-tree index on latitude and one on longitude. A search asks for latitude between A and B and longitude between C and D. Why is it still slow?',
        hint: 'What does "latitude between A and B" match, worldwide?',
      },
      body: [
        'Store places in Postgres with `lat` and `lng` columns and search a bounding box: `WHERE lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`. Then sort by distance.',
        'A B-tree orders by one value. The latitude index finds a **band around the whole planet**, every place at that latitude from Lisbon to Tokyo, and the longitude index finds a band from pole to pole. The database reads one band (or both, and intersects) and throws almost everything away. A composite index on `(lat, lng)` does not help much either: after a range on the first column, the second can only filter. Millions of rows read for 20 results.',
      ],
      callout: { kind: 'warn', text: 'Location is two-dimensional; B-trees sort in one dimension. The fix is to make nearby places sort next to each other.' },
      changes: ['+ places(lat, lng) with two B-tree indexes', '+ Bounding-box query', '~ Millions of rows read per search'],
      metrics: { p99: 900, scanned: 2000000, locWrites: 250000 },
      scene: {
        entities: ents(placesPath, {
          search: { state: 'new' },
          placesdb: { state: 'hot', load: 0.95, tags: [{ text: 'scans a lat band', tone: 'red', icon: 'alert' }] },
        }),
        links: links(['dl', 'ls', 'sp']),
        flows: [{ route: ['dl', 'ls', 'sp'], rate: 2, back: true }, { route: ['sp'], kind: 'heavy', rate: 1 }],
      },
    },
    {
      short: 'Geohash',
      chapter: 'technique',
      title: 'Geohash: two dimensions in one string',
      body: [
        'Split the world in half by longitude (one bit), then by latitude (another bit), and keep alternating. Every 5 bits become one base32 character. The result is a **geohash**: a string where each extra character names a smaller cell inside the previous one. At the equator, 5 characters is a cell about 4.9 × 4.9 km, 6 is about 1.2 × 0.6 km, 7 about 150 × 150 m.',
        'Places that share a prefix are in the same cell, and cells sort near each other. Store each place\'s geohash and an ordinary B-tree index answers "everything in cell `u4pru`" as a **prefix range scan**. Thousands of rows read instead of millions.',
      ],
      callout: { kind: 'insight', text: 'The trick is a space-filling curve: a path that visits every cell and keeps most neighbours close along the path. Then a 1-D index can do 2-D work.' },
      changes: ['+ geohash column per place', '+ B-tree prefix scan by cell', '~ Rows read 2M → ~3k', '~ p99 900 ms → 60 ms'],
      metrics: { p99: 60, scanned: 3000, locWrites: 250000 },
      scene: {
        entities: ents(placesPath, {
          geoidx: { label: 'geohash index', sub: 'B-tree on geohash', state: 'new', tags: [{ text: 'prefix u4pru', icon: 'hash' }] },
        }),
        links: links(placesLinks),
        flows: [searchFlow(3), { route: ['sp'], rate: 1, back: true }],
      },
      go: {
        code: `const base32 = "0123456789bcdefghjkmnpqrstuvwxyz"

// Geohash interleaves longitude and latitude bits, five bits per character.
func Geohash(lat, lng float64, chars int) string {
	lo, hi := [2]float64{-180, -90}, [2]float64{180, 90} // [0] lng, [1] lat
	v := [2]float64{lng, lat}
	out, ch := make([]byte, 0, chars), 0
	for i := 0; len(out) < chars; i++ {
		d := i % 2 // even bits split longitude, odd bits latitude
		mid := (lo[d] + hi[d]) / 2
		ch <<= 1
		if v[d] >= mid {
			ch |= 1
			lo[d] = mid
		} else {
			hi[d] = mid
		}
		if i%5 == 4 {
			out = append(out, base32[ch])
			ch = 0
		}
	}
	return string(out)
}`,
        caption: 'Each loop halves one dimension and records which half the point is in. The alphabet skips `a`, `i`, `l` and `o` to avoid look-alike characters.',
        lesson: 'b3-db-indexes-btree',
      },
    },
    {
      short: 'Edges',
      chapter: 'technique',
      title: 'Cell edges: search the neighbours too',
      predict: {
        question: 'Two cafés stand 10 metres apart, either side of the prime meridian in Greenwich. How many leading characters do their geohashes share?',
        hint: 'The very first bit asks "is longitude ≥ 0?".',
      },
      body: [
        'Prefixes promise that same prefix means close, not that close means same prefix. Two cafés 10 m apart across the prime meridian get geohashes starting with `g` and `u`: nothing shared. Any user near a cell edge would miss places just across it.',
        'So search the user\'s cell **plus its 8 neighbours**. Pick the precision whose cell is at least as large as the radius, so the 3 × 3 block always covers the whole circle. Then compute the true distance to each candidate (the haversine formula), drop those outside the radius and sort. If fewer results come back than asked for, drop one character (cells about 32 times larger) and search again: the radius widens in steps until there are enough results or a maximum is reached.',
      ],
      callout: { kind: 'tip', text: 'Cells only choose candidates. The distance check after them gives the right answer; never return cell members unfiltered.' },
      changes: ['+ Search 3 × 3 block of cells', '+ Precision chosen from radius', '+ Haversine filter + sort', '+ Widen by one level if too few'],
      metrics: { p99: 45, scanned: 2500, locWrites: 250000 },
      scene: {
        entities: ents(placesPath, {
          geoidx: { label: 'geohash index', sub: 'B-tree on geohash', tags: [{ text: 'cell + 8 neighbours', icon: 'layers' }] },
          search: { tags: [{ text: 'haversine filter', icon: 'filter' }] },
        }),
        links: links(placesLinks),
        flows: [{ route: ['dl', 'ls'], rate: 2, back: true }, { route: ['sg'], rate: 4, back: true }, { route: ['sp'], rate: 1, back: true }],
      },
      go: {
        code: `func distanceKm(lat1, lng1, lat2, lng2 float64) float64 { // haversine
	const earthKm, rad = 6371.0, math.Pi / 180
	dLat, dLng := (lat2-lat1)*rad, (lng2-lng1)*rad
	a := math.Pow(math.Sin(dLat/2), 2) +
		math.Cos(lat1*rad)*math.Cos(lat2*rad)*math.Pow(math.Sin(dLng/2), 2)
	return 2 * earthKm * math.Asin(math.Sqrt(a))
}

func (s *Search) Nearby(ctx context.Context, lat, lng, km float64) ([]Place, error) {
	cell := Geohash(lat, lng, precisionFor(km))
	var hits []Place
	for _, c := range append(neighbours(cell), cell) {
		ps, err := s.index.InCell(ctx, c) // ids and coordinates only
		if err != nil {
			return nil, err
		}
		for _, p := range ps {
			if p.Dist = distanceKm(lat, lng, p.Lat, p.Lng); p.Dist <= km {
				hits = append(hits, p)
			}
		}
	}
	slices.SortFunc(hits, func(a, b Place) int { return cmp.Compare(a.Dist, b.Dist) })
	return hits, nil
}`,
        caption: 'Cells pick candidates, `distanceKm` decides. `neighbours` computes the 8 adjacent geohashes; a caller that gets too few hits retries with one less character of precision.',
        lesson: 'b8-design-ride-sharing',
      },
    },
    {
      short: 'Quadtree',
      chapter: 'technique',
      title: 'Uneven density: quadtrees, S2 and H3',
      body: [
        'Fixed cells fit nobody: a 1 km cell in central Tokyo holds thousands of places, the same cell in a desert holds none. A **quadtree** adapts. Start with the whole map as one node; whenever a node holds more than, say, 100 places, split it into four quarters. Dense cities get deep, small cells and empty land stays as a few big ones. Search walks down to the user\'s leaf, then visits neighbouring leaves until it has enough results.',
        'With 100 million places and 100 per leaf there are about a million leaves: a few GB, built in memory from the database in minutes and served read-only. Two widely used libraries take the cell idea further. **S2** (from Google) projects the sphere onto a cube and orders cells along a Hilbert curve, with fewer distortions near the poles and a "region coverer" that turns a circle into a handful of cells. **H3** (from Uber) uses hexagons, whose neighbours are all the same distance away.',
      ],
      callout: { kind: 'insight', text: 'A geohash index lives happily in a database and updates row by row. A quadtree is usually built in memory and rebuilt. That difference matters more than the shape of the cells.' },
      changes: ['~ Fixed cells → quadtree, ≤ 100 per leaf', '+ Built in memory from places db', '~ Rows read ~2.5k → ~400', '+ S2 / H3 as library options'],
      metrics: { p99: 30, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents([...placesPath, 'builder'], {
          geoidx: { label: 'quadtree', sub: 'in memory, read-only', state: 'new', tags: [{ text: '≤ 100 places / leaf', icon: 'split' }] },
          builder: { state: 'new' },
        }),
        links: links([...placesLinks, 'pb', 'bg']),
        flows: [searchFlow(3), { route: ['pb', 'bg'], kind: 'slow', rate: 0.4 }, { route: ['sp'], rate: 1, back: true }],
      },
    },
    {
      short: 'Read path',
      chapter: 'technique',
      title: 'A read-mostly index: replicate it and cache by cell',
      body: [
        'The index barely changes, so copies are cheap and safe. Run the quadtree in several identical search replicas behind the load balancer and add more as searches grow; each replica answers from its own memory with no shared state.',
        'Cache by **cell, not by coordinates**. Two users a few metres apart never send the same latitude and longitude, so a cache keyed by exact position never hits. Snap the query to its cell and cache "cell → place ids" for a few minutes, then fetch details (name, hours, rating) by id from a second cache in front of the places database. Popular areas stay hot in both caches.',
      ],
      callout: { kind: 'tip', text: 'Snap fuzzy inputs to a grid before using them as cache keys: locations, timestamps, prices. Otherwise every key is unique.' },
      changes: ['+ Search replicas, index in each', '+ Cell cache: cell → place ids', '+ Details fetched by id, cached', '~ p99 30 ms → 18 ms'],
      metrics: { p99: 18, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents([...placesPath, 'builder', 'cache'], {
          cache: { state: 'new', tags: [{ text: '85% hits', tone: 'green', icon: 'zap' }] },
          geoidx: { label: 'quadtree', sub: 'in memory, read-only', tags: [{ text: '× 6 replicas', icon: 'layers' }] },
        }),
        links: links([...placesLinks, 'sc', 'pb', 'bg']),
        flows: [{ route: ['dl', 'ls', ['sc', 'sg']], pick: 'weights', weights: [0.85, 0.15], rate: 3, back: true }, { route: ['sp'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Edits',
      chapter: 'tradeoff',
      title: 'Business edits: correct in the database, eventually in the index',
      body: [
        'An owner moves their shop across town. The places database is the source of truth and takes the write at once; the detail page shows the new address straight away.',
        'The index catches up later. Either the builder rebuilds the quadtree every few hours and replicas swap it in atomically, or a stream of changes (change data capture from the database) patches the index in place: add here, remove there. Most teams do both: patches for speed, rebuilds to repair drift. Search may show the old location for minutes, which the brief allowed. Record which index version each replica serves, so a stuck replica is visible.',
      ],
      callout: { kind: 'insight', text: 'Write path and read path do not need the same freshness. Saying "minutes" out loud bought us an index that is read-only and trivially replicated.' },
      changes: ['+ Owner edits go to places db', '+ Change stream patches the index', '+ Periodic full rebuild + atomic swap', '~ Index up to minutes behind'],
      metrics: { p99: 18, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents([...placesPath, 'builder', 'cache', 'owner'], {
          owner: { state: 'new' },
          builder: { tags: [{ text: 'patch + nightly rebuild', icon: 'refresh' }] },
          geoidx: { label: 'quadtree', sub: 'in memory, read-only', tags: [{ text: 'version 2026-12-30', icon: 'clock' }] },
        }),
        links: links([...placesLinks, 'sc', 'pb', 'bg', 'op']),
        flows: [searchFlow(2.5), { route: ['op'], kind: 'write', rate: 0.5 }, { route: ['pb', 'bg'], kind: 'slow', rate: 0.5 }],
      },
    },
    {
      short: 'Drivers',
      chapter: 'problem',
      title: 'Drivers move: the index cannot keep up',
      predict: {
        question: 'Should driver positions go into the places database and quadtree, updated on every GPS fix?',
        hint: '250,000 writes a second, each worthless after 30 seconds.',
      },
      body: [
        'Try it. Every GPS fix becomes a database write, 250,000 a second, each updating an indexed column, and every write must also reach the index. The places database was sized for under one write a second. The quadtree was built to be rebuilt every few hours, not changed 250,000 times a second.',
        'Durability is also the wrong goal. Nobody needs to know exactly where a driver was 40 seconds ago to dispatch a ride. A lost update is replaced by the next one 4 seconds later.',
      ],
      callout: { kind: 'warn', text: 'Do not let a write-heavy, short-lived dataset share storage with a read-heavy, long-lived one. Each will be tuned wrong for the other.' },
      changes: ['+ Drivers sending fixes every 4 s', '~ 250k writes/s aimed at places db', '~ Places db and index overloaded'],
      metrics: { p99: 400, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents(['diners', 'lb', 'search', 'geoidx', 'placesdb', 'drivers', 'locsvc'], {
          geoidx: { label: 'quadtree', sub: 'in memory, read-only', state: 'slow' },
          placesdb: { state: 'hot', load: 1, tags: [{ text: '250k writes/s', tone: 'red', icon: 'alert' }] },
          locsvc: { state: 'new' },
        }),
        links: { ...links(['dl', 'ls', 'sg', 'sp', 'dv']), lp: { from: 'locsvc', to: 'placesdb', via: [[-2, 1], [10, 1]], fail: 0.4 } },
        flows: [searchFlow(1.5), { route: ['dv', 'lp'], kind: 'msg', rate: 5 }],
      },
    },
    {
      short: 'In memory',
      chapter: 'technique',
      title: 'Drivers live in memory, keyed by cell',
      body: [
        'Keep driver positions in an **in-memory store keyed by cell**: for each cell, the drivers in it and when each was last seen, plus each driver\'s current cell. A GPS fix updates the timestamp; only when the driver **crosses into another cell** does it move between sets, and at city speeds most fixes stay in the same cell. A sweeper drops drivers not heard from for 30 seconds, so the store holds only who is online right now.',
        '"Drivers near this rider" reads the rider\'s cell and its neighbours from memory, then filters by distance and availability. Redis offers the same idea with its geo commands (`GEOADD`, `GEOSEARCH`), storing members in a sorted set scored by geohash. Positions also go to a stream for trip records and analytics, off the hot path, so the live store can stay ephemeral.',
      ],
      callout: { kind: 'insight', text: 'For data that is replaced every few seconds, freshness beats durability. Losing the store means 4 seconds of blindness while drivers report in again.' },
      changes: ['+ location-svc → in-memory cell store', '+ Move driver only on cell change', '+ 30 s TTL sweeps stale drivers', '+ History to a stream, async', '− Driver writes to places db'],
      metrics: { p99: 18, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents(['diners', 'lb', 'search', 'geoidx', 'placesdb', 'drivers', 'locsvc', 'locstore', 'stream'], {
          geoidx: { label: 'quadtree', sub: 'in memory, read-only' },
          locstore: { state: 'new', tags: [{ text: 'cell → drivers', icon: 'hash' }] },
          stream: { state: 'new' },
        }),
        links: links(['dl', 'ls', 'sg', 'sp', 'dv', 'vl', 'vs', 'sk']),
        flows: [searchFlow(2), { route: ['dv', 'vl'], kind: 'msg', rate: 4 }, { route: ['vs'], kind: 'msg', rate: 1.5 }, { route: ['sk'], rate: 1, back: true }],
      },
      go: {
        code: `type DriverIndex struct {
	mu    sync.RWMutex
	cells map[string]map[string]time.Time // cell → driver → last seen
	where map[string]string               // driver → current cell
}

// Update runs on every GPS fix; most fixes stay in the same cell.
func (x *DriverIndex) Update(id string, lat, lng float64, now time.Time) {
	cell := Geohash(lat, lng, 6)
	x.mu.Lock()
	defer x.mu.Unlock()
	if old, ok := x.where[id]; ok && old != cell {
		delete(x.cells[old], id) // crossed a boundary: move the driver
	}
	if x.cells[cell] == nil {
		x.cells[cell] = make(map[string]time.Time)
	}
	x.cells[cell][id] = now
	x.where[id] = cell
}`,
        caption: 'Readers of nearby cells take `RLock`. At 250,000 updates a second one mutex would be the bottleneck, so split the index into many shards by cell hash (or one process per city), each with its own lock.',
        lesson: 'l4-rwmutex',
      },
    },
    {
      short: 'Shard',
      chapter: 'technique',
      title: 'Sharding by region',
      body: [
        'Rides are local: a rider in Lisbon never needs a driver in Osaka. So shard the driver store **by city or region**: each shard holds only its own cells, updates stay inside one shard, and a busy city can get several shards split by cell range. Places split the same way when one machine is no longer enough: by region, or by ranges of cell ids so a dense city is divided across shards instead of landing on one.',
        'Searches near a shard border (or a big radius) touch two or three shards; the search service fans out in parallel and merges by distance. Deploy each region\'s shards in a data centre near it, so search latency is short and a failure in one region stays in that region.',
      ],
      callout: { kind: 'tip', text: 'Geography is a natural partition key when most queries are local. Watch the borders and the hot cities, not the average.' },
      changes: ['+ Index shards per region', '+ Driver store shards per city', '+ Fan-out at borders, merge by distance', '~ Shards placed near their region'],
      metrics: { p99: 20, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents(['diners', 'lb', 'search', 'geoidx', 'geo2', 'placesdb', 'drivers', 'locsvc', 'locstore'], {
          geoidx: { label: 'geo index: Europe', sub: 'cells of its region' },
          geo2: { state: 'new' },
          locstore: { label: 'driver cells: Lisbon', tags: [{ text: 'shard per city', icon: 'split' }] },
          search: { tags: [{ text: 'fan out at borders', icon: 'merge' }] },
        }),
        links: links(['dl', 'ls', 'sg', 'sg2', 'sp', 'dv', 'vl', 'sk']),
        flows: [{ route: ['dl', 'ls', ['sg', 'sg2']], pick: 'weights', weights: [0.7, 0.3], rate: 3, back: true }, { route: ['dv', 'vl'], kind: 'msg', rate: 3 }, { route: ['sk'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Run it',
      chapter: 'insight',
      title: 'Day two: privacy, abuse and what to watch',
      body: [
        '**Location is sensitive personal data.** Keep raw driver traces only as long as trips, safety and law require, then delete or coarsen them. Log cells, not exact coordinates. Show riders an approximate position for drivers that are not assigned to them, and restrict who inside the company can query traces, with an audit log.',
        '**Abuse.** Someone can scrape the whole places catalogue by searching a grid of points. Rate limit per client and cap results per query. Validate coordinates too: latitude outside ±90 or longitude outside ±180 should be a `400`, not a crash in the geohash code.',
        '**Watch:** search p99, the rate of zero-result searches (a broken shard looks like an empty map), the biggest cells and shards, index version per replica, GPS update lag, and the share of drivers about to expire. Page on the user-facing promises: search latency, and how old the driver positions are.',
      ],
      callout: { kind: 'warn', text: 'A bug that returns zero results raises no errors. Alert on unusual drops in result counts, not only on error rates.' },
      changes: ['+ Retention limits on location traces', '+ Approximate positions for strangers', '+ Rate limits against grid scraping', '+ Alerts: p99, zero results, GPS lag'],
      metrics: { p99: 20, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents(['diners', 'lb', 'search', 'cache', 'geoidx', 'placesdb', 'drivers', 'locsvc', 'locstore', 'stream'], {
          lb: { tags: [{ text: 'rate limit per client', tone: 'amber', icon: 'gauge' }] },
          stream: { tags: [{ text: 'retention limit', icon: 'shield' }] },
          locstore: { tags: [{ text: 'GPS lag 3 s', tone: 'green', icon: 'activity' }] },
        }),
        links: links(['dl', 'ls', 'sc', 'sg', 'sp', 'dv', 'vl', 'vs', 'sk']),
        flows: [searchFlow(2.5), { route: ['dv', 'vl'], kind: 'msg', rate: 3 }, { route: ['vs'], kind: 'msg', rate: 1 }, { route: ['sk'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished proximity service',
      body: [
        'Numbers split the brief in two. Places are read-heavy and nearly static: geohash cells turn two dimensions into one sortable key, neighbour cells and a distance filter fix the edges, a quadtree (or S2 / H3) adapts to density, and a read-only index runs in replicas with a cell-keyed cache, refreshed by change streams and rebuilds. Drivers are write-heavy and short-lived: an in-memory cell store with TTLs, sharded by city, with history streamed aside. Everything shards by geography, and location data is treated as the sensitive data it is.',
        'For the general rules behind splitting data by key, read **Sharding**.',
      ],
      metrics: { p99: 20, scanned: 400, locWrites: 250000 },
      scene: {
        entities: ents(['diners', 'lb', 'search', 'cache', 'geoidx', 'placesdb', 'builder', 'drivers', 'locsvc', 'locstore', 'stream']),
        links: links(['dl', 'ls', 'sc', 'sg', 'sp', 'pb', 'bg', 'dv', 'vl', 'vs', 'sk']),
        flows: [{ route: ['dl', 'ls', ['sc', 'sg']], pick: 'weights', weights: [0.85, 0.15], rate: 3, back: true }, { route: ['dv', 'vl'], kind: 'msg', rate: 3 }, { route: ['vs'], kind: 'msg', rate: 1 }, { route: ['pb', 'bg'], kind: 'slow', rate: 0.3 }],
      },
    },
  ],
  lessons: ['b8-design-ride-sharing', 'b3-db-indexes-btree', 'b5-scale-caching', 'b5-part-partition-keys', 'l4-rwmutex', 'b1-est-back-of-envelope'],
  goTakeaway:
    'In Go, the geospatial core is plain code over `float64`s: a 20-line geohash encoder, a haversine function from `math`, and `slices.SortFunc` with `cmp.Compare` to rank by distance. A read-only quadtree built at startup is shared by every handler goroutine without locks; a new build is published with an `atomic.Pointer`. Moving drivers live in maps of cell → driver behind `sync.RWMutex`, split into shards so 250,000 writes a second do not queue on one lock, with a `time.Ticker` goroutine sweeping stale entries. Search fans out to region shards with `errgroup` and a shared `context` deadline, and merges results by distance.',
  thinking: {
    model: 'Nearby search is a sorting trick: cut the map into cells so that close things sort close together, use cells to pick candidates, and use real distance to decide. Then ask, separately for each kind of data, how often it changes.',
    questions: [
      'How many items, how many searches, and how many writes per second for each kind of data?',
      'How fresh must each kind of data be: minutes, or seconds?',
      'What cell size fits the search radius, and how uneven is the density?',
      'What happens to a user standing on a cell edge?',
      'What is the natural partition key, and where are the borders and hot spots?',
      'Who could misuse location data, and how long do we keep it?',
    ],
    approach: [
      'Separate the data by change rate: static places versus moving drivers.',
      'Estimate memory for the searchable core; check whether it fits on one machine.',
      'Pick a cell scheme (geohash, quadtree, S2 or H3) and search a cell plus its neighbours.',
      'Filter candidates by true distance, widen the search if there are too few.',
      'Make the read path replicated and cached by cell; keep moving objects in memory with TTLs.',
      'Shard by geography, then add privacy limits, rate limits and result-count alerts.',
    ],
    rulesOfThumb: [
      'Cells choose candidates; a real distance check decides the answer.',
      'Cache by cell, never by raw coordinates.',
      'Short-lived, high-rate data belongs in memory with a TTL, not in the system of record.',
      'Geography is a good shard key when most queries are local; plan for borders and dense cities.',
    ],
    misconceptions: [
      { myth: 'Places with the same geohash prefix are close, so close places share a prefix.', reality: 'Only the first half is true. Points a few metres apart can differ from the first character, which is why you always search neighbouring cells.' },
      { myth: 'One location service can handle shops and drivers the same way.', reality: 'Shops are read constantly and change rarely; drivers are written constantly and expire in seconds. Each needs its own storage and freshness rules.' },
    ],
    models: ['read-write-ratio', 'estimate-first', 'where-is-the-state'],
  },
  modelNote: 'A conceptual model: counts, rates, cell sizes, hit rates and latencies are illustrative round numbers (cell sizes are at the equator), packet rates are slowed down so they can be followed, and real systems add ranking, filters and opening hours on top.',
}
