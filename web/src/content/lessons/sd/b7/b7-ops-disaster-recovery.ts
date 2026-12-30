import type { Lesson } from '../../../../types/content.ts'
import type { ArchDesign } from '../../../../types/viz.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"fmt"
	"maps"
	"slices"
	"strings"
	"time"
)

// Record is one write-ahead log entry; LSN is its position in the log.
type Record struct {
	LSN int
	At  time.Time
	Op  string // "set", "delete" or "truncate"
	Key string
	Val string
}

// Snapshot is a base backup: the full state as of log position LSN.
type Snapshot struct {
	LSN  int
	At   time.Time
	Data map[string]string
}

func apply(db map[string]string, r Record) {
	switch r.Op {
	case "set":
		db[r.Key] = r.Val
	case "delete":
		delete(db, r.Key)
	case "truncate":
		clear(db)
	}
}

// Restore copies the base backup, then replays archived WAL up to target.
func Restore(base Snapshot, wal []Record, target time.Time) map[string]string {
	db := maps.Clone(base.Data)
	for _, r := range wal {
		if r.LSN > base.LSN && !r.At.After(target) {
			apply(db, r)
		}
	}
	return db
}

func show(label string, db map[string]string) {
	var parts []string
	for _, k := range slices.Sorted(maps.Keys(db)) {
		parts = append(parts, k+"="+db[k])
	}
	fmt.Printf("%-34s %d rows {%s}\\n", label, len(db), strings.Join(parts, " "))
}

func main() {
	day := time.Date(2026, 5, 4, 0, 0, 0, 0, time.UTC)
	at := func(h, m, s int) time.Time {
		return day.Add(time.Duration(h)*time.Hour + time.Duration(m)*time.Minute + time.Duration(s)*time.Second)
	}
	base := Snapshot{LSN: 100, At: at(2, 0, 0), Data: map[string]string{"alice": "50", "bob": "20"}}
	wal := []Record{
		{101, at(8, 15, 0), "set", "carol", "75"},
		{102, at(9, 3, 12), "set", "alice", "40"},
		{103, at(9, 30, 0), "set", "dave", "10"},
		{104, at(10, 5, 41), "delete", "bob", ""},
		{105, at(10, 42, 6), "set", "erin", "90"},
		{106, at(10, 42, 7), "truncate", "", ""}, // the mistake: TRUNCATE on production
		{107, at(10, 43, 0), "set", "frank", "5"},
	}

	// A streaming replica applies every record within milliseconds...
	replica := Restore(base, wal, at(23, 59, 59))
	show("replica (replication is not backup)", replica)

	// ...a nightly backup alone loses everything since 02:00...
	show("nightly backup only (RPO 8h42m)", base.Data)

	// ...point-in-time recovery stops one second before the mistake.
	target := at(10, 42, 6)
	restored := Restore(base, wal, target)
	show("PITR to 10:42:06", restored)

	// A restore test checks the result against an invariant, not just "it ran".
	want := map[string]string{"alice": "40", "carol": "75", "dave": "10", "erin": "90"}
	fmt.Println("restore test passed:", maps.Equal(restored, want))
	for _, r := range wal {
		if r.At.After(target) && r.Op != "truncate" {
			fmt.Printf("after the target, re-apply separately: LSN %d %s %s=%s\\n", r.LSN, r.Op, r.Key, r.Val)
		}
	}
}
`

const restoreStarter = `package main

import (
	"errors"
	"fmt"
	"time"
)

type Record struct {
	LSN int
	At  time.Time
	Op  string // "set", "delete" or "truncate"
	Key string
	Val string
}

type Snapshot struct {
	LSN  int
	At   time.Time
	Data map[string]string
}

var (
	ErrTooEarly = errors.New("target is before the base backup")
	ErrGap      = errors.New("WAL is missing records before the target")
)

// Restore returns the state at target: a copy of base.Data with every record
// after base.LSN and at or before target applied in LSN order.
func Restore(base Snapshot, wal []Record, target time.Time) (map[string]string, error) {
	// TODO: reject targets before base.At; sort a copy of wal by LSN; start from
	// a copy of base.Data; skip LSNs already in the base; stop after target;
	// return ErrGap if an LSN is missing before the target.
	return base.Data, nil
}

func main() {
	t0 := time.Date(2026, 5, 4, 2, 0, 0, 0, time.UTC)
	base := Snapshot{LSN: 10, At: t0, Data: map[string]string{"a": "1"}}
	db, err := Restore(base, []Record{{12, t0.Add(2 * time.Hour), "set", "c", "3"}, {11, t0.Add(time.Hour), "set", "b", "2"}}, t0.Add(90*time.Minute))
	fmt.Println(db, err)
}
`

const restoreSolution = `package main

import (
	"errors"
	"fmt"
	"maps"
	"slices"
	"time"
)

type Record struct {
	LSN int
	At  time.Time
	Op  string // "set", "delete" or "truncate"
	Key string
	Val string
}

type Snapshot struct {
	LSN  int
	At   time.Time
	Data map[string]string
}

var (
	ErrTooEarly = errors.New("target is before the base backup")
	ErrGap      = errors.New("WAL is missing records before the target")
)

// Restore returns the state at target: a copy of base.Data with every record
// after base.LSN and at or before target applied in LSN order.
func Restore(base Snapshot, wal []Record, target time.Time) (map[string]string, error) {
	if target.Before(base.At) {
		return nil, ErrTooEarly
	}
	recs := slices.Clone(wal)
	slices.SortFunc(recs, func(a, b Record) int { return a.LSN - b.LSN })
	db := maps.Clone(base.Data)
	if db == nil {
		db = map[string]string{}
	}
	next := base.LSN + 1
	for _, r := range recs {
		if r.LSN <= base.LSN {
			continue // already contained in the base backup
		}
		if r.At.After(target) {
			break
		}
		if r.LSN != next {
			return nil, ErrGap
		}
		next++
		switch r.Op {
		case "set":
			db[r.Key] = r.Val
		case "delete":
			delete(db, r.Key)
		case "truncate":
			clear(db)
		}
	}
	return db, nil
}

func main() {
	t0 := time.Date(2026, 5, 4, 2, 0, 0, 0, time.UTC)
	base := Snapshot{LSN: 10, At: t0, Data: map[string]string{"a": "1"}}
	db, err := Restore(base, []Record{{12, t0.Add(2 * time.Hour), "set", "c", "3"}, {11, t0.Add(time.Hour), "set", "b", "2"}}, t0.Add(90*time.Minute))
	fmt.Println(db, err)
}
`

const restoreTest = `package main

import (
	"errors"
	"maps"
	"testing"
	"time"
)

var t0 = time.Date(2026, 5, 4, 2, 0, 0, 0, time.UTC)

func at(min int) time.Time { return t0.Add(time.Duration(min) * time.Minute) }

func base() Snapshot {
	return Snapshot{LSN: 100, At: t0, Data: map[string]string{"alice": "50", "bob": "20"}}
}

var wal = []Record{
	{104, at(245), "delete", "bob", ""},
	{101, at(60), "set", "carol", "75"},
	{99, at(-30), "set", "alice", "0"}, // older than the base backup: already included
	{103, at(200), "set", "dave", "10"},
	{102, at(120), "set", "alice", "40"},
	{105, at(300), "truncate", "", ""},
	{106, at(301), "set", "frank", "5"},
}

func check(t *testing.T, target time.Time, want map[string]string) {
	t.Helper()
	b := base()
	got, err := Restore(b, wal, target)
	if err != nil || !maps.Equal(got, want) {
		t.Fatalf("Restore(target=%s) = %v, %v; want %v, nil", target.Format("15:04"), got, err, want)
	}
	if !maps.Equal(b.Data, map[string]string{"alice": "50", "bob": "20"}) {
		t.Fatal("Restore modified the base backup's data; clone it first")
	}
}

func TestPointInTime(t *testing.T) {
	check(t, at(0), map[string]string{"alice": "50", "bob": "20"})
	check(t, at(120), map[string]string{"alice": "40", "bob": "20", "carol": "75"}) // target is inclusive
	check(t, at(299), map[string]string{"alice": "40", "carol": "75", "dave": "10"})
	check(t, at(300), map[string]string{})
	check(t, at(400), map[string]string{"frank": "5"})
}

func TestTooEarly(t *testing.T) {
	if _, err := Restore(base(), wal, at(-1)); !errors.Is(err, ErrTooEarly) {
		t.Fatalf("target before the base backup: err = %v, want ErrTooEarly", err)
	}
}

func TestGap(t *testing.T) {
	missing := []Record{wal[1], wal[3], wal[4]} // 101, 103, 102: fine
	if _, err := Restore(base(), missing, at(210)); err != nil {
		t.Fatalf("contiguous 101..103: err = %v, want nil", err)
	}
	missing = []Record{wal[1], wal[3]} // 101, 103: record 102 is lost
	if _, err := Restore(base(), missing, at(210)); !errors.Is(err, ErrGap) {
		t.Fatalf("101 then 103: err = %v, want ErrGap", err)
	}
	if _, err := Restore(base(), missing, at(100)); err != nil {
		t.Fatalf("a gap after the target does not matter: err = %v, want nil", err)
	}
}
`

const planStarter = `package main

import (
	"fmt"
	"time"
)

// Plan is a simplified model of a database backup setup.
type Plan struct {
	FullBackupEvery time.Duration
	WALArchiveEvery time.Duration // 0 means no continuous WAL archiving
	RestoreTime     time.Duration // copy the base backup and start the database
	ReplaySpeed     float64       // WAL replays this many times faster than it was written
}

// WorstCase returns the worst-case data loss (RPO) and recovery time (RTO).
// RPO: the WAL archive interval with archiving, otherwise the full backup interval.
// RTO: RestoreTime, plus (with archiving) replaying up to one full backup
// interval of WAL at ReplaySpeed.
func WorstCase(p Plan) (rpo, rto time.Duration) {
	// TODO
	return 0, 0
}

// Meets reports whether the plan's worst case is within both objectives.
func Meets(p Plan, rpoTarget, rtoTarget time.Duration) bool {
	// TODO
	return false
}

func main() {
	p := Plan{FullBackupEvery: 24 * time.Hour, WALArchiveEvery: 5 * time.Minute, RestoreTime: 2 * time.Hour, ReplaySpeed: 12}
	fmt.Println(WorstCase(p))
	fmt.Println(Meets(p, 15*time.Minute, 4*time.Hour))
}
`

const planSolution = `package main

import (
	"fmt"
	"time"
)

// Plan is a simplified model of a database backup setup.
type Plan struct {
	FullBackupEvery time.Duration
	WALArchiveEvery time.Duration // 0 means no continuous WAL archiving
	RestoreTime     time.Duration // copy the base backup and start the database
	ReplaySpeed     float64       // WAL replays this many times faster than it was written
}

// WorstCase returns the worst-case data loss (RPO) and recovery time (RTO).
// RPO: the WAL archive interval with archiving, otherwise the full backup interval.
// RTO: RestoreTime, plus (with archiving) replaying up to one full backup
// interval of WAL at ReplaySpeed.
func WorstCase(p Plan) (rpo, rto time.Duration) {
	if p.WALArchiveEvery == 0 {
		return p.FullBackupEvery, p.RestoreTime
	}
	replay := time.Duration(float64(p.FullBackupEvery) / p.ReplaySpeed)
	return p.WALArchiveEvery, p.RestoreTime + replay
}

// Meets reports whether the plan's worst case is within both objectives.
func Meets(p Plan, rpoTarget, rtoTarget time.Duration) bool {
	rpo, rto := WorstCase(p)
	return rpo <= rpoTarget && rto <= rtoTarget
}

func main() {
	p := Plan{FullBackupEvery: 24 * time.Hour, WALArchiveEvery: 5 * time.Minute, RestoreTime: 2 * time.Hour, ReplaySpeed: 12}
	fmt.Println(WorstCase(p))
	fmt.Println(Meets(p, 15*time.Minute, 4*time.Hour))
}
`

const planTest = `package main

import (
	"testing"
	"time"
)

const day = 24 * time.Hour

func TestWorstCase(t *testing.T) {
	cases := []struct {
		name     string
		p        Plan
		rpo, rto time.Duration
	}{
		{"nightly dump only", Plan{FullBackupEvery: day, RestoreTime: 2 * time.Hour}, day, 2 * time.Hour},
		{"nightly + WAL every 5m", Plan{day, 5 * time.Minute, 2 * time.Hour, 12}, 5 * time.Minute, 4 * time.Hour},
		{"weekly + WAL every 1m", Plan{7 * day, time.Minute, time.Hour, 24}, time.Minute, 8 * time.Hour},
		{"hourly snapshots + WAL", Plan{time.Hour, 30 * time.Second, 10 * time.Minute, 6}, 30 * time.Second, 20 * time.Minute},
	}
	for _, c := range cases {
		rpo, rto := WorstCase(c.p)
		if rpo != c.rpo || rto != c.rto {
			t.Errorf("%s: WorstCase = %v, %v; want %v, %v", c.name, rpo, rto, c.rpo, c.rto)
		}
	}
}

func TestMeets(t *testing.T) {
	p := Plan{day, 5 * time.Minute, 2 * time.Hour, 12}
	if !Meets(p, 15*time.Minute, 4*time.Hour) {
		t.Error("worst case exactly at the RTO target should meet it")
	}
	if Meets(p, time.Minute, 4*time.Hour) {
		t.Error("5m RPO does not meet a 1m target")
	}
	if Meets(p, 15*time.Minute, 3*time.Hour) {
		t.Error("4h RTO does not meet a 3h target")
	}
	if Meets(Plan{FullBackupEvery: day, RestoreTime: time.Hour}, time.Hour, 2*time.Hour) {
		t.Error("a nightly dump cannot meet a 1h RPO")
	}
}
`

const drDesign: ArchDesign = {
  nodes: [
    { id: 'users', kind: 'client', label: 'Users', x: 70, y: 300 },
    { id: 'dns', kind: 'dns', label: 'DNS (failover record)', x: 210, y: 300 },
    { id: 'appA', kind: 'go-service', label: 'orders API (region A, active)', x: 400, y: 160, replicas: 3, config: { region: 'A' } },
    { id: 'dbA', kind: 'postgres', label: 'Postgres primary + sync replica', x: 620, y: 160, replicas: 2, config: { archive_mode: 'on' } },
    { id: 'appB', kind: 'go-service', label: 'orders API (region B, scaled down)', x: 400, y: 450, replicas: 1, config: { region: 'B' } },
    { id: 'dbB', kind: 'postgres', label: 'Postgres standby (async, region B)', x: 620, y: 450, config: { region: 'B' } },
    { id: 'bk', kind: 'object-storage', label: 'Backups: base + WAL (versioned, locked, region B)', x: 870, y: 300, config: { retention: '35 days', 'object lock': true } },
  ],
  edges: [
    { id: 'e1', from: 'users', to: 'dns', protocol: 'udp' },
    { id: 'e2', from: 'dns', to: 'appA', protocol: 'https' },
    { id: 'e3', from: 'appA', to: 'dbA', protocol: 'sql' },
    { id: 'e4', from: 'dbA', to: 'dbB', protocol: 'tcp', async: true, label: 'WAL streaming' },
    { id: 'e5', from: 'dbA', to: 'bk', protocol: 's3', async: true, label: 'base backups + WAL archive' },
    { id: 'e6', from: 'dns', to: 'appB', protocol: 'https', label: 'after failover' },
    { id: 'e7', from: 'appB', to: 'dbB', protocol: 'sql' },
  ],
  flows: [
    {
      id: 'f1',
      name: 'Normal operation',
      steps: [
        { edge: 'e1' },
        { edge: 'e2' },
        { edge: 'e3', note: 'Commits are durable in region A (synchronous replica in another zone).' },
        { edge: 'e4', note: 'The standby in region B lags by seconds: that lag is its RPO for a regional failover.' },
        { edge: 'e5', note: 'WAL segments are archived continuously; a base backup runs nightly. These protect against corruption and mistakes that replication would copy.' },
      ],
    },
    {
      id: 'f2',
      name: 'Region A lost: warm-standby failover',
      steps: [
        { edge: 'e1', note: 'The standby is promoted and region B scaled up, following the runbook.' },
        { edge: 'e6', note: 'DNS now points to region B; clients follow after the record TTL.' },
        { edge: 'e7', note: 'RTO = detection + decision + promotion + scale-up + DNS TTL.' },
      ],
    },
    {
      id: 'f3',
      name: 'Bad TRUNCATE: point-in-time restore',
      steps: [
        { edge: 'e4', note: 'The standby replays the TRUNCATE within seconds: it cannot help.' },
        { edge: 'e5', reverse: true, note: 'Restore last night’s base backup to a new instance and replay archived WAL up to one second before the mistake.' },
      ],
    },
  ],
}

export const lesson: Lesson = {
  id: 'b7-ops-disaster-recovery',
  moduleId: 'b7-m3-operations',
  title: 'Backups and disaster recovery',
  minutes: 14,
  glossary: ['sd-rpo', 'sd-rto', 'sd-pitr', 'sd-pilot-light', 'sd-warm-standby', 'sd-active-passive'],
  objectives: [
    'Define RTO and RPO and derive them from business impact, per system',
    'Explain why replication and redundancy are not backups, and what protects against which failure',
    'Combine base backups and continuous log archiving for point-in-time recovery',
    'Choose a DR strategy (backup and restore, pilot light, warm standby, active/active) by RTO, RPO and cost',
    'Test restores regularly and protect backups from the same failure (or attacker) as production',
  ],
  skills: ['reliability', 'databases'],
  intro: md(
    "Redundancy (replicas, multiple zones, failover) keeps a service running when a machine or a zone dies. It does nothing when the **data itself** goes wrong: a bad migration, a `DELETE` without a `WHERE`, a bug that corrupts records for a week, ransomware that encrypts everything it can reach. Every replica faithfully copies the damage. That is what **backups** are for, and **disaster recovery (DR)** is the plan for getting a service and its data back after something big is lost: a database, a region, an account.",
    "Two numbers drive every DR decision. **RPO** (recovery point objective): how much data, measured in time, you can afford to lose. **RTO** (recovery time objective): how long you can afford to be down while recovering. This lesson turns those into concrete mechanisms, and ends with the most important rule: a backup you have never restored is a hope, not a backup.",
  ),
  analogy: md(
    "A writer working on a novel. Saving to a second disk mirrored in real time (**replication**) helps if a disk dies, but if they delete a chapter, the mirror deletes it too. A nightly copy on a USB stick (**full backup**) brings the chapter back, minus today's work (**RPO** of up to a day). Keeping every keystroke since the last copy (**write-ahead log**) lets them rebuild the book as it was at 10:42 this morning, one second before the bad delete (**point-in-time recovery**). Keeping the USB stick at a friend's house protects against a fire (**off-site copy**). And none of it matters if the stick turns out to be unreadable on the day they need it (**untested restore**).",
  ),
  visual: {
    spec: { kind: 'arch', props: { design: drDesign, title: 'Backups and a warm standby in a second region', showValidation: false } },
    caption: md(
      "Model. Play the three flows. Streaming replication to a standby covers losing region A (small RPO, minutes of RTO). It does **not** cover the bad `TRUNCATE`, which reaches the standby within seconds; only the archived base backup plus WAL, stored in another region with versioning and object lock, can rewind to just before it.",
    ),
  },
  moreVisuals: [
    {
      spec: { kind: 'dblab', props: { scenario: 'replication' } },
      caption: md("Simulation (model). Write to the primary and watch the change reach the replicas. Any change, including a destructive one, propagates the same way: replication is for availability and read scaling, not for recovering from bad writes."),
    },
  ],
  internals: md(
    "### RPO and RTO",
    "- **RPO**: the maximum acceptable data loss, as a time window. Nightly backups only: up to 24 hours. Continuous log archiving every minute: about a minute. Synchronous replication: zero for the failures it covers.\n- **RTO**: the maximum acceptable time from disaster to service restored. It includes detection, the decision to invoke DR, provisioning, restoring data, replaying logs, verifying, and redirecting traffic.\n- Both are **business** decisions, set per system: losing an hour of analytics events may be fine; losing an hour of payments is not. Lower numbers cost more, usually a lot more.",
    "### What protects against what",
    "- Disk or machine failure: redundancy (RAID, replicas).\n- Zone or data-center loss: replicas in other zones, automatic failover.\n- Region loss: a copy in another region (standby, or backups to restore from).\n- **Logical damage** (bad deploy, operator mistake, application bug, corruption that spreads): **backups with history**, point-in-time recovery, soft deletes. Replication copies the damage.\n- **Malicious deletion** (compromised credentials, ransomware): backups the production credentials **cannot** delete or overwrite, ideally in another account, with immutability (object lock / WORM) and retention.",
    "The SRE book's data-integrity chapter puts it plainly: replication and redundancy are **not** recoverability, and \"no one really wants to make backups; what people really want are restores.\"",
    "### Backup types",
    "- **Logical** (e.g. `pg_dump`): portable SQL or archive format, works across versions, slow to restore for big databases.\n- **Physical** (file-level copy, `pg_basebackup`, volume snapshots): fast to restore to the same major version.\n- **Full, incremental, differential**: a full copy, changes since the last backup of any kind, or changes since the last full. Incrementals are cheap to take and slower to restore (a chain to replay).\n- **Continuous archiving**: ship the database's write-ahead log (WAL in PostgreSQL, binlog in MySQL) as it is produced. Base backup + WAL = **point-in-time recovery (PITR)**: restore the base, replay the log up to a chosen moment.",
    "### PITR in PostgreSQL (documented behaviour)",
    "Set `wal_level` to `replica` or higher, `archive_mode = on`, and an `archive_command` (or `archive_library`) that copies each completed WAL segment to safe storage. Take base backups with `pg_basebackup`. `archive_timeout` forces a segment switch at least that often, which bounds how old unarchived data can get on a quiet server, at the cost of more archive files. To recover, restore a base backup, provide a `restore_command`, and set a target such as `recovery_target_time`. Recovery can only reach points **after** the base backup was taken, and needs every WAL segment in between.",
  ),
  deepDive: md(
    "### The 3-2-1 rule and its modern form",
    "A widely used rule of thumb: keep **3** copies of the data, on **2** different kinds of storage, with **1** off-site. Cloud-era versions add that one copy should be **immutable or offline** (unreachable for a compromised production account) and that restores are verified.",
    "### Tiers of defence (SRE book)",
    "The SRE book's data-integrity chapter describes defence in depth: **soft deletion** first (cheap, fast to undo user and developer mistakes), then **backups** and their restore paths, then **replication** for availability, plus early detection (out-of-band data validation that finds corruption before it outlives your backup retention). It also notes that retention is a trade-off: corruption noticed after 60 days cannot be fixed from 30 days of backups.",
    "### Encryption and keys",
    "Encrypt backups at rest; then the keys become part of the backup. A backup encrypted with a KMS key that was deleted with the compromised account, or a key held only in the region that burned down, is unrecoverable. Back up key material (or use multi-region keys) under the same RPO and RTO thinking.",
  ),
  architecture: {
    spec: { kind: 'arch', props: { design: drDesign, title: 'DR building blocks' } },
    caption: md(
      "Model. The validator flags remaining single points of failure; DR asks a different question: for each **loss scenario** (instance, zone, region, data, account), which copy do you recover from, how old is it (RPO) and how long does recovery take (RTO)?",
    ),
  },
  tradeoffs: md(
    "### DR strategies (AWS whitepaper \"Disaster Recovery of Workloads on AWS\")",
    "- **Backup and restore**: back up data (and infrastructure as code) to another region; rebuild on disaster. Cheapest; RTO and RPO in hours.\n- **Pilot light**: data is replicated live to the recovery region and core infrastructure exists but is switched off or minimal; turn it on and scale up. RPO of minutes or less; RTO tens of minutes or more.\n- **Warm standby**: a smaller but fully working copy runs in the recovery region; scale it up and shift traffic. Minutes of RTO.\n- **Multi-site active/active**: every region serves traffic; losing one means shifting load. Near-zero RTO; RPO depends on how writes are replicated. The most expensive and complex, and it forces you to solve multi-region data consistency (see the B4 replication lessons).",
    "The whitepaper notes that a well-architected multi-AZ workload may need only backup and restore for the loss of a data center, and that pilot light, warm standby or active/active matter when the disaster is a whole region or regulation requires it. It also recommends failing over with **data-plane** operations only, since control planes may be impaired during a large event.",
    "### Backup frequency vs cost and restore time",
    "More frequent full backups cost storage and I/O but shorten restore (less log to replay); continuous archiving gives a small RPO cheaply but recovery time grows with the log since the last base backup. Snapshots restore fastest but may live in the same account and region as production.",
    "### Synchronous vs asynchronous replication for DR",
    "Synchronous replication to another region gives RPO zero but adds the inter-region round trip to every commit; asynchronous keeps writes fast and loses the last seconds on failover. Many systems replicate synchronously within a region and asynchronously across regions.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `replica (replication is not backup) 1 rows {frank=5}
nightly backup only (RPO 8h42m)    2 rows {alice=50 bob=20}
PITR to 10:42:06                   4 rows {alice=40 carol=75 dave=10 erin=90}
restore test passed: true
after the target, re-apply separately: LSN 107 set frank=5`,
  },
  walkthrough: [
    { lines: [11, 25], text: "Two kinds of backup data. A `Snapshot` is a base backup: the full state as of a log position (LSN). `Record`s are write-ahead log entries in LSN order, each with a commit time, which is what a time-based recovery target compares against." },
    { lines: [27, 47], text: "`Restore` is PITR in miniature: clone the base backup (never mutate the backup itself), then replay only the records **after** the base's LSN and **not after** the target time. Real PostgreSQL recovery does the same with `restore_command` and `recovery_target_time`." },
    { lines: [57, 71], text: "The day's history: a base backup at 02:00, normal writes, then at 10:42:07 someone runs a `TRUNCATE` against production, and the application keeps writing (`frank` at 10:43)." },
    { lines: [73, 75], text: "A streaming replica has applied everything, including the truncate: one row left. Promoting it would not help. This is the most common misunderstanding about replicas." },
    { lines: [77, 78], text: "Restoring only the nightly backup gets the data back as of 02:00 and loses 8 h 42 min of writes: the RPO of a once-a-day backup, realized." },
    { lines: [80, 83], text: "PITR to 10:42:06 gives the state one second before the mistake. Choosing the target precisely matters, which is why the commit time of the bad statement (from logs or audit tables) is the first thing to find." },
    { lines: [85, 93], text: "A restore test compares the result with known invariants (row counts, checksums, a canary record), not only \"the command exited 0\". Writes **after** the target are not in the restored copy: real recoveries restore to a new instance, then reconcile them (here `frank`) from the old one or from application logs." },
  ],
  failureExperiment: {
    spec: { kind: 'dblab', props: { scenario: 'replication' } },
    instructions: md(
      "**In the simulation:** write a few rows on the primary, then delete them. Check every replica: the deletion is there too. Now imagine you had only replicas.",
      "**In the Go example (real execution):**",
      "1. Delete record `103` (`dave`) from the WAL slice, as if one archived WAL segment were lost. The PITR result silently lacks `dave`. Real PostgreSQL recovery would stop at the gap instead; the exercise below makes your `Restore` do the same. Archive integrity checks matter.\n2. Change the target to `at(10, 42, 7)`. The restore now includes the truncate (the target is inclusive) and returns 0 rows. Pick the target from the evidence, and know whether your tool's target is inclusive (PostgreSQL has `recovery_target_inclusive`).\n3. Think it through: if the oldest base backup you still keep was taken at 11:00, no amount of WAL gets you back to 10:42, because recovery can only move forward from a base backup. Retention decides how far back a mistake can be undone, and corruption that goes unnoticed for longer than your retention cannot be repaired from backups.",
    ),
  },
  production: md(
    "### Restore testing",
    "- Automate a restore of the latest backup into an isolated environment on a schedule (daily or weekly), run validation queries, and alert if it fails or takes longer than the RTO allows. Record the measured restore time: that is your real RTO.\n- Run full DR exercises (fail over a region, restore from the off-site copy) at least once or twice a year; see the game days lesson.",
    "### Protecting backups",
    "- Store backups in a different account or project, with credentials production does not hold; enable versioning, object lock / retention, and MFA or multi-party approval for deletion.\n- Copy across regions; encrypt with keys that are themselves recoverable.\n- Monitor backup jobs: age of the newest backup and of the newest archived WAL segment, size trends, failures. A backup job that silently stopped three weeks ago is a classic discovery during an incident.",
    "### PostgreSQL settings (illustrative)",
    fence(`# postgresql.conf
wal_level = replica
archive_mode = on
archive_command = 'wal-archiver push %p'   # your tool; must return 0 only when the file is safely stored
archive_timeout = 60                       # bounds RPO on a quiet server

# recovery on a new instance (PostgreSQL 12+: settings in postgresql.conf plus a recovery.signal file)
restore_command = 'wal-archiver fetch %f %p'
recovery_target_time = '2026-05-04 10:42:06+00'`, 'ini'),
    "`wal-archiver` stands for whichever tool you use (pgBackRest, WAL-G, Barman and managed-service equivalents are common). The archive command must fail if the copy is not durable; PostgreSQL keeps retrying and holds the WAL until it succeeds.",
    "### Beyond the database",
    "DR covers everything needed to serve: object storage, queues, secrets, DNS, infrastructure definitions (keep them in code so a region can be rebuilt), container images, and the runbook itself (store it somewhere that survives the outage).",
  ),
  mistakes: [
    {
      title: 'Treating replicas as backups',
      explanation: "\"We have three replicas, we don't need backups.\" Replicas protect against hardware and zone failures. A bad migration, an application bug or a deleted table is replicated within seconds. You need backups with history (and PITR) in addition to replicas.",
    },
    {
      title: 'Never testing a restore',
      explanation: "Backups fail silently: the job stopped, the files are incomplete, the encryption key is gone, the restore needs a tool version nobody has, or it takes 30 hours when the RTO is 4. You find out only when you try. Schedule automated restores with validation, and measure how long they take.",
    },
    {
      title: 'Backups reachable with production credentials',
      explanation: "If the account that runs production can delete the backups, so can an attacker who compromises it, or a cleanup script with a bug. Ransomware operators look for backups first. Keep at least one copy in a separate account, immutable for its retention period.",
    },
    {
      title: 'Setting RPO and RTO without measuring',
      explanation: "A document says \"RTO 1 hour\" while the last measured restore took 6, and nobody has ever practised a region failover. Objectives must be backed by measured restore and failover times, and re-measured as data grows: restore time grows with database size.",
    },
  ],
  bestPractices: [
    "Set RPO and RTO per system from business impact, and design backups and failover to meet them with measured numbers.",
    "Use backups with history (base backups plus continuous log archiving for PITR) in addition to replication.",
    "Keep at least one copy off-site, in another account, immutable for its retention period, with recoverable encryption keys.",
    "Automate restore tests with validation queries and alert on backup age, archive lag and restore duration.",
    "Choose a DR strategy (backup and restore, pilot light, warm standby, active/active) per system by cost against RTO/RPO, and rehearse it.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "A developer accidentally runs `DELETE FROM orders` on production. The database has a synchronous replica in another zone and an asynchronous replica in another region. What recovers the data?",
      options: [
        'Promote the synchronous replica',
        'Promote the cross-region replica, since it lags',
        'Point-in-time recovery from a base backup plus archived WAL, to just before the DELETE',
        'Nothing: deletes are irreversible in PostgreSQL',
      ],
      answer: 2,
      explanation: "Both replicas apply the delete (the async one within seconds). Only backups with history can rewind. Relying on replication lag as a backup is a gamble measured in seconds.",
    },
    {
      kind: 'mcq',
      prompt: "A service takes a full backup every night and archives WAL every 5 minutes. What is its worst-case RPO for a logical-corruption event, assuming the archive is intact?",
      options: ['24 hours', 'About 5 minutes', 'Zero', 'It depends only on the restore time'],
      answer: 1,
      explanation: "With continuous archiving, you can recover up to the last archived WAL segment, so at most about one archive interval of writes is lost. The nightly full backup affects RTO (how much WAL to replay), not RPO.",
    },
    {
      kind: 'mcq',
      prompt: "Which DR strategy keeps a scaled-down but fully functional copy of the workload running in another region?",
      options: ['Backup and restore', 'Pilot light', 'Warm standby', 'Multi-site active/active'],
      answer: 2,
      explanation: "Warm standby runs a smaller working copy that can take traffic after scaling up. Pilot light keeps data replicated and core pieces provisioned but not serving; active/active serves traffic from every region.",
    },
    {
      kind: 'mcq',
      prompt: "What is the strongest evidence that you can meet a 4-hour RTO for your main database?",
      options: [
        'Backups have completed successfully every night for a year',
        'The cloud provider advertises 11 nines of durability for the backup storage',
        'An automated restore of last night’s backup into a fresh instance completes and passes validation in about 2 hours, every week',
        'The runbook says the RTO is 4 hours',
      ],
      answer: 2,
      explanation: "Only a measured, validated restore shows that the backup is usable and how long recovery takes. Successful backup jobs and durable storage say nothing about restore time or correctness.",
    },
  ],
  exercises: [
    {
      id: 'b7-dr-ex1',
      title: 'Point-in-time recovery with gap detection',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `Restore(base, wal, target)`:",
        "- Return `ErrTooEarly` if `target` is before `base.At`.\n- Start from a **copy** of `base.Data` (the backup must not change).\n- Apply records in **LSN order** (the slice may be unordered), skipping those with `LSN <= base.LSN`, and stopping at the first record whose time is **after** `target` (the target is inclusive).\n- Records must be contiguous from `base.LSN + 1`: if one is missing before the target, return `ErrGap` (a lost WAL segment makes the restore incorrect, so recovery must stop rather than silently skip it).\n- Ops: `set` (key = value), `delete` (key), `truncate` (remove everything).",
      ),
      starter: restoreStarter,
      solution: restoreSolution,
      hints: [
        "`slices.Clone` then `slices.SortFunc(recs, func(a, b Record) int { return a.LSN - b.LSN })`.",
        "`maps.Clone` copies the map; it returns nil for a nil map, so handle that.",
        "Keep `next := base.LSN + 1` and compare each applied record's LSN with it.",
      ],
      check: { type: 'test', testCode: restoreTest },
      expectedOutputDescription: "`go test` passes `TestPointInTime`, `TestTooEarly` and `TestGap`.",
    },
    {
      id: 'b7-dr-ex2',
      title: 'Does the backup plan meet RPO and RTO?',
      kind: 'complete',
      difficulty: 'easy',
      prompt: md(
        "A simplified model of a backup plan. Implement `WorstCase(p)` and `Meets(p, rpoTarget, rtoTarget)`:",
        "- Without WAL archiving (`WALArchiveEvery == 0`): RPO is the full-backup interval; RTO is `RestoreTime`.\n- With archiving: RPO is the archive interval; RTO is `RestoreTime` plus replaying up to one full-backup interval of WAL at `ReplaySpeed` times real time.\n- `Meets` is true when both worst cases are **within** (≤) the targets.",
        "This ignores detection and decision time, which a real RTO must include.",
      ),
      starter: planStarter,
      solution: planSolution,
      hints: ["Divide a `time.Duration` by a float with `time.Duration(float64(d) / speed)`.", "Handle the no-archiving case first."],
      check: { type: 'test', testCode: planTest },
      expectedOutputDescription: "`go test` passes `TestWorstCase` and `TestMeets`.",
    },
  ],
  realWorld: md(
    "- **Google SRE book**, \"Data Integrity: What You Read Is What You Wrote\": backups vs archives, defence in depth (soft deletion, backups, replication), the 24 combinations of failure modes, retention trade-offs, and the emphasis on restores over backups.\n- **AWS**, \"Disaster Recovery of Workloads on AWS\" whitepaper: the four strategies (backup and restore, pilot light, warm standby, multi-site active/active), RTO/RPO, and using data-plane operations for failover.\n- **PostgreSQL** documentation, \"Continuous Archiving and Point-in-Time Recovery (PITR)\": base backups, WAL archiving, `archive_timeout`, recovery targets. Managed databases (for example Amazon RDS and Cloud SQL) offer automated backups with point-in-time restore built on the same idea.\n- Public incident write-ups regularly feature the patterns in this lesson: an operator command run against the wrong environment, a replica that faithfully copied the mistake, and backups that turned out not to restore.",
  ),
  goConnection: {
    lessons: ['l5-postgresql', 'l5-database-sql-basics', 'l5-migrations', 'l7-deployment-migrations'],
    note: md(
      "Go services take part in DR mostly through discipline: schema migrations that are reversible or at least backwards-compatible (so a rollback does not need a restore), soft deletes (`deleted_at`) for user data, idempotent writes so replays and reconciliation after a restore are safe, and configuration (database DSNs, regions) read from the environment so the same binary can start in the recovery region. The example's `maps.Clone`, `slices.Sorted(maps.Keys(...))` and `clear` are standard library helpers from Go 1.21-1.23.",
    ),
  },
  summary: [
    'RPO is how much data you may lose, RTO how long you may be down; both are per-system business decisions.',
    'Replication and redundancy are not backups: they copy logical damage. Keep backups with history.',
    'Base backups plus continuous WAL archiving give point-in-time recovery; recovery needs every log segment since the base.',
    'DR strategies trade cost for RTO/RPO: backup and restore, pilot light, warm standby, active/active.',
    'Keep a copy off-site, in another account, immutable; test restores automatically and measure them.',
  ],
  furtherReading: [
    { title: 'Google SRE book: Data Integrity', url: 'https://sre.google/sre-book/data-integrity/', kind: 'book' },
    { title: 'PostgreSQL: Continuous Archiving and Point-in-Time Recovery', url: 'https://www.postgresql.org/docs/current/continuous-archiving.html', kind: 'official' },
    { title: 'AWS: Disaster recovery options in the cloud', url: 'https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-options-in-the-cloud.html', kind: 'official' },
    { title: 'AWS Well-Architected: Reliability pillar', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html', kind: 'official' },
  ],
  thinking: {
    model:
      'A backup is not a file you have; it is a restore you have done. Plan backwards from two numbers the business chose, how much data you may lose and how long you may be down, and prove you can meet them by restoring on a schedule.',
    questions: [
      'What RPO and RTO did the business agree for this system?',
      'Would a bad migration or deletion also be copied to every replica?',
      'Where are the backups, and can the same credentials that run production delete them?',
      'When did we last restore, how long did it take, and was the data correct?',
      'Do we have every log segment needed for point-in-time recovery since the last base backup?',
    ],
    approach: [
      'Agree RPO and RTO per system with the business, based on the cost of loss and downtime.',
      'Choose a DR strategy that meets them at acceptable cost: backup and restore, pilot light, warm standby or active-active.',
      'Take base backups plus continuous WAL archiving for point-in-time recovery.',
      'Store copies off-site, in a separate account, immutable or write-once.',
      'Automate restore tests, measure their duration and data loss, and compare against RPO and RTO.',
    ],
    rulesOfThumb: [
      'Replicas protect against hardware failure, not against your own mistakes.',
      'If production credentials can delete the backups, an attacker can too.',
      'RTO is measured, not promised; time a real restore.',
      'Cheaper DR strategies mean longer recovery; pick knowingly.',
    ],
    misconceptions: [
      {
        myth: 'Replication is a backup.',
        reality: 'Replication copies deletes and corruption almost instantly; backups keep history.',
      },
      {
        myth: 'Daily snapshots mean we can lose at most a day.',
        reality: 'Only if restores work; untested backups often turn out incomplete or too slow.',
      },
    ],
    models: ['data-outlives-code', 'what-if-it-fails', 'think-like-an-attacker'],
  },
}
