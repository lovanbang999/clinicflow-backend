#!/bin/sh
# Copies the lab result files of the old volume into sclinic_lab_files, once.
# Docker names a volume after the project folder, so the renamed setup would
# start with an empty one. The old volume is left as it is.
#
#   scripts/copy-lab-files.sh [old-volume]   default: <this folder>_lab_files
set -eu

PROJECT=$(basename "$PWD" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9_-')
OLD=${1:-${PROJECT}_lab_files}
NEW=${LAB_FILES_VOLUME:-sclinic_lab_files}

if ! docker volume inspect "$OLD" >/dev/null 2>&1; then
  echo "No old volume $OLD, nothing to copy."
  exit 0
fi

docker volume create "$NEW" >/dev/null
docker run --rm -v "$OLD:/old:ro" -v "$NEW:/new" alpine:3 sh -euc '
  # Written last, so an interrupted copy starts again
  if [ -f /new/.copied ]; then echo "Already copied."; exit 0; fi
  cp -a /old/. /new/
  (cd /old && find . -type f -exec sha256sum {} +) > /tmp/sums
  if [ -s /tmp/sums ]; then (cd /new && sha256sum -c /tmp/sums >/dev/null); fi
  touch /new/.copied
  echo "Copied $(wc -l < /tmp/sums) files, checksums match."
'
