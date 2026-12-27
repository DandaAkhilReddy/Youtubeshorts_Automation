#!/bin/bash
# run.sh <mouth|look> <folder of pieces> <folder for the results>: trains one part, on the machine that setup.sh made ready.
#   WORK=/fast/disk bash run.sh mouth /data/pieces/mouth /disk/that/stays
# The folder of pieces is what cut_real.py (mouth) or cut_look.py (look: with a/ b/ c/) wrote.
# Results: <part>-100.safetensors, -200 ... every 100 steps, copied at once, and resume-<part>.tar: a machine that is taken
# away costs at most 100 steps. The same command goes on where it was.
# About 20 to 24 s a step on an A100 80 GB: 100 steps are 35 to 40 minutes and 3 dollars. Stop it as soon as the tests say so.
set -u
[ $# = 3 ] && [[ $1 = mouth || $1 = look ]] || { sed -n '2,8p' "$0"; exit 2; }
: "${WORK:?name the disk that setup.sh used: WORK=/data}"
P=$1; IN=$(cd "$2" && pwd) || exit 1; mkdir -p "$3"; OUT=$(cd "$3" && pwd); here=$(cd "$(dirname "$0")" && pwd)
[ -x "$WORK/venv/bin/simpletuner" ] || { echo "this machine is not ready: setup.sh"; exit 1; }
T=$WORK/train; mkdir -p "$T/config/$P" "$T/datasets" "$T/output/$P"
"$WORK/venv/bin/python" "$here/make_config.py" "$T/config/$P" || exit 1
mv "$T/config/$P/config-$P.json" "$T/config/$P/config.json"; mv "$T/config/$P/data-$P.json" "$T/config/$P/data.json"
ln -sfn "$IN" "$T/datasets/$P"
if ! ls -d "$T/output/$P"/checkpoint-* > /dev/null 2>&1 && [ -f "$OUT/resume-$P.tar" ]; then
  tar xf "$OUT/resume-$P.tar" -C "$T/output/$P" && echo "going on from $(ls "$T/output/$P")"
fi
keep() { # a save is copied when its size has not changed for 15 seconds
  for c in "$T/output/$P"/checkpoint-*; do
    n=${c##*-}; [ -d "$c" ] && [ ! -e "$OUT/$P-$n.safetensors" ] || continue
    a=$(du -s "$c" | cut -f1); sleep 15
    [ "$a" = "$(du -s "$c" | cut -f1)" ] && [ -s "$c/pytorch_lora_weights.safetensors" ] || continue
    cp "$c/pytorch_lora_weights.safetensors" "$OUT/$P-$n.part" && tar cf "$OUT/resume.part" -C "$T/output/$P" "checkpoint-$n" \
      && mv "$OUT/resume.part" "$OUT/resume-$P.tar" && mv "$OUT/$P-$n.part" "$OUT/$P-$n.safetensors" && echo "SAVED $P-$n"
  done
}
rm -f "$T/over"; (while [ ! -e "$T/over" ]; do sleep 10; keep; done) & K=$!
cd "$T" || exit 1
export CONFIG_BACKEND=json SIMPLETUNER_CONFIG_BACKEND=json ENV=$P DISABLE_TELEMETRY=1 HF_HUB_DISABLE_TELEMETRY=1
export PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True TQDM_MININTERVAL=20 SIMPLETUNER_LOG_LEVEL=INFO PATH=$WORK/venv/bin:$PATH
simpletuner train env="$P"; r=$?
touch "$T/over"; wait $K; keep
echo "the training of $P ended with $r; results: $OUT"; exit $r
