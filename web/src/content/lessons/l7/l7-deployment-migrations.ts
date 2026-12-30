import type { Lesson } from '../../../types/content.ts'
import { fence, md } from './md-l7d.ts'

const traceCode = `package main

import (
	"fmt"
	"hash/fnv"
)

func bucket(flag, userID string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(flag + ":" + userID))
	sum := h.Sum32()
	return sum % 100
}

func main() {
	percent := uint32(10)
	a := bucket("new-checkout", "alice")
	b := bucket("new-checkout", "bob")
	fmt.Println(a, a < percent)
	fmt.Println(b, b < percent)
}`

const fr = (vars: { name: string; type: string; value: string; changed?: boolean }[]) => [{ func: 'main', vars }]

export const lesson: Lesson = {
  id: 'l7-deployment-migrations',
  moduleId: 'l7-m28-deployment-strategies',
  title: 'Zero-downtime schema changes',
  minutes: 12,
  glossary: ['sd-expand-contract', 'sd-schema-migration', 'sd-feature-flag', 'sd-rolling-update'],
  objectives: [
    'Apply the expand/contract pattern so every schema change works with both old and new code',
    'Sequence migrations, deploys and backfills for a column rename without downtime',
    'Decouple deploy from release with feature flags and stable percentage rollouts',
    'Implement deterministic user bucketing with hash/fnv',
  ],
  skills: ['production', 'databases', 'backend'],
  intro: md(
    "During a rolling deploy, old and new versions of your service run at the same time against **the same database**. A migration that renames a column breaks whichever version expects the other name, and a rollback would break again in the opposite direction. Zero-downtime schema changes follow one rule: **every step must be compatible with the code running before and after it**.",
    "The pattern is **expand/contract** (also called parallel change): first *expand* the schema so it supports both old and new code, migrate the code and data in small deployable steps, and only at the end *contract* by removing what the old code needed. **Feature flags** complement it: they let you deploy code dark and switch behavior on gradually, for a stable percentage of users, independently of deploys.",
  ),
  analogy: md(
    "Moving a shop to a new address without closing: open the new shop (expand), forward deliveries to both, put a sign in the old shop window, move customers over gradually, and only close the old shop (contract) once nobody goes there anymore.",
  ),
  visual: {
    spec: {
      kind: 'exec',
      props: {
        title: 'Stable bucketing: the same user always lands in the same bucket',
        code: traceCode,
        steps: [
          { line: 16, note: 'The flag is rolled out to 10% of users.', frames: fr([{ name: 'percent', type: 'uint32', value: '10', changed: true }]) },
          {
            line: 10,
            note: '`bucket` hashes `"new-checkout:alice"` with FNV-1a (32-bit). Including the flag name means each flag samples a different set of users.',
            frames: [
              { func: 'main', vars: [{ name: 'percent', type: 'uint32', value: '10' }] },
              { func: 'bucket', vars: [
                { name: 'flag', type: 'string', value: '"new-checkout"' },
                { name: 'userID', type: 'string', value: '"alice"' },
              ] },
            ],
          },
          {
            line: 12,
            note: 'The hash is `192063302`; modulo 100 gives bucket **2**. The same input gives the same hash on every server, in every process, forever: no state to store or share.',
            frames: [
              { func: 'main', vars: [{ name: 'percent', type: 'uint32', value: '10' }] },
              { func: 'bucket', vars: [
                { name: 'flag', type: 'string', value: '"new-checkout"' },
                { name: 'userID', type: 'string', value: '"alice"' },
                { name: 'sum', type: 'uint32', value: '192063302', changed: true },
              ] },
            ],
          },
          {
            line: 18,
            note: 'Back in `main`, `a` is 2. Bob hashes to `1329349993`, bucket **93**.',
            frames: fr([
              { name: 'percent', type: 'uint32', value: '10' },
              { name: 'a', type: 'uint32', value: '2', changed: true },
              { name: 'b', type: 'uint32', value: '93', changed: true },
            ]),
          },
          {
            line: 19,
            note: 'Alice\'s bucket is below 10: she gets the new checkout, and will keep getting it at 25%, 50% and 100%.',
            frames: fr([
              { name: 'percent', type: 'uint32', value: '10' },
              { name: 'a', type: 'uint32', value: '2' },
              { name: 'b', type: 'uint32', value: '93' },
            ]),
            output: '2 true\n',
          },
          {
            line: 20,
            note: 'Bob (93) stays on the old checkout until the rollout passes 93%.',
            frames: fr([
              { name: 'percent', type: 'uint32', value: '10' },
              { name: 'a', type: 'uint32', value: '2' },
              { name: 'b', type: 'uint32', value: '93' },
            ]),
            output: '2 true\n93 false\n',
          },
        ],
      },
    },
    caption: md(
      "Hash values are the real FNV-1a results for these strings. Because the bucket depends only on flag name and user ID, every instance of every version makes the same decision, and raising the percentage only adds users: nobody flips back and forth between old and new behavior.",
    ),
  },
  internals: md(
    "### Expand/contract: renaming a column",
    "Goal: rename `users.name` to `users.full_name` with no downtime and a rollback possible at every step.",
    "1. **Expand (migration):** add `full_name`, nullable. Old code ignores it.\n2. **Deploy A:** write both `name` and `full_name`; keep reading `name`. Rolling back to the old code is safe: it still finds `name`.\n3. **Backfill:** copy `name` into `full_name` for existing rows, in batches (small transactions, rate limited, resumable) so you don't lock the table or flood replication.\n4. **Deploy B:** read `full_name` (behind a flag if you want a gradual switch); still write both. Rolling back to A is safe: `name` is still maintained.\n5. **Deploy C:** stop writing `name`.\n6. **Contract (migration):** drop `name`, once no running or rollback-target version uses it.",
    "Six steps instead of one `ALTER TABLE ... RENAME`, but each is small, reversible and invisible to users.",
    fence(`-- step 1: expand (cheap in PostgreSQL: adding a nullable column without a default is metadata-only)
ALTER TABLE users ADD COLUMN full_name text;

-- step 3: backfill in batches, repeated until 0 rows are updated
UPDATE users SET full_name = name
WHERE id IN (SELECT id FROM users
             WHERE full_name IS NULL AND name IS NOT NULL LIMIT 1000);

-- step 6: contract, releases later
ALTER TABLE users DROP COLUMN name;`, 'sql'),
    "### Dangerous operations",
    "Some DDL takes locks that block reads or writes for the duration: adding a column with a volatile default, changing a column type, adding a `NOT NULL` constraint that must scan the table, creating an index without `CONCURRENTLY` in PostgreSQL. Check your database's documentation for which operations lock, set a `lock_timeout` on migration sessions so a blocked migration fails instead of queueing every query behind it, and run migrations as a separate step from application start-up.",
    "### Deploy is not release",
    "A **deploy** puts code on servers; a **release** exposes behavior to users. Feature flags separate them: merge and deploy the new checkout disabled, enable it for the team, then 1%, 10%, 50%, 100%, and roll back by turning the flag off in seconds, without a deploy. Percentage rollouts must be **sticky**: hash a stable key (user ID, account ID) together with the flag name, as in the example, rather than calling `rand` per request.",
  ),
  deepDive: md(
    "### Flags have a cost",
    "Every flag doubles the number of code paths to test, and old flags become landmines. Give each release flag an owner and a removal date, remove it once the rollout is complete, and distinguish short-lived **release** flags from long-lived **operational** flags (kill switches, degradation toggles) and **permission** flags (plan entitlements).",
    "### Where flag state lives",
    "Simple setups read flags from configuration and reload on change; larger ones use a flag service (LaunchDarkly, Unleash, Flagsmith, or OpenFeature as a vendor-neutral API) with an SDK that caches rules locally, so evaluating a flag is an in-memory hash, not a network call. Decide what happens when the flag service is unreachable: usually fall back to the last known rules, or to the safe default (off).",
    "### Data migrations and messages",
    "The same expand/contract rule applies to everything shared between versions: JSON in caches, events on Kafka, protobuf messages. Add fields as optional first, make readers tolerate both shapes, switch writers, and remove the old shape last.",
  ),
  example: {
    runnable: true,
    code: `package main

import (
	"fmt"
	"hash/fnv"
)

// bucket maps a user to a stable number in [0, 100) for one flag.
// Hashing flag and user together gives each flag an independent
// sample of users.
func bucket(flag, userID string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(flag + ":" + userID))
	return h.Sum32() % 100
}

// enabled reports whether the flag is on for this user at a rollout
// percentage. Raising the percentage only ever adds users.
func enabled(flag, userID string, percent uint32) bool {
	return bucket(flag, userID) < percent
}

func main() {
	for _, u := range []string{"alice", "bob", "carol"} {
		fmt.Printf("%-5s new-checkout=%2d dark-mode=%2d\\n", u,
			bucket("new-checkout", u), bucket("dark-mode", u))
	}

	// Roll new-checkout out to 10%, then 50%, over 10,000 users.
	on10, on50, lost := 0, 0, 0
	for i := range 10_000 {
		u := fmt.Sprintf("user-%d", i)
		a, b := enabled("new-checkout", u, 10), enabled("new-checkout", u, 50)
		if a {
			on10++
		}
		if b {
			on50++
		}
		if a && !b {
			lost++ // would flip a user back to the old checkout
		}
	}
	fmt.Println("at 10%:", on10, "users; at 50%:", on50, "users; lost on ramp-up:", lost)
}`,
    expectedOutput: `alice new-checkout= 2 dark-mode=29
bob   new-checkout=93 dark-mode=38
carol new-checkout=99 dark-mode=40
at 10%: 1002 users; at 50%: 5002 users; lost on ramp-up: 0`,
  },
  walkthrough: [
    { lines: [8, 15], text: "`bucket` hashes `flag:user` with FNV-1a, a fast, stable, non-cryptographic hash from the standard library, and reduces it to 0–99. (Modulo adds a tiny bias, irrelevant at percent granularity.)" },
    { lines: [17, 21], text: "A user is in the rollout when their bucket is below the percentage. Since the bucket never changes, raising the percentage only adds users." },
    { lines: [23, 27], text: "Different flags give the same user different buckets (alice is 2 for `new-checkout` but 29 for `dark-mode`), so the first 10% of every experiment is not the same unlucky group." },
    { lines: [29, 44], text: "Over 10,000 users, 10% enables 1,002 and 50% enables 5,002: close to the target. `lost` counts users who were in at 10% but out at 50%: zero, by construction." },
  ],
  mistakes: [
    {
      title: 'Renaming a column in one migration',
      wrong: `ALTER TABLE users RENAME COLUMN name TO full_name;
-- deployed together with code that reads full_name`,
      right: `-- release 1: ADD COLUMN full_name; code writes both, reads name
-- backfill
-- release 2: code reads full_name, writes both
-- release 3: code stops writing name
-- release 4: DROP COLUMN name`,
      explanation: "During the rolling deploy, old pods query `name` and fail; if the migration runs first, every old pod fails until replaced, and rolling back the code doesn't help because the column is gone. Expand/contract keeps every intermediate state compatible with its neighbors.",
    },
    {
      title: 'Random per-request rollout',
      wrong: `if rand.IntN(100) < percent {
	return newCheckout(w, r)
}`,
      right: `if flag.Enabled(user.ID) { // stable hash of flag + user
	return newCheckout(w, r)
}`,
      explanation: "With `rand`, a user at 10% sees the new checkout on one request and the old on the next: a confusing experience, broken multi-step flows, and metrics you can't attribute. Hash a stable identifier instead.",
    },
    {
      title: 'Dropping the old column while a rollback target still needs it',
      explanation: "If release N stops using `name` and the same deploy drops it, rolling back to N-1 (which still reads `name`) fails. Contract only after the version that stopped using the column has been stable long enough that you will never roll back past it.",
    },
  ],
  bestPractices: [
    "Make every migration compatible with the code before and after it; expand first, contract last.",
    "Run migrations as a separate, observable step with lock timeouts; backfill in small resumable batches.",
    "Separate deploy from release with flags; ramp by percentage using a stable hash of flag name and user ID.",
    "Give release flags owners and removal dates; keep kill switches deliberately.",
    "Apply the same discipline to caches, events and API payloads shared between versions.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: 'You want to add a NOT NULL column `country` to a large, busy table. Which sequence is safe for a rolling deploy?',
      options: [
        'Add the column as NOT NULL with no default, then deploy code that writes it',
        'Add it nullable; deploy code that writes it; backfill; then add the NOT NULL constraint',
        'Deploy code that reads it, then add the column',
        'Add it and drop the old table in the same migration',
      ],
      answer: 1,
      explanation: "A NOT NULL column without a default fails for old code that doesn't set it (and can't be added to a table with existing rows at all). Expand nullable, write, backfill, then constrain. On a big PostgreSQL table, constrain without a long lock: add `CHECK (country IS NOT NULL) NOT VALID`, then `VALIDATE CONSTRAINT` (which does not block writes); PostgreSQL 12+ can then `SET NOT NULL` without rescanning.",
    },
    {
      kind: 'predict',
      prompt: 'Stable bucketing with hash/fnv. FNV-1a of "new-checkout:carol" mod 100 is 99. What does this print?',
      code: `package main

import (
	"fmt"
	"hash/fnv"
)

func bucket(key string) uint32 {
	h := fnv.New32a()
	h.Write([]byte(key))
	return h.Sum32() % 100
}

func main() {
	b := bucket("new-checkout:carol")
	fmt.Println(b < 50, b < 99, b < 100, bucket("new-checkout:carol") == b)
}`,
      answer: 'false false true true',
      explanation: "Carol's bucket is 99, so she is excluded at 50% and even at 99%, and included only at 100%. Hashing the same key again gives the same bucket: that stability is the whole point.",
    },
    {
      kind: 'mcq',
      prompt: 'What is the main benefit of separating deploy from release with a feature flag?',
      options: [
        'Deploys become faster',
        'Behavior can be enabled gradually and disabled in seconds without a new deploy or rollback',
        'Flags remove the need for tests',
        'Database migrations are no longer needed',
      ],
      answer: 1,
      explanation: "The code ships dark; turning it on (for 1%, 10%...) and off is a configuration change. Rolling back a feature no longer means rolling back every other change in the same deploy.",
    },
  ],
  exercises: [
    {
      id: 'l7-deployment-migrations-ex1',
      title: 'A percentage flag with allow list and kill switch',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Implement `(Flag).Enabled(userID string) bool`, checking in this order:",
        "1. If `Killed`, return `false` for everyone (the kill switch wins over everything).\n2. If `userID` is in `Allow`, return `true`.\n3. Otherwise compute the bucket: FNV-1a 32-bit (`hash/fnv`, `fnv.New32a`) of the string `Name + \":\" + userID`, modulo 100. Return `bucket < Percent`.",
        "The tests pin the exact hashing scheme, check that ramping from 10% to 50% only adds users, and check the allow list and kill switch.",
      ),
      starter: `package main

import "fmt"

type Flag struct {
	Name    string
	Percent int      // 0..100: share of users in the rollout
	Allow   []string // users who always get the feature (e.g. the team)
	Killed  bool     // kill switch: off for everyone, overrides everything
}

// Enabled reports whether the flag is on for userID.
func (f Flag) Enabled(userID string) bool {
	// TODO: kill switch, then allow list, then the hash bucket.
	return false
}

func main() {
	f := Flag{Name: "new-checkout", Percent: 10, Allow: []string{"bob"}}
	fmt.Println(f.Enabled("alice"), f.Enabled("bob"), f.Enabled("carol"))
	f.Killed = true
	fmt.Println(f.Enabled("alice"), f.Enabled("bob"))
}`,
      solution: `package main

import (
	"fmt"
	"hash/fnv"
	"slices"
)

type Flag struct {
	Name    string
	Percent int      // 0..100: share of users in the rollout
	Allow   []string // users who always get the feature (e.g. the team)
	Killed  bool     // kill switch: off for everyone, overrides everything
}

// Enabled reports whether the flag is on for userID.
func (f Flag) Enabled(userID string) bool {
	if f.Killed {
		return false
	}
	if slices.Contains(f.Allow, userID) {
		return true
	}
	h := fnv.New32a()
	h.Write([]byte(f.Name + ":" + userID))
	return int(h.Sum32()%100) < f.Percent
}

func main() {
	f := Flag{Name: "new-checkout", Percent: 10, Allow: []string{"bob"}}
	fmt.Println(f.Enabled("alice"), f.Enabled("bob"), f.Enabled("carol"))
	f.Killed = true
	fmt.Println(f.Enabled("alice"), f.Enabled("bob"))
}`,
      hints: [
        "`slices.Contains(f.Allow, userID)` checks the allow list.",
        "`h := fnv.New32a(); h.Write([]byte(f.Name + \":\" + userID)); h.Sum32() % 100`.",
        "Convert to `int` before comparing with `f.Percent`; with `Percent` 0 nobody is in, with 100 everybody is.",
      ],
      check: { type: 'test', testCode: `package main

import (
	"fmt"
	"testing"
)

func TestBuckets(t *testing.T) {
	// FNV-1a 32 of "<flag>:<user>" mod 100: alice=2, bob=93, carol=99 for
	// new-checkout, and alice=29 for dark-mode.
	cases := []struct {
		flag, user string
		bucket     int
	}{
		{"new-checkout", "alice", 2},
		{"new-checkout", "bob", 93},
		{"new-checkout", "carol", 99},
		{"dark-mode", "alice", 29},
	}
	for _, c := range cases {
		on := Flag{Name: c.flag, Percent: c.bucket + 1}
		off := Flag{Name: c.flag, Percent: c.bucket}
		if !on.Enabled(c.user) || off.Enabled(c.user) {
			t.Errorf("%s/%s should switch on exactly when Percent goes from %d to %d",
				c.flag, c.user, c.bucket, c.bucket+1)
		}
	}
}

func TestRollout(t *testing.T) {
	ten := Flag{Name: "new-checkout", Percent: 10}
	fifty := Flag{Name: "new-checkout", Percent: 50}
	none := Flag{Name: "new-checkout", Percent: 0}
	all := Flag{Name: "new-checkout", Percent: 100}
	n10 := 0
	for i := range 10_000 {
		u := fmt.Sprintf("user-%d", i)
		if ten.Enabled(u) {
			n10++
			if !fifty.Enabled(u) {
				t.Fatalf("%s is in the 10%% rollout but not the 50%% one: ramp-up must only add users", u)
			}
		}
		if none.Enabled(u) || !all.Enabled(u) {
			t.Fatalf("0%% must enable nobody and 100%% everybody (user %s)", u)
		}
	}
	if n10 < 900 || n10 > 1100 {
		t.Errorf("10%% rollout enabled %d of 10000 users, want about 1000", n10)
	}
}

func TestAllowAndKill(t *testing.T) {
	f := Flag{Name: "new-checkout", Percent: 0, Allow: []string{"bob"}}
	if !f.Enabled("bob") {
		t.Error("allow-listed user should get the feature even at 0%")
	}
	if f.Enabled("alice") {
		t.Error("alice is not allow-listed and Percent is 0")
	}
	f.Killed, f.Percent = true, 100
	if f.Enabled("bob") || f.Enabled("alice") {
		t.Error("the kill switch must turn the feature off for everyone, allow list included")
	}
}` },
      expectedOutputDescription: '`TestBuckets`, `TestRollout` and `TestAllowAndKill` pass; the program prints `true true false` then `false false`.',
    },
  ],
  summary: [
    'Old and new code share the database during a rollout; every schema step must work with both.',
    'Expand (add), migrate code and backfill in steps, contract (remove) last: each step stays reversible.',
    'Some DDL locks tables; use lock timeouts, batched backfills and separate migration steps.',
    'Feature flags separate deploy from release; percentage rollouts must hash a stable key with the flag name.',
    'Flags are debt: give release flags owners and removal dates.',
  ],
  furtherReading: [
    { title: 'Martin Fowler: Parallel Change (expand/contract)', url: 'https://martinfowler.com/bliki/ParallelChange.html', kind: 'blog' },
    { title: 'Martin Fowler / Pete Hodgson: Feature Toggles', url: 'https://martinfowler.com/articles/feature-toggles.html', kind: 'blog' },
    { title: 'hash/fnv package', url: 'https://pkg.go.dev/hash/fnv', kind: 'package' },
    { title: 'PostgreSQL: ALTER TABLE', url: 'https://www.postgresql.org/docs/current/sql-altertable.html', kind: 'official' },
    { title: 'OpenFeature', url: 'https://openfeature.dev/', kind: 'official' },
  ],
  thinking: {
    model:
      'During a rollout two versions of your code share one database, and a rollback means the older version must cope with whatever the newer one left behind. So a schema change is a sequence of small steps, each compatible with the code on both sides of it, never one big switch.',
    questions: [
      'Which code versions will run against this schema during the rollout, and during a rollback?',
      'Does this DDL take a lock that blocks reads or writes, and for how long on a table this size?',
      'Is the backfill batched and resumable, and does it compete with live traffic?',
      'Is the new behaviour released by the deploy itself, or by a flag?',
      'When is it finally safe to drop the old column, flag or code path?',
    ],
    approach: [
      'Write the change as expand, migrate, contract, and list which code version runs at each step.',
      'Expand first (add a nullable column or a new table), then deploy code that writes to both shapes.',
      'Backfill in batches under a lock timeout, then switch reads over, ideally behind a flag.',
      'Contract only once no rollback target needs the old shape.',
      'Remove the flag and the dual-write code when the rollout is complete.',
    ],
    rulesOfThumb: [
      'One migration, one purpose; never rename a column or change its type in place.',
      'Set a lock timeout on DDL so a blocked migration fails fast instead of queueing every query behind it.',
      'Bucket users by hashing a stable key together with the flag name, so rollouts are sticky and independent of each other.',
      'Every release flag gets an owner and a removal date.',
    ],
    misconceptions: [
      {
        myth: 'Migrations run before the deploy, so the code only has to match the new schema.',
        reality: 'Old pods keep running during and after the migration, so the schema must also work for the old code.',
      },
      {
        myth: 'Adding a column is always instant.',
        reality: 'In PostgreSQL, adding a nullable column without a volatile default is usually a quick metadata change, but it still needs a brief exclusive lock that can queue behind a long transaction, and other engines and defaults behave differently.',
      },
    ],
    models: ['data-outlives-code', 'reversible-decisions', 'invariants-first'],
  },
}
