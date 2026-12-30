# Changelog

Notable changes to Design with Machines Lab. The project follows [Semantic Versioning](https://semver.org/) from
1.0.0; dates are when the change reached `main`. Day-to-day history is in the git log and the merged pull requests.

## [1.0.0] - 2026-12-31

First public release under the new name.

### Added
- **Stories**: 88 step-through animated system stories in 12 parts, rendered by a new isometric scene engine, each
  with Go excerpts, links to lessons, a "Think like an engineer" guide and predict-before-you-look prompts (#1).
- **Practice**: 38 items: incidents where you pick a fix and watch the outcome, spot-the-part puzzles, numeric
  drills with fresh numbers and quick checks for every part (#1).
- **Blueprints**: six product architectures grown from one server to large scale (#1).
- **Cheatsheets**: twelve printable one-page summaries (#1).
- **Thinking toolkit**: 31 mental models, and a "How to think about it" guide on all 487 lessons (#1).
- Nibble, the mouse-engineer mascot, a new logo, favicon and social image (#1).
- A credits footer on every page and a GitHub link in the header (#4, #5).
- Content validators (`check-stories`, `check-extras`) and a scene-layout lint over all 1,186 scenes, all in CI
  (#1, #2, #3).

### Changed
- Renamed from Go Academy to **Design with Machines Lab**; the repository and the website moved to
  `design-with-machines-lab`, and saved progress migrates automatically (#1).
- Smoother animations across stories, practice, blueprints, lesson visuals and labs; many UI fixes for phones,
  keyboard use, scrolling, dark mode and the mobile menu (#2).
- Static GitHub Pages build of the whole app, without the code runner (#1).

### Documentation
- Decisions D-022 to D-031, an interactive content guide and an operations guide (#3).

## Before 1.0.0

The Go Academy releases: 487 lessons across the Go and system design tracks, labs, projects, design challenges and
the sandboxed Go runner. Their history is in [`tracker/`](tracker/) and in the git log.

[1.0.0]: https://github.com/twilighty-abhi/design-with-machines-lab/releases/tag/v1.0.0
