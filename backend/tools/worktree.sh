#!/usr/bin/env bash
# A second checkout to work on a part of the Go server beside others:
#   backend/tools/worktree.sh foods   ->  .worktrees/foods on the local branch go/foods
# It shares node_modules, the TypeScript build and the parity databases of the main checkout.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
name=$1
dir=$root/.worktrees/$name
git -C "$root" worktree add -q -b "go/$name" "$dir" HEAD
exclude=$(git -C "$root" rev-parse --git-path info/exclude)
# .gitignore names this one as a directory, which a link is not.
grep -qxF src/lib/paraglide "$root/$exclude" 2>/dev/null || echo src/lib/paraglide >>"$root/$exclude"
for shared in node_modules build .svelte-kit src/lib/paraglide; do
	ln -s "$root/$shared" "$dir/$shared"
done
echo "$dir"
