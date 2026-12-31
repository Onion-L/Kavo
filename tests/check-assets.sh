#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

verify() (
  cd "$1" || exit 1
  test -f SHA256SUMS || { echo "Missing asset inventory" >&2; exit 1; }
  find . ! -type d ! -path ./SHA256SUMS -print | LC_ALL=C sort > "$work/actual"
  cut -c 67- SHA256SUMS > "$work/expected"
  diff -u "$work/expected" "$work/actual" || exit 1
  test -z "$(find . -type l -print)" || exit 1
  shasum -a 256 --quiet -c SHA256SUMS
)

verify assets
icon=$(bun -p 'require("./nsh.json").icon')
test "$icon" = "assets/kavo/app-icon.png" && test -s "$icon" || {
  echo "Kavo application icon is missing or misconfigured" >&2
  exit 1
}
cp -R assets "$work/copy"
touch "$work/copy/icons/unlisted.svg"
if verify "$work/copy" >/dev/null 2>&1; then exit 1; fi
rm "$work/copy/icons/unlisted.svg"
printf '\n' >> "$work/copy/NOTICE.md"
if verify "$work/copy" >/dev/null 2>&1; then exit 1; fi
echo "Asset inventory, extra file and changed notice checked"
