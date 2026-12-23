---
id: 30
title: "Add the glossary terms requested in content PRs and link them from lessons"
status: closed
labels: [content, glossary]
branch: content/glossary
closed_by: PR #39 (63c548d)
---

## Scope
Every content PR in `tracker/prs/` lists glossary terms its lessons need.

1. Add them to `web/src/content/glossary.ts` (Go terms) or `web/src/content/glossary-sd.ts` (system design terms). Use precise, short definitions with a real link where useful, and no duplicates of existing ids.
2. Set each merged lesson's `glossary` field to the ids it teaches.

## Acceptance criteria
- `tsc` is clean, and `verify-content` passes for every touched lesson.
- `check-links` passes for new URLs.
- Every glossary id referenced by a lesson exists.
