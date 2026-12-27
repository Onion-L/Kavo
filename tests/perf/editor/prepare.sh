#!/bin/sh
# Prepare a disposable Kavo + NSH checkout. Never patch the Cargo registry.
set -eu
cd "$(dirname "$0")/../../.."
case "$(nsh --version)" in
  "nsh 0.8.1 (98b97b1)"*) ;;
  *) echo "This experiment targets NSH 0.8.1 (98b97b1)." >&2; exit 1 ;;
esac
work=$(mktemp -d)
echo "Temporary workspace $work" >&2
app="$work/app"
mkdir -p "$work/crates" "$app/.cargo" "$app/ext/kavo-native" "$app/tests"
cp -R assets components *.tsx nsh.json nsh.lock tsconfig.json package.json "$app/"
cp -R tests/* "$app/tests/"
cp -R ext/kavo-native/Cargo.* ext/kavo-native/src "$app/ext/kavo-native/"

registry=${CARGO_HOME:-$HOME/.cargo}/registry/src
echo '[patch.crates-io]' > "$app/.cargo/config.toml"
for crate in nsh-core nsh-engine nsh-platform-macos nsh-testing; do
  set -- "$registry"/index.crates.io-*/"$crate-0.8.1"
  if [ ! -d "$1" ]; then
    echo "Missing $crate 0.8.1. Build and test Kavo for macOS first." >&2
    exit 1
  fi
  cp -R "$1" "$work/crates/$crate"
  echo "$crate = { path = \"$work/crates/$crate\" }" >> "$app/.cargo/config.toml"
done
git -C "$work" apply "$PWD/tests/perf/editor/nsh.patch"
git -C "$app" apply "$PWD/tests/perf/editor/kavo.patch"
echo "$app"
