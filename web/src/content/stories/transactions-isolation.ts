import type { SceneEntity, SceneLink, SceneTag, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// A Go wallet API. Two handler goroutines (g1, g2) hit the same PostgreSQL wallets table at
// the same moment. Ids stay stable so locks, waits and tags animate between steps.
const api = (extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'server', x: 4, y: -9, label: 'Wallet API', sub: 'Go · database/sql', go: 'http.Server', load: 0.4, ...extra,
})
const handler = (side: 1 | 2, sub: string, tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'goroutine', x: side === 1 ? -6 : 1, y: side === 1 ? -5 : 1, label: `Request ${side}`, sub, go: 'goroutine', tags, ...extra,
})
const wallets = (tags: SceneTag[] = [], extra: Partial<SceneEntity> = {}): SceneEntity => ({
  kind: 'db', x: -10, y: 5, label: 'wallets', sub: 'PostgreSQL', tags, ...extra,
})
const wal = (extra: Partial<SceneEntity> = {}): SceneEntity => ({ kind: 'log', x: -3, y: 9, label: 'WAL', sub: 'write-ahead log', ...extra })
const links = (extra: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> => ({
  a1: { from: 'api', to: 'g1' },
  a2: { from: 'api', to: 'g2' },
  d1: { from: 'g1', to: 'db', ...extra.d1 },
  d2: { from: 'g2', to: 'db', ...extra.d2 },
  dw: { from: 'db', to: 'wal' },
})
const both = (kind: 'req' | 'write' = 'write', rate = 0.9) => [
  { route: ['a1', 'd1'], kind, rate, back: true },
  { route: ['a2', 'd2'], kind, rate, back: true },
]

export const story: Story = {
  id: 'transactions-isolation',
  part: 'data',
  title: 'Transactions & Isolation',
  summary: 'All-or-nothing changes, the anomalies between concurrent ones, and locks that stop double booking.',
  minutes: 13,
  level: 'intermediate',
  metrics: [
    { id: 'wrong', label: 'Wrong outcomes', unit: 'count', good: 'low' },
    { id: 'waitMs', label: 'Lock wait', unit: 'ms', good: 'low' },
    { id: 'retries', label: 'Retried transactions', unit: 'pct', good: 'low' },
    { id: 'tps', label: 'Transactions', unit: 'rps', good: 'high' },
  ],
  legend: [
    { kind: 'req', label: 'read' },
    'res',
    'write',
    { kind: 'slow', label: 'waiting for a lock' },
    'retry',
    'fail',
  ],
  goals: [
    { text: 'What ACID promises, and what it does not', step: 0 },
    { text: 'How two correct requests cause a lost update', step: 1 },
    { text: 'Atomic updates, constraints and SELECT … FOR UPDATE', step: 3 },
    { text: 'Optimistic concurrency and the isolation levels', step: 5 },
    { text: 'Write skew, phantoms and deadlocks', step: 7 },
    { text: 'Phantoms, and constraints as the last line of defence', step: 8 },
    { text: 'Short transactions, holds that expire and timeouts that protect the database', step: 10 },
  ],
  steps: [
    {
      short: 'ACID',
      chapter: 'setup',
      title: 'All or nothing',
      body: [
        'Our Go wallet API moves money: take ₹300 from Asha\'s wallet, add ₹300 to the shop\'s. Both updates run inside one **transaction**: `BEGIN`, two `UPDATE`s, `COMMIT`.',
        '**ACID** names the promises. *Atomic*: both changes happen or neither does, even if the process dies in between. *Consistent*: constraints hold before and after. *Isolated*: concurrent transactions do not trip over each other (how much is a setting). *Durable*: once `COMMIT` returns, the change is in the write-ahead log on disk.',
      ],
      callout: { kind: 'insight', text: 'Atomicity is about crashes. Isolation is about concurrency. This story is mostly about the second, which is where bugs hide.' },
      metrics: { wrong: 0, waitMs: 0, retries: 0, tps: 800 },
      scene: {
        entities: { api: api(), g1: handler(1, 'transfer ₹300'), g2: handler(2, 'idle', [], { state: 'off' }), db: wallets([{ text: 'Asha ₹500', icon: 'database' }]), wal: wal() },
        links: links({ d2: { style: 'off' } }),
        flows: [{ route: ['a1', 'd1', 'dw'], kind: 'write', rate: 1, back: true }],
      },
    },
    {
      short: 'Lost update',
      chapter: 'problem',
      title: 'Two spends, one balance',
      body: [
        'Asha has ₹500 and taps "pay ₹300" on her phone and her laptop at the same instant. Each request reads the balance (₹500), checks it is enough, computes ₹200 in Go and writes it back.',
        'Both succeed. The balance ends at ₹200, but ₹600 left the wallet. The second write silently replaced the first: a **lost update**. Each request alone was correct; the bug only exists when they overlap.',
      ],
      callout: { kind: 'warn', text: 'Races like this almost never show up in tests and show up reliably at peak traffic, when overlap is most likely.' },
      changes: ['+ Second request, same wallet', '~ Both read ₹500', '~ Both write ₹200', '~ ₹600 spent from ₹500'],
      metrics: { wrong: 1, waitMs: 0, retries: 0, tps: 800 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'pay ₹300', [{ text: 'read 500 → write 200', tone: 'amber' }]),
          g2: handler(2, 'pay ₹300', [{ text: 'read 500 → write 200', tone: 'amber' }]),
          db: wallets([{ text: '₹200 · ₹600 spent', tone: 'red', icon: 'alert' }], { state: 'hot' }),
          wal: wal(),
        },
        links: links(),
        flows: [...both('req', 0.7), ...both('write', 0.7)],
      },
    },
    {
      short: 'Not enough',
      chapter: 'insight',
      title: 'A transaction alone does not fix it',
      predict: {
        question: 'Wrap each request\'s read and write in BEGIN … COMMIT at PostgreSQL\'s default level. Is the double spend fixed?',
        hint: 'At READ COMMITTED, what does each SELECT see?',
      },
      body: [
        'Wrapping the read and the write in `BEGIN … COMMIT` changes nothing here. **PostgreSQL\'s default level is READ COMMITTED**: each statement sees data committed before *that statement* began. Both `SELECT`s still see ₹500; the second `UPDATE` waits for the first to commit, then overwrites it with the ₹200 computed in Go.',
        'Isolation levels are defined by which **anomalies** they allow: *dirty reads* (seeing uncommitted data), *non-repeatable reads* (a row changes between two reads), *lost updates*, *write skew* and *phantoms* (rows appearing in a repeated query).',
      ],
      callout: { kind: 'tip', text: 'Know your database\'s default. PostgreSQL and SQL Server: READ COMMITTED. MySQL InnoDB: REPEATABLE READ.' },
      changes: ['+ BEGIN … COMMIT around each request', '~ Second UPDATE briefly waits', '~ Still ₹600 spent'],
      metrics: { wrong: 1, waitMs: 4, retries: 0, tps: 800 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'BEGIN · pay ₹300', [{ text: 'saw ₹500', tone: 'amber' }]),
          g2: handler(2, 'BEGIN · pay ₹300', [{ text: 'saw ₹500', tone: 'amber' }]),
          db: wallets([{ text: 'read committed', tone: 'blue', icon: 'layers' }, { text: '₹600 spent', tone: 'red', icon: 'alert' }], { state: 'hot' }),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true }, { route: ['a2', 'd2'], kind: 'slow', rate: 0.6, back: true }],
      },
    },
    {
      short: 'Atomic',
      chapter: 'solution',
      title: 'Check and change in one statement',
      predict: {
        question: 'Both requests send `UPDATE … SET balance = balance - 300 WHERE id = 42 AND balance >= 300`. How many rows does the second one change?',
        hint: 'It waits for the first to commit, then re-checks its WHERE.',
      },
      body: [
        'Let the database do the check and the change together: `UPDATE wallets SET balance = balance - 300 WHERE id = 42 AND balance >= 300`. There is no gap between reading and writing for anyone to slip into.',
        'Request 2 waits for Request 1\'s row lock. When it gets the row, PostgreSQL re-checks the `WHERE` against the new balance, ₹200, finds no match and updates **0 rows**. Go sees `RowsAffected() == 0` and answers "insufficient funds".',
      ],
      callout: { kind: 'tip', text: 'Add `CHECK (balance >= 0)` to the table as well. Code changes; a constraint keeps rejecting bad states even when someone forgets the `WHERE`.' },
      changes: ['~ Read-modify-write → one conditional UPDATE', '+ CHECK (balance >= 0)', '~ Request 2: 0 rows, refused'],
      metrics: { wrong: 0, waitMs: 3, retries: 0, tps: 800 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'pay ₹300', [{ text: '1 row ✓', tone: 'green', icon: 'check' }]),
          g2: handler(2, 'pay ₹300', [{ text: '0 rows · refused', tone: 'gray', icon: 'ban' }]),
          db: wallets([{ text: '₹200', tone: 'green', icon: 'check' }, { text: 'CHECK balance ≥ 0', tone: 'violet', icon: 'shield' }]),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true }, { route: ['a2', 'd2'], kind: 'fail', rate: 0.6 }],
      },
      go: {
        code: `var ErrInsufficientFunds = errors.New("insufficient funds")

func spend(ctx context.Context, db *sql.DB, walletID, amount int64) error {
	res, err := db.ExecContext(ctx,
		\`UPDATE wallets SET balance = balance - $1
		 WHERE id = $2 AND balance >= $1\`, amount, walletID)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		return ErrInsufficientFunds
	}
	return nil
}`,
        caption: 'The `WHERE` clause is the business rule. `RowsAffected` tells Go whether the rule held, with no lock held across round trips.',
        lesson: 'l5-transactions',
      },
    },
    {
      short: 'FOR UPDATE',
      chapter: 'technique',
      title: 'Lock the row while you decide',
      body: [
        'Sometimes the decision needs Go code: a daily limit, a fraud score, rows from other tables. Then lock the row as you read it: `SELECT balance FROM wallets WHERE id = 42 FOR UPDATE`.',
        'Request 2\'s `SELECT … FOR UPDATE` now **waits** until Request 1 commits, then reads ₹200, not ₹500. The check runs on fresh data, so the decision is correct.',
      ],
      callout: { kind: 'warn', text: 'Row locks are held until COMMIT or ROLLBACK. Never wait for a user, a payment API or anything slow while holding one.' },
      changes: ['+ SELECT … FOR UPDATE', '~ Request 2 waits for the row lock', '~ Request 2 reads ₹200 and refuses'],
      metrics: { wrong: 0, waitMs: 12, retries: 0, tps: 650 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'holds row lock', [{ text: 'decide · commit', tone: 'green', icon: 'lock' }]),
          g2: handler(2, 'waiting', [{ text: 'blocked on row 42', tone: 'amber', icon: 'hourglass' }], { state: 'slow' }),
          db: wallets([{ text: 'row 42 locked', tone: 'violet', icon: 'lock' }]),
          wal: wal(),
        },
        links: links({ d2: { style: 'dashed' } }),
        flows: [{ route: ['a1', 'd1'], kind: 'write', rate: 0.9, back: true }, { route: ['a2', 'd2'], kind: 'slow', rate: 0.5, speed: 0.4 }],
      },
      go: {
        code: `tx, err := db.BeginTx(ctx, nil)
if err != nil {
	return err
}
defer tx.Rollback() // a no-op once Commit succeeds

var balance int64
err = tx.QueryRowContext(ctx,
	\`SELECT balance FROM wallets WHERE id = $1 FOR UPDATE\`, walletID).Scan(&balance)
if err != nil {
	return err
}
if err := rules.Allow(balance, amount); err != nil {
	return err // daily limit, fraud score...
}
_, err = tx.ExecContext(ctx,
	\`UPDATE wallets SET balance = $1 WHERE id = $2\`, balance-amount, walletID)
if err != nil {
	return err
}
return tx.Commit()`,
        caption: 'Everything between `BeginTx` and `Commit` uses `tx`, not `db`. `defer tx.Rollback()` releases the lock on every early return.',
        lesson: 'b3-db-mvcc-locking',
      },
    },
    {
      short: 'Versions',
      chapter: 'technique',
      title: 'Optimistic: check a version number',
      body: [
        'Family wallets have spending rules that a parent edits in a form for several minutes. Holding a lock that long would block everyone. Instead, each row carries a `version`.',
        'Save with `UPDATE … SET rules = $1, version = version + 1 WHERE id = $2 AND version = $3`. If someone else saved first, the version moved on, **0 rows** match, and Go reloads and asks the user to merge. No one waits; conflicts cost a retry.',
      ],
      callout: { kind: 'tip', text: 'Optimistic locking suits rare conflicts and long edits. Pessimistic locking (FOR UPDATE) suits hot rows and short decisions.' },
      changes: ['+ version column', '~ Request 1 saves v7 → v8', '~ Request 2 has stale v7: reload and retry'],
      metrics: { wrong: 0, waitMs: 0, retries: 2, tps: 780 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'save rules (v7)', [{ text: 'v7 → v8 ✓', tone: 'green', icon: 'check' }]),
          g2: handler(2, 'save rules (v7)', [{ text: 'v7 stale · retry', tone: 'amber', icon: 'refresh' }]),
          db: wallets([{ text: 'version 8', tone: 'blue', icon: 'hash' }]),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true }, { route: ['a2', 'd2'], kind: 'retry', rate: 0.6, back: true }],
      },
    },
    {
      short: 'Levels',
      chapter: 'technique',
      title: 'The isolation levels, in PostgreSQL',
      body: [
        '**READ COMMITTED** (default): no dirty reads; lost updates and write skew are possible. **REPEATABLE READ**: the whole transaction reads one snapshot; if it tries to update a row someone else changed since, PostgreSQL aborts it with SQLSTATE `40001`. **SERIALIZABLE**: the result must equal *some* one-at-a-time order; PostgreSQL watches for dangerous patterns and aborts one transaction with `40001`.',
        'PostgreSQL accepts READ UNCOMMITTED but treats it as READ COMMITTED. In PostgreSQL, stronger levels mostly do not add waiting; they add **retries**. Your code must be ready to run the whole transaction again.',
      ],
      callout: { kind: 'insight', text: 'The "I" in ACID is a dial, not a switch. These behaviours are PostgreSQL\'s documented ones; other databases use the same names for somewhat different guarantees.' },
      changes: ['~ Some transactions run at stronger levels', '+ Serialization failures (40001)', '~ Retried 2% → 3%'],
      metrics: { wrong: 0, waitMs: 2, retries: 3, tps: 700 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'REPEATABLE READ', [{ text: 'snapshot', tone: 'blue', icon: 'layers' }]),
          g2: handler(2, 'SERIALIZABLE', [{ text: '40001 · retry', tone: 'amber', icon: 'refresh' }]),
          db: wallets([{ text: 'default: read committed', tone: 'blue', icon: 'layers' }]),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true }, { route: ['a2', 'd2'], kind: 'retry', rate: 0.6, back: true }],
      },
    },
    {
      short: 'Write skew',
      chapter: 'case',
      title: 'Case: the last admin leaves twice',
      body: [
        'A family wallet must always keep at least one admin. Two admins each remove themselves at the same moment. Each transaction counts admins (2, fine) and updates *its own* row. They change different rows, so even REPEATABLE READ sees no conflict. Both commit: **zero admins**. That is **write skew**.',
        'Fixes: run it SERIALIZABLE and retry on `40001`, or lock the rows you *read* (every admin row of this wallet) with `FOR UPDATE` before deciding. Either way the second transaction sees the first one\'s change and refuses.',
      ],
      callout: { kind: 'warn', text: 'Write skew breaks rules that span rows. Row locks on the rows you write do not help; you must protect the rows you read.' },
      changes: ['~ Two admins leave at once', '~ Each counts 2 admins', '~ Wallet left with 0 admins'],
      metrics: { wrong: 1, waitMs: 0, retries: 3, tps: 700 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'Ravi leaves', [{ text: 'counted 2 admins', tone: 'amber', icon: 'users' }]),
          g2: handler(2, 'Meera leaves', [{ text: 'counted 2 admins', tone: 'amber', icon: 'users' }]),
          db: wallets([{ text: 'admins: 0', tone: 'red', icon: 'alert' }], { state: 'hot', label: 'wallet_members' }),
          wal: wal(),
        },
        links: links(),
        flows: [...both('req', 0.6), ...both('write', 0.6)],
      },
      go: {
        code: `func inSerializable(ctx context.Context, db *sql.DB, fn func(*sql.Tx) error) error {
	opts := &sql.TxOptions{Isolation: sql.LevelSerializable}
	for attempt := 0; attempt < 5; attempt++ {
		tx, err := db.BeginTx(ctx, opts)
		if err != nil {
			return err
		}
		if err = fn(tx); err == nil {
			err = tx.Commit()
		}
		if err == nil {
			return nil
		}
		tx.Rollback()
		var se interface{ SQLState() string }
		if !errors.As(err, &se) || se.SQLState() != "40001" {
			return err
		}
	}
	return errors.New("gave up after 5 serialization failures")
}`,
        caption: 'Drivers such as pgx expose the SQLSTATE through a `SQLState()` method. Retry the *whole* function, re-reading everything, on `40001` (and on deadlock, `40P01`).',
        lesson: 'l5-isolation',
      },
    },
    {
      short: 'Phantom',
      chapter: 'case',
      title: 'Case: locking a row that is not there',
      predict: {
        question: 'Both requests run `SELECT … FROM redemptions WHERE voucher = \'DIWALI\' AND user_id = 7 FOR UPDATE` and find nothing. What did FOR UPDATE lock?',
        hint: 'A row lock needs a row.',
      },
      body: [
        'Each user may redeem the ₹100 welcome voucher once. The handler checks for an existing redemption, finds none and inserts one. Two taps arrive together; both checks find nothing, and `FOR UPDATE` locks nothing because there is no row yet. Both insert. The row that appears between someone\'s check and their write is a **phantom**, and the voucher pays out twice.',
        'Let the database enforce the rule: `UNIQUE (voucher, user_id)` on redemptions, and write `INSERT … ON CONFLICT DO NOTHING`. The second insert affects 0 rows and Go answers "already redeemed". Other options: lock a row that *does* exist (the user\'s wallet row) before checking, or run SERIALIZABLE and retry.',
        'Treat constraints as the **last line of defence**: `UNIQUE`, `FOREIGN KEY`, `CHECK (balance >= 0)`, `NOT NULL`. Application code changes every week, a new code path forgets the lock, a backfill script skips the API. The constraint still refuses the bad row. Add them with care on big tables: building a unique index can lock or slow writes, so use `CREATE UNIQUE INDEX CONCURRENTLY` and clean duplicates first.',
      ],
      callout: { kind: 'insight', text: 'If a rule must never break, write it where every writer must pass: in the schema. Code-level checks are for friendly error messages.' },
      changes: ['+ UNIQUE (voucher, user_id)', '~ INSERT … ON CONFLICT DO NOTHING', '~ Second redemption: 0 rows, refused'],
      metrics: { wrong: 0, waitMs: 1, retries: 3, tps: 700 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'redeem DIWALI', [{ text: '1 row ✓', tone: 'green', icon: 'check' }]),
          g2: handler(2, 'redeem DIWALI', [{ text: 'conflict · 0 rows', tone: 'gray', icon: 'ban' }]),
          db: wallets([{ text: 'UNIQUE voucher+user', tone: 'violet', icon: 'shield' }, { text: 'phantom blocked', tone: 'green', icon: 'check' }], { label: 'redemptions' }),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true }, { route: ['a2', 'd2'], kind: 'fail', rate: 0.6 }],
      },
    },
    {
      short: 'Deadlock',
      chapter: 'problem',
      title: 'Case: two transfers, opposite ways',
      predict: {
        question: 'Transfer 1 locks Asha\'s row and then wants Ben\'s; Transfer 2 locks Ben\'s and then wants Asha\'s. What happens if both take their first lock at the same moment?',
      },
      body: [
        'Asha sends Ben ₹100 while Ben sends Asha ₹50. Transfer 1 locks Asha\'s row, then wants Ben\'s. Transfer 2 has locked Ben\'s and wants Asha\'s. Each waits for the other, forever: a **deadlock**.',
        'PostgreSQL checks for cycles after `deadlock_timeout` (1 s by default) and aborts one of them with SQLSTATE `40P01`. The fix: always lock rows **in the same order**, for example by id (`ORDER BY id FOR UPDATE`), keep transactions short and retry the victim.',
      ],
      callout: { kind: 'tip', text: 'It is the same rule as with Go mutexes: if two goroutines take two locks, take them in one agreed order.' },
      changes: ['~ Transfer 1 holds Asha, waits for Ben', '~ Transfer 2 holds Ben, waits for Asha', '+ Deadlock detected after 1 s', '− Transfer 2 aborted'],
      metrics: { wrong: 0, waitMs: 1000, retries: 4, tps: 300 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'Asha → Ben ₹100', [{ text: 'holds Asha', tone: 'violet', icon: 'lock' }, { text: 'waits Ben', tone: 'amber', icon: 'hourglass' }], { state: 'slow' }),
          g2: handler(2, 'Ben → Asha ₹50', [{ text: 'holds Ben', tone: 'violet', icon: 'lock' }, { text: 'aborted 40P01', tone: 'red', icon: 'ban' }], { state: 'down' }),
          db: wallets([{ text: 'deadlock detected', tone: 'red', icon: 'alert' }]),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1'], kind: 'slow', rate: 0.6, speed: 0.4 }, { route: ['a2', 'd2'], kind: 'fail', rate: 0.5 }],
      },
    },
    {
      short: 'Keep short',
      chapter: 'solution',
      title: 'Hold, call out, then confirm',
      body: [
        'Topping up a wallet calls the card network, which can take seconds. Doing that inside a transaction would hold locks the whole time. Split it: transaction 1 inserts a **hold** with `expires_at = now() + 10 minutes` and commits. Then Go calls the provider, with no transaction open.',
        'Transaction 2 confirms the hold, or releases it if the payment failed. A small background goroutine releases holds that expired because the process crashed in between. Every transaction now lasts milliseconds.',
        'Guard it in production too. Pass a `context` deadline to every query so a stuck request gives up. Set PostgreSQL\'s `lock_timeout` and `idle_in_transaction_session_timeout` so one forgotten `tx` cannot block a table for minutes. Graph lock waits, `40001` and `40P01` rates, and the oldest open transaction from `pg_stat_activity`; a rising retry rate is the early warning that a row has become hot.',
      ],
      callout: { kind: 'insight', text: 'Once a business action spans another system, one transaction cannot cover it. That is where sagas begin.' },
      changes: ['+ Holds with an expiry', '+ Card network called outside any transaction', '+ Sweeper goroutine for expired holds'],
      metrics: { wrong: 0, waitMs: 2, retries: 0, tps: 800 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'top up ₹1,000', [{ text: 'hold → call → confirm', tone: 'green', icon: 'check' }]),
          sweep: { kind: 'goroutine', x: 1, y: 1, label: 'Hold sweeper', sub: 'every minute', go: 'time.Ticker', state: 'new', tags: [{ text: 'expired → release', tone: 'gray', icon: 'timer' }] },
          psp: { kind: 'service', x: -14, y: 0, label: 'Card network', sub: 'external · 1–3 s', state: 'slow' },
          db: wallets([{ text: 'hold · expires 10 min', tone: 'amber', icon: 'clock' }]),
          wal: wal(),
        },
        links: { a1: { from: 'api', to: 'g1' }, d1: { from: 'g1', to: 'db' }, gp: { from: 'g1', to: 'psp' }, sd: { from: 'sweep', to: 'db', style: 'dashed' }, dw: { from: 'db', to: 'wal' } },
        flows: [
          { route: ['a1', 'd1'], kind: 'write', rate: 0.8, back: true },
          { route: ['gp'], kind: 'slow', rate: 0.5, back: true, speed: 0.5 },
          { route: ['sd'], kind: 'write', rate: 0.3 },
        ],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'Recap',
      body: [
        'Transactions make a group of changes atomic and durable; isolation decides how concurrent ones interact, and PostgreSQL\'s default, READ COMMITTED, still allows lost updates and write skew. Prefer one conditional `UPDATE`; use `SELECT … FOR UPDATE` when Go must decide; use version numbers for long edits; use SERIALIZABLE plus retries for rules that span rows; remember `FOR UPDATE` cannot lock a row that does not exist yet, so let `UNIQUE` and other constraints be the last line of defence; lock in a fixed order; keep every transaction short and time-limited.',
        'When one business action spans several services, each with its own database, no single `COMMIT` can cover it. That is the story of **Sagas & Distributed Transactions**.',
      ],
      metrics: { wrong: 0, waitMs: 2, retries: 0, tps: 800 },
      scene: {
        entities: {
          api: api(),
          g1: handler(1, 'pay ₹300', [{ text: '1 row ✓', tone: 'green', icon: 'check' }]),
          g2: handler(2, 'pay ₹300', [{ text: 'refused, correctly', tone: 'gray', icon: 'ban' }]),
          db: wallets([{ text: '₹200', tone: 'green', icon: 'check' }, { text: 'CHECK balance ≥ 0', tone: 'violet', icon: 'shield' }]),
          wal: wal(),
        },
        links: links(),
        flows: [{ route: ['a1', 'd1', 'dw'], kind: 'write', rate: 0.8, back: true }, { route: ['a2', 'd2'], rate: 0.6, back: true }],
      },
    },
  ],
  lessons: ['b3-db-transactions-isolation', 'b3-db-mvcc-locking', 'l5-transactions', 'l5-isolation', 'l4-deadlocks'],
  goTakeaway:
    'In Go a transaction is a `*sql.Tx` from `db.BeginTx(ctx, opts)`, and the idioms are small but strict: run every statement on `tx`, `defer tx.Rollback()` right after beginning so early returns release locks, pass `sql.TxOptions{Isolation: sql.LevelSerializable}` when you need it, and wrap the work in a function you can call again when the database reports `40001` or `40P01`. Prefer a single conditional `ExecContext` and check `RowsAffected`, never call slow external services while a `tx` is open, and remember that a goroutine holding a row lock blocks other goroutines just like a held `sync.Mutex`.',
  thinking: {
    model: 'Picture two copies of your handler running the same lines at the same instant. Any gap between **reading** a fact and **writing** a decision based on it is a place where the other copy can slip in; close the gap in the database, not in Go.',
    questions: [
      'What rule must hold (balance never negative, one redemption per user, at least one admin)?',
      'Which rows does the decision read, and which rows does it write? Are they the same rows?',
      'Can the check and the change be one statement, or one constraint?',
      'What isolation level is this connection actually running at, and what anomalies does it allow?',
      'How long is the transaction open, and does it wait on anything outside the database?',
      'When the database aborts the transaction (40001, 40P01), does the code retry the whole thing?',
    ],
    approach: [
      'Write the invariant down in one sentence.',
      'Interleave two requests line by line on paper and look for a lost update, write skew or phantom.',
      'Prefer, in order: a constraint, a single conditional statement, a lock on the rows you read, then SERIALIZABLE with retries.',
      'Keep slow external calls outside the transaction; use holds with expiry for multi-step actions.',
      'Add timeouts and monitor lock waits and retry rates before load finds the race for you.',
    ],
    rulesOfThumb: [
      'If the rule can be a `UNIQUE`, `CHECK` or foreign key, make it one, even when the code also checks.',
      'A read-modify-write in Go is a race unless something locks or versions the row.',
      'Pessimistic locks for short decisions on hot rows; version numbers for long edits with rare conflicts.',
      'Take multiple locks in one fixed order, exactly as with `sync.Mutex`.',
    ],
    misconceptions: [
      { myth: 'Putting statements inside BEGIN … COMMIT makes concurrent requests safe.', reality: 'A transaction makes changes atomic; at the default READ COMMITTED level it still allows lost updates, write skew and phantoms.' },
      { myth: 'SELECT … FOR UPDATE protects any check.', reality: 'It locks rows that exist. A check for a missing row locks nothing, so two inserts both succeed unless a constraint or a parent-row lock stops them.' },
    ],
    models: ['invariants-first', 'run-it-in-your-head', 'assume-it-happens-twice'],
  },
  modelNote: 'A conceptual model: amounts, wait times and rates are illustrative, the race is slowed down so you can follow it, and isolation details follow PostgreSQL\'s documented behaviour; other databases differ.',
}
