> The project was renamed from Go Academy to Design with Machines Lab on 2026-12-30; this archive keeps the old name.

# Local tracker (issues and pull requests)

This is an archive. Before the repo was on GitHub, issues and pull requests lived here as Markdown files.
New work uses GitHub issues and pull requests; the numbers here are unrelated to the ones on GitHub.

Issues and pull requests are numbered in separate sequences (like GitLab issues and merge requests): issue #4 and PR #14 are unrelated numbers; a PR names the issues it closes in `closes`.

## Layout
- `issues/NNNN-slug.md`: one issue per unit of work. Front matter: `id`, `title`, `status` (open | in-progress | closed), `labels`, `branch`, `closed_by`.
- `prs/NNNN-slug.md`: one pull request per branch. Front matter: `id`, `title`, `status` (open | merged | closed), `branch`, `base`, `closes`, `merge_commit`.

## Workflow
1. An issue is opened on `main` describing the scope and acceptance criteria.
2. Work happens on a branch `content/<chunk>` (one git worktree per branch under `~/go-learn-wt/`), in small commits.
3. The branch adds its PR file under `prs/` with a summary, the verification it ran and any follow-ups.
4. The maintainer reviews it, runs the checks on the merged result and merges with `git merge --no-ff` (the merge commit message names the PR, as GitHub does). The PR file is marked `merged` and the issue `closed`.

## Acceptance criteria shared by every content issue
- Each lesson follows `docs/CONTENT-GUIDE.md` (Go track) or `docs/SD-CONTENT-GUIDE.md` (system design track) and the level's `contentPlan`.
- `node scripts/verify-content.ts <prefix>` passes with 0 failures and 0 warnings for the new lessons.
- `npx tsc -b` is clean; `node scripts/check-links.ts` passes for any new URL.
- Only files owned by the issue are touched (its lesson folder entries and its `part-*.ts` registry); shared files are left for the maintainer, with requests listed in the PR.
