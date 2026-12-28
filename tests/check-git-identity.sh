#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
guard="$PWD/scripts/git-identity.py"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
unset GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
git init -q --template= -b main "$work/source"
git -C "$work/source" config user.name Developer
git -C "$work/source" config user.email dev@example.org
git init -q --bare --template= -b main "$work/remote"
git init -q --template= -b main "$work/copy"
cd "$work/copy"
python3 -I "$guard" install "$work/source"
git commit -qm base --allow-empty
base=$(git rev-parse HEAD)
test "$(git log -1 --format='%an <%ae>')" = 'Developer <dev@example.org>'
git push -q "$work/remote" main

expect_rejected() {
  if "$@" > "$work/result" 2>&1; then
    echo "Accepted placeholder identity: $*" >&2
    exit 1
  fi
  grep -q 'placeholder Git identity' "$work/result" || { cat "$work/result" >&2; exit 1; }
}

expect_rejected git commit -qm author --allow-empty --author='Kavo Integration <kavo-integration@localhost>'
expect_rejected env GIT_COMMITTER_EMAIL=other@localhost git commit -qm committer --allow-empty
test "$(git rev-parse HEAD)" = "$base"
git commit -qm contribution --allow-empty --author='Contributor <123+other@users.noreply.github.com>'

# A fast-forward or bundle can import a bad side parent without running a commit hook.
bad=$(git -c user.email=bot@localhost commit-tree 'HEAD^{tree}' -p "$base" -m imported)
git merge -q --no-ff -m merge "$bad"
expect_rejected python3 -I "$guard" HEAD
expect_rejected git push -q "$work/remote" main
test "$(git --git-dir="$work/remote" rev-parse main)" = "$base"
echo 'Git identity checks passed'
