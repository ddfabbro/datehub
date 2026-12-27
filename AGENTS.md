# AGENTS.md

Instructions for AI coding agents working in this repository. Human contributors should start with [README.md](README.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Project

DateHub is a static single-page date planner. Any web host can serve `public/`, at a domain root or in a folder, so keep asset paths relative. Firebase provides Google sign-in and stores a single planner. `firestore.rules` enforces access. The site has no server code. The optional MCP server in `mcp/` runs separately. Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before changing data access or rules.

## Commands

| Task                         | Command               | Notes                                          |
| ---------------------------- | --------------------- | ---------------------------------------------- |
| Install                      | `npm ci`              | Node 24.22.3+ (`.nvmrc`), npm 11.19+. Never `npm install` without a reason: it can rewrite the lockfile. |
| Build                        | `npm run build`       | `public/app.bundle.js`, `public/app.bundle.css` and `public/licenses.json` (git-ignored) |
| Build the MCP server         | `npm run build:mcp`   | `mcp/main.js` → `dist/mcp/server.mjs` (git-ignored) |
| Run the MCP server locally   | `npm run start:mcp`   | Needs `npm start` running. Long-running.       |
| Build the release file       | `npm run package`     | Site and MCP server in one archive in `dist/release/` |
| Run locally                  | `npm start`           | Builds, then starts the Hosting/Auth/Firestore emulators on the offline `demo-datehub` project. Long-running. |
| Unit tests                   | `npm test`            | Vitest, fast, no emulators                     |
| Rules tests                  | `npm run test:rules`  | Needs Java 25+. Starts and stops the emulators itself. `PERMISSION_DENIED` logs are expected. |
| Check a version bump         | `npm run release:check` | Compares against `origin/main`               |
| Update MapLibre              | `npm run update:maplibre -- X.Y.Z` | Refreshes pins from the upstream release, installs with scripts disabled, checks policy, builds and tests |
| Dependency policy            | `npm run deps:check`  | Exact versions, lockfile hashes, reviewed install scripts, SHA-pinned actions |

Run `npm run build && npm test` after every change. Also run `npm run test:rules` when you touch `firestore.rules`, `src/cloud.js`, `src/store.js` or `mcp/`.

## Layout

- `scripts/build.mjs` bundles the app. `scripts/licenses.mjs` generates the license inventory from esbuild metadata, installed npm packages and MapLibre’s source maps. Use `scripts/update-maplibre.mjs` through the npm command above for MapLibre updates. See docs/ARCHITECTURE.md for license checks. Without DATEHUB_WEB_CONFIG the result supports only the emulators. `scripts/configure.mjs` adds the Firebase settings to a bundle, also in a released site. `scripts/package.mjs` packs the release file, which never contains settings. `scripts/web-config.mjs` validates that configuration and the domains in DATEHUB_DOMAINS.
- `src/cloud.js`: the only Firebase module in the app (environment detection, Google auth, reads, transactional saves).
- `src/backup.js`: shared dashboard validation. `tests/rules/restore.js` tests an import on demo-datehub. To test a real backup, set `DATEHUB_REHEARSAL_FILE` to its path, outside Git. It is only loaded into the emulators.
- `src/dates.js` and `src/store.js`: date logic and transactional saves shared by the app and the MCP server. Keep browser and Firebase imports out of them.
- `mcp/`: online MCP server ([docs/MCP.md](docs/MCP.md)). `oauth.js` signs in AI apps, `planner.js` reads and writes as the user, `server.js` defines the tools, `app.js` answers the requests and `main.js` starts it. It must not get tools that delete, share or change settings unless the user asks, or credentials that bypass `firestore.rules`. Never log tokens or dates.
- `src/map-style.js`: MapLibre colors, roads, labels and points of interest for both themes, using OpenFreeMap vector tiles.
- `src/app.js`: UI, account state, navigation, rendering. It imports Lucide, markdown-it, MapLibre GL JS and the MapLibre stylesheet from npm.
- `public/index.html`: page shell with relative links to the generated bundles and app styles.
- `tests/unit/`: Vitest tests. `app.test.js` uses jsdom and mocks MapLibre.
- `tests/rules/`: emulator tests for Google access, invitations, roles and denied paths.
- `scripts/prepare-auth.mjs` renders the owner into the rules and the Google provider configuration. With `--emulator` it writes separate files, with `test@example.com` as the owner, for `npm start` and the rules tests. Never commit or deploy those files.
- `scripts/release-info.mjs`: release planner used by CI. Unit-tested.
- `scripts/check-deps.mjs`: dependency pinning policy used by CI. Unit-tested.
- `.github/workflows/`: `ci.yml` tests changes and publishes stable GitHub releases.

## Rules

- **Never deploy.** Don't run `firebase deploy` or `firebase hosting:channel:deploy`, and never handle service account keys.
- **Don't change `version` in `package.json`** unless the user asks for a release. A version change merged into `main` publishes a stable `vX.Y.Z` GitHub release. Bump with `npm version <v> --no-git-tag-version` so the lockfile stays in sync. Never create `v*` tags by hand.
- **Firestore rules affect live data.** Test both the allowed and the denied paths of every change.
- **Keep environment detection intact.** Only the domains listed at build time may access Firebase. Loopback uses the demo emulators. Reject other hosts.
- **Match the existing code style** in `src/`: compact, one-space indentation, few semicolons. Don't reformat or restyle code you aren't changing. New tooling files (tests, scripts, configs) use conventional formatting.
- **Escape user content** with `esc()` before inserting it into HTML.
- **Pin everything.** Add npm packages with exact versions (`.npmrc` sets `save-exact`), commit the lockfile, and pin GitHub Actions to a full commit SHA with a `# vX.Y.Z` comment. Never add a dependency the task doesn't need. If a new or updated package has an install script, don't approve it yourself: report it to the user, who reviews it and adds the exact `name@version` to `allowScripts` in `package.json`. `npm run deps:check` must pass.
- Don't commit `public/app.bundle.js`, `public/app.bundle.css`, `public/licenses.json`, `.firebase/` or any credentials.
- Use the `demo-datehub` project for anything local. Never point tests or local scripts at a live project.

## Pull requests

- Target `main` through a squash PR. `main` and `v*` tags are protected. The PR title and description become the commit message. CI runs the dependency policy, build and unit tests, the rules tests and the release plan check.
- Fill in `.github/PULL_REQUEST_TEMPLATE.md`. For a release, also update `CHANGELOG.md` and title the PR "Release DateHub X.Y.Z".
- Update the README, `docs/` and this file when commands, layout or workflow change.
