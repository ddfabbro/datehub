# DateHub

[![CI](https://github.com/ddfabbro/datehub/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/ddfabbro/datehub/actions/workflows/ci.yml?query=branch%3Amain)

DateHub is a private date planner for two people, or a few. Collect ideas for
dates, put them on a shared calendar, talk about them, and see on a map where
you have been.

It is a small web app written in plain JavaScript. People sign in with their
Google account.

DateHub requires Firebase, which stores the data and handles sign-in. To put it
online you need a Firebase project of your own. The free plan is enough for a
small group. The site itself is static, so you can host it anywhere.

## Features

- Calendar and yearly activity graph
- Browse 30 dates at a time with **Show more**. Search and filters cover the whole planner.
- Light and dark maps with wheel and pinch zoom. Zoom in for stations, landmarks, parks and places to eat.
- An emoji of your choice for each date's map pin
- Show all pinned dates on the map, or only the scheduled ones
- Fill in a date's location and coordinates from a full Google Maps link
- Comments (Markdown) and emoji reactions
- Sharing by invitation, as viewer or editor
- Optional [MCP server](docs/MCP.md) for AI assistants to search dates, edit plans, review history, comment and react with your permissions
- Backup and restore as a JSON file
- Apricot, Lagoon and system themes

## Private date links and settings

Open a date and choose **Copy link** to copy its private link. A link such as `#/dates/42` opens that thread
after sign-in. It grants no access. The owner can invite someone under
**Settings > Manage access**. An invitation gives access to the entire
dashboard.

Click the gear to open **Settings > General**. Theme, week start, date
format and start page are saved in this browser. The owner can also rename
the dashboard, manage access and download or restore backups. **About DateHub**
shows the app version, source, changelog and **Open-source licenses**.
Expand a library to read its license and visit its project website.

## Run it on your machine

You need:

- [Git](https://git-scm.com/)
- [Node.js](https://nodejs.org/) 24 (24.22.3 or later)
- [Java](https://adoptium.net/) 25 or later, used by the Firebase emulators

You do not need a Firebase or Google account.

    git clone https://github.com/ddfabbro/datehub.git
    cd datehub
    npm ci
    npm start

Wait until it says that all emulators are ready. The first start takes longer,
because it downloads the emulators. Then open http://localhost:5000.

There is no sign-in on your machine. You go straight to the dashboard as
test@example.com, the owner of a test planner. A hosted DateHub always asks for
a Google account.

Press Ctrl+C to stop. Everything you added is then deleted, so each start gives
you an empty planner.

### Changing the code

The source is in `src/`. After a change, build it again and reload the page:

    npm run build

You can do this in a second terminal while `npm start` is running.

### Signing in as someone else

To try sharing, invite viewer@example.com from **Settings > Manage access**. Then open this
address in a private window:

    http://localhost:5000/?as=viewer@example.com

### Running the tests

    npm test              # quick tests
    npm run test:rules    # database access rules

Stop `npm start` before you run `test:rules`, because both use the same ports.
It prints many PERMISSION_DENIED lines. That is normal: it checks that
strangers are kept out.

## Put it online

Use any static web host and your own domain, with your own Firebase project for
sign-in and data. See [docs/HOSTING.md](docs/HOSTING.md).

## More documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it works, access rules and limits
- [docs/MCP.md](docs/MCP.md): use your planner from an AI assistant
- [CHANGELOG.md](CHANGELOG.md): what changed in each release
- [CONTRIBUTING.md](CONTRIBUTING.md): how to send a change
- [SECURITY.md](SECURITY.md): how to report a security problem

## License

GNU General Public License, version 3 only. See [LICENSE](LICENSE). Third-party
dependencies keep their own licenses. The build generates `public/licenses.json`
from installed npm packages and project-specific copyright lines.
Include this file and the generated `app.bundle.js` and `app.bundle.css` with the site.
See [Architecture](docs/ARCHITECTURE.md#browser-licenses) for how the notices are collected.
