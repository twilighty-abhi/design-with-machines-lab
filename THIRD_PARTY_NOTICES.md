# Third-party notices

Design with Machines Lab's own code and course content are under the [MIT License](LICENSE).
The material below belongs to others and keeps its own license.

## Included in this repository

| File | Source | License |
|---|---|---|
| `docs/go1.27-release-notes.txt` | [Go 1.27 release notes](https://go.dev/doc/go1.27), The Go Authors; converted to plain text | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); code samples under the [Go BSD license](https://go.dev/LICENSE) |
| `web/src/components/icons.tsx` (the `github` icon path) | [Lucide](https://lucide.dev) | [ISC](https://github.com/lucide-icons/lucide/blob/main/LICENSE). The GitHub mark is a trademark of GitHub, Inc. |
| `web/public/icons.svg` | Vite project template | [MIT](https://github.com/vitejs/vite/blob/main/LICENSE). The brand logos in it are trademarks of their owners |

## Downloaded at setup, not included

- **Go toolchain**: `scripts/setup.sh` downloads it from go.dev. [BSD-3-Clause](https://go.dev/LICENSE).
- **npm packages**: installed from `web/package-lock.json`, which records each package's license.
  - The libraries in the built web app (React, React Router, Zustand, CodeMirror, Lezer) are MIT.
  - The bundled fonts, Inter and JetBrains Mono, are under the
    [SIL Open Font License 1.1](https://openfontlicense.org/). If you redistribute a build, include their license
    files from `web/node_modules/@fontsource-variable/*/LICENSE`.
  - Some build-only tools use Apache-2.0, MPL-2.0, BSD-3-Clause, ISC, 0BSD or BlueOak-1.0.0.
- **bubblewrap**: a system package that the server runs as a separate program. LGPL-2.0-or-later.

Design with Machines Lab is an independent project. It is not affiliated with or endorsed by Google or the Go project.
