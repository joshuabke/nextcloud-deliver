# Developing Deliver

The vocabulary is in [CONTEXT.md](../CONTEXT.md), the decisions in [adr/](adr/), the spec in [spec-v2.md](spec-v2.md), the agent handover in [AGENTS.md](../AGENTS.md).

## Dev instance

Everything runs in Docker; no local PHP is needed. Node 22 builds the frontend.

The dev image is `deploy/Dockerfile` built for Nextcloud 34: ffmpeg, the Team folders app (groupfolders, release 22.x, downloaded from GitHub at build time, so `make up` needs no app store; the image ships it disabled and `make up` enables it) and the VAAPI drivers, with `/dev/dri` passed in, so the hardware encoder of ADR 0003 can be tried on real hardware (`vainfo --display drm --device /dev/dri/renderD128`). A machine without `/dev/dri` (macOS, or Linux without an iGPU) fails `make up` with `error gathering device information`; drop the device in the gitignored `docker-compose.override.yml`, as CI does:

```yaml
services:
  nextcloud:
    devices: !reset []
```

The deploy example builds the same Dockerfile without `GROUPFOLDERS_VERSION` (its default is empty and nothing is downloaded), so it carries no groupfolders; only `docker-compose.yml` passes the version for the dev image. Raise `GROUPFOLDERS_VERSION` there together with `NEXTCLOUD_VERSION` (the release for a major is named in the app's `info.xml`, `min-version`). A dev instance installed before this keeps the store copy in `custom_apps`; `make up` enables it all the same.

```sh
make up               # Nextcloud 34 + ffmpeg + Postgres + Team folders on http://localhost:8080 (admin / adminadmin123), enables the app
make build            # npm ci && vite build → js/
npm run watch         # rebuild on change
make test-integration # PHPUnit over the HTTP API, run inside the Nextcloud container
npm run test:unit     # vitest, pure client logic only
dev/e2e.sh            # playwright against the dev instance, with a headless Chrome in Docker
npm run lint          # eslint
make lint-php         # PHP coding standard and Psalm; make fix-php applies the standard
make occ ARGS="deliver:worker --once"  # any occ command inside the dev container
make down
```

CI (`.github/workflows/ci.yml`) runs the same checks on every pull request that is not a draft (so a PR stays a draft until its review approves and CI runs once), then starts the dev instance with `.github/compose.ci.yml` (no GPU, bound to localhost only) for the integration and browser tests. Beyond text, a pull request always runs the front-end and PHP checks, which take a minute, and only the instance jobs its files need (`dev/ci-jobs.mjs`): a migration runs the update test besides the integration and browser tests, store text in `appinfo/info.xml` needs none of them, a front-end change whose translations the server does not use only the browser tests, and a file no rule knows, a change to the CI itself and every push to `main` run everything. A new kind of file gets its rule there.

`docker/` holds the instance data and is gitignored. Every mail the instance sends lands in a Mailpit container instead of going out; its inbox is on port 8025, bound like Nextcloud. `dev/opcache.ini` makes the container pick up PHP edits immediately.

The instance carries a known admin password and Nextcloud's trusted-domain check falls to a forged `Host` header, so the port is bound to `127.0.0.1` instead of being published to the whole network. Another address (a LAN or VPN address of the machine, say) goes into a gitignored `docker-compose.override.yml`, which Compose merges on its own — and then it is reachable by whoever can route there:

```yaml
services:
  nextcloud:
    ports: ["192.0.2.10:8080:80"]
  mail:
    ports: ["192.0.2.10:8025:8025"]
```

Links in mails and from background jobs use `DELIVER_URL` (default `http://localhost:8080`); set it in `.env` to the address people open, e.g. `DELIVER_URL=http://dev.example.test:8080`, and `docker compose up -d`.

To reach the dev instance under another host name or address, put it into a gitignored `.env` next to `docker-compose.yml` before the first `make up` (space-separated, e.g. `DELIVER_EXTRA_TRUSTED_DOMAINS=192.168.1.20 dev.example.test`). Nextcloud reads trusted domains only at install time; on an existing instance use `make occ ARGS="config:system:set trusted_domains 2 --value=192.168.1.20"` instead.

## Tests

`tests/Integration` is PHPUnit talking to the running dev instance over WebDAV and the OCS API, as a person or client would. `make test-integration` installs PHPUnit into `vendor/` through the Composer Docker image and runs it inside the Nextcloud container, where the instance is reachable as `http://localhost`. Override the target with the `DELIVER_TEST_URL`, `DELIVER_TEST_USER` and `DELIVER_TEST_PASSWORD` environment variables in `phpunit.xml`.

`tests/e2e` drives a real browser through the same instance with Playwright. `dev/e2e.sh` runs them in one call, its arguments going to `playwright test`:

```sh
dev/e2e.sh -g "dashed line"                 # the tests whose title matches
dev/e2e.sh tests/e2e/review.spec.js:4396   # one test by its line
```

In a fresh checkout it installs and builds first (rebuilding after a change stays yours). It runs `make up` unless the instance answers, starts a headless Chrome in Docker (`chromedp/headless-shell`, or `DELIVER_CHROME_IMAGE`) on the host's network unless one answers, and runs the tests in the foreground. It needs a `.env` naming the checkout's `COMPOSE_PROJECT_NAME`, the instance's address `DELIVER_URL` (e.g. `http://localhost:8096`) and the Chrome's `DELIVER_CDP` (e.g. `http://127.0.0.1:9231`), and takes them from there alone (quoted or followed by a ` #` comment, as Compose reads them), so a checkout never runs into another's defaults, instance or browser. It stops when one of the three is exported with another value, and when the browser on that Chrome port is not its own Chrome (`deliver-chrome-<project>-<port>`). The Chrome opens Nextcloud as `localhost`, as in CI, because only a secure origin has WebCodecs, which the tests of uploads without ffmpeg need.

A second checkout keeps apart with its own project name and ports, and that includes the ports Compose publishes: `docker-compose.yml` binds Nextcloud to 8080 and Mailpit to 8025 in every checkout, so the second one names its own in a gitignored `docker-compose.override.yml` (here for `DELIVER_URL=http://localhost:8096`, without the Mailpit inbox on the host):

```yaml
services:
  nextcloud:
    ports: !override
      - 127.0.0.1:8096:80
  mail:
    ports: !reset []
```

The tests read `DELIVER_CDP` (the browser), `DELIVER_BROWSER_URL` (Nextcloud as the browser sees it) and `DELIVER_TEST_URL` (Nextcloud for their own API calls, default `http://localhost:8080`); `npm run test:e2e` runs them with whatever these say. The media fixtures are generated on first run by the ffmpeg of the dev container into the gitignored `tests/e2e/media/`; they are WebM because open-source Chromium builds carry no H.264 decoder.

`dev/upgrade-test.sh` updates a throwaway Nextcloud on MariaDB from Deliver 0.25.0 (`FROM=0.24.1` for another release) to the checkout and compares the Comments, Replies, Reactions, Drawings, Resolved and Approvals its API shows before and after, and what one may do in each Project, one on an external storage among them. CI runs it for a change to a migration, as every other test starts from an empty instance. A migration that moves data the script does not write yet gets it added there.

`npm run test:unit` is vitest on pure client logic only (timecode math, the keyboard map, the polling merge, the filename convention). Component rendering is covered by the browser tests instead; `vitest.config.js` keeps it to `src/`.

PHPUnit has two tiers: `tests/Unit` for pure PHP (filename convention, timecode, export writers, pipeline arithmetic) and `tests/Integration` for everything that needs a running Nextcloud. `make test-integration` runs both; `--testsuite Unit` runs the fast one alone. `make test-integration SHARD=2/3` runs one of three shards of the integration tests (`dev/shard.php`); CI runs the three side by side, each against its own instance, and the browser tests in three more jobs the same way (`npx playwright test --shard=1/3`), so that it takes about 12 minutes. Playwright shards by whole files, and by describe block in `review.spec.js`, whose blocks run in parallel mode, each in order inside; so a block sets up all it needs in its own hooks and leaves the instance as it found it.

## Packaging and releases

`make package` builds the frontend and writes `build/deliver.tar.gz`: one folder named after the app id, carrying `appinfo`, `lib`, `templates`, `img`, `js`, `l10n`, the licence, the changelog and the README — and nothing of the workshop around it. Source maps are dropped. `make appinfo` validates `appinfo/info.xml` against the App Store schema (`dev/info.xsd`).

The built `js/` is gitignored, so a release is always `make package`, never `git archive`.

A release:

1. Run `make release` in any checkout of the repository (`make release VERSION=1.2.3` to choose the version). In a temporary worktree of the newest `main`, so the checkout stays as it is, and with that worktree's own `dev/release.sh`, so the age of the checkout does not matter, git-cliff (`cliff.toml`) works out the next version from the squashed PR titles since the last tag, a `feat` bumping the minor version and a `fix` the patch. The script writes it into `appinfo/info.xml` and `package.json`, puts the new section `## 1.2.3 – 2026-10-01` at the top of `CHANGELOG.md`, one line per `feat` and `fix` with a link to its PR, under `### Added` and `### Fixed` where there are both, and opens the PR `chore: Release 1.2.3` from the branch `release-1.2.3`. The store shows that section and matches it to the version in `info.xml`.
2. Tidy the lines on that branch where they need it, and move one under `### Changed` where it changes what was there rather than adding to it. Merging the PR is the release; there is no tag to push.

`.github/workflows/release.yml` takes it from there, on any push to `main` that brings a version in `info.xml` without its tag yet (a pushed tag `v1.2.3` still works as well): it refuses a version that disagrees with the changelog, runs `make package`, signs the code with `occ integrity:sign-app` from an unpacked Nextcloud 33 (no installed instance needed), creates the tag and the GitHub release with `deliver-1.2.3.tar.gz` and the changelog section as text, and posts the download URL and the tarball's signature to the store. It needs the repository secrets `APP_PRIVATE_KEY` (the app's signing key) and `APPSTORE_TOKEN`; the certificate is the public `deliver.crt` from nextcloud/app-certificate-requests. The build runs in a job of its own, without secrets and without the npm dependencies' install scripts (`make build` leaves them out everywhere), and hands the built app to the job that signs and publishes it, so no dependency ever runs next to the key. Actions in both workflows are pinned to commits; bump them with the release named in the comment.

The code signature (`appinfo/signature.json`) covers every file, so nothing in the tarball may change after signing. The store requires signed apps, and a signed app has to stay signed.

A version with a pre-release part (`1.0.0-beta.1`) becomes a pre-release on GitHub and lands in the store's beta channel. Nextcloud offers such versions only to instances whose update channel is beta, daily or git (`AppFetcher` in the server), so a managed Nextcloud on the stable channel never sees them. Pre-releases therefore ship as plain 0.x versions (from 0.8.0 on), marked as pre-release in the description and the changelog.

Once any instance has installed a store release, the database schema only moves forward through new migrations; the shipped migration is never rewritten again.

`node dev/screenshots.mjs` takes the App Store screenshots in `docs/screenshots/` again after UI changes; its header says what it needs. The store shows screenshots through its own proxy, which keeps an image under its URL for good, so `make release` gives the screenshot URLs in `info.xml` the version as `?v=`; a screenshot replaced under the same name reaches the store with the next release.

## Documentation site

The site at https://joshuabke.github.io/nextcloud-deliver/ is [VitePress](https://vitepress.dev) built from `docs/`, a package of its own beside the app's, so neither `make build` nor the release ever installs it. The Markdown files stay the only copy: the home pages include `README.md` and `README_de.md`, the reference `CONTEXT.md`, `CHANGELOG.md` and `SECURITY.md`, and links are written relative to the file they are in, as GitHub needs them; the build points each at its page on the site or, for what the site leaves out (`docs/adr/`, `docs/spec-v2.md`, `docs/mockups/`), at GitHub, and fails on a dead one. `.github/workflows/docs.yml` builds it for a pull request that touches it and publishes it from `main`.

```sh
cd docs && npm ci --ignore-scripts
npm run docs:dev      # http://localhost:5173/nextcloud-deliver/, reloading as you edit
npm run docs:build    # what CI runs, into docs/.vitepress/dist
```
