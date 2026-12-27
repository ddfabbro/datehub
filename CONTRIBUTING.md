# Contributing

Thanks for helping improve DateHub. Please follow the [code of conduct](CODE_OF_CONDUCT.md). This guide covers the development workflow. For setting up the project locally, see [Run it on your machine](README.md#run-it-on-your-machine).

## Workflow

1. Fork the repository, or create a topic branch if you have write access. Branch from `main`.
2. Make your change. Keep pull requests focused on one thing, and add a regression test for a bug fix.
3. Run the checks:

   ```sh
   npm run build
   npm test
   npm run deps:check
   npm run test:rules   # if you touched firestore.rules, src/cloud.js, src/store.js or mcp/
   ```

4. Open a pull request against `main` and fill in the template. Include screenshots for visible changes.

`main` is protected: every change arrives through a pull request, CI must pass on a branch that is up to date with `main`, and pull requests are squashed into one commit. The title and description become the commit message.

## Releases

Leave the `version` in `package.json` unchanged unless you're preparing a release. Merging a new version into `main` publishes a GitHub release and its `vX.Y.Z` tag, which can't be moved or deleted.

1. Run `npm version X.Y.Z --no-git-tag-version`.
2. Describe the user-visible changes in [CHANGELOG.md](CHANGELOG.md).
3. Open a pull request titled "Release DateHub X.Y.Z".

## Project layout

```
.
├── src/                    App source, bundled by esbuild
│   ├── app.js              UI, routing and rendering
│   ├── backup.js           Dashboard data validation
│   ├── cloud.js            Google sign-in, session and Firestore reads and writes
│   ├── dates.js            Date logic shared with the MCP server
│   ├── map-style.js        Map colors, layers and zoom levels
│   └── store.js            Saving, shared with the MCP server
├── mcp/                    Online MCP server for AI assistants
├── public/                 The static site, served by any web host
│   ├── index.html          Page shell
│   ├── styles.css
│   ├── app.bundle.js       Generated JavaScript (git-ignored)
│   ├── app.bundle.css      Generated MapLibre styles (git-ignored)
│   └── licenses.json       Generated library inventory for About (git-ignored)
├── tests/
│   ├── unit/               Vitest unit and DOM smoke tests
│   └── rules/              Firestore rules tests (need the emulators)
├── scripts/
│   ├── build.mjs           Bundles the app
│   ├── licenses.mjs        Generates the browser license inventory and notices
│   ├── update-maplibre.mjs Updates MapLibre and its dependency pins
│   ├── prepare-auth.mjs    Renders the owner into the rules and auth configuration
│   ├── check-deps.mjs      Dependency policy: exact versions, hashes, reviewed install scripts, SHA-pinned actions
│   └── release-info.mjs    Validates stable releases
├── .github/workflows/      CI and GitHub releases
├── firebase.json           Hosting, Firestore and emulator configuration
├── firestore.rules         Planner access rules
└── docs/                   Architecture documentation
```

## Code style

- The app is plain JavaScript (ES modules) with no framework. `src/app.js` and `src/cloud.js` use a compact style: one-space indentation, few semicolons and short names. Match the style of the code around your change rather than reformatting it.
- In the app, keep `src/cloud.js` the only module that talks to Firebase. The MCP server does so in `mcp/planner.js`.
- Keep the generated bundles and license inventory out of Git. CI builds them.
- Escape user-provided text before you put it in HTML (`esc()` in `src/app.js`).

## Tests

- **Unit tests** (`tests/unit/`) run with Vitest. `cloud.test.js` covers environment detection, error messages and validation. `app.test.js` loads the app in jsdom and checks the first screen. `release-info.test.js` and `check-deps.test.js` cover the release and dependency tooling.
- **Rules tests** (`tests/rules/`) run against the Firestore and Auth emulators. Any change to `firestore.rules` needs coverage of both the allowed and the denied paths.

Add a test with every bug fix or behaviour change you can cover this way.

## Firestore rules

Rules changes affect live planner data. Read [Security rules](docs/ARCHITECTURE.md#security-rules) before changing `firestore.rules`.

## Dependencies

For MapLibre, run `npm run update:maplibre -- X.Y.Z` with the target release.
This refreshes the npm overrides and tslib pin, installs with scripts disabled,
then runs the dependency check, build and unit tests. Include both package files
in the change. See [Browser licenses](docs/ARCHITECTURE.md#browser-licenses).

Everything that runs in the build or in CI is pinned, and `npm run deps:check` (a required CI check) enforces it:

- **npm packages** use exact versions in `package.json` (`.npmrc` sets `save-exact`). `package-lock.json` pins every transitive package to a version, a registry URL and a sha512 hash, which `npm ci` verifies.
- **Install scripts** only run for packages approved at an exact version in `allowScripts` in `package.json`. Others are denied (`false`). When a dependency update brings a new version of a package with an install script, read the script, then update its `name@version` entry (`npm install-scripts approve <pkg>`).
- **GitHub Actions** are pinned to full commit SHAs with a `# vX.Y.Z` comment, and runners use a fixed image (`ubuntu-24.04`).
- **Toolchain**: `.nvmrc` pins Node, and CI pins the Java build used by the emulators.

[Dependabot](.github/dependabot.yml) proposes updates weekly. It waits 8 days after a release before proposing it, and `min-release-age` in `.npmrc` makes npm wait as long. Review its PRs like any other change: check the changelog and the lockfile diff, and keep the install script approvals current.

To add a dependency, think twice, then:

```sh
npm install --save-exact <pkg>@<version>
npm run deps:check
```

## Commit messages

Write short, imperative pull request titles ("Add map clustering", "Fix calendar on Safari"). They become the commit subjects and the release notes, so make them meaningful to users.
