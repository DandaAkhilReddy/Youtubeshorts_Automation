#!/bin/bash
# setup.sh: makes a machine with a graphics card ready, once. About 30 to 60 minutes, most of it downloads.
#   MODELS=/disk/that/stays SCRATCH=/fast/disk bash setup.sh
# Needs   Linux with an NVIDIA card (24 GB or more; its driver installed: nvidia-smi answers) and a processor with x86_64,
#         120 GB of main memory for this first time (afterwards 64 GB), git, curl and ffmpeg,
#         60 GB free in MODELS (default ~/infinitetalk), 160 GB free in SCRATCH (default /tmp/infinitetalk)
# Makes   MODELS/programs   Python 3.10 with the packages of requirements.txt (by uv, github.com/astral-sh/uv, Apache-2.0 / MIT)
#         MODELS/pack       the open models, put together (render.py pack)
# The models come from their makers' pages; read their licences there (the list stands in official.py).
# Runs again at any time: what is there already is left alone.
set -e
here=$(cd "$(dirname "$0")" && pwd)
export MODELS=${MODELS:-$HOME/infinitetalk} SCRATCH=${SCRATCH:-/tmp/infinitetalk}
command -v nvidia-smi > /dev/null || { echo "nvidia-smi is not here: this machine has no NVIDIA card, or its driver is missing"; exit 1; }
need=""
for p in git curl ffmpeg ffprobe; do command -v $p > /dev/null || need="$need $p"; done
if [ -n "$need" ]; then
  if [ "$(id -u)" = 0 ] && command -v apt-get > /dev/null; then apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git curl ffmpeg
  else echo "not installed:$need. Install them first, for example: sudo apt-get install git curl ffmpeg"; exit 1; fi
fi
mkdir -p "$MODELS" "$SCRATCH"
if [ ! -x "$MODELS/programs/venv/bin/python" ] || [ ! -f "$MODELS/programs/ready" ]; then
  export UV_PYTHON_INSTALL_DIR="$MODELS/programs/python" PATH="$HOME/.local/bin:$PATH"
  command -v uv > /dev/null || curl -LsSf https://astral.sh/uv/install.sh | sh
  uv venv -q --clear --python 3.10 --python-preference only-managed "$MODELS/programs/venv"
  uv pip install -q --python "$MODELS/programs/venv/bin/python" -r "$here/requirements.txt"
  touch "$MODELS/programs/ready"
fi
"$MODELS/programs/venv/bin/python" "$here/render.py" pack
echo "ready. Now: MODELS=$MODELS bash $here/start.sh <folder of orders> <folder for the clips>"
