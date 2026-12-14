# PROTOTYPE: Deliver × Google Drive

Throwaway code on the branch `explore-standalone-deliver-google-drive`; never merge it.

**Question it answers:** can a standalone Deliver review media that stays in Google Drive, with the
`drive.file` scope only (no restricted scope, so no yearly CASA assessment)? In detail:

- Does "Open with" in Drive and the Google Picker hand the app the file with `drive.file` alone?
- How fast are playback and seeking when every Range request goes through the server to Drive?
- Can a reviewer without a Google account watch through a Review Link (the server streams with the owner's token)?
- Does a new version uploaded in Drive ("Manage versions") show up as a new `headRevisionId` under `drive.file`?
- Can the app lock the file in Drive while it is in review (`contentRestrictions.readOnly`, the Drive side of ADR 0018)?

Out of scope: Proxies, Thumbnail Strip, Waveform, probing (Drive's `videoMediaMetadata` has no frame rate,
so the frame rate is set by hand), persistence, push notifications (`files.watch` needs a public HTTPS
webhook; the prototype polls every 30 s instead).

## Run

```sh
npm run proto:drive        # node prototypes/drive-review/server.mjs, listens on 127.0.0.1:8796
tailscale serve --bg --https=8445 http://127.0.0.1:8796   # once; Google needs an HTTPS origin
```

Set `PUBLIC_URL=https://<host>.<tailnet>.ts.net:8445` in the env file below and open it (tailnet only). The home page lists what is missing and the
exact URLs to enter in the Google Cloud console.

## Google Cloud setup (once, by hand)

1. New project in the Google Cloud console; enable **Google Drive API** and **Google Picker API**.
2. **OAuth consent screen**: External, publishing status *Testing*, add your Google account as a test user,
   scopes `drive.file` and `drive.install`.
3. **Credentials → OAuth client ID**, type *Web application*: JavaScript origin
   `https://<host>.<tailnet>.ts.net:8445`, redirect URI `https://<host>.<tailnet>.ts.net:8445/auth/callback`.
4. **Credentials → API key**, restricted to the Google Picker API.
5. **Google Drive API → Drive UI integration**: application name "Deliver Prototype", Open URL
   `https://<host>.<tailnet>.ts.net:8445/open`, default MIME types `video/mp4 video/quicktime video/webm audio/mpeg audio/wav`,
   application icons: `icons/deliver-{16,32,48,64,128,256}.png` (PNG, transparent corners; Drive may take up to 24 h to show them).
6. Write the values to `.env.google` in the root of the main checkout, not the worktree, so they outlive it. The repo does not ignore
   that name: add it to the main checkout's `.git/info/exclude` and never commit it:

```sh
GOOGLE_CLIENT_ID=…apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=…
GOOGLE_API_KEY=…
GOOGLE_PROJECT_NUMBER=…   # the numeric project number, the Picker's app id
PUBLIC_URL=https://<host>.<tailnet>.ts.net:8445
```

"Open with" shows up in Drive only after you signed in once (the `drive.install` grant).
