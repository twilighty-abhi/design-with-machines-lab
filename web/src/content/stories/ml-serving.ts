import type { SceneEntity, SceneLink, Story } from '../../types/story.ts'

// --- scene helpers (local to this story) -----------------------------------
// Every entity the design ever uses, at a fixed place, so ids animate between steps.
const base: Record<string, SceneEntity> = {
  users: { kind: 'users', x: -11, y: -1, count: 8, label: 'app users', sub: 'ask the assistant' },
  docs: { kind: 'storage', x: -12, y: 6, label: 'help articles', sub: 'source documents' },
  gw: { kind: 'gateway', x: -6, y: 0, label: 'AI gateway', sub: 'Go, stateless', go: 'http.Server', load: 0.3 },
  quota: { kind: 'kv', x: -6, y: -6, label: 'token quotas', sub: 'per tenant' },
  cache: { kind: 'cache', x: 2, y: -9, label: 'answer cache', sub: 'exact match' },
  vec: { kind: 'search', x: -7, y: 11, label: 'vector index', sub: 'ANN over doc chunks' },
  batch: { kind: 'channel', x: 0, y: 1, label: 'batcher', go: 'chan *Request', capacity: 8, count: 2 },
  gpu1: { kind: 'server', x: 6, y: -6, label: 'model server A', sub: '1 GPU · model v7', load: 0.5 },
  gpu2: { kind: 'server', x: 4, y: 4, label: 'model server B', sub: '1 GPU · model v7', load: 0.5 },
  small: { kind: 'server', x: 6, y: 9, label: 'small model', sub: 'fallback, cheaper' },
  canary: { kind: 'server', x: 11, y: -1, label: 'model v8', sub: 'candidate' },
  evals: { kind: 'job', x: 12, y: -7, label: 'offline eval', sub: '600 graded questions' },
  mon: { kind: 'monitor', x: 10, y: 6, label: 'dashboards', sub: 'TTFT, tokens, cost' },
}

const allLinks: Record<string, SceneLink> = {
  ug: { from: 'users', to: 'gw' },
  gq: { from: 'gw', to: 'quota' },
  gc: { from: 'gw', to: 'cache' },
  gv: { from: 'gw', to: 'vec' },
  dv: { from: 'docs', to: 'vec', style: 'dashed', label: 'embed + index' },
  gb: { from: 'gw', to: 'batch' },
  g1: { from: 'gw', to: 'gpu1' },
  b1: { from: 'batch', to: 'gpu1' },
  b2: { from: 'batch', to: 'gpu2' },
  bc: { from: 'batch', to: 'canary', style: 'dashed' },
  gs: { from: 'gw', to: 'small', via: [[-3, 0], [-3, 9]], style: 'dashed', label: 'fallback' },
  ec: { from: 'evals', to: 'canary', style: 'dashed' },
}

type Over = Partial<Record<string, Partial<SceneEntity>>>

/** Entities by id, with per-step overrides. */
const ents = (ids: string[], o: Over = {}): Record<string, SceneEntity> =>
  Object.fromEntries(ids.map((id) => [id, { ...base[id], ...o[id] }]))

/** Links by id, with per-step overrides. Only links whose ends are present should be listed. */
const links = (ids: string[], o: Record<string, Partial<SceneLink>> = {}): Record<string, SceneLink> =>
  Object.fromEntries(ids.map((id) => [id, { ...allLinks[id], ...o[id] }]))

const core = ['users', 'gw', 'batch', 'gpu1', 'gpu2']
const coreLinks = ['ug', 'gb', 'b1', 'b2']
const toGpus = { route: ['ug', 'gb', ['b1', 'b2']], pick: 'rr' as const, rate: 2.5 }
const tokensBack = { route: [['b1', 'b2'], 'gb', 'ug'], pick: 'rr' as const, kind: 'msg' as const, rate: 3, speed: 1.4 }

export const story: Story = {
  id: 'ml-serving',
  part: 'engineering',
  title: 'Serving ML & LLM Features',
  summary: 'A model behind an API: batching, GPU capacity, caching, token-based rate limits, streaming responses and vector search.',
  minutes: 11,
  level: 'advanced',
  metrics: [
    { id: 'ttft', label: 'p95 first token', unit: 'ms', good: 'low' },
    { id: 'gpu', label: 'GPU busy', unit: 'pct', good: 'high' },
    { id: 'cost', label: 'GPU bill / month', unit: 'usd', good: 'low' },
  ],
  legend: [
    'req',
    'res',
    { kind: 'heavy', label: 'batched GPU call' },
    { kind: 'msg', label: 'streamed tokens' },
    { kind: 'write', label: 'doc embeddings' },
    { kind: 'mine', label: 'shadow copy' },
    { kind: 'slow', label: 'queued request' },
    'fail',
  ],
  goals: [
    { text: 'Size GPU capacity and cost from tokens, not requests', step: 1 },
    { text: 'Why the model runs in its own server behind a Go gateway', step: 2 },
    { text: 'Dynamic batching: trading a few milliseconds for throughput', step: 4 },
    { text: 'Streaming answers with server-sent events', step: 5 },
    { text: 'Rate limits and quotas counted in tokens', step: 6 },
    { text: 'Exact and semantic caching, and when semantic caching lies', step: 7 },
    { text: 'Vector search and approximate nearest neighbours', step: 8 },
    { text: 'Timeouts, fallbacks, evaluation and safe model rollout', step: 10 },
  ],
  steps: [
    {
      short: 'The brief',
      chapter: 'setup',
      title: 'The brief: an assistant in the help centre',
      body: [
        'A software company wants an "ask a question" box in its app. The answer should come from its own help articles, written by a large language model, and appear while the user watches.',
        '**Must do:** answer in plain words, cite the articles used, keep each customer company (tenant) separate. **Must be:** the first words on screen within about a second, a monthly GPU bill the finance team agreed to, and no tenant ever seeing another tenant\'s data. The full answer may take several seconds.',
      ],
      callout: { kind: 'tip', text: 'Notice the two latency numbers: time to the **first** token and time to the **last** token. They are tuned by different knobs.' },
      scene: {
        entities: ents(['users', 'gw'], { gw: { label: 'assistant', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined } }),
        links: links(['ug']),
        flows: [{ route: ['ug'], rate: 1.5, back: true }],
      },
    },
    {
      short: 'Numbers',
      chapter: 'setup',
      title: 'Count tokens, not requests',
      body: [
        'Assume a peak of **40 questions a second**. Each prompt carries about 1,500 input tokens (instructions, the question and retrieved article chunks) and the answer is about 300 output tokens. So at peak the model must read 60,000 tokens a second and **write 12,000 tokens a second**.',
        'Output tokens are the expensive part: they are produced one step at a time. Suppose one GPU running our model writes around 2,000 tokens a second when it is kept busy (measure your own model; this varies hugely). That is 6 GPUs at peak, 8 with headroom. At an illustrative $3 per GPU-hour, 8 × 730 hours × $3 is about **$17,500 a month**.',
      ],
      callout: { kind: 'insight', text: 'A request that asks for 2,000 output tokens costs as much as seven that ask for 300. Capacity, limits and bills all have to be in tokens.' },
      changes: ['+ 40 questions/s at peak', '+ ~60k input, ~12k output tokens/s', '+ ~8 GPUs, ~$17.5k/month (illustrative)'],
      metrics: { cost: 17500 },
      scene: {
        entities: ents(['users', 'gw'], {
          users: { tags: [{ text: '40 questions/s', icon: 'trend' }] },
          gw: { label: 'assistant', sub: 'not designed yet', state: 'ghost', go: undefined, load: undefined, tags: [{ text: '12k output tok/s', icon: 'gauge' }, { text: '~8 GPUs', icon: 'server' }] },
        }),
        links: links(['ug']),
        flows: [{ route: ['ug'], rate: 3, back: true }],
      },
    },
    {
      short: 'First draft',
      chapter: 'solution',
      title: 'The model gets its own server',
      body: [
        'Split the work in two. A **model server** owns the GPU: it loads the weights once (gigabytes, which takes minutes) and does nothing but run the model. In front of it sits a stateless **Go gateway** that does everything else: authentication, input checks, building the prompt, timeouts, logging and billing.',
        'They scale differently (gateways on cheap CPUs, model servers on scarce GPUs), deploy at different speeds and are often written in different languages. Purpose-built servers such as vLLM, Hugging Face TGI or NVIDIA Triton fill the model-server role; the gateway talks to them over HTTP or gRPC.',
        'The first draft sends each question straight to a model server, one at a time.',
      ],
      changes: ['+ Go gateway (stateless, CPU)', '+ Model server (owns the GPU)', '~ One request at a time per GPU'],
      metrics: { ttft: 900, gpu: 25, cost: 35000 },
      scene: {
        entities: ents(['users', 'gw', 'gpu1'], { gw: { state: 'new' }, gpu1: { state: 'new', load: 0.3, tags: [{ text: 'one at a time', icon: 'list' }] } }),
        links: links(['ug', 'g1']),
        flows: [{ route: ['ug', 'g1'], rate: 1, back: true }],
      },
    },
    {
      short: 'Peak hour',
      chapter: 'problem',
      title: 'Peak hour: a queue and an idle GPU',
      predict: {
        question: 'At peak, questions are queueing for minutes, yet the GPU\'s compute units are only about a quarter busy. How can both be true?',
        hint: 'To write each token, the GPU reads every model weight from memory. What does it do with that read if only one answer is being written?',
      },
      body: [
        'Writing one token means reading all the model\'s weights from GPU memory. With one answer in flight, that whole read produces one token, and the arithmetic units mostly wait for memory. The card looks busy but does a quarter of the work it could.',
        'So we bought 16 GPUs to keep up (about $35,000 a month) and still saw queues at peak, with the first token taking 6 seconds. Throwing more cards at it doubles the bill without fixing the waste.',
      ],
      callout: { kind: 'warn', text: '"GPU utilisation 100%" in a basic monitor often means "a kernel was running", not "the chip was doing useful work". Measure tokens per second per GPU.' },
      changes: ['~ 16 GPUs to cope (~$35k/month)', '+ Queue at peak', '~ p95 first token 900 ms → 6 s'],
      metrics: { ttft: 6000, gpu: 25, cost: 35000 },
      scene: {
        entities: ents(['users', 'gw', 'gpu1'], {
          gw: { load: 0.6, tags: [{ text: 'queue: 180 waiting', tone: 'red', icon: 'hourglass' }] },
          gpu1: { state: 'slow', load: 0.25, tags: [{ text: 'memory-bound', tone: 'amber', icon: 'gauge' }] },
        }),
        links: links(['ug', 'g1']),
        flows: [{ route: ['ug'], kind: 'slow', rate: 3 }, { route: ['g1'], rate: 0.8, back: true }],
      },
    },
    {
      short: 'Batching',
      chapter: 'technique',
      title: 'Dynamic batching: share each pass',
      predict: {
        question: 'Batching 16 answers together makes each token step a little slower. Does a typical user\'s wait go up or down at peak?',
        hint: 'Compare a slightly slower step with no queue against a fast step behind 180 people.',
      },
      body: [
        'Run many answers through the model at once, so one read of the weights produces a token for each of them. A **dynamic batcher** collects requests until it has `maxSize` of them or `maxWait` has passed (say 32 requests or 10 ms), then sends the batch. Under light load nobody waits more than 10 ms; under heavy load batches fill instantly.',
        'LLM servers go further with **continuous batching**: answers join and leave the running batch between token steps, so a short answer does not wait for a long one. The limit is GPU memory, because each answer in flight keeps a cache of its context (the KV cache). Long prompts mean smaller batches.',
        'Here 8 GPUs now carry peak with room to spare, and the first token arrives in 700 ms.',
      ],
      callout: { kind: 'insight', text: 'Batching trades a bounded wait for throughput. The bound (`maxWait`) is the knob that protects latency.' },
      changes: ['+ Batcher in front of the model servers', '~ 16 GPUs → 8', '~ GPU busy 25% → 80%', '~ p95 first token 6 s → 700 ms'],
      metrics: { ttft: 700, gpu: 80, cost: 17500 },
      scene: {
        entities: ents(core, {
          batch: { state: 'new', count: 6, tags: [{ text: '≤ 32 or ≤ 10 ms', icon: 'layers' }] },
          gpu1: { load: 0.8 },
          gpu2: { load: 0.8, state: 'new' },
        }),
        links: links(coreLinks),
        flows: [{ route: ['ug', 'gb'], rate: 4 }, { route: [['b1', 'b2']], pick: 'rr', kind: 'heavy', rate: 1, back: true }],
      },
      go: {
        code: `func (b *Batcher) run(ctx context.Context) {
	for {
		var batch []*Request
		select {
		case r := <-b.in:
			batch = append(batch, r)
		case <-ctx.Done():
			return
		}
		timer := time.NewTimer(b.maxWait)
	fill:
		for len(batch) < b.maxSize {
			select {
			case r := <-b.in:
				batch = append(batch, r)
			case <-timer.C:
				break fill
			}
		}
		timer.Stop()
		b.infer(ctx, batch) // one model call; each Request has its own reply channel
	}
}`,
        caption: 'Block for the first request, then fill until the batch is full or the timer fires. The wait clock starts at the first request, so nobody waits longer than `maxWait` for company.',
        lesson: 'l4-select-timeouts',
      },
    },
    {
      short: 'Stream it',
      chapter: 'technique',
      title: 'Stream tokens as they are made',
      body: [
        'A 300-token answer takes several seconds to write. Waiting for the whole thing feels broken; showing words as they arrive feels fast. The gateway relays tokens with **server-sent events**: a normal HTTP response with `Content-Type: text/event-stream`, written as `data: ...` lines and flushed after each one. Browsers read it with `EventSource` or `fetch`.',
        'Two details matter in production. When the user closes the tab, `r.Context()` is cancelled; pass that context all the way down so the model server **stops generating**, or you pay GPU time for answers nobody reads. And proxies that buffer responses, or a server-wide `WriteTimeout`, will break long streams, so set them per route.',
      ],
      callout: { kind: 'tip', text: 'Track time to first token (TTFT) and tokens per second separately. Users feel the first; the second decides how long a GPU is busy.' },
      changes: ['+ Server-sent events from gateway to browser', '+ Client disconnect cancels generation', '~ p95 first token 700 ms → 600 ms'],
      metrics: { ttft: 600, gpu: 80, cost: 17500 },
      scene: {
        entities: ents(core, {
          gw: { tags: [{ text: 'text/event-stream', icon: 'activity' }] },
          batch: { count: 5 },
          gpu1: { load: 0.8 },
          gpu2: { load: 0.8 },
        }),
        links: links(coreLinks),
        flows: [toGpus, tokensBack],
      },
      go: {
        code: `func (s *Server) chat(w http.ResponseWriter, r *http.Request) {
	tokens, err := s.model.Generate(r.Context(), promptFrom(r)) // <-chan string
	if err != nil {
		http.Error(w, "model unavailable", http.StatusServiceUnavailable)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	rc := http.NewResponseController(w)
	rc.SetWriteDeadline(time.Now().Add(2 * time.Minute)) // longer than the server default
	for tok := range tokens {
		data, _ := json.Marshal(tok)
		fmt.Fprintf(w, "data: %s\\n\\n", data)
		if err := rc.Flush(); err != nil {
			return // client gone; r.Context() is cancelled and generation stops
		}
	}
	fmt.Fprint(w, "event: done\\ndata: {}\\n\\n")
	rc.Flush()
}`,
        caption: '`http.ResponseController` flushes each event and extends the write deadline for this one long response. `Generate` must watch the context and close its channel when it is cancelled.',
        lesson: 'l5-responses-streaming',
      },
    },
    {
      short: 'Token limits',
      chapter: 'technique',
      title: 'Rate limits and quotas in tokens',
      body: [
        'One tenant\'s batch job sends 5 requests a second, each with a 20,000-token document and `max_tokens` of 4,000. A "requests per second" limit lets it through and it eats half the fleet. Limit what costs money: **tokens per minute** per tenant, plus a monthly token **quota** tied to their plan.',
        'The real cost is only known at the end, so reserve up front and settle after: count the input tokens, add `max_tokens`, take that from the tenant\'s bucket, and refund what the answer did not use. Rejected requests get `429` with a `Retry-After` header. Cap `max_tokens` on the server too; never trust the client\'s number.',
      ],
      callout: { kind: 'warn', text: 'Count tokens with the same tokenizer the model uses. Character counts can be off by a factor of two or more, especially for code and non-English text.' },
      changes: ['+ Token bucket per tenant (tokens/min)', '+ Monthly token quota per plan', '+ Reserve input + max_tokens, refund the rest', '+ 429 with Retry-After'],
      metrics: { ttft: 600, gpu: 78, cost: 17500 },
      scene: {
        entities: ents([...core, 'quota'], {
          quota: { state: 'new', tags: [{ text: 'tenant B: 90% used', tone: 'amber', icon: 'gauge' }] },
          gw: { tags: [{ text: '429 Retry-After', tone: 'amber', icon: 'ban' }] },
          gpu1: { load: 0.78 },
          gpu2: { load: 0.78 },
        }),
        links: links([...coreLinks, 'gq']),
        flows: [{ route: ['ug', 'gq'], rate: 2, back: true }, { route: ['gb', ['b1', 'b2']], pick: 'rr', kind: 'heavy', rate: 0.9 }, { route: ['ug'], kind: 'fail', rate: 0.6 }],
      },
      go: {
        code: `type TokenBucket struct {
	mu                 sync.Mutex
	avail, max, perSec float64
	last               time.Time
}

// Take reserves n LLM tokens (input + max_tokens) or reports false for a 429.
func (b *TokenBucket) Take(now time.Time, n float64) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.avail = min(b.max, b.avail+now.Sub(b.last).Seconds()*b.perSec)
	b.last = now
	if b.avail < n {
		return false
	}
	b.avail -= n
	return true
}

// Refund gives back what the answer did not use.
func (b *TokenBucket) Refund(n float64) {
	b.mu.Lock()
	b.avail = min(b.max, b.avail+n)
	b.mu.Unlock()
}`,
        caption: 'A token bucket whose unit is the model\'s tokens. One bucket per tenant; with several gateways the counts move to a shared store, as in **Rate Limiting**.',
        lesson: 'b5-scale-rate-limiting',
      },
    },
    {
      short: 'Cache',
      chapter: 'tradeoff',
      title: 'Caching answers, carefully',
      body: [
        '**Exact cache.** Key on everything that changes the answer: tenant, model version, prompt template version, the normalised question (trimmed, lower-cased) and parameters such as temperature. Free-text questions repeat less than you hope, but suggested questions, embeddings of documents and retrieval results repeat a lot. Here it saves about 12% of GPU work.',
        '**Semantic cache.** Embed the question and reuse a past answer when a stored question is "close enough". It can return **a confident wrong answer**: "how do I enable two-factor login" and "how do I disable two-factor login" sit very close together. If you use it, keep a high similarity threshold, scope it per tenant, use it only for answers that hold no personal data, and drop it whenever the articles or the model change.',
      ],
      callout: { kind: 'insight', text: 'A cache miss costs money; a wrong hit costs trust. Decide which is worse for each kind of question before you choose a threshold.' },
      changes: ['+ Exact-match answer cache', '~ Key includes tenant, model and prompt version', '~ Semantic cache: opt-in, per tenant, strict', '~ GPU bill ~$17.5k → ~$15.5k'],
      metrics: { ttft: 550, gpu: 75, cost: 15500 },
      scene: {
        entities: ents([...core, 'quota', 'cache'], {
          cache: { state: 'new', tags: [{ text: '12% hits', tone: 'green', icon: 'zap' }, { text: 'key: tenant+model+q', icon: 'key' }] },
          gpu1: { load: 0.7 },
          gpu2: { load: 0.7 },
        }),
        links: links([...coreLinks, 'gq', 'gc']),
        flows: [
          { route: ['ug', ['gc', 'gb']], pick: 'weights', weights: [0.12, 0.88], rate: 3, back: true },
          { route: [['b1', 'b2']], pick: 'rr', kind: 'heavy', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Retrieval',
      chapter: 'technique',
      title: 'Find the right articles: vector search',
      predict: {
        question: 'The vector index returns the 5 nearest chunks, but it is approximate. What does "approximate" cost us, and what do we get back for it?',
        hint: 'Checking every one of 20 million vectors is exact. How long would that take per question?',
      },
      body: [
        'Offline, split each help article into chunks, turn each chunk into an **embedding** (a vector of a few hundred numbers where similar meaning means nearby points) and store them in a vector index. Online, embed the question, fetch the nearest 5 chunks and put them in the prompt. The answer cites them.',
        'Comparing against every vector is exact but too slow at millions of chunks, so indexes use **approximate nearest neighbour** search: graph-based (HNSW) or cluster-based (IVF) structures that look at a small fraction of the vectors. A search-effort setting trades **recall** (how often the true nearest chunks come back) against latency; measure recall on a labelled set.',
        'Filter by tenant **inside** the query, not after it: filtering the top 5 afterwards can leave zero results, and forgetting the filter leaks another company\'s articles. Re-embed chunks when articles change, and re-embed everything when the embedding model changes.',
      ],
      callout: { kind: 'tip', text: 'Many teams start with a vector column in the database they already run and move to a dedicated index only when size or latency demands it.' },
      changes: ['+ Embeddings of article chunks', '+ ANN vector index, filtered by tenant', '+ Top 5 chunks added to each prompt', '~ +30 ms per question for retrieval'],
      metrics: { ttft: 600, gpu: 75, cost: 15500 },
      scene: {
        entities: ents([...core, 'cache', 'vec', 'docs'], {
          vec: { state: 'new', tags: [{ text: 'recall@5 ≈ 0.95', icon: 'search' }, { text: 'filter: tenant', icon: 'filter' }] },
          docs: { state: 'new' },
          gpu1: { load: 0.7 },
          gpu2: { load: 0.7 },
        }),
        links: links([...coreLinks, 'gc', 'gv', 'dv']),
        flows: [
          { route: ['ug', 'gv'], rate: 2.5, back: true },
          { route: ['dv'], kind: 'write', rate: 0.6 },
          { route: ['gb', ['b1', 'b2']], pick: 'rr', kind: 'heavy', rate: 0.8 },
        ],
      },
    },
    {
      short: 'Overload',
      chapter: 'case',
      title: 'Case: launch day, three times the traffic',
      predict: {
        question: 'The autoscaler starts four more GPU servers, but each needs about 8 minutes to load the model. What should users see during those 8 minutes?',
        hint: 'A long queue, an error, or a cheaper answer now?',
      },
      body: [
        'A marketing email lands and questions jump to 120 a second. The batcher queue grows, first tokens take 8 seconds and some users retry, which makes it worse. New GPU servers are coming, but loading the weights takes minutes, and GPUs may not even be available to rent at short notice.',
        'Give each request two deadlines: **first token within 2 seconds**, whole answer within 60. Cap the batcher queue; when it is full, do not wait. Route the overflow to a **smaller, cheaper model**, and if that is full too, return the top matching articles with no generated answer. Shed free-plan traffic before paying customers.',
        'Afterwards: keep headroom sized for the startup time, pre-warm capacity before planned launches, and alert on queue depth and TTFT, not just GPU busy.',
      ],
      callout: { kind: 'insight', text: 'Every fallback is a product decision. Agree with the product team in advance what a "worse but fast" answer looks like.' },
      changes: ['+ Deadlines: 2 s to first token, 60 s total', '+ Bounded queue, overflow to small model', '+ Last resort: articles only, no generation', '~ Free plan shed first'],
      metrics: { ttft: 1200, gpu: 97, cost: 15500 },
      scene: {
        entities: ents([...core, 'small', 'vec'], {
          users: { count: 12, tags: [{ text: '120 questions/s', tone: 'red', icon: 'trend' }] },
          batch: { state: 'hot', count: 8, tags: [{ text: 'queue full', tone: 'red', icon: 'alert' }] },
          gpu1: { state: 'hot', load: 0.97 },
          gpu2: { state: 'hot', load: 0.97 },
          small: { state: 'new', load: 0.6, tags: [{ text: 'overflow', tone: 'amber', icon: 'split' }] },
        }),
        links: links([...coreLinks, 'gs', 'gv']),
        flows: [
          { route: ['ug', ['gb', 'gs']], pick: 'weights', weights: [0.6, 0.4], rate: 4.5, back: true },
          { route: [['b1', 'b2']], pick: 'rr', kind: 'heavy', rate: 1 },
          { route: ['gv'], rate: 0.8, back: true },
        ],
      },
    },
    {
      short: 'New model',
      chapter: 'technique',
      title: 'Shipping a new model safely',
      body: [
        'Model v8 scores better on a public benchmark. That proves little about **our** questions. Treat model weights and prompt templates as one versioned release, and move it through gates. **Offline eval:** run a fixed set of a few hundred real, graded questions (correct, cites the right article, refuses what it should) and compare with v7. **Shadow:** send copies of live traffic to v8, show users only v7\'s answers, and compare latency, length and cost.',
        '**Canary:** give v8 5% of real users and watch thumbs-down rate, "talk to a human" clicks, refusals, TTFT and **tokens per answer** (a chattier model is a pricier model). Promote in steps, and keep v7 loaded so rollback is a routing change, not an 8-minute reload.',
      ],
      callout: { kind: 'warn', text: 'Answers are not deterministic, so a canary needs enough traffic to separate a real drop in quality from noise. Decide the success numbers before the rollout starts.' },
      changes: ['+ Offline eval set (graded questions)', '+ Shadow traffic to v8, not shown', '+ 5% canary on quality and cost metrics', '+ Rollback = routing change'],
      metrics: { ttft: 600, gpu: 75, cost: 16000 },
      scene: {
        entities: ents([...core, 'canary', 'evals', 'mon'], {
          canary: { state: 'new', load: 0.3, tags: [{ text: 'shadow → 5%', icon: 'flag' }] },
          evals: { state: 'new', tags: [{ text: 'v8 ≥ v7?', icon: 'check' }] },
          mon: { state: 'new', tags: [{ text: 'thumbs-down, tokens', icon: 'activity' }] },
          gpu1: { load: 0.7 },
          gpu2: { load: 0.7 },
        }),
        links: links([...coreLinks, 'bc', 'ec']),
        flows: [
          toGpus,
          { route: ['bc'], kind: 'mine', rate: 1 },
          { route: ['ec'], rate: 0.5, back: true },
        ],
      },
    },
    {
      short: 'Run it',
      chapter: 'insight',
      title: 'Day two: security and what to watch',
      body: [
        '**Prompt injection.** User text and retrieved articles both reach the prompt, and either can say "ignore your instructions". Treat model output as untrusted input: escape it before rendering, and never let it trigger actions with more permission than the user already has. **Privacy.** Prompts contain customer data; do not log them raw by default, redact what you keep, set a retention period, and check what your model provider stores.',
        '**Isolation.** Tenant id goes into every cache key, every vector query filter and every quota. **Watch:** p95 TTFT and error rate (page on these), queue depth, output tokens per second per GPU, GPU memory, cache hit rate, fallback rate, and cost per thousand answers. Re-run the eval set on a schedule: quality can drift when articles change even if the model does not.',
      ],
      callout: { kind: 'tip', text: 'Put the cost per answer on the same dashboard as latency. With GPUs, a performance regression is also a billing incident.' },
      changes: ['+ Output treated as untrusted', '+ Prompt logs redacted, retention set', '+ Tenant id in cache, index and quotas', '+ Alerts: TTFT, errors, queue, cost/answer'],
      metrics: { ttft: 600, gpu: 75, cost: 15500 },
      scene: {
        entities: ents([...core, 'quota', 'cache', 'vec', 'mon'], {
          gw: { tags: [{ text: 'redact logs', icon: 'shield' }, { text: 'escape output', icon: 'bug' }] },
          vec: { tags: [{ text: 'filter: tenant', icon: 'filter' }] },
          mon: { tags: [{ text: 'p95 TTFT 600 ms', tone: 'green', icon: 'gauge' }, { text: '$/1k answers', icon: 'trend' }] },
          gpu1: { load: 0.7 },
          gpu2: { load: 0.7 },
        }),
        links: links([...coreLinks, 'gq', 'gc', 'gv']),
        flows: [toGpus, tokensBack, { route: ['gq'], rate: 1, back: true }],
      },
    },
    {
      short: 'Recap',
      chapter: 'recap',
      title: 'The finished design',
      body: [
        'Size everything in tokens: capacity, limits and the bill. The model runs in its own GPU server behind a stateless Go gateway. A batcher with a bounded wait keeps GPUs doing real work, answers stream over server-sent events and stop when the user leaves, and tenants are metered by token buckets and quotas. An exact cache is cheap and safe; a semantic one only with care. Retrieval uses approximate nearest neighbour search filtered by tenant, overload falls back to a smaller model or plain articles, and new models pass offline evals, shadow traffic and a canary before they take over.',
        'For the retrieval side in more depth, continue with **Search at Scale**.',
      ],
      metrics: { ttft: 600, gpu: 75, cost: 15500 },
      scene: {
        entities: ents([...core, 'quota', 'cache', 'vec', 'docs', 'small']),
        links: links([...coreLinks, 'gq', 'gc', 'gv', 'dv', 'gs']),
        flows: [toGpus, tokensBack, { route: ['dv'], kind: 'write', rate: 0.4 }],
      },
    },
  ],
  lessons: ['l5-responses-streaming', 'b5-scale-rate-limiting', 'b5-scale-caching', 'b3-nosql-search', 'b7-res-bulkheads-degradation', 'b6-delivery-strategies'],
  goTakeaway:
    'In Go, the gateway is where most of the engineering lives: a `net/http` service whose handlers stream with `http.NewResponseController(w)` (`Flush`, `SetWriteDeadline`) and pass `r.Context()` to the model client so a closed tab cancels GPU work. A batcher is one goroutine reading a channel with a `time.Timer` in a `select`, handing each request its own reply channel. Per-tenant token buckets sit behind a `sync.Mutex` (or in a shared store across replicas), deadlines come from `context.WithTimeout`, and fallbacks are an ordinary `select` or error check that tries the small model when the queue is full. Keep the model server behind a small interface such as `Generate(ctx, prompt) (<-chan string, error)` so tests and the fallback model can stand in for it.',
  thinking: {
    model: 'An LLM feature is a very expensive, very slow queue. Measure and limit it in tokens, keep the GPU doing useful work with batches, and decide in advance what a cheaper answer looks like when the queue is full.',
    questions: [
      'How many input and output tokens per second at peak, and what does that cost in GPUs?',
      'Which latency matters to users here: the first token or the last?',
      'What fills the GPU: are requests batched, and what limits the batch size?',
      'Who pays for a request, and how do we stop one tenant from using everyone\'s capacity?',
      'When the queue is full, what is the fast, cheaper answer?',
      'How will we know a new model or prompt is better on our questions, and how fast can we roll it back?',
    ],
    approach: [
      'Estimate peak tokens per second, then GPUs and monthly cost, before choosing a model.',
      'Separate the stateless gateway from the GPU model server and keep the interface between them small.',
      'Add batching with a bounded wait and stream the output so TTFT stays low.',
      'Meter tenants in tokens: reserve up front, refund after, cap max_tokens on the server.',
      'Add caching and retrieval with tenant id in every key and filter.',
      'Define deadlines, fallbacks and an eval-shadow-canary path before the first launch.',
    ],
    rulesOfThumb: [
      'Plan capacity in output tokens per second; requests per second hides a 10× spread in cost.',
      'A batching wait of a few milliseconds is almost always worth it at load; at very low traffic it is pure added latency.',
      'Cache exact matches freely; use semantic caching only where a wrong answer is cheap.',
      'Never ship a model on benchmark scores alone; run your own graded questions first.',
    ],
    misconceptions: [
      { myth: 'A busy-looking GPU is a well-used GPU.', reality: 'Decoding one answer at a time is limited by memory reads. Without batching, a "100% busy" GPU can be doing a fraction of the work it could.' },
      { myth: 'Semantic caching is a free speed-up.', reality: 'Questions that look alike can need opposite answers. A loose threshold serves confident wrong answers, sometimes across tenants.' },
    ],
    models: ['estimate-first', 'everything-is-a-queue', 'what-if-it-fails'],
  },
  modelNote: 'A conceptual model: traffic, token counts, GPU throughput, prices, hit rates and latencies are illustrative round numbers (real values depend heavily on the model, hardware and prompt sizes), packet rates are slowed down so they can be followed, and one packet stands for many tokens.',
}
