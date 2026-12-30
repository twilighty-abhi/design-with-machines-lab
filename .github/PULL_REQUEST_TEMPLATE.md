## What and why

<!-- What does this change, and why? Link the issue if there is one: Closes #123 -->

## Checks

<!-- Tick what you ran. Remove lines that don't apply. -->

- [ ] `npx tsc -b` and `npm run build` in `web/`
- [ ] `node scripts/verify-content.ts <prefix>` for changed lessons
- [ ] `node scripts/gen-lesson-index.ts` run and its output committed
- [ ] `REQUIRE_THINKING=1 node scripts/check-stories.ts` and `check-extras.ts` for content changes
- [ ] `node scripts/check-scene-layout.ts --strict` for scene changes; `list-story-refs.ts` after inserting story steps
- [ ] `go vet ./...` and `go test ./...` in `server/`
- [ ] Screenshot added for visual changes
