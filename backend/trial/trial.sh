#!/usr/bin/env bash
# Tries the Go backend on a copy of a server's data. The running server is only read: its database
# is dumped and its pictures are copied, everything else happens in containers of its own, without
# a way out to the internet, and is removed at the end. Needs Docker, about 5 GB of space and 4 GB
# of memory.
#
#   backend/trial/trial.sh [container]     the running container (found by its image otherwise)
#
#   --host USER@SERVER   the container runs there: this computer copies the data over SSH and does
#                        the rest itself. No container is started and no file written there.
#   --dump FILE --uploads DIR --env FILE   work from a dump of pg_dump -Fc instead of a container
#   --users N     compare at most N accounts, the busiest first (25)
#   --show        print the values that differ; without it the report names no data
#   --keep        leave the containers, to look at them (the next run removes them)
#
# IMAGE names an image that is built already, POSTGRES_IMAGE another one of the database, for one
# with extensions.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
name=bissbilanz-trial
app='' host='' dump='' uploads='' settings='' users=25 show='' keep=''
while [ $# -gt 0 ]; do
	case $1 in
	--host) host=$2 && shift 2 ;;
	--dump) dump=$(realpath "$2") && shift 2 ;;
	--uploads) uploads=$(realpath "$2") && shift 2 ;;
	--env) settings=$(realpath "$2") && shift 2 ;;
	--users) users=$2 && shift 2 ;;
	--show) show=1 && shift ;;
	--keep) keep=1 && shift ;;
	-*) sed -n '2,21s/^# \{0,1\}//p' "$0" && exit 2 ;;
	*) app=$1 && shift ;;
	esac
done

[ -z "$host" ] || [ -z "$dump" ] || { echo 'Give --host or --dump, not both.' && exit 2; }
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
	docker volume rm $name-ts $name-go $name-live >/dev/null 2>&1 || true
}
watching=()
finish() {
	trap '' INT TERM HUP
	for pid in ${watching[@]+"${watching[@]}"}; do
		pkill -P "$pid" 2>/dev/null || true
		kill "$pid" 2>/dev/null || true
	done
	[ -z "$host" ] || ssh -o "ControlPath=$work/ssh" -O exit "$host" 2>/dev/null || true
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

trap 'echo "✗ the trial stopped; what went wrong is shown on the terminal"' ERR

# docker where the running server is: here, or over one SSH connection for everything. A lost
# connection ends the trial (ProxyCommand) instead of opening others.
over=()
if [ -n "$host" ]; then
	echo '… connecting to the server'
	ssh -fNM -o "ControlPath=$work/ssh" -o ServerAliveInterval=15 "$host" 2>&3 3>&- 9>&- ||
		{ echo '✗ no connection; why is shown here, not in the report' && exit 2; }
	over=(ssh -o "ControlPath=$work/ssh" -o ProxyCommand=false "$host")
	for remote in docker 'sudo -n docker' ''; do
		[ -n "$remote" ] || { echo '✗ this user cannot use Docker on the server' && exit 2; }
		if "${over[@]}" "$remote ps -q" >/dev/null 2>&1 </dev/null; then break; fi
	done
fi
server() {
	if [ -z "$host" ]; then docker "$@"; else "${over[@]}" "$remote $(printf '%q ' "$@")"; fi </dev/null 2>&3
}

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

if [ -z "$dump" ]; then
	if [ -z "$app" ]; then
		app=$(server ps --format '{{.Names}} {{.Image}}' | awk '$2 ~ /orellbuehler\/bissbilanz/ {print $1}')
		case $app in *$'\n'*)
			echo 'Several containers run Bissbilanz: name the one to try.'
			echo "$app" >&3
			exit 2
			;;
		esac
	fi
	[ -n "$app" ] || { echo 'No running container of Bissbilanz: name it, or give a dump.' && exit 2; }
	server inspect "$app" >"$work/app.json"
	server inspect "$(server inspect -f '{{.Image}}' "$app")" >"$work/image.json"
fi

image=${IMAGE:-$name}
if [ -z "${IMAGE:-}" ]; then
	need_memory 4000 'building the image'
	need_disk 5000
	echo '… building the image'
	docker build -q -t "$image" --build-arg APP_VERSION=trial "$root" >/dev/null
fi

if [ -z "$dump" ]; then
	docker run "${helper[@]}" --name $name-read --network none --user "$(id -u):$(id -g)" -v "$work:/work" -v "$root/backend:/app/backend:ro" \
		--entrypoint bun "$image" backend/trial/settings.ts
	# live <image> <command …>, with the settings of the database: next to the running server, or in
	# the container of the database itself, so that the server has nothing to download or start.
	live() {
		if [ -z "$host" ]; then
			docker run "${helper[@]}" --name $name-live --network "container:$app" --volumes-from "$app:ro" \
				--env-file "$work/database.env" "$@"
		else
			"${over[@]}" "cat | $remote exec --env-file /dev/stdin $db $(printf '%q ' "${@:2}")" <"$work/database.env"
		fi 2>&3
	}
	if [ -n "$host" ]; then
		addresses=$(server exec "$app" getent ahosts "$(sed -n 's/^PGHOST=//p' "$work/database.env")" | awk '{printf "%s ", $1}') || true
		mapfile -t containers < <(server ps -q)
		db=$(server inspect -f '{{.Id}}{{range .NetworkSettings.Networks}} {{.IPAddress}} {{.GlobalIPv6Address}}{{end}}' "${containers[@]}" |
			awk -v "addresses=$addresses" 'BEGIN {n = split(addresses, list, " "); for (i = 1; i <= n; i++) wanted[list[i]]}
				{for (i = 2; i <= NF; i++) if ($i in wanted) {print $1; exit}}')
		[ -n "$db" ] || { echo '✗ the database runs in no container of the server: give a dump instead (--help)' && exit 2; }
	fi
	ask() { live postgres:18-alpine psql -Atc "$1"; }
	version=$(ask 'select version()')
	sizes="current_setting('server_version'), pg_size_pretty(pg_database_size(current_database()))"
	used="(select count(*) from pg_stat_activity), current_setting('max_connections')"
	ask "select format('  database: PostgreSQL %s, %s, %s of %s connections in use', $sizes, $used)"
	major=$(sed -E 's/^PostgreSQL ([0-9]+).*/\1/' <<<"$version")
	case $version in *Alpine* | *musl*) major=$major-alpine ;; esac
	database=${POSTGRES_IMAGE:-postgres:$major}
	uploads=$(cat "$work/uploads")
	owner=$(cat "$work/user")
	megabytes=$(ask 'select pg_database_size(current_database()) / 1048576')
	pictures=$(server exec "$app" du -sk "$uploads" | awk '{print int($1 / 1024)}') || pictures=0
	# The dump twice and two databases; two copies of the pictures, or three over SSH.
	need_disk $((3 * megabytes + 3 * ${pictures:-0} + 1500))
	echo '… copying the database and the pictures'
	live "$database" pg_dump -Fc --no-owner --no-acl >"$work/live.dump"
	if [ -z "$host" ]; then
		from=(--volumes-from "$app:ro")
	else
		server exec "$app" tar -C "$uploads" -cf - . |
			docker run -i "${helper[@]}" --name $name-copy --network none --user 0 -v $name-live:/live --entrypoint tar "$image" -C /live -xf -
		from=(-v "$name-live:/live:ro")
		uploads=/live
	fi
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
	-c 'for side in ts go; do cp -a "$1/." /trial/$side/; done && chown -R "$2" /trial' \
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

# What compare.ts and the report are told about memory: how much each server uses twice a second,
# without the files the kernel only keeps until somebody needs the space, and who was killed.
mkdir "$work/watch"
watch_memory() {
	# Not for ever, because --keep leaves the container and this in it.
	while docker inspect "$1" >/dev/null 2>&1; do
		docker exec "$1" sh -c 'cd /sys/fs/cgroup && for _ in $(seq 7200); do
			used=$(cat memory.swap.current 2>/dev/null || echo 0)
			[ -f memory.stat ] && stat=memory.stat || stat=memory/memory.stat
			while read -r key bytes; do
				case $key in anon | total_rss | total_swap) used=$((used + bytes)) ;; esac
			done <$stat
			echo "$(date +%s) $((used / 1048576))"
			sleep 0.5
		done' >>"$work/watch/$1" 2>/dev/null || true
		sleep 1
		# What Go is compared with has to answer, so it goes on with more.
		if [ "$1" != "$name-go" ] && grep -q " $1 die 137" "$work/watch/events"; then
			docker update --memory 3g --memory-swap 3g "$1" >/dev/null 2>&1 || true
		fi
	done
}
docker events --filter type=container --filter event=oom --filter event=die \
	--format '{{.Time}} {{.Actor.Attributes.name}} {{.Action}} {{.Actor.Attributes.exitCode}}' >"$work/watch/events" 2>&3 9>&- &
watching+=($!)
times() { if [ "$1" = 1 ]; then echo once; else echo "$1 times"; fi; }
# memory_of <name> <in words>: the report; false when it ran out or ended by itself.
memory_of() {
	local most killed inside ended mark='✗' then=
	[ "$1" = go ] || { mark=' ' && then=', and went on with 3 GB'; }
	most=$(sort -nk2 "$work/watch/$name-$1" | tail -1 | cut -d' ' -f2) || true
	killed=$(grep -c " $name-$1 die 137" "$work/watch/events" || true)
	inside=$(grep -c " $name-$1 oom" "$work/watch/events" || true)
	ended=$(grep " $name-$1 die " "$work/watch/events" | grep -vc ' die 137' || true)
	echo "  memory of $2: up to ${most:-?} MB"
	[ "$killed" = 0 ] || echo "$mark $2 ran out of memory and was killed, $(times "$killed")$then"
	[ "$killed" != 0 ] || [ "$inside" = 0 ] ||
		echo "$mark $2 ran out of memory: a process it had started was killed, $(times "$inside")"
	[ "$ended" = 0 ] || echo "$mark $2 ended by itself, $(times "$ended")"
	[ "$killed$inside$ended" = 000 ]
}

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
		if docker exec "$container" wget -qO- http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
			# From now on it comes back when it runs out of memory, as the live server does.
			docker update --restart on-failure:20 "$container" >/dev/null
			watch_memory "$container" 3>&- 9>&- &
			watching+=($!)
			return
		fi
		if [ "$(docker inspect -f '{{.State.Running}}' "$container")" != true ]; then break; fi
		sleep 1
	done
	if [ "$(docker inspect -f '{{.State.OOMKilled}}' "$container")" = true ]; then echo "✗ $container ran out of memory"; fi
	echo "✗ $container did not start; its log is shown here, not in the report"
	docker logs --tail 20 "$container" >&3 2>&1
	exit 1
}
compare() {
	docker run "${helper[@]}" --name $name-compare --network $name --user "$(id -u):$(id -g)" -v "$root/backend:/app/backend:ro" -v "$root/docs:/app/docs:ro" \
		-v "$work/watch:/watch:ro" \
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

start ts trial_ts "$work/safe.env" -v $name-ts:/app/uploads "${flags[@]}" -- bun --smol ./build/index.js
start go trial_go "$work/safe.env" -v $name-go:/app/uploads "${flags[@]}" --
echo '✓ both servers run on their copy, with the same limits'
sleep 20
result=0
echo
compare copies ts trial_ts || result=1
memory_of ts 'the TypeScript server' || true
memory_of go 'the Go server' || result=1

echo
echo 'The way back: the TypeScript server on the database the Go server wrote to'
start back trial_go "$work/safe.env" -v $name-go:/app/uploads "${flags[@]}" -- bun --smol ./build/index.js
compare back back trial_go || result=1
memory_of back 'the TypeScript server' || true
memory_of go 'the Go server, since its start' || result=1

echo
if [ $result = 0 ]; then echo '✓ The trial found nothing wrong.'; else echo '✗ The trial found problems, marked ✗ above.'; fi
exit $result
