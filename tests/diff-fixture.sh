#!/bin/sh
set -eu
mkdir "$1"
cd "$1"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=Review GIT_COMMITTER_NAME=Review
export GIT_AUTHOR_EMAIL=review@example.invalid GIT_COMMITTER_EMAIL=review@example.invalid
git init -q --template= -b main
awk 'BEGIN { for (i=1; i<=5000; i++) print "line", i }' > long.txt
awk 'BEGIN { for (i=1; i<=32768; i++) printf "%0127d\n", i }' > oversized
printf '\000base' > logo
echo base > keep
echo base > both
echo base > deleted-here
git add .
git commit -qm base
git checkout -qb incoming
git rm -q keep
echo incoming > both
echo incoming > deleted-here
git commit -qam incoming
git checkout -q main
echo ours > keep
echo ours > both
git rm -q deleted-here
git commit -qam modified
code=0
git merge --no-edit incoming > /dev/null || code=$?
test "$code" = 1
printf '\000updated' > logo
echo append >> oversized
awk '{ if (NR==10 || NR==2500 || NR==4995) $1="updated"; print }' long.txt > changed
mv changed long.txt
echo staged > shared.txt
git add shared.txt
echo working > shared.txt

mkdir "$HOME/.kavo-picks"
cd "$HOME/.kavo-picks"
git init -q --template= -b main
git config user.name Review
git config user.email review@example.invalid
awk 'BEGIN { for (i=1; i<=32; i++) print "line", i }' > example.txt
git add example.txt
git commit -qm base
sed 's/^line 2$/early/;s/^line 29$/late/' example.txt > next
mv next example.txt
echo staged > other.txt
git add other.txt
echo working > other.txt
echo new > untracked.txt
