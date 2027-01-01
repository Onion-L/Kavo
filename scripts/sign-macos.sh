#!/bin/bash
set -euo pipefail

keychain=${1:?Expected the signing keychain}
notary_keychain=${2:-$keychain}
archive="Kavo-$GITHUB_REF_NAME-macos-arm64.zip"
image="${archive%.zip}.dmg"
out="$RUNNER_TEMP/notarized"
cd "$RUNNER_TEMP/release"
shasum -a 256 "$archive" BUILD.txt | diff -u SHA256SUMS -
grep -Fxq "Source: $GITHUB_SHA" BUILD.txt
grep -Fxq "Kavo $GITHUB_REF_NAME (build $GITHUB_RUN_NUMBER), macOS arm64, ad hoc signed" BUILD.txt

work=$(mktemp -d "$RUNNER_TEMP/notarize.XXXXXXXX")
trap 'rm -rf "$work"' EXIT

notarize() {
  local status
  xcrun notarytool submit "$1" --keychain "$notary_keychain" --keychain-profile kavo-notary \
    --wait --timeout 45m --output-format json > "$work/result.json"
  submission=$(plutil -extract id raw "$work/result.json")
  status=$(plutil -extract status raw "$work/result.json")
  echo "Apple notarization $submission returned $status"
  test "$status" = Accepted
  xcrun stapler staple "$2"
}

ditto -x -k "$archive" "$work"
app="$work/Kavo.app"
codesign --verify --deep --strict "$app"
test "$(plutil -extract CFBundleIdentifier raw "$app/Contents/Info.plist")" = app.kavo.desktop
identity=$(security find-identity -v -p codesigning "$keychain" |
  awk -v team="($APPLE_TEAM_ID)\"" '/"Developer ID Application: / && $NF == team { print $2 }')
if [[ ! $identity =~ ^[A-F0-9]{40}$ ]]; then
  echo "Expected one valid Developer ID Application identity for the configured team" >&2
  exit 1
fi
if ! security find-identity -v -p codesigning | grep -F " $identity " >/dev/null; then
  echo "The imported Developer ID is missing from the keychain search list" >&2
  exit 1
fi
codesign --force --options runtime --timestamp --sign "$identity" "$app"
codesign --verify --deep --strict "$app"
ditto -c -k --norsrc --keepParent "$app" "$work/$archive"
notarize "$work/$archive" "$app"
app_submission=$submission

mkdir "$out"
ditto -c -k --keepParent "$app" "$out/$archive"
ditto -x -k "$out/$archive" "$work/verify"
verified="$work/verify/Kavo.app"
codesign --verify --deep --strict "$verified"
xcrun stapler validate "$verified"
spctl --assess --type execute --verbose "$verified"

dmg="$out/$image"
(
  umask 022
  "$RUNNER_TEMP/dmg-tools/bin/python" -I "$GITHUB_WORKSPACE/scripts/dmg/build.py" "$verified" "$dmg"
)
codesign --force --timestamp --sign "$identity" --identifier app.kavo.desktop.dmg "$dmg"
codesign --verify --strict "$dmg"
notarize "$dmg" "$dmg"
codesign --verify --strict "$dmg"
xcrun stapler validate "$dmg"
spctl --assess --type open --context context:primary-signature --verbose "$dmg"

sed '1s/, ad hoc signed$/, Developer ID signed and notarized/' BUILD.txt > "$out/BUILD.txt"
echo "Notarization: $app_submission" >> "$out/BUILD.txt"
echo "DMG notarization: $submission" >> "$out/BUILD.txt"
cd "$out"
shasum -a 256 "$archive" "$image" BUILD.txt > SHA256SUMS
shasum -a 256 -c SHA256SUMS
