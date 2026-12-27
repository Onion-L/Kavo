#!/bin/sh
set -eu
# tests/test.sh owns this temporary home. Refuse to reuse an existing folder.
mkdir "$1"
cd "$1"
unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q --template=
awk 'BEGIN { for (i=1; i<=5000; i++) print "line", i }' > long.txt
git add long.txt
git -c user.email=review@example.invalid -c user.name=Review commit -qm base
awk '{ if (NR==10 || NR==2500 || NR==4995) $1="updated"; print }' long.txt > changed
mv changed long.txt
