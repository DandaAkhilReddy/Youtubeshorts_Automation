#!/bin/bash
# setup.sh: makes a machine ready for the training, once. WORK=/fast/disk bash setup.sh
# Needs   an NVIDIA card with 80 GB (we used an A100 80 GB; a 24 GB card is not enough), a driver for CUDA 13.2, 250 GB free in
#         WORK, uv (github.com/astral-sh/uv), ffmpeg, Python 3.12 (uv brings it)
# Makes   WORK/venv with SimpleTuner 5.3.1 (github.com/bghira/SimpleTuner, AGPL-3.0), and downloads the models from their
#         makers, about 90 GB: Wan-AI/Wan2.1-I2V-14B-480P-Diffusers, MeiGen-AI/InfiniteTalk (both Apache-2.0),
#         TencentGameMate/chinese-wav2vec2-base (MIT)
set -e
: "${WORK:?name a big fast disk: WORK=/data bash setup.sh}"
command -v uv > /dev/null || { echo "uv is not installed: curl -LsSf https://astral.sh/uv/install.sh | sh"; exit 1; }
mkdir -p "$WORK"
[ -x "$WORK/venv/bin/python" ] || uv venv -q --python 3.12 "$WORK/venv"
uv pip install -q --python "$WORK/venv/bin/python" 'simpletuner[cuda]==5.3.1' --extra-index-url https://download.pytorch.org/whl/cu132 --index-strategy unsafe-best-match
"$WORK/venv/bin/python" - <<'PY'
import time, torch
print('torch', torch.__version__, '| card:', torch.cuda.get_device_name(), flush=True)
from huggingface_hub import hf_hub_download, snapshot_download
t = time.time()
snapshot_download('Wan-AI/Wan2.1-I2V-14B-480P-Diffusers', max_workers=16)
hf_hub_download('MeiGen-AI/InfiniteTalk', 'single/infinitetalk.safetensors')
snapshot_download('TencentGameMate/chinese-wav2vec2-base', allow_patterns=['*.json', '*.bin', '*.safetensors'])
print('models downloaded in %.0f s' % (time.time() - t))
PY
