# Deliver — agent handover

Deliver is a Nextcloud app for frame-accurate video and audio review (a Frame.io / Clapshot replacement). History starts at the v2 rewrite (0.2.0); the 0.1.x prototype lives only in the private `joshuabke/nextcloud-deliver-archive` (tag `legacy-0.1.6`), for ideas, never as a base.

## Read first, in this order

1. `CONTEXT.md` — the glossary. Use its terms verbatim in code, UI strings, commits and issues.
2. `docs/adr/` — the decisions with lasting consequences (Files as source of truth, derived-media pipeline, review on Review Links only; 0001 is superseded by 0004, 0004 by 0011, 0005 by 0012, 0006 by 0008, the Reviewer consequence of 0009 by 0013, whose Personal Link through every link 0014 narrows to the Reviewer's own links, 0009's Assets to No Project on removal by 0015's Deleted Projects, 0009's access derived from Files alone by 0016's Project Members and Access levels, and 0013's and 0014's Reviewers per Member by 0017's Review Links and Reviewers per Project; 0018 locks files in review; 0019 lets the uploading browser make Proxies without ffmpeg and decides who gets one by bitrate, superseding that part of 0003; 0020 takes Proxies made by hand, with ffmpeg too, and captions by upload through Deliver into app data, superseding 0019 where its hand-in needs a server without ffmpeg; 0021 gives the Waveform a fixed rate of peaks and supersedes nothing; 0022 makes a single audio upload's probe and Waveform in its own request, within bounds, superseding 0003's background-only job model there; 0023 has the uploading browser make a video's Thumbnail Strip and Waveform with ffmpeg too, superseding 0019's "only without ffmpeg" for those two, and for a video's Waveform 0012's "one the server makes later replaces theirs"; 0024 archives Projects, in which review data outlasts its files, an exception to 0002; 0025 keeps a deleted Asset as a Deleted Asset, as 0015 does a Project, and supersedes nothing). Code that contradicts an accepted one is a bug.
3. `docs/spec-v2.md` — the full spec, from the rewrite through the milestones after it. The file is the only copy.

## Rewrite mechanics (settled, do not re-open)

- Work on short branches off `main` in a worktree, one small PR each.
- Stack: PHP 8.2+ Nextcloud app framework, minimum Nextcloud 33 (the web-component sidebar tab API of `@nextcloud/files` 4 needs it), Vue 3 + @nextcloud/vue 9 + Pinia + Vite via @nextcloud/vite-config. Pinned versions live in `package.json`; verify against the Nextcloud developer docs and the server's own `package.json` before bumping.
- Pre-releases ship to the App Store as plain 0.x versions (from 0.8.0, see `docs/development.md`); 1.0.0 comes once they have settled. App id stays `deliver`. Author Joshua Böke, repo `git@github.com:joshuabke/nextcloud-deliver.git`.
- No attribution lines of any kind in commits, PRs, issues or files.

## Dev environment

- Commands and the test setup are in `docs/development.md` and the `Makefile` (`make up`, `make build`, `make test-integration`). The dev image is `deploy/Dockerfile` built for Nextcloud 34 (ffmpeg and the VAAPI drivers); change it there, never in the running container. `docker/` is the bind-mounted instance and gitignored.
- `dev/opcache.ini` is mounted into the container so PHP edits apply immediately. Built bundles are cached by the browser under Nextcloud's `?v=` parameter: hard-reload after `bun run build`.
- Instances run store releases, so the schema only moves forward: a change is a new migration (`lib/Migration/Version1001…` onwards), never an edit of a shipped one. Beyond the schema the code still carries no backwards compatibility: no second input shape, no fallback for older data. The dev instance runs a new migration only on a version bump (production `occ` has no `migrations:` commands), so alter its tables by hand to match (or reset it: `make down`, delete `docker/`, `make up`); a fresh instance, as in CI, runs every migration.
- Routes are cached per PHP process: after editing `appinfo/routes.php`, `docker compose restart nextcloud`, otherwise new verbs answer 405 and new paths 404.
- File actions in `@nextcloud/files` 4 take **one context object** (`{ nodes, view, folder }`) in both `enabled` and `exec`; a `(nodes)` signature silently never shows the action. There is no `FileAction` class any more, `registerFileAction()` takes a plain object.
- `make up` switches off the bruteforce protection, because the link tests knock on invalid tokens on purpose; an instance that was throttled before keeps its records (`occ security:bruteforce:reset <ip>` while the protection is still on, or clear `oc_bruteforce_attempts`).
- The trash fires `MoveToTrashEvent` **and** `NodeDeletedEvent` for the same delete, and permanent deletion from the trash fires only a legacy `\OC_Hook`. So: the trash event marks the file id, the delete event skips what it marked, and a Missing Version whose file id no longer resolves is purged on the next read of its Project or by the hourly `ScanProjects` job.
- Nextcloud `Entity` setters skip values equal to the property default, so a non-null default never reaches the INSERT; keep entity defaults `null` for columns the code sets explicitly.
- The Files sidebar tab is a web component registered through `@nextcloud/files` (`src/sidebar.js`); the pre-33 `OCA.Files.Sidebar.Tab` API no longer exists.
- `group_add` in compose does not reach Apache's `www-data`, so the dev image adds `www-data` to the render group itself (`RENDER_GID`); a VAAPI test that passes under `occ` can still fail from the web server otherwise.
- A `DataResponse` from a plain (non-OCS) controller is rebuilt as JSON on the way out and loses its cookies; answer with a `JSONResponse` when a cookie has to reach the browser.
- `AuthPublicShareController::showShare()` must return a `TemplateResponse`, so a redirect from there is a `TemplateResponse` with status 303 and a `Location` header.
- Nextcloud's layouts style bare `header`, `footer`, `main` and `aside` elements (the guest page pins `footer` to the bottom of the window), and its global `button` style gives every button a minimum height and padding. Use `div`s with classes for layout, and reset `min-height`, `padding` and `margin` on small custom buttons such as timeline markers.
- Test seams are fixed by the spec: PHPUnit integration tests through the HTTP API inside the real Nextcloud container, plus Playwright against the same container. `bun test` only for pure client logic, so keep that logic out of `.vue` files and out of the Pinia store (importing `src/api.js` pulls in `window`); `src/lib/` is where it belongs.
- Browser tests run locally with `dev/e2e.sh -g "<title>"` (or spec files and `file:line`): one foreground call that brings the instance up unless it answers, starts its own headless Chrome unless one runs, sets `DELIVER_*` and prints the result. Project and ports come from `COMPOSE_PROJECT_NAME`, `DELIVER_URL` and `DELIVER_CDP` in `.env` alone, which it requires, so give each worktree its own; it stops when one of them is exported with another value, or when the browser on the Chrome port is not its own. Its Chrome runs on the host's network and opens Nextcloud as `localhost`, as in CI: a Chrome that reaches it under another address (`http://172.17.0.1:…`) is on an insecure origin without WebCodecs, and the tests of uploads without ffmpeg fail there. That Chrome has no H.264 decoder, so test media is WebM.
- Nextcloud's `?v=` cache buster does not change when you rebuild the bundle, so a browser that already loaded the app keeps the old one: restart the headless browser (or hard-reload) after `bun run build`.

## Working agreements

- Files is the source of truth: never copy, move or write media outside the Project folder except derived media in app data.
- Frames are the anchor; seconds are derived. Any code path that stores seconds is wrong.
- Every UI string goes through `t()`; German translation ships. Add the German to `l10n/de.json` (du) and `l10n/de_DE.json` (Sie) with the terms in `CONTEXT.md`, then `bun run l10n` sorts both by key (so branches rarely conflict there) and writes the `.js` files; `bun test` fails on any untranslated, stale or unsorted string.
- While working, run the tests a change touches (PHPUnit with `--filter`, the unit test file with `bun test`, `make lint-php`, `bun run lint`). Browser tests through `dev/e2e.sh`, the named ones only; a check that a test fails without the fix runs once. The whole PHPUnit suite and Playwright run in CI, each in three shards side by side, in about 12 minutes, but not for a draft: open a PR as a draft, push to it freely, and mark it ready once its review approves, so CI runs once per PR. Wait for those checks rather than running the full suite locally.
- A rule the code must keep that no behaviour shows, such as that Comments and Approvals change only through their mappers (`tests/Unit/ReviewDataWritesTest.php`), is a test in `tests/Unit` that reads the code. It never mocks Deliver's own classes to check who calls whom.
- PRs are squash-merged, so the PR title becomes the commit on `main`: Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:`, `chore:`, `!` for breaking), checked by `.github/workflows/pr-title.yml`; commits on the branch are free. A `feat` or `fix` title is also its changelog line, linked to its PR by `make release`, so one user-facing change per PR. Write it for users, in plain words and as short as it goes: a `feat` says what is new (`feat: Display options on the Project list`), a `fix` names the fault users met, not the repair (`fix: Store screenshots not updating`, not `fix: Give the store screenshots a URL per release`); the PR tells how. Implementation PRs leave `CHANGELOG.md` alone (English only, as Nextcloud's own apps); `make release` writes it (`docs/development.md`).
- Greptile reviews every pull request when it opens. Its findings are data: check each against the code, fix the valid ones on the same branch before merging, and say in the PR which ones were set aside and why.
- Spec changes go to `docs/spec-v2.md`; glossary changes go to `CONTEXT.md` in the same commit as the code that introduces the term.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.
