#!/usr/bin/env bash
# Updates an older Deliver that holds a review to this checkout and compares what it shows before and after, as CI does
# for a change to a migration. On MariaDB, as the dev instance and its tests run on PostgreSQL. A throwaway instance
# without a published port, gone again at the end. FROM names another release to start from.
set -euo pipefail
cd "$(dirname "$0")/.."
from=${FROM:-0.25.0}
name=${COMPOSE_PROJECT_NAME:-deliver}-upgrade
work=$(mktemp -d)
down() {
	docker rm -fv "$name-nextcloud" "$name-db" >/dev/null 2>&1 || true
	docker network rm "$name" >/dev/null 2>&1 || true
}
trap 'down; rm -rf "$work"' EXIT
# What a run that was killed left behind
down
# Until Nextcloud is installed and Apache answers
answers() {
	timeout 300 sh -c "until docker exec $name-nextcloud curl -fs http://localhost/status.php | grep -q '\"installed\":true'; do sleep 1; done" 2>/dev/null \
		|| { docker logs --tail 50 "$name-nextcloud"; echo "Nextcloud does not answer" >&2; return 1; }
}
occ() { docker exec -u www-data "$name-nextcloud" php occ "$@"; }
review() { docker exec -u www-data "$name-nextcloud" php /tmp/upgrade-test.php "$1"; }
app() {
	docker exec "$name-nextcloud" rm -rf custom_apps/deliver
	docker cp -q "$1" "$name-nextcloud:/var/www/html/custom_apps/deliver"
	docker exec "$name-nextcloud" chown -R www-data: custom_apps/deliver
}
# The web server keeps the code, the routes and the settings it has read
restart() {
	docker restart "$name-nextcloud" >/dev/null
	answers
}

curl -fsSL --retry 5 --retry-all-errors -o "$work/old.tar.gz" \
	"https://github.com/joshuabke/nextcloud-deliver/releases/download/v$from/deliver-$from.tar.gz"
mkdir "$work/old" "$work/new"
tar -xzf "$work/old.tar.gz" -C "$work/old"
cp -r appinfo l10n lib templates img "$work/new"
# Nextcloud updates an app only to a higher version, which info.xml gets with the release
sed -i 's|<version>.*</version>|<version>999.0.0</version>|' "$work/new/appinfo/info.xml"

docker network create "$name" >/dev/null
docker run -d --name "$name-db" --network "$name" --tmpfs /var/lib/mysql -e MARIADB_RANDOM_ROOT_PASSWORD=1 -e MARIADB_DATABASE=nextcloud \
	-e MARIADB_USER=nextcloud -e MARIADB_PASSWORD=nextcloud "${DB_IMAGE:-mariadb:10.11}" >/dev/null
# Over the network, as the image's first start answers on its socket alone
timeout 120 sh -c "until docker exec $name-db mariadb -h127.0.0.1 -unextcloud -pnextcloud -e 'select 1' nextcloud >/dev/null 2>&1; do sleep 1; done"
docker run -d --name "$name-nextcloud" --network "$name" -e NEXTCLOUD_ADMIN_USER=admin -e NEXTCLOUD_ADMIN_PASSWORD=adminadmin123 \
	-e MYSQL_HOST="$name-db" -e MYSQL_DATABASE=nextcloud -e MYSQL_USER=nextcloud -e MYSQL_PASSWORD=nextcloud \
	"${NEXTCLOUD_IMAGE:-nextcloud:34-apache}" >/dev/null
answers
docker cp -q tests/Integration/NextcloudClient.php "$name-nextcloud:/tmp/"
docker cp -q dev/upgrade-test.php "$name-nextcloud:/tmp/"

app "$work/old/deliver"
occ app:enable deliver files_external
docker exec -u www-data "$name-nextcloud" mkdir -p /tmp/storage/Job
storage=$(occ files_external:create /Storage local null::null -c datadir=/tmp/storage | grep -o '[0-9]*$')
occ files_external:option "$storage" enable_sharing true
restart
review write
review show > "$work/before.json"
app "$work/new"
occ upgrade --no-interaction
restart
# What the update leaves to Cron
occ background-job:worker --once 'OCA\Deliver\BackgroundJob\KeepLinkMakersSharing'
review show > "$work/after.json"
diff "$work/before.json" "$work/after.json"
echo "Updated from $from, the review and its Projects show as before"
