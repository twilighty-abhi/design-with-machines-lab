# Design with Machines Lab

[![CI](https://github.com/twilighty-abhi/design-with-machines-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/twilighty-abhi/design-with-machines-lab/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/website-live-brightgreen.svg)](https://twilighty-abhi.github.io/design-with-machines-lab/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/twilighty-abhi/design-with-machines-lab)](https://github.com/twilighty-abhi/design-with-machines-lab/releases)
[![Good first issues](https://img.shields.io/github/issues/twilighty-abhi/design-with-machines-lab/good%20first%20issue?label=good%20first%20issues)](https://github.com/twilighty-abhi/design-with-machines-lab/issues?q=is%3Aopen+label%3A%22good+first+issue%22)

Learn Go, system design and production engineering by doing: interactive lessons, step-through animated system stories,
labs and exercises that run on the real Go toolchain. It is written for software engineers who are new to Go.
(The project was called Go Academy until December 2026.)

**[Open Design with Machines Lab on the web →](https://twilighty-abhi.github.io/design-with-machines-lab/)** Everything works in
your browser (lessons, stories, practice, blueprints, cheatsheets, labs and quizzes) except running Go code and
checking exercises, which needs the [local install](#quick-start).

![A lesson on slice internals, with its goals, stages and outline](docs/images/lesson.png)

## What's inside

| Track | Content |
|---|---|
| **Go engineering** | 342 lessons in 7 levels, from a first program to runtime internals and production |
| **System design and architecture** | 145 lessons in 8 levels, from networking basics to full case studies |
| **Production engineering** | 11 larger projects in 6 stages that combine both tracks |
| **Stories** | 88 step-through animated stories in 12 parts, from "How to think" and "Inside a Go service" to whole-system designs and engineering practice |
| **Practice** | 38 incidents, spot-the-part puzzles, numeric drills and quick checks |
| **Blueprints** | 6 product architectures grown from one server to large scale |
| **Cheatsheets** | 12 printable one-page summaries |
| **Thinking toolkit** | 31 mental models; every lesson has a "How to think about it" guide |

- **Real Go, not a simulation.** Examples and 614 graded exercises are compiled and run locally in a sandbox.
- **Stories.** Step through a request, a failure or a whole system one frame at a time, with an animation and a
  short explanation for each step.
- **Labs.** Design an architecture, break a cluster, look inside a database, add load to a system, and step through
  cloud deploys and network calls. These are simulations, and each one states its assumptions.
- **Practice.** Incidents where you pick a fix and watch what happens, spot-the-weak-point puzzles, drills with fresh
  numbers every round, and a quick check for every part.
- **Blueprints and cheatsheets.** Six product architectures grown from one server to large scale, and a printable
  summary page for every part.
- **Learn how to think.** Every lesson and story has a "How to think about it" guide; the Thinking toolkit explains
  31 mental models such as *find the bottleneck* and *ask what happens when it fails*.
- **Projects and review.** 47 projects, 10 system design challenges, quizzes, spaced repetition, a 675-term glossary
  and search.
- **Private.** No account. Your progress stays in your browser.

| Stories | Practice |
|---|---|
| ![A load balancing story at step 4, with the isometric scene, metrics and what changed](docs/images/story.png) | ![A practice incident after picking the best fix](docs/images/practice.png) |

| Blueprints | Cheatsheets |
|---|---|
| ![A SaaS blueprint at stage 5 of 7 with its parts and gauges](docs/images/blueprint.png) | ![The scaling cheatsheet](docs/images/cheatsheet.png) |

| Playground | Labs |
|---|---|
| ![The playground running a Go program](docs/images/playground.png) | ![The list of interactive labs](docs/images/labs.png) |

## Requirements

- **x86-64 Linux.** The code runner uses Linux namespaces, so macOS and Windows are not supported.
- **Node.js 22.18 or newer**, with npm
- **bubblewrap 0.8 or newer**, and `curl`
- Optional, for the race detector: `gcc`, `libc6-dev` and a systemd user session

On Ubuntu or Debian: `sudo apt install bubblewrap curl gcc libc6-dev`. You don't need to install Go; setup downloads the
pinned version (1.27.5) and verifies its checksum.

## Quick start

```bash
git clone https://github.com/twilighty-abhi/design-with-machines-lab.git
cd design-with-machines-lab
scripts/setup.sh      # downloads Go into toolchain/ and installs the web packages
scripts/start.sh      # builds everything and starts the app
```

Then open <http://127.0.0.1:8790/>.

**Ubuntu 24.04 or newer:** if setup says AppArmor blocks user namespaces, run `scripts/setup.sh --install-apparmor` once.
It uses `sudo` to install a profile that lets `/usr/bin/bwrap` create them. The
[server README](server/README.md#what-is-not-protected-be-honest) explains the trade-off and how to undo it.

## Security

The app listens only on your own machine and has no login. Code runs without network access or access to your files,
but the sandbox is not a virtual machine. **Don't expose the app to the internet.** See [SECURITY.md](SECURITY.md) for
the limits and how to report a vulnerability.

## Development

`scripts/dev.sh` starts the server on :8790 and the UI with hot reload on :5190. UI and content work (stories,
practice, blueprints, cheatsheets, thinking guides and their validators) also runs on macOS; only the code runner
needs Linux. [docs/OPERATIONS.md](docs/OPERATIONS.md) lists every check CI runs.

| Folder | What it holds |
|---|---|
| `web/` | React and TypeScript app, including all lessons, visualizations and labs |
| `server/` | Go server and sandboxed code runner, standard library only |
| `examples/` | Tested Go programs used by the labs |
| `docs/` | Content guides ([lessons](docs/CONTENT-GUIDE.md), [interactive content](docs/INTERACTIVE-CONTENT-GUIDE.md)), [operations](docs/OPERATIONS.md), design language, specs and [status](docs/STATUS.md); decisions in [DECISIONS.md](DECISIONS.md) |
| `tracker/` | Issues and pull requests from before the project was on GitHub |

## Project status

Version 1.0 was released on 31 December 2026 (see the [changelog](CHANGELOG.md)). It is maintained by one person in
spare time; [docs/STATUS.md](docs/STATUS.md) lists known issues and what is next. Questions and ideas are welcome
in [GitHub Discussions](https://github.com/twilighty-abhi/design-with-machines-lab/discussions).

## Contributing

Corrections, lessons, stories, practice items and code are all welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md),
or pick a [good first issue](https://github.com/twilighty-abhi/design-with-machines-lab/issues?q=is%3Aopen+label%3A%22good+first+issue%22).

Most of the code and lessons were written with AI coding agents. The code samples are checked against real Go, but the
explanations can still contain mistakes, so please [report any you find](https://github.com/twilighty-abhi/design-with-machines-lab/issues/new/choose).

## Credits

Made by **[Abhiram N J](https://abhiramnj.com)** ([GitHub](https://github.com/twilighty-abhi) ·
[X](https://x.com/TwilightyAbhi) · [Peerlist](https://peerlist.io/abhiramnj)).

It was built with care, but it may still contain mistakes. If you find one, please
[open an issue](https://github.com/twilighty-abhi/design-with-machines-lab/issues/new/choose) or
[contribute a fix](CONTRIBUTING.md). Every correction helps the next learner.

## License

[MIT](LICENSE). If you reference the project in your own work, [CITATION.cff](CITATION.cff) has the details.
A few files and dependencies have their own licenses; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Design with Machines Lab is not affiliated with Google or the Go project.
