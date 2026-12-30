# Interactive content guide: Stories, Practice, Blueprints, Cheatsheets, Thinking

How to add or change the visual, interactive content that sits beside the lessons. Lessons themselves follow
`docs/CONTENT-GUIDE.md` and `docs/SD-CONTENT-GUIDE.md`. Why things are this way: `DECISIONS.md` D-022 to D-030.

All of this content is **TypeScript data validated by scripts**, rendered by one shared isometric scene engine.
Nothing here is run as Go: Go snippets are excerpts that must parse, and each links a lesson that runs the idea
for real.

## Where things live

| What | Data | Contract | Validator | UI |
|---|---|---|---|---|
| Stories (88, 12 parts) | `web/src/content/stories/<id>.ts` + `catalog.ts` | `web/src/types/story.ts` | `check-stories.ts` | `pages/StoryPage.tsx`, `viz/scene/Player.tsx` |
| Practice (incident, spot, drill, quiz) | `web/src/content/practice/<id>.ts` | `web/src/types/practice.ts` | `check-extras.ts practice` | `pages/Practice*.tsx`, `viz/practice/` |
| Blueprints | `web/src/content/blueprints/<id>.ts` | `web/src/types/blueprint.ts` | `check-extras.ts blueprints` | `pages/Blueprint*.tsx`, `viz/blueprint/` |
| Cheatsheets (one per part) | `web/src/content/cheatsheets/<part>.ts` | `web/src/types/cheatsheet.ts` | `check-extras.ts cheatsheets` | `pages/Cheatsheet*.tsx`, `viz/cheatsheet/` |
| Thinking toolkit | `web/src/content/thinking/ids.ts` (fixed ids) + `models.ts` | `web/src/types/thinking.ts` | `check-extras.ts thinking` | `pages/Thinking.tsx` |
| Thinking guides on lessons/stories | `thinking:` field on each lesson/story | `ThinkingGuide` in `types/content.ts` | `check-extras.ts lessons`, `check-stories.ts` | `components/ThinkingGuide.tsx` |
| Scene layout (all scenes) | the scenes above | engine geometry | `check-scene-layout.ts --strict` | `viz/scene/engine.ts` |

Loaders (`*/load.ts`) use `import.meta.glob` so every item is its own chunk; only `stories/catalog.ts` and
`thinking/ids.ts` are small always-available lists. Every file except `load.ts`/`catalog.ts`/`ids.ts` in those
folders is treated as content by the validators, so do not leave scratch files there (`_sample.ts` included).

## Commands (run from `web/`)
```
node scripts/check-stories.ts [id-prefix]          # schema, refs, Go excerpts parse (gofmt -e)
REQUIRE_THINKING=1 node scripts/check-stories.ts   # also require thinking guides and 2–4 predict prompts
node scripts/check-extras.ts [area] [id-prefix]    # practice | blueprints | cheatsheets | thinking | lessons
node scripts/check-scene-layout.ts --strict --top=15   # overlaps in every scene (CI blocks on errors)
node scripts/check-scene-layout.ts stories/caching --all # one file, every issue incl. warnings
npx tsc -b && npm run build
```
All must end with 0 errors; aim for 0 warnings from `check-stories`/`check-extras` too. Story-step references are
**0-based** in data (`{ story: 'caching', step: 3 }` is the 4th step); `?step=` / `?stage=` in URLs are 1-based.

## Writing a story
1. Add the entry to `stories/catalog.ts` (id, part, title, summary, level, minutes). The file's `id`, `part` and
   `title` must match it exactly.
2. Copy the shape of a good existing story (`stories/load-balancing.ts`): local helper functions that build
   entities, stable entity ids across steps (so they glide instead of popping), 8–14 steps with the rhythm
   problem → solution/technique → case → recap, 2–5 metrics, 2–3 steps with a `go` excerpt, `goTakeaway`,
   `modelNote` (say the numbers are illustrative), 2–6 `lessons` (ids must exist in the lesson index),
   a `thinking` guide and 2–4 `predict` prompts. The recap's last sentence names a related story by title.
3. Style: plain words, short sentences, Md only (`code`, **bold**, *italic*, lists, pipe tables), no HTML.
   Labels ≤ 22 chars, subs ≤ 24, ≤ 3 tags per entity, `short` ≤ 3 words, `changes` lines start with "+ ", "− ", "~ ".
4. If the story is about a concept another source teaches, write everything yourself (D-023).

### Scene authoring tips (the engine's projection)
- Coordinates are a flat board: +x draws **up-right**, +y draws **down-right**. A row (same y) becomes a rising
  diagonal; a top-to-bottom column runs top-left → bottom-right.
- Entities with similar `x + y` share a screen column: keep |Δ(x+y)| ≥ 4 or separate along `y − x`. About 6 units
  between entities keeps labels clear. Long `go` chips and 3 tags widen an entity a lot.
- Links without `via` are Z-shaped and bend halfway along the longer axis; fan-outs from one source share a trunk.
  Add `via` waypoints when a wire would cut through a box.
- A flow's **first hop runs from that link's `from` to its `to`**; later hops continue from where the packet is.
- `region`/`zone`: `x, y` is the **centre**, `w, h` the full size; their names are painted along the back edge.
- `channel`/`queue` slots fill from the +y end; `capacity: 0` on a channel draws an unbuffered hand-off.
- Packets move about 105 px/s at speed 1 (a 6-unit hop ≈ 1 s); use 0.4–6 packets/s.
- An entity may keep its id and change `kind` (it crossfades). Removed entities fade out; new ones use `state: 'new'`.
- The engine nudges labels apart at runtime, but `check-scene-layout.ts` lints the un-nudged layout, which is
  stricter: clean data means the engine rarely needs to move anything. Render any scene with the real engine:
  `npm run dev` and open the story at `?step=N`.

## Practice items
- `incident`: 3–5 tempting options, exactly one `best` (an `ok` where a valid but costly fix exists), each with its
  own outcome `scene`, gauge `values`, `why` and a `see` story ref; plus `thinking` (questions to ask first) and a
  `takeaway`. Wrong options must be plausible.
- `spot`: clickable targets keyed by entity id in the start scene; `ask` says how many are right.
- `drill`: `round(rng)` returns 4–6 fresh questions and must be deterministic for a given rng; set `tolerance`
  (1 = exact, 2 = within ×2) and give a worked solution. The validator plays 20 rounds.
- `quiz` (quick check): 6–12 scenario questions, plausible distractors, `why` explains the right answer and the
  tempting wrong one, `see` points at the exact step; spread correct answer positions. Ids `check-<part>[-2]`.

## Blueprints
5–7 stages from one server to large scale; stable entity ids across stages; a `parts` entry for every non-layout
entity (`what`, `go`, `see`); each stage has `scale`, `body`, `trigger` (from stage 1), ≤ 6 `changes`, 2–4
`watch` signals, gauge `values` (use tones sparingly: at most 1–2 per stage), optional `go` excerpt; `assumes`
explains how the rough numbers were estimated.

## Cheatsheets
One file per part (`part` = file name). One section per story in catalog order (`story` set), then "Numbers to
remember" (label order-of-magnitude values as such) and "If you see this" (symptom → likely cause → action).
Cards use table/list/steps/tip/warn/numbers/symptoms/code blocks; code ≤ 15 lines, gofmt-formatted. When a new
story is added to a part, add its section here too.

## Thinking guides and the toolkit
- Mental model ids are fixed in `thinking/ids.ts`; add new ids there first and never rename one. `models.ts` must
  hold one full entry per id.
- A `ThinkingGuide` adds the layer above the lesson text: the one picture to carry (`model`), 3–6 `questions` in
  the order an expert asks them, a 3–6 step `approach`, 2–5 `rulesOfThumb` (say when they fail), 1–3
  `misconceptions`, and 1–3 `models` ids. It must be specific to its topic; a guide that could be pasted into
  another lesson is too generic.

## When you insert a step into an existing story
Step references elsewhere (practice `see`, blueprint parts, cheatsheet cards, thinking models, quick checks) are
0-based and silently shift. After inserting, run `node scripts/list-story-refs.ts` to list every reference with its context and target step title, and fix
the ones that no longer match. The validators cannot catch an in-range wrong step.
