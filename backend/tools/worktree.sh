#!/usr/bin/env bash
# A second checkout to work on a part of the Go server beside others:
#   backend/tools/worktree.sh foods   ->  .worktrees/foods on the local branch go/foods
# It shares node_modules, the TypeScript build and the parity databases of the main checkout.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
name=$1
dir=$root/.worktrees/$name
git -C "$root" worktree add -q -b "go/$name" "$dir" HEAD
for shared in node_modules build .svelte-kit src/lib/paraglide; do
	ln -s "$root/$shared" "$dir/$shared"
done
echo "$dir"
