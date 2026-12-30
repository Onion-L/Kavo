#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
node -e 'const [major, minor] = process.versions.node.split(".").map(Number); if (major < 22 || major === 22 && minor < 13) throw Error("Grok Build requires Node.js >=22.13")'
root="$HOME/.local/share/kavo/grok-build"
mkdir -p "$root"
cp package.json package-lock.json "$root/"
npm ci --prefix "$root" --ignore-scripts --no-audit --no-fund
cp bridge.mjs "$root/"
if ! cmp -s kavo-grok.mjs "$root/kavo-grok.mjs"; then
  install -m 700 kavo-grok.mjs "$root/kavo-grok.mjs"
fi
