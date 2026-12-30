# Contributing to Design with Machines Lab

Thanks for helping. Corrections to lessons are as welcome as code: if something is wrong, outdated or confusing,
[open an issue](https://github.com/twilighty-abhi/design-with-machines-lab/issues/new/choose).

For a large change, such as a new lab, lesson or visualization type, please open an issue first so we can agree on
the scope. Report security problems privately, as described in [SECURITY.md](SECURITY.md).

Questions and ideas go to [GitHub Discussions](https://github.com/twilighty-abhi/design-with-machines-lab/discussions).
New to the project? Look for issues labelled
[good first issue](https://github.com/twilighty-abhi/design-with-machines-lab/issues?q=is%3Aopen+label%3A%22good+first+issue%22).

## Set up

Running Go code (the sandbox, `verify-content`) needs x86-64 Linux and the tools listed in the
[README](README.md#requirements). UI and content work, including stories, practice, blueprints, cheatsheets and
their validators, also works on macOS with Node 22.18+ (`cd web && npm ci && npm run dev`).

```bash
git clone https://github.com/<you>/design-with-machines-lab.git    # your fork
cd design-with-machines-lab
scripts/setup.sh
scripts/dev.sh      # UI with hot reload on :5190, API on :8790
```

## Where things are

| To change | Look in | Read first |
|---|---|---|
| A Go lesson | `web/src/content/lessons/l1` to `l7` | [Content guide](docs/CONTENT-GUIDE.md) |
| A system design lesson | `web/src/content/lessons/sd` | [System design guide](docs/SD-CONTENT-GUIDE.md) |
| A story, practice item, blueprint, cheatsheet or thinking guide | `web/src/content/{stories,practice,blueprints,cheatsheets,thinking}` | [Interactive content guide](docs/INTERACTIVE-CONTENT-GUIDE.md) |
| A visualization or lab | `web/src/viz`, `web/src/labs` | [Design language](docs/DESIGN.md) |
| The animated scene engine | `web/src/viz/scene` | [Design language: motion](docs/DESIGN.md#motion), D-028 in [DECISIONS.md](DECISIONS.md) |
| The code runner | `server/` | [Server README](server/README.md) |

[AGENTS.md](AGENTS.md) has the full layout and rules, and [DECISIONS.md](DECISIONS.md) explains why things are built
this way.

## Rules for content

- Every code sample must compile and produce exactly the output shown. `verify-content` checks this with real Go.
- Don't invent URLs, APIs or version facts. Say which Go version changed a behavior.
- Separate what the Go spec guarantees from how the current implementation works.
- Label simulations as simulations.
- Every lesson and story has a "How to think about it" guide; new ones need one too.
- Story-step references are 0-based. If you insert a step into a story, run `node scripts/list-story-refs.ts` and
  fix references that now point at the wrong step.
- Submit only work you have the right to license. Don't paste text or images from books, courses or other sites;
  write it yourself.

## Check your change

Run what applies. CI runs all of these except the link check.

```bash
# in web/
npx tsc -b
npm run build
node scripts/gen-lesson-index.ts               # after changing lessons, projects or challenges; commit the result
node scripts/verify-content.ts l2-slices       # an id prefix, or nothing for every lesson (Linux)
REQUIRE_THINKING=1 node scripts/check-stories.ts            # stories
REQUIRE_THINKING=1 node scripts/check-extras.ts             # practice, blueprints, cheatsheets, thinking, lessons
node scripts/check-scene-layout.ts --strict --top=15        # overlaps in every scene
for t in src/labs/*/*.test.ts src/viz/c/sim.test.ts src/viz/sd/models.test.ts; do node $t; done   # lab engines
node scripts/check-links.ts                    # if you added links

# in server/
export GOROOT="$PWD/../toolchain/go" GOTOOLCHAIN=local
"$GOROOT/bin/go" vet ./... && "$GOROOT/bin/go" test ./...
```

## Open a pull request

1. Branch from `main` and keep the change focused.
2. Use [Conventional Commits](https://www.conventionalcommits.org/): `fix(server): ...`, `content(l4): ...`,
   `feat(viz): ...`.
3. Explain what changed and why, and list the checks you ran. Add a screenshot for visual changes.

The `tracker/` folder is the record of work done before the project moved to GitHub. New work uses GitHub issues and
pull requests, so don't add files there.

By contributing, you agree that your work is licensed under the [MIT License](LICENSE), and to follow the
[code of conduct](CODE_OF_CONDUCT.md).
