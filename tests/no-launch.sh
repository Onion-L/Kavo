#!/bin/sh
set -eu
echo unexpected >> "${KAVO_LAUNCH_LOG:?}"
exit 1
