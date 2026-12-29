#!/usr/bin/env bash
# Tries the Go backend on a copy of a server's data. The running server is only read: its database
# is dumped and its pictures are copied, everything else happens in containers of its own, without
# a way out to the internet, and is removed at the end. Needs Docker and about 5 GB of space.
#
#   backend/trial/trial.sh [container]     the running container (found by its image otherwise)
#
#   --dump FILE --uploads DIR --env FILE   work from a dump of pg_dump -Fc instead of a container
#   --users N     compare at most N accounts, the busiest first (25)
#   --show        print the values that differ; without it the report names no data
#   --keep        leave the containers, to look at them (the next run removes them)
#
# The image is built from this checkout, which needs about 4 GB of memory. To build it elsewhere:
#   docker build -t bissbilanz-trial . && docker save bissbilanz-trial | ssh SERVER docker load
# and start this with IMAGE=bissbilanz-trial. POSTGRES_IMAGE names another image of the database,
# for one with extensions.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
name=bissbilanz-trial
app='' dump='' uploads='' settings='' users=25 show='' keep=''
while [ $# -gt 0 ]; do
	case $1 in
	--dump) dump=$(realpath "$2") && shift 2 ;;
	--uploads) uploads=$(realpath "$2") && shift 2 ;;
	--env) settings=$(realpath "$2") && shift 2 ;;
	--users) users=$2 && shift 2 ;;
	--show) show=1 && shift ;;
	--keep) keep=1 && shift ;;
	-*) sed -n '2,20s/^# \{0,1\}//p' "$0" && exit 2 ;;
	*) app=$1 && shift ;;
	esac
done

work=$(mktemp -d)
# The live server goes first when both want the processor.
gentle=(--cpu-shares 128)
remove() {
	docker rm -fv $name-db $name-ts $name-go $name-back $name-settings >/dev/null 2>&1 || true
	docker network rm $name >/dev/null 2>&1 || true
	docker volume rm $name-ts $name-go >/dev/null 2>&1 || true
}
finish() {
	rm -rf "$work"
	if [ -z "$keep" ]; then remove; fi
}
trap finish EXIT
remove
exec > >(tee "bissbilanz-trial-$(date +%Y%m%d-%H%M).txt") 2>&1
echo "Trial of the Go backend, $(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo 'unknown version')"

image=${IMAGE:-$name}
if [ -z "${IMAGE:-}" ]; then
	echo '… building the image'
	docker build -q -t "$image" --build-arg APP_VERSION=trial "$root" >/dev/null
fi

if [ -z "$dump" ]; then
	if [ -z "$app" ]; then
		app=$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /orellbuehler\/bissbilanz/ {print $1; exit}')
	fi
	[ -n "$app" ] || { echo 'No running container of Bissbilanz: name it, or give a dump.' && exit 2; }
	docker inspect "$app" >"$work/app.json"
	docker inspect "$(docker inspect -f '{{.Image}}' "$app")" >"$work/image.json"
	docker run --rm --network none --user "$(id -u):$(id -g)" -v "$work:/work" -v "$root/backend:/app/backend:ro" \
		--entrypoint bun "$image" backend/trial/settings.ts
	live() {
		docker run --rm --network "container:$app" --env-file "$work/database.env" "$@"
	}
	version=$(live postgres:18-alpine sh -c 'psql "$LIVE_DATABASE_URL" -Atc "select version()"')
	live postgres:18-alpine sh -c 'psql "$LIVE_DATABASE_URL" -Atc "select format('"'"'  database: PostgreSQL %s, %s, %s of %s connections in use'"'"',
		current_setting('"'"'server_version'"'"'), pg_size_pretty(pg_database_size(current_database())),
		(select count(*) from pg_stat_activity), current_setting('"'"'max_connections'"'"'))"'
	major=$(sed -E 's/^PostgreSQL ([0-9]+).*/\1/' <<<"$version")
	case $version in *Alpine* | *musl*) major=$major-alpine ;; esac
	database=${POSTGRES_IMAGE:-postgres:$major}
	echo '… copying the database and the pictures'
	live "$database" sh -c 'pg_dump -Fc --no-owner --no-acl "$LIVE_DATABASE_URL"' >"$work/live.dump"
	from=(--volumes-from "$app:ro")
	uploads=$(cat "$work/uploads")
else
	cp "$settings" "$work/live.env"
	grep -vE '^(ANTHROPIC_|OPENROUTER_|VAPID_|APNS_|FDC_|SENTRY_|PUBLIC_SENTRY_|DATABASE_URL|UPLOAD_DIR|PORT|HOST)' "$settings" >"$work/safe.env" || true
	: >"$work/flags"
	major=$(docker run --rm -i postgres:18-alpine pg_restore -l <"$dump" | sed -nE 's/.*Dumped from database version: ([0-9]+).*/\1/p')
	database=${POSTGRES_IMAGE:-postgres:$major-alpine}
	cp "$dump" "$work/live.dump"
	from=(-v "$uploads:/from:ro")
	uploads=/from
fi
mapfile -t flags <"$work/flags"

docker network create --internal $name >/dev/null
docker run --rm --network none --user 0 "${from[@]}" -v $name-ts:/trial/ts -v $name-go:/trial/go --entrypoint sh "$image" \
	-c 'for side in ts go; do cp -a "$1/." /trial/$side/ && chown -R sveltekit /trial/$side; done' sh "$uploads"

docker run -d --name $name-db --network $name "${gentle[@]}" -e POSTGRES_USER=trial -e POSTGRES_PASSWORD=trial "$database" \
	-c autovacuum=off -c fsync=off -c max_connections=200 >/dev/null
for _ in {1..60}; do
	docker exec $name-db pg_isready -q -h 127.0.0.1 -U trial && break
	sleep 1
done
sql() { docker exec $name-db psql -qAt -v ON_ERROR_STOP=1 -U trial -d "$1" -c "$2"; }
docker exec -i $name-db sh -c 'cat >/tmp/live.dump' <"$work/live.dump"
sql trial 'drop database postgres'
docker exec $name-db pg_restore -U trial -d trial -C --no-owner --no-acl --exit-on-error /tmp/live.dump
docker exec $name-db rm /tmp/live.dump
restored=$(sql trial "select datname from pg_database where not datistemplate and datname <> 'trial'")
sql trial "alter database \"$restored\" rename to trial_ts"
sql trial_ts 'analyze'
sql trial 'create database trial_go template trial_ts'
sql trial 'create database trial_empty'
echo '✓ copied'

# start <name> <database> <settings> [docker arguments …] -- [command …]
start() {
	local container=$name-$1 base=$2 file=$3
	shift 3
	local arguments=()
	while [ "$1" != -- ]; do arguments+=("$1") && shift; done
	shift
	docker run -d --name "$container" --network $name "${gentle[@]}" --env-file "$file" -e PORT=3000 -e HOST=0.0.0.0 \
		-e UPLOAD_DIR=/app/uploads -e "DATABASE_URL=postgres://trial:trial@$name-db:5432/$base" \
		"${arguments[@]}" "$image" "$@" >/dev/null
	for _ in {1..90}; do
		if docker exec "$container" wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then return; fi
		if [ "$(docker inspect -f '{{.State.Running}}' "$container")" != true ]; then break; fi
		sleep 1
	done
	echo "✗ $container did not start:"
	docker logs --tail 20 "$container"
	exit 1
}
compare() {
	docker run --rm --network $name "${gentle[@]}" -v "$root/backend:/app/backend:ro" -v "$root/docs:/app/docs:ro" \
		-e "PUBLIC_APP_URL=$(sed -n 's/^PUBLIC_APP_URL=//p' "$work/safe.env")" -e "USERS=$users" -e "SHOW=$show" \
		-e "TS_URL=http://$name-$2:3000" -e "GO_URL=http://$name-go:3000" \
		-e "TS_DATABASE_URL=postgres://trial:trial@$name-db:5432/$3" \
		-e "GO_DATABASE_URL=postgres://trial:trial@$name-db:5432/trial_go" \
		--entrypoint bun "$image" backend/trial/compare.ts "$1"
}

start settings trial_empty "$work/live.env" "${flags[@]}" --
echo '✓ Go starts with all settings and limits of the server, on an empty database:'
docker logs $name-settings 2>&1 | sed 's/^/    /'
docker rm -fv $name-settings >/dev/null

start ts trial_ts "$work/safe.env" -v $name-ts:/app/uploads -- bun --smol ./build/index.js
start go trial_go "$work/safe.env" -v $name-go:/app/uploads "${flags[@]}" --
echo '✓ both servers run on their copy'
sleep 20
result=0
echo
compare copies ts trial_ts || result=1
docker stats --no-stream --format '  memory of {{.Name}}: {{.MemUsage}}' $name-ts $name-go

echo
echo 'The way back: the TypeScript server on the database the Go server wrote to'
start back trial_go "$work/safe.env" -v $name-go:/app/uploads -- bun --smol ./build/index.js
compare back back trial_go || result=1

echo
if [ $result = 0 ]; then echo '✓ The trial found no differences.'; else echo '✗ The trial found differences, listed above.'; fi
exit $result
