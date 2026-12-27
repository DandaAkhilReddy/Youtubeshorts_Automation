#!/bin/bash
# setup.sh: makes everything that the lip tools need, once. About a minute, 460 MB in WORK/models. Free.
#   lips.onnx sound.onnx   SyncNet, and  face.onnx  the S3FD face detector: from their authors' page, Visual Geometry Group,
#                          Oxford, www.robots.ox.ac.uk/~vgg/software/lipsync (they are published for research: read the page)
#   phones.onnx .json      hears speech sounds: facebook/wav2vec2-lv-60-espeak-cv-ft (Apache-2.0), as ONNX by onnx-community
#   face_landmarker.task modnet.onnx      see common.py
# Every file is checked against its sum. Needs curl and the packages of news/presenter (onnxruntime): "npm run news -- setup face" installs them and calls this.
set -e
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$here/../../tools/where.sh"
N=${PRESENTER_MODELS:-$WORK/models}
D=$FAST/lips-setup
mkdir -p "$N" "$D"
command -v curl > /dev/null || { echo "curl is not installed"; exit 1; }
right() { "$PY" -I -c "import hashlib,sys; sys.exit(hashlib.sha256(open(sys.argv[2],'rb').read()).hexdigest() != sys.argv[1])" "$1" "$2" 2> /dev/null; }
get() { # sum, address, file
  right "$1" "$3" && return
  curl -sS -f -L -m 900 -o "$3.part" "$2"
  right "$1" "$3.part" || { rm -f "$3.part"; echo "$(basename "$3") is not the file that was expected: $2 gives another one now"; exit 1; }
  mv "$3.part" "$3"
}
"$PY" "$here/../common.py" models
if [ ! -f "$N/lips.onnx" ] || [ ! -f "$N/sound.onnx" ] || [ ! -f "$N/face.onnx" ]; then
  B=https://www.robots.ox.ac.uk/~vgg/software/lipsync/data
  get 961e8696f888fce4f3f3a6c3d5b3267cf5b343100b238e79b2659bff2c605442 $B/syncnet_v2.model "$D/syncnet_v2.model"
  get d54a87c2b7543b64729c9a25eafd188da15fd3f6e02f0ecec76ae1b30d86c491 $B/sfd_face.pth "$D/sfd_face.pth"
  # the package onnx is needed only here, so it does not go into your Python
  if command -v uv > /dev/null; then uv pip install -q --python "$PY" --target "$D/onnx" --no-deps onnx ml_dtypes
  else "$PY" -m pip install -q --target "$D/onnx" --no-deps onnx ml_dtypes; fi
  ONNXPKG=$D/onnx "$PY" "$here/nets.py" "$D" "$N"
fi
H=https://huggingface.co/onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX/resolve/c69750f5043e5e1f8a71ab95dd3b98338c280c92
get 3d1479b5c70836645a4310902479f7f7e8bbc8c16c58745d918804f4f6f9d120 $H/onnx/model_quantized.onnx "$N/phones.onnx"
get d732ab2456c0c017930001dc9af0b41b3b93d25b2eb9740bf9d925508d7d87d0 $H/vocab.json "$N/phones.json"
rm -rf "$D"
echo "the lip tools are ready: $N"
