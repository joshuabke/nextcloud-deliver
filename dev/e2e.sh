#!/bin/sh
# Runs browser tests against this checkout's dev instance in one call, in the foreground:
#   dev/e2e.sh -g "dashed line"        dev/e2e.sh tests/e2e/review.spec.js:4396
# Arguments go to `playwright test` as they are. It installs and builds once in a fresh checkout
# (later builds are yours), brings the instance up (make up) unless it answers already, starts
# a headless Chrome of its own unless one runs, and points the tests at both. The instance's port comes from DELIVER_URL in .env (default 8080), the Chrome's from
# DELIVER_CDP there (default http://127.0.0.1:9222), so worktrees side by side keep apart.
# The Chrome runs on the host's network, as in CI: it opens Nextcloud as http://localhost:<port>,
# a secure origin, so WebCodecs is there. DELIVER_CHROME_IMAGE picks another Chrome image.
set -eu
cd "$(dirname "$0")/.."

env_value() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -n 1; }
url=$(env_value DELIVER_URL)
url=${url:-http://localhost:8080}
cdp=${DELIVER_CDP:-$(env_value DELIVER_CDP)}
cdp=${cdp:-http://127.0.0.1:9222}
project=$(env_value COMPOSE_PROJECT_NAME)
chrome=${project:-nextcloud-deliver}-chrome

[ -d node_modules ] || npm ci --ignore-scripts
[ -d js ] || npm run build
if ! curl -sf -o /dev/null "$url/status.php"; then
	make up
fi
if ! curl -sf -o /dev/null "$cdp/json/version"; then
	docker rm -f "$chrome" >/dev/null 2>&1 || true
	# Its own entrypoint would listen on 9222 on every address; this one listens on DELIVER_CDP's port, here only
	docker run -d --name "$chrome" --memory=3g --shm-size=1g --network host \
		--entrypoint /headless-shell/headless-shell "${DELIVER_CHROME_IMAGE:-chromedp/headless-shell}" \
		--no-sandbox --use-gl=angle --use-angle=swiftshader \
		--remote-debugging-address=127.0.0.1 --remote-debugging-port="${cdp##*:}" >/dev/null
	tries=0
	until curl -sf -o /dev/null "$cdp/json/version"; do
		tries=$((tries + 1))
		[ "$tries" -lt 60 ] || { echo "Chrome $chrome does not answer on $cdp" >&2; exit 1; }
		sleep 0.5
	done
fi

DELIVER_TEST_URL=$url DELIVER_BROWSER_URL=$url DELIVER_CDP=$cdp exec npx playwright test --reporter=line "$@"
