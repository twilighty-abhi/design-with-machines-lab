# Content guide (for lesson authors)

Target: **Go 1.27** (latest stable at build time: go1.27.5, verified from go.dev/VERSION on 2026-12-23).
Release notes for 1.27 are saved in `docs/go1.27-release-notes.txt`. Do not invent version facts; when a
behavior changed in a specific release (e.g. Go 1.22 per-iteration loop variables, range-over-int in 1.22,
range-over-func iterators in 1.23, Swiss-table maps in 1.24, `go` directive / toolchain lines since 1.21,
generic methods in 1.27), state the version, and only if you are sure.

## The learner
Experienced software engineer, new to Go. Skip "what is a variable"; explain every **Go-specific**
idea from first principles. For each major concept cover: what it is, why Go has it, what problem it
solves, how it works internally, how to use it, when to use it, common beginner mistakes.
Keep prose tight. Short paragraphs (2–4 sentences). No filler, no hype.

## Files
- Schema: `web/src/types/content.ts` (Lesson etc.) and `web/src/types/viz.ts` (visualizations). Read both fully.
- Level 1 lesson ids/titles are fixed in `web/src/content/levels/l1.ts`. Use exactly those ids.
- One lesson per file: `web/src/content/lessons/l1/<lesson-id>.ts`, `export const lesson: Lesson = {...}`.
- Register lessons in your part file (`lessons/l1/part-a.ts` etc.) with `.ts` import extensions and `import type` for types.
- Use template literals for code; remember to escape backticks and `${` inside them. Code uses tabs for indentation (gofmt style).

## Every lesson must have (see Lesson type)
1. `intro` – concept introduction; 2. `analogy`; 3. `visual` – an interactive VizSpec where a visual
genuinely teaches (strongly preferred; use `exec` traces for anything about values/memory/calls);
4. `internals` – how Go implements it. Clearly label **spec guarantee** vs **gc implementation detail**;
optional `deepDive` for advanced detail (progressive disclosure); 5. `example` – a small complete
`package main` program, runnable, with exact `expectedOutput`; 7. `walkthrough` – steps over line
ranges of the example; 8. `mistakes` (2–4, with wrong/right code and the actual compiler error text
when it's a compile error); 9. `bestPractices` (3–5); 10. `quiz` – 3–5 questions mixing `mcq`,
`predict`, `findbug`; 11. `exercises` – 1–2 (kinds: complete / challenge / debug) graded by real Go
(`output` or `test` check), with 2–3 progressive hints; 12. `summary` (3–6 bullets);
13. `furtherReading` – 2–5 links.

## Exec traces (`visual.spec.kind === 'exec'`)
Hand-authored step-by-step traces. They MUST be faithful to what the program does: values, order,
output. Frames list bottom→top. Mark changed vars with `changed: true`. Use illustrative addresses
like `0xc000012080` and say in the caption that addresses are illustrative. Use `heap` only when Go
would (or may) heap-allocate in the model you are teaching; when escape analysis decides, say so.
6–14 steps is a good size.

## Code rules
- Idiomatic, gofmt-formatted, compiles with Go 1.27, passes `go vet`.
- Standard library only. Deterministic output for anything with `expectedOutput` / predict questions
  (no map iteration order, no goroutine ordering, no time).
- If a program can't run in the sandbox (network, reading files the sandbox lacks, servers, infinite
  loops), set `runnable: false` with `notRunnableReason`.
- Exercises: `starter` must compile where possible (use `// TODO` and return zero values) but must NOT
  pass the check; `solution` must pass. For `test` checks, `testCode` is a complete `main_test.go` in
  `package main` that tests functions the learner writes; the program still needs a `func main()`.
  For `debug` exercises the starter contains the bug(s) (a compile error is acceptable there).

## Config snippets
Kubernetes manifests, GitHub Actions workflows, Dockerfiles, Terraform, nginx, Caddy, compose files,
Prometheus rules and other config in fenced blocks (and in lab data) must be valid for the real tool.
- Tag the fence with the language: `yaml`, `dockerfile`, `hcl`, `nginx`, `json`, `ini`, `nft` ...
  The snippet's kind (Kubernetes, Actions, compose, rules ...) is detected from its content.
- Write complete documents where you can (a Kubernetes object with `apiVersion`/`kind`, a workflow with
  `on:` and `jobs:`, a Dockerfile that starts with `FROM` and only copies from stages it defines).
- **Fragments.** When a block is deliberately partial (a container excerpt, one job, a single stage),
  add `fragment` after the language in the fence: ```` ```yaml fragment ```` (with the `fence()` helper:
  `fence(code, 'yaml fragment')`). The renderer ignores the word; the validator then wraps Kubernetes and
  Actions fragments into a minimal document before checking them, relaxes the stage rules for
  Dockerfile fragments, and runs only `terraform fmt` on HCL fragments. Use it only when completing the
  snippet would hurt the lesson. An unmarked partial snippet is an error.
- `right` code in common mistakes is checked too (partial code there is treated as a fragment);
  `wrong` code and quiz code are not, since they are often broken on purpose.

Run the validator (from `web/`):
```
node scripts/validate-snippets.ts             # everything; exit 1 if any snippet is invalid
node scripts/validate-snippets.ts b6-         # only snippet ids containing "b6-"
node scripts/validate-snippets.ts --list      # list snippets with their detected kind
node scripts/validate-snippets.ts --online    # also fetch each action's action.yml at the pinned ref,
                                              # so missing versions and unknown inputs are errors
```
It uses whichever of these it finds on `PATH` and lists the ones it skipped:
`kubeconform` (Kubernetes 1.38.0 schemas, strict; CRDs such as Gateway API, Argo CD and Flux from the
datreeio CRDs-catalog), `actionlint` (+ `shellcheck` for `run:` scripts), `hadolint`, `terraform`
(`fmt -check`, then `init -backend=false` + `validate`; downloads providers), `nginx` (≥ 1.25.1, for
`nginx -t`; server-block excerpts are wrapped in `http {}`), `caddy`, `promtool`, `otelcol` (the
OpenTelemetry Collector core distribution), `docker` (`docker compose config` only, no daemon),
`yamllint` and `nft` (`nft -c` needs CAP_NET_ADMIN, so it is usually skipped). Schemas and Terraform
providers are cached in `.cache/snippets` (the AWS provider is ~800 MB); set `SNIPPETS_CACHE` to put
them elsewhere, and `SNIPPETS_TMPDIR` for the scratch files. Tools can live anywhere, e.g.
`PATH=/path/to/validator-bin:$PATH node scripts/validate-snippets.ts`. Lab config generated at runtime
is listed in `LAB_GENERATORS` in the script; keep it in step when a lab changes what it generates.

## Links
Only real URLs you have verified exist (fetch them with curl -sI / -sL if unsure). Prefer: go.dev/doc,
go.dev/ref/spec (with #anchors that exist), go.dev/tour, go.dev/blog, pkg.go.dev, gobyexample.com,
github.com/uber-go/guide, exercism.org/tracks/go. Never invent a URL.

## Verify before you finish
```
cd ~/go-learn/web
node scripts/verify-content.ts <id-prefix>     # runs every example/predict/solution through real Go 1.27
node scripts/gen-lesson-index.ts               # refresh the generated lesson index and search corpus
npx tsc -p tsconfig.app.json --noEmit           # type-check
```
Both must be clean for your lessons.

> Markdown tables are supported in any Md field: a `| a | b |` header row, a `|---|---|` separator row, then `| ... |` rows. Escape a literal pipe inside a cell as `\|`.
