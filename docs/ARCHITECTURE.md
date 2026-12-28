# Architecture

## Single dashboard

The app uses persistent Firebase Google sign-in and watches Auth changes across tabs.
The dashboard lives at `planners/main`.
Whoever hosts the app configures one verified Gmail address in the private rules configuration.
Only that Google account can create a missing root, and only with its own Firebase
Auth UID as `ownerUid`. The owner binding cannot be updated or deleted by clients.
The unrendered rules template denies every claim. The emulators run a copy that pins
`test@example.com`.
Only the owner can initialize `content/meta`, rename the planner, issue invitations,
change roles and remove members. Manage access lists both pending invitations and active members
while the dialog is open. The dashboard link has no token.

Date links use a fragment such as `#/dates/42`. Static hosts receive the site
path only. The app resolves the ID against the authorized dashboard after
sign-in, including on refresh and browser history navigation. Copying a link
omits query parameters and does not change permissions. Missing dates return
to the list. Settings for theme, calendar week start, date format and start
page use local storage in the current browser.

The owner writes `invitations/{lowercaseEmail}` with a role of editor or viewer.
On a denied initial read the app tries to accept the signed-in user's invitation.
Rules require a verified Google identity matching the address. One transaction creates
`members/{uid}` with the address and exact invited role and deletes the invitation.
Neither operation is permitted alone for the recipient. Access is then by UID.
Members can read their own membership. Only the owner can list people or invitations.
Removing a member also clears any pending invitation for that address.
Editors can write dates and update the revision, next ID and label catalog. Readers
can access the full dashboard, so restricting the backup button does not prevent copying.
Display names label contributions but never authorize access. Membership changes are observed independently of revisions.

`npm start` and the rules tests render the same rules template with that test owner.
Use Java 25 or newer.

## Browser licenses

`npm run build` runs offline after dependency installation. `scripts/licenses.mjs`
reads esbuild output metadata to find the installed npm packages contributing
bytes to the site. Package versions and notices come from those package roots.
Firebase notices combine SDK copyright headers with the Apache 2.0 terms.
Development tools and the separate MCP bundle have their own dependency trees.

The build writes the inventory to `public/licenses.json` for About DateHub.
Identical notice texts are stored once. Different versions of the same library
appear separately.

### Updating browser libraries

The app imports Lucide, markdown-it and MapLibre GL JS from npm. Esbuild
emits MapLibre's stylesheet as `public/app.bundle.css`. Load it before
`styles.css` so DateHub's map overrides take precedence.

MapLibre ships precompiled JavaScript, so esbuild cannot see the packages inside
it. The generator lists every package MapLibre declares, directly or indirectly,
at the version in `package-lock.json`. A listed version can differ slightly from
the bundled one, and some listed packages may not be in the bundle. `@types/*`
and `@mapbox/jsonlint-lines-primitives` are skipped because their code is not
shipped. If MapLibre bundles a package it does not declare, credit it by hand.

MapLibre and style-spec ship the same BSD terms and notices for Mapbox GL JS,
glfx.js and d3-color. The generator checks their combined digest independent
of section order, whitespace and MapLibre copyright years. This also handles
style-spec packages declaring ISC while distributing BSD-3-Clause terms.
The murmurhash-js notice comes from its README.

A version bump alone needs no license review. Investigate changed terms and
missing license files before accepting an update. Do not replace a digest
without checking the revised notices.

Firebase and Feather (via Lucide) omit full license
texts. The build finds the standard Apache 2.0 and MIT terms in installed
packages listed in the lockfile. It verifies SHA-256 digests after collapsing
whitespace, then adds the original copyright lines. These source packages
only supply text and do not enter the inventory unless shipped in the app.
If no text matches, review the upstream terms before changing a digest.
Recheck the copyright lines when updating these libraries. Run `npm run build`
and `npm test` and inspect the generated inventory.

## Map

The browser applies the MapLibre style in `src/map-style.js` to OpenFreeMap
vector tiles. Both themes use the same source. Labels and points of interest
depend on the zoom level and available features. Planner pins remain separate
DOM markers above the basemap. Each date can store its pin in the optional
`emoji` field. The form and the MCP server turn codes such as `:ramen:` into emoji
with Slack's codes from `emojibase-data`, through `src/emoji.js`. Without an emoji,
the app picks one from the labels or uses a heart.
Captions that would cover another pin or caption are hidden until you zoom in.

The editor and the MCP server can fill in the location from a full Google Maps link. `mapLink()` in
`src/dates.js` reads the name and coordinates from the link text, without a
request to Google, and the link isn't saved. Short `maps.app.goo.gl` links don't
contain the location, and the browser can't read where they lead.

## Security rules

The app runs only on the domains listed at build time (`DATEHUB_DOMAINS`, or the
project's default Firebase domains). Loopback hosts (`localhost`, `127.0.0.1`,
`[::1]`) always use the demo emulators. Other domains are rejected. Firestore independently enforces access even outside the browser.

Under `planners/main`, `content/meta` stores the name, catalog, next ID and revision.
Each date has a document at `content/{id}`. The client compares revisions in a
transaction before writing changes. The app shows a change before it is saved, saves in
order, and undoes it if the save fails. No other planner ID is permitted.

All other paths, and all anonymous users, are denied.

Compare the published rules before release and run `npm run test:rules` after
any changes to cloud access or rules.

## Using another backend

Firebase is the only supported backend. In the app, `src/cloud.js` is the only module that talks to
it, so another backend means replacing that file and keeping its exports. The optional
[MCP server](MCP.md) has its own connection in `mcp/planner.js`.

| Export | Purpose |
| --- | --- |
| `observe`, `login`, `logout` | Report the signed-in account, sign in and sign out |
| `subscribe`, `stop` | Deliver the planner and the account's role, live, until stopped |
| `save`, `restore`, `validateImport` | Save changes against a revision, and import a backup |
| `invite`, `changeAccess`, `watchSharing` | Manage invitations and members, for the owner |
| `explain`, `emulated` | Turn errors into messages, and tell whether this is a local setup |

The browser is not trusted. A new backend must enforce everything in `firestore.rules`
on its own side, with tests like those in `tests/rules/`.

## Text revisions

The Comments tab shows the discussion. Edit history shows date changes in append order.
Older history entries have only a day. New ones include an ISO timestamp. The
`after` comment offset remains for compatibility with older clients.

When text changes, the date or comment stores the previous text, the editor's
display name and the time of the edit in `versions`. The current text stays in
`desc` or `msg`. Everyone who can read the date can also read these versions,
including in backups. Versions count toward the date size limit and disappear
with the date or comment.

New comments have a random UUID and an `authorUid`. New reactions store
`reactionUids` alongside the display names in each emoji's `reactions` list.
An empty ID marks a legacy name. The app retains its display-name fallback
for older entries. MCP only edits comments and removes reactions linked to
the signed-in UID. For older comments, MCP derives an ID from the date ID,
author, creation time and earliest available text. Ambiguous targets are rejected.
Account IDs are part of the shared document and backups. MCP returns ownership
flags instead of UIDs. Firestore permissions still apply to the entire date
document. These checks are client behavior, not separate per-comment rules.

## Limits

- Each date must stay under 900,000 JSON bytes (Firestore's document limit is 1 MiB).
- Imports and bulk changes write at most 450 dates per save (Firestore's transaction limit is 500 writes).
- Dashboard names are at most 36 characters; date titles at most 120.
- Saves use an optimistic revision number (`meta.rev`). If another editor saved first, the app undoes your change, shows theirs and keeps what you typed.
- Saving requires a connection.
