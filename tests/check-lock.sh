#!/bin/sh
# Run the real check entry with a stale lock. NSH must never get control.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
native=ext/kavo-native
mkdir -p "$work/$native/src"
cp package.json "$work/"
cp "$native/Cargo.toml" "$work/$native/"
touch "$work/$native/src/lib.rs"
sed '/^name = "kavo-native"$/ { n
s/^version = .*/version = "0.0.0-invalid"/
}' "$native/Cargo.lock" > "$work/stale"
cd "$work"
cp stale "$native/Cargo.lock"
printf '%s\n' '#!/bin/sh' 'touch invoked' 'exit 1' > nsh
chmod +x nsh
if PATH="$PWD:$PATH" bun run check > output 2>&1; then
  echo "check accepted a stale Cargo.lock" >&2
  exit 1
fi
if test -e invoked || ! grep -q 'Cargo.lock' output; then
  cat output >&2
  exit 1
fi
cmp stale "$native/Cargo.lock"
