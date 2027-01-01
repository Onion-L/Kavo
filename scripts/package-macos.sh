#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
work=$(mktemp -d "$RUNNER_TEMP/kavo.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
out="$RUNNER_TEMP/release"
mkdir "$out"
archive="Kavo-$TAG-macos-arm64.zip"

nsh package --target macos --arch arm64 --sign - \
  --app-version "$VERSION" --build "$GITHUB_RUN_NUMBER" --out "$work/package"
ditto -c -k --norsrc --keepParent "$work/package/Kavo.app" "$out/$archive"
ditto -x -k "$out/$archive" "$work/unpacked"
app="$work/unpacked/Kavo.app"
plist="$app/Contents/Info.plist"
codesign --verify --deep --strict --verbose=2 "$app"
test "$(plutil -extract CFBundleIdentifier raw "$plist")" = app.kavo.desktop
test "$(plutil -extract CFBundleShortVersionString raw "$plist")" = "$VERSION"
test "$(plutil -extract CFBundleVersion raw "$plist")" = "$GITHUB_RUN_NUMBER"
test -s "$app/Contents/Resources/AppIcon.icns"
test -x "$app/Contents/MacOS/Kavo"
lipo "$app/Contents/MacOS/Kavo" -verify_arch arm64

{
  echo "Kavo $TAG (build $GITHUB_RUN_NUMBER), macOS arm64, ad hoc signed"
  echo "Source: $(git rev-parse HEAD)"
  sw_vers
  xcodebuild -version
  rustc --version
  nsh --version
  echo "Bun $(bun --version)"
  shasum -a 256 bun.lock nsh.lock ext/kavo-native/Cargo.lock scripts/source-check/Cargo.lock
  shasum -a 256 scripts/dmg/requirements.txt scripts/dmg/background.svg
} > "$out/BUILD.txt"
packages=("$archive")
if [[ ${GITHUB_EVENT_NAME:-} == workflow_dispatch ]]; then
  if [[ ! -x "$RUNNER_TEMP/dmg-tools/bin/python" ]]; then
    bash scripts/dmg/setup.sh
  fi
  image="${archive%.zip}.dmg"
  "$RUNNER_TEMP/dmg-tools/bin/python" -I scripts/dmg/build.py "$app" "$out/$image"
  packages+=("$image")
fi
cd "$out"
shasum -a 256 "${packages[@]}" BUILD.txt > SHA256SUMS
shasum -a 256 -c SHA256SUMS
