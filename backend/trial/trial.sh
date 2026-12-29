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

exec 9<"$0"
flock -n 9 || { echo 'A trial is running already.' && exit 2; }
work=$(mktemp -d)
# The live server goes first when both want the processor.
gentle=(--cpu-shares 128)
# For containers that do one thing and go: --init so that an interrupt reaches the program, and no
# log, because the log driver would keep a second copy of the dump, or send it elsewhere.
helper=(--rm --init --log-driver none "${gentle[@]}")
remove_helpers() {
	docker rm -fv $name-live $name-read $name-copy $name-compare >/dev/null 2>&1 || true
}
remove() {
	remove_helpers
	docker rm -fv $name-db $name-ts $name-go $name-back $name-settings >/dev/null 2>&1 || true
	docker network rm $name >/dev/null 2>&1 || true
	docker volume rm $name-ts $name-go >/dev/null 2>&1 || true
}
finish() {
	trap '' INT TERM HUP
	if [ -z "$keep" ]; then remove; else remove_helpers; fi
	rm -rf "$work"
}
trap finish EXIT
# Without this, bash goes on with the next step when the interrupted program ends by itself.
trap 'exit 130' INT TERM HUP
remove
# What may hold data goes to the terminal only, through 3.
exec 3>&2
exec > >(
	trap '' INT TERM HUP
	exec tee "bissbilanz-trial-$(date +%Y%m%d-%H%M).txt"
) 2>&1
echo "Trial of the Go backend, $(git -C "$root" rev-parse --short HEAD 2>/dev/null || echo 'unknown version')"

# A full disk or a machine out of memory would stop the live server too.
need_memory() {
	local free
	free=$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)
	[ "$free" -ge "$1" ] || { echo "✗ $2 needs $1 MB of free memory, there are $free MB" && exit 2; }
}
# The file system Docker keeps containers and volumes on.
need_disk() {
	local free
	free=$(docker run "${helper[@]}" --name $name-read --network none postgres:18-alpine df -Pk / |
		awk 'NR == 2 {print int($4 / 1024)}')
	[ "$free" -ge "$1" ] || { echo "✗ the trial needs $1 MB of free space for Docker, there are $free MB" && exit 2; }
}
need_memory 2000 'the trial'

image=${IMAGE:-$name}
if [ -z "${IMAGE:-}" ]; then
	need_memory 4000 'building the image (see --help to build it elsewhere)'
	need_disk 5000
	echo '… building the image'
	docker build -q -t "$image" --build-arg APP_VERSION=trial "$root" >/dev/null
fi

if [ -z "$dump" ]; then
	if [ -z "$app" ]; then
		app=$(docker ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /orellbuehler\/bissbilanz/ {print $1}')
		case $app in *$'\n'*)
			echo 'Several containers run Bissbilanz: name the one to try.'
			echo "$app" >&3
			exit 2
			;;
		esac
	fi
	[ -n "$app" ] || { echo 'No running container of Bissbilanz: name it, or give a dump.' && exit 2; }
	docker inspect "$app" >"$work/app.json"
	docker inspect "$(docker inspect -f '{{.Image}}' "$app")" >"$work/image.json"
	docker run "${helper[@]}" --name $name-read --network none --user "$(id -u):$(id -g)" -v "$work:/work" -v "$root/backend:/app/backend:ro" \
		--entrypoint bun "$image" backend/trial/settings.ts
	live() {
		docker run "${helper[@]}" --name $name-live --network "container:$app" --volumes-from "$app:ro" \
			--env-file "$work/database.env" "$@"
	}
	version=$(live postgres:18-alpine sh -c 'psql -Atc "select version()"')
	live postgres:18-alpine sh -c 'psql -Atc "select format('"'"'  database: PostgreSQL %s, %s, %s of %s connections in use'"'"',
		current_setting('"'"'server_version'"'"'), pg_size_pretty(pg_database_size(current_database())),
		(select count(*) from pg_stat_activity), current_setting('"'"'max_connections'"'"'))"'
	major=$(sed -E 's/^PostgreSQL ([0-9]+).*/\1/' <<<"$version")
	case $version in *Alpine* | *musl*) major=$major-alpine ;; esac
	database=${POSTGRES_IMAGE:-postgres:$major}
	uploads=$(cat "$work/uploads")
	owner=$(cat "$work/user")
	megabytes=$(live postgres:18-alpine sh -c 'psql -Atc "select pg_database_size(current_database()) / 1048576"')
	pictures=$(docker run "${helper[@]}" --name $name-copy --network none --user 0 --volumes-from "$app:ro" \
		--entrypoint du "$image" -sk "$uploads" 2>/dev/null | awk '{print int($1 / 1024)}') || pictures=0
	# The dump twice and two databases; two copies of the pictures.
	need_disk $((3 * megabytes + 2 * ${pictures:-0} + 1500))
	echo '… copying the database and the pictures'
	live "$database" sh -c 'pg_dump -Fc --no-owner --no-acl' >"$work/live.dump"
	from=(--volumes-from "$app:ro")
else
	need_disk $((15 * $(du -k "$dump" | cut -f1) / 1024 + 2 * $(du -sk "$uploads" | cut -f1) / 1024 + 1500))
	cp "$settings" "$work/live.env"
	grep -vE '^(ANTHROPIC_|OPENROUTER_|VAPID_|APNS_|FDC_|SENTRY_|PUBLIC_SENTRY_|DATABASE_URL|UPLOAD_DIR|PORT|HOST|SOCKET_PATH)' "$settings" >"$work/safe.env" || true
	: >"$work/flags"
	major=$(docker run --rm -i postgres:18-alpine pg_restore -l <"$dump" | sed -nE 's/.*Dumped from database version: ([0-9]+).*/\1/p')
	database=${POSTGRES_IMAGE:-postgres:$major-alpine}
	cp "$dump" "$work/live.dump"
	from=(-v "$uploads:/from:ro")
	uploads=/from
	owner=sveltekit
fi
mapfile -t flags <"$work/flags"

docker network create --internal $name >/dev/null
docker run "${helper[@]}" --name $name-copy --network none --user 0 "${from[@]}" -v $name-ts:/trial/ts -v $name-go:/trial/go --entrypoint sh "$image" \
	-c 'for side in ts go; do cp -a "$1/." /trial/$side/; done && chown -R sveltekit /trial/ts && chown -R "$2" /trial/go' \
	sh "$uploads" "$owner"

docker run -d --name $name-db --network $name --log-driver json-file "${gentle[@]}" -e POSTGRES_USER=trial -e POSTGRES_PASSWORD=trial "$database" \
	-c autovacuum=off -c fsync=off -c max_connections=200 >/dev/null
for _ in {1..60}; do
	docker exec $name-db pg_isready -q -h 127.0.0.1 -U trial && break
	sleep 1
done
sql() { docker exec $name-db psql -qAt -v ON_ERROR_STOP=1 -U trial -d "$1" -c "$2"; }
docker exec -i $name-db sh -c 'cat >/tmp/live.dump' <"$work/live.dump"
sql trial 'drop database postgres'
if ! docker exec $name-db pg_restore -U trial -d trial -C --no-owner --no-acl --exit-on-error /tmp/live.dump 2>"$work/restore.log"; then
	echo '✗ the copy could not be restored; why is shown here, not in the report'
	cat "$work/restore.log" >&3
	exit 1
fi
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
	docker run -d --name "$container" --network $name --log-driver json-file "${gentle[@]}" --env-file "$file" -e PORT=3000 -e HOST=0.0.0.0 \
		-e UPLOAD_DIR=/app/uploads -e "DATABASE_URL=postgres://trial:trial@$name-db:5432/$base" \
		"${arguments[@]}" "$image" "$@" >/dev/null
	for _ in {1..90}; do
		if docker exec "$container" wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then return; fi
		if [ "$(docker inspect -f '{{.State.Running}}' "$container")" != true ]; then break; fi
		sleep 1
	done
	echo "✗ $container did not start; its log is shown here, not in the report"
	docker logs --tail 20 "$container" >&3 2>&1
	exit 1
}
compare() {
	docker run "${helper[@]}" --name $name-compare --network $name --user "$(id -u):$(id -g)" -v "$root/backend:/app/backend:ro" -v "$root/docs:/app/docs:ro" \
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
