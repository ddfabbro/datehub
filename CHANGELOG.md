# Changelog

## 0.5.0

- Edit descriptions and your own comments in place with Markdown preview. Select **Edited** to see previous versions. Everyone with access to the date can read versions saved from now on.
- Switch between **Comments** and **Edit history**. The history shows date changes in chronological order. Comment revisions stay with each comment.
- Find the status, date, location and who opened the date in the sidebar. For scheduled dates, **Mark as completed** sits beside **Comment**.
- Browse ten dates per page. Search and filters cover the whole planner, and returning from a date keeps your place.
- Use the MCP server to post and edit your own comments, review earlier versions, react to descriptions and comments, page through results and get direct date links. Use the web app to edit older comments or remove older reactions saved without an account ID.
- If you host the MCP server, set `DATEHUB_SITE_URL` to your site's HTTPS address for custom domains or folders. Links default to the project's Firebase Hosting address.

## 0.4.0

- Give each date its own emoji on the map. Type a code such as `:ramen:` next to the name, or paste an emoji. Dates without one get an emoji from their labels, or a heart.
- See the date and name below each pin.
- Switch the map between all dates and only the scheduled ones.
- Paste a full Google Maps link to fill in a date's location and coordinates. The link isn't saved.
- Let your AI app set the emoji and use Google Maps links too, if you use the MCP server.
- Get a taller map when you expand it.

## 0.3.1

- Pinch on a phone to zoom only the map. The rest of the app stays in place.

## 0.3.0

- Copy a private link to any date and send it to someone who has access. It opens that date after sign-in and doesn't give anyone access.
- Find everything in one Settings dialog behind the gear button: dashboard name, theme, access, backups and more.
- Let the theme follow your device, and choose the first day of the week, the date format and the start page. These choices stay in your browser.
- Explore a redesigned map in light and dark, with stations, landmarks, parks and places to eat as you zoom in.
- Zoom the map with the mouse wheel or by pinching.
- See the selected day on the calendar as bold, underlined text instead of a circle.
- Read the licenses of the open-source libraries under About DateHub.
- Get a security fix with the updated map library, MapLibre 5.24.2.
- If you host DateHub and copy files by hand, include the new `app.bundle.css` and `licenses.json`.

## 0.2.0

- Use your planner from an AI app, such as ChatGPT, Claude or Codex, with the new optional MCP server. It can find, show, add and edit dates. It can't delete dates, comment, share the planner or change settings.
- Connect each AI app with your own Google account. It gets the same access as you have in the app.
- Enjoy new colors: Apricot in the light theme and Lagoon in the dark one, with a new logo and a matching browser tab icon.
- Add DateHub to your phone's home screen with its own icon, and pinch to zoom.
- See scheduled and completed dates more clearly on the calendar: today has a small dot and the selected day a thin border.
- Host it more easily: each release now has one file with the built site and the MCP server.

## 0.1.0

- Collect ideas for dates and put them on a shared calendar.
- See your year in an activity graph and all your places on a map.
- Search and filter ideas, scheduled dates and past dates, always sorted by date.
- Discuss dates with Markdown comments and emoji reactions, and delete comments.
- See your changes at once while they are saved in the background.
- Sign in with Google and invite people as viewers or editors.
- Back up and restore the planner as a JSON file.
- Choose a light or dark theme.
- Host the site on any domain, with your own Firebase project for sign-in and data.
