#!/bin/sh
# Runs browser tests against this checkout's dev instance in one call, in the foreground:
#   dev/e2e.sh -g "dashed line"        dev/e2e.sh tests/e2e/review.spec.js:4396
# Arguments go to `playwright test` as they are. It installs and builds once in a fresh checkout
# (later builds are yours), brings the instance up (make up) unless it answers already, starts
# a headless Chrome of its own unless it runs, and points the tests at both. The ports come from
# DELIVER_URL and DELIVER_CDP in .env, which it requires with COMPOSE_PROJECT_NAME and reads alone,
# so worktrees side by side keep apart.
# The Chrome runs on the host's network, as in CI: it opens Nextcloud as http://localhost:<port>,
# a secure origin, so WebCodecs is there. DELIVER_CHROME_IMAGE picks another Chrome image.
set -eu
cd "$(dirname "$0")/.."

# The last value of a key in .env, read as Compose reads it: without the blanks before it, a quoted one without
# its quotes and what follows them, an unquoted one without an inline " #" comment and the blanks at its end
env_value() {
	value=$(sed -n "s/^$1=//p" .env | tail -n 1)
	value=${value#"${value%%[![:space:]]*}"}
	case $value in
	\#*) value= ;;
	\"*) value=${value#\"} value=${value%%\"*} ;;
	\'*) value=${value#\'} value=${value%%\'*} ;;
	*) value=${value%%[[:space:]]#*} value=${value%"${value##*[![:space:]]}"} ;;
	esac
	printf '%s\n' "$value"
}
[ -f .env ] || { echo ".env is missing: set COMPOSE_PROJECT_NAME, DELIVER_URL and DELIVER_CDP of this checkout's own (docs/development.md)" >&2; exit 1; }
project=$(env_value COMPOSE_PROJECT_NAME)
url=$(env_value DELIVER_URL)
cdp=$(env_value DELIVER_CDP)
[ -n "$project" ] && [ -n "$url" ] && [ -n "$cdp" ] || { echo "COMPOSE_PROJECT_NAME, DELIVER_URL and DELIVER_CDP must be set in .env" >&2; exit 1; }
# Exported, they would win over .env here or in docker compose and lead to another checkout's instance or Chrome
[ "${COMPOSE_PROJECT_NAME:-$project}" = "$project" ] && [ "${DELIVER_URL:-$url}" = "$url" ] && [ "${DELIVER_CDP:-$cdp}" = "$cdp" ] \
	|| { echo "COMPOSE_PROJECT_NAME, DELIVER_URL or DELIVER_CDP is exported with another value than in .env; unset it" >&2; exit 1; }
port=${cdp##*:}
chrome=deliver-chrome-$project-$port

[ -d node_modules ] || bun install --frozen-lockfile --ignore-scripts
[ -d js ] || bun run build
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
	# Chrome takes a free port of its own and socat puts it on DELIVER_CDP's, as the image's own
	# start does: attached to Chrome directly, "Comparing sound" lost a looped Range's passes here
	# (red 6 of 6 runs, through socat 0 of 6). socat is the container's process, so a port that is
	# taken after all ends the container.
	docker run -d --name "$chrome" --memory=3g --shm-size=1g --network host --entrypoint sh "$image" -c "
		/headless-shell/headless-shell --no-sandbox --use-gl=angle --use-angle=swiftshader \
			--remote-debugging-address=127.0.0.1 --remote-debugging-port=0 --user-data-dir=/tmp/profile &
		until [ -s /tmp/profile/DevToolsActivePort ]; do kill -0 \$! 2>/dev/null || exit 1; sleep 0.2; done
		exec socat TCP4-LISTEN:$port,bind=127.0.0.1,fork TCP4:127.0.0.1:\$(head -n 1 /tmp/profile/DevToolsActivePort)" >/dev/null
	tries=0
	until curl -sf -o /dev/null "$cdp/json/version"; do
		tries=$((tries + 1))
		[ "$tries" -lt 60 ] && [ "$(docker inspect -f '{{.State.Running}}' "$chrome")" = true ] \
			|| { echo "Chrome $chrome does not answer on $cdp:" >&2; docker logs "$chrome" 2>&1 | tail -n 5 >&2; docker rm -f "$chrome" >/dev/null; exit 1; }
		sleep 0.5
	done
fi
# The browser answering on DELIVER_CDP's port must be the one in this container, also when it ran already
id=$(docker exec "$chrome" sed -n 2p /tmp/profile/DevToolsActivePort 2>/dev/null) || id=
[ -n "$id" ] && curl -sf --max-time 2 "$cdp/json/version" | grep -qF "$id\"" \
	|| { echo "The browser on $cdp is not Chrome $chrome; stop whatever holds port $port" >&2; exit 1; }

DELIVER_TEST_URL=$url DELIVER_BROWSER_URL=$url DELIVER_CDP=$cdp exec bunx playwright test --reporter=line "$@"
