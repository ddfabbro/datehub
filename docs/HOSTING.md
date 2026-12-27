# Host your own DateHub

DateHub has two parts:

- **The site** is a folder of static files. Put it on any web host, on any domain.
- **Sign-in and data** use a Firebase project you own. The free plan is enough.

Get the files in one of two ways:

- **From a release:** unpack `datehub-X.Y.Z.tar.gz` and run these steps in its `site` folder. The site is already built and you don't need `npm ci`. Where a command says `npx firebase`, use `npx firebase-tools`.
- **From the source:** run these steps from the repository root, after `npm ci`.

## 1. Create the Firebase project

Create a project in the [Firebase console](https://console.firebase.google.com/), then sign in and add a web app and a database. Pick a [Firestore location](https://firebase.google.com/docs/firestore/locations) near you: it can't be changed later.

```sh
npx firebase login
npx firebase apps:create WEB DateHub --project YOUR_PROJECT_ID
npx firebase firestore:databases:create "(default)" --location YOUR_LOCATION --project YOUR_PROJECT_ID
npx firebase apps:sdkconfig WEB --project YOUR_PROJECT_ID --out firebase.web.json
```

## 2. Set the owner and domain

Create `.env.deploy.local`. Git ignores it, along with `firebase.web.json` and the generated configuration.

```sh
DATEHUB_WEB_CONFIG=firebase.web.json
DATEHUB_DOMAINS=dates.example.com
DATEHUB_OWNER_EMAIL=you@gmail.com
DATEHUB_SUPPORT_EMAIL=you@gmail.com
```

`DATEHUB_DOMAINS` lists every domain the site may run on, separated by commas, without `https://`. The site refuses to run anywhere else. Leave it out to use only `YOUR_PROJECT_ID.web.app` and `YOUR_PROJECT_ID.firebaseapp.com`.

The owner must be a `@gmail.com` account, written as its primary address. The support address is shown on the Google sign-in screen.

## 3. Build the site and set up Firebase

With the release files, run `scripts/configure.mjs` instead of `scripts/build.mjs` in the first command.

```sh
node --env-file=.env.deploy.local scripts/build.mjs
node --env-file=.env.deploy.local scripts/prepare-auth.mjs
npx firebase deploy --config firebase.generated.json --project YOUR_PROJECT_ID --only firestore:rules,auth
```

This publishes the access rules and turns on Google sign-in. Always use `firebase.generated.json`. The plain `firebase.json` has no owner, so nobody could claim the planner. A build without `DATEHUB_WEB_CONFIG` works only with the local emulators.

For a domain other than the two Firebase ones, open the console and add it under **Authentication > Settings > Authorized domains**. Google sign-in fails without it.

## 4. Publish the site

Upload the contents of `public/` to your web host. The domain root or a folder such as `example.com/dates/` both work. Serve it over HTTPS and, if your host allows it, send these headers:

```
Referrer-Policy: no-referrer
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Cache-Control: no-cache
```

Don't send `Cross-Origin-Opener-Policy: same-origin`. It breaks the Google sign-in window.

To use Firebase Hosting instead, run this. It sends the headers for you:

```sh
npx firebase deploy --config firebase.generated.json --project YOUR_PROJECT_ID --only hosting
```

## 5. Claim the planner

Open your site and sign in with the owner account. The first sign-in creates the planner. If Google sign-in isn't enabled, turn it on in the console under **Authentication > Sign-in method**.

To move from another installation, download a backup there and choose **Settings > Backups > Import backup** before you add any dates.

The web configuration is public by design, but keep service account keys and the generated files private.

## Updating

Get the [release](https://github.com/ddfabbro/datehub/releases) you want, as described at the top, and repeat steps 3 and 4.
