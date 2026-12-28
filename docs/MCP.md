# Use DateHub from an AI assistant

The MCP server lets an assistant, such as Claude or Codex, read your planner, add and edit dates, comment and react. It's optional and runs online next to your site. Each person signs in with their own Google account, and `firestore.rules` gives the assistant the same access that person has in the app.

| Tool         | What it does                                              |
| ------------ | --------------------------------------------------------- |
| `list_dates` | Searches dates by status, days or words, one page at a time |
| `get_date` | Returns the date link, description, comments with IDs, edited flags, reactions and date history |
| `add_date` | Adds an idea or a scheduled date |
| `edit_date` | Changes the fields you ask for |
| `add_comment` | Posts Markdown `text` (up to 4,000 characters) as the signed-in user |
| `edit_comment` | Replaces the text of your own comment using `id`, `comment_id` and `text` |
| `get_edit_history` | Returns date changes and description versions, or the versions of one comment |
| `set_reaction` | Adds or removes your reaction to a description or comment |

`list_dates` starts at `page` 1 with a default `limit` of 50 (maximum 200).
Use `next_page` with the same filters and limit until it is null. The total
counts all matching dates. Each call reads the current planner, so changes
between calls can move results.

Use the date `id` for each tool that works on an existing date. Get the
`comment_id` from `get_date` to target a comment. Without it, `get_edit_history`
and `set_reaction` target the description. Versions run oldest first, include
the current text, and are visible to viewers. Only recorded revisions are available.

For reactions, choose `emoji` from ❤️ 👍 😍 🎉 😂 👀 🙌 😮 and set `active` to
true to add or false to remove. Repeating a request leaves the same result.
The `mine` flag identifies comments and reactions tied to your account.
Older comments and reactions saved with just a display name remain visible.
Use the web app to edit those comments or remove those reactions.

The assistant can set the same fields as the date form, including the emoji on the map (an emoji or a code such as `:ramen:`) and a full Google Maps link, which fills in the location. Short `maps.app.goo.gl` links don't work.

It has no tool to delete dates or comments, share the planner or change settings, and asks assistants not to do that another way. An assistant that can control your browser or computer could still try, so read what it asks you to approve. The dates it reads are sent to the assistant you use.

## Connect your assistant

Your address is the server's address followed by `/mcp`. You must have opened the planner in your browser once.

- **Claude** (web, desktop and phone): add a custom connector with the address in Claude's connector settings.
- **ChatGPT:** at [chatgpt.com/plugins](https://chatgpt.com/plugins), select **+** and **Add custom MCP server**. Enter the address, keep OAuth, and create it as a plugin. Not every account has this option.
- **Claude Code:** `claude mcp add --scope user --transport http datehub https://mcp.example.com/mcp`, then sign in from `/mcp`.
- **Codex:** `codex mcp add datehub --url https://mcp.example.com/mcp`

## Host the server

You need a working DateHub ([HOSTING.md](HOSTING.md)) and a host that runs Node.js 24 behind HTTPS.

### 1. Allow the server to use Google sign-in

In the [Google Cloud console](https://console.cloud.google.com/auth/clients), select your Firebase project and open the web client that Firebase created. Add `https://mcp.example.com/callback` to its authorized redirect URIs, and copy its client ID and secret.

### 2. Set the environment variables

| Variable               | Value                                                              |
| ---------------------- | ------------------------------------------------------------------ |
| `DATEHUB_MCP_URL`      | The server's address without a path, such as `https://mcp.example.com` |
| `DATEHUB_SITE_URL` | Optional HTTPS address of the DateHub site, including any folder, such as `https://example.com/plans/`. Direct links default to `https://<projectId>.web.app/`. |
| `DATEHUB_MCP_KEY`      | **Secret.** 32 random bytes in base64: `openssl rand -base64 32`   |
| `GOOGLE_CLIENT_ID`     | From step 1                                                        |
| `GOOGLE_CLIENT_SECRET` | **Secret.** From step 1                                            |
| `DATEHUB_PROJECT_ID`   | `projectId` of your Firebase web configuration                     |
| `DATEHUB_API_KEY`      | `apiKey` of your Firebase web configuration                        |
| `DATEHUB_MCP_APPS`     | Optional. Websites that may connect, separated by commas: a domain, or a domain and the exact path it returns to. Claude and ChatGPT by default. Programs on a person's own computer can always ask. |
| `PORT`                 | Optional. `8787` by default                                        |

Keep the two secrets in your host's secret storage, not in files. If the API key is limited to your website's address, the server can't use it.

### 3. Run it

Use the `mcp` folder of a release's `datehub-X.Y.Z.tar.gz`, or build `dist/mcp/server.mjs` with `npm run build:mcp`. It's one file without other packages:

```sh
node server.mjs
```

It works on services that start on demand, such as Cloud Run. Allow public access, because the server does its own sign-in, and **run at most one instance**: sign-in codes are only guaranteed to work once within the same instance.

## Security

- The server stores nothing and has no admin access. What it needs is encrypted with `DATEHUB_MCP_KEY` inside the tokens that each AI app keeps.
- Removing someone in DateHub ends the access of their assistant at once.
- Disconnecting an app makes it forget its token, but the server can't cancel a single token. A sign-in ends after 30 days without use, and after 90 days in any case. If one may have leaked, or the key has, change `DATEHUB_MCP_KEY`: everyone has to connect again.

## Try it on your machine

With `npm start` running, open a second terminal. This uses the test planner, and signs in as `test@example.com` without a password. It only accepts connections from your computer.

```sh
npm run start:mcp
```

The address is `http://127.0.0.1:8787/mcp`.
