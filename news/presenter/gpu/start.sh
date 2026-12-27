#!/bin/bash
# start.sh <folder of orders> <folder for the clips>: makes all clips of a folder of orders on this machine.
#   MODELS   the folder that setup.sh filled (default ~/infinitetalk)
#   SCRATCH  a fast disk with 60 GB free (default /tmp/infinitetalk)
#   MINUTES  after so many minutes no new clip is begun (rented by the hour: set it, half a clip is worth nothing)
# Called again with the same folders it goes on where it was. Exit code 1: a clip is missing, clips/done.json says why.
set -e
[ $# = 2 ] || { sed -n '2,6p' "$0"; exit 2; }
here=$(cd "$(dirname "$0")" && pwd)
export MODELS=${MODELS:-$HOME/infinitetalk} SCRATCH=${SCRATCH:-/tmp/infinitetalk}
[ -z "$MINUTES" ] || export DEADLINE=$(( $(date +%s) + MINUTES * 60 ))
py="$MODELS/programs/venv/bin/python"
[ -x "$py" ] || { echo "this machine is not ready: MODELS=$MODELS bash $here/setup.sh"; exit 1; }
mkdir -p "$2"
"$py" "$here/render.py" make "$1" "$2" 2>&1 | tee -a "$2/log.txt"
exit "${PIPESTATUS[0]}"
