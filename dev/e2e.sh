#!/bin/sh
# Runs browser tests against this checkout's dev instance in one call, in the foreground:
#   dev/e2e.sh -g "dashed line"        dev/e2e.sh tests/e2e/review.spec.js:4396
# Arguments go to `playwright test` as they are. It installs and builds once in a fresh checkout
# (later builds are yours), brings the instance up (make up) unless it answers already, starts
# a headless Chrome of its own unless it runs, and points the tests at both. The ports come from
# DELIVER_URL and DELIVER_CDP in .env, which it requires, so worktrees side by side keep apart.
# The Chrome runs on the host's network, as in CI: it opens Nextcloud as http://localhost:<port>,
# a secure origin, so WebCodecs is there. DELIVER_CHROME_IMAGE picks another Chrome image.
set -eu
cd "$(dirname "$0")/.."

env_value() { sed -n "s/^$1=//p" .env | tail -n 1; }
[ -f .env ] || { echo ".env is missing: set COMPOSE_PROJECT_NAME, DELIVER_URL and DELIVER_CDP of this checkout's own (docs/development.md)" >&2; exit 1; }
url=$(env_value DELIVER_URL)
cdp=${DELIVER_CDP:-$(env_value DELIVER_CDP)}
[ -n "$url" ] && [ -n "$cdp" ] || { echo "DELIVER_URL and DELIVER_CDP must be set in .env" >&2; exit 1; }
port=${cdp##*:}
chrome=$(env_value COMPOSE_PROJECT_NAME)-chrome

[ -d node_modules ] || npm ci --ignore-scripts
[ -d js ] || npm run build
if ! curl -sf -o /dev/null "$url/status.php"; then
	make up
fi
if [ "$(docker inspect -f '{{.State.Running}}' "$chrome" 2>/dev/null)" != true ]; then
	docker rm -f "$chrome" >/dev/null 2>&1 || true
	# Curl exits 7 only when nothing listens: anything else there is not this checkout's Chrome
	status=0
	curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$port/" || status=$?
	[ "$status" = 7 ] || { echo "Port $port of DELIVER_CDP is taken by something else; pick another in .env" >&2; exit 1; }
	image=${DELIVER_CHROME_IMAGE:-chromedp/headless-shell}
	# CI takes the newest Chrome of the image on every run
	docker pull -q "$image" >/dev/null || true
	docker run -d --name "$chrome" --memory=3g --shm-size=1g --network host \
		--entrypoint /headless-shell/headless-shell "$image" \
		--no-sandbox --use-gl=angle --use-angle=swiftshader \
		--remote-debugging-address=127.0.0.1 --remote-debugging-port="$port" >/dev/null
	tries=0
	until curl -sf -o /dev/null "$cdp/json/version"; do
		tries=$((tries + 1))
		[ "$tries" -lt 60 ] || { echo "Chrome $chrome does not answer on $cdp" >&2; exit 1; }
		sleep 0.5
	done
fi
# Chrome that finds its port taken listens elsewhere and leaves the answers to whatever has it
if docker logs "$chrome" 2>&1 | grep -q 'bind() failed'; then
	echo "Port $port of DELIVER_CDP is taken by something else; pick another in .env" >&2
	docker rm -f "$chrome" >/dev/null
	exit 1
fi

DELIVER_TEST_URL=$url DELIVER_BROWSER_URL=$url DELIVER_CDP=$cdp exec npx playwright test --reporter=line "$@"
