#!/bin/sh
# Any default CLI launch during a headless run is a regression.
set -eu
echo unexpected >> "${KAVO_LAUNCH_LOG:?}"
exit 1
