#!/usr/bin/env bash
# Runs the Bun of the production image, which is built against another C library (musl) than
# the usual one and rounds sin, atan2 and others differently in the last digit. It needs no
# container: the image's loader starts it right here. Use it for whatever serves as reference.
set -euo pipefail
here=$(cd "$(dirname "$0")/../.." && pwd)
main=$(dirname "$(git -C "$here" rev-parse --path-format=absolute --git-common-dir)")
image=$(sed -n 's/^FROM \(oven\/bun:[^ ]*\) AS runner$/\1/p' "$here/Dockerfile")
loader=ld-musl-$(uname -m).so.1
dir=$main/backend/.parity/bun-${image##*:}
if [ ! -d "$dir" ]; then
	mkdir -p "$main/backend/.parity"
	new=$(mktemp -d "$main/backend/.parity/bun.XXXXXX")
	container=$(docker create "$image")
	for file in /usr/local/bin/bun "/lib/$loader" /usr/lib/libstdc++.so.6 /usr/lib/libgcc_s.so.1; do
		docker cp -qL "$container:$file" "$new"
	done
	docker rm "$container" >/dev/null
	mv -T "$new" "$dir" 2>/dev/null || rm -r "$new"
fi
# Which prebuilt files node-gyp-build looks for.
export LIBC=musl
exec "$dir/$loader" --library-path "$dir" "$dir/bun" --preload "$here/backend/tools/musl.ts" "$@"
