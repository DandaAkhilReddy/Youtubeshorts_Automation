#!/bin/bash
# card.sh: runs ON a rented graphics card, as the job of ../dbx/worker.py (fleet.py sends it): makes the card ready, then
# starts feed.py, which makes clips until it is told to stop.
# From worker.py: VOL (the volume or the mirror of the storage), SHARED (the card's own fast disk), uv and ffmpeg on the PATH.
# The programs (Python and its packages) must lie on the card's own disk: a Databricks volume knows no links. The models
# lie on the volume, once for all cards, and are only linked.
set -e
here=$(cd "$(dirname "$0")" && pwd)
tools=$VOL/models/tools
if [ ! -f "$tools/SHA256" ]; then # the next card takes them from here and needs nobody else's server
  mkdir -p "$tools"
  for p in uv ffmpeg ffprobe; do cp -L "$(command -v $p)" "$tools/$p.part" && mv "$tools/$p.part" "$tools/$p"; done
  (cd "$tools" && sha256sum uv ffmpeg ffprobe > SHA256.part && mv SHA256.part SHA256)
fi
export MODELS=$SHARED/models SCRATCH=$SHARED/scratch
mkdir -p "$VOL/models/infinitetalk/pack" "$MODELS" "$SCRATCH"
ln -sfn "$VOL/models/infinitetalk/pack" "$MODELS/pack"
bash "$here/setup.sh"
exec "$MODELS/programs/venv/bin/python" "$here/feed.py" "$@"
