#!/bin/bash
# away.sh: makes room. Big files of finished films go to your own storage; they leave this computer only when every one of
# them is there, compared by size and checksum. Everything small (job.json, plans, orders, voices) stays.
#   away.sh clips <set> [<work> ...]             the raw clips of works:   WORK/clips/<set>/<work>/clips
#   away.sh host <workshop> <film> <language>    the cut-out pictures of a film, as one file; also the kit's own copies of
#                                                them (hostfit, hostshadow), which it makes again by itself
#   away.sh rest <workshop> <film> ...         free, needs no storage: the drawn 4K pieces of joined films go from the fast
#                                                memory to the disk; a link stays in their place, so a repair works as before
#   away.sh back clips <set> <work> [<work> ...] | away.sh back host <workshop> <film> <language>      fetches them again
# offload.py does the same for the pictures and clips of any other folder.
# Needs: cloud.azure in news/config.json, az signed in. Costs about 2 cents a month for each GB.
set -euo pipefail
CLOUD=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$CLOUD/../tools/where.sh"
help() { sed -n '2,11p' "${BASH_SOURCE[0]}"; exit 2; }
store() { python3 -I "$CLOUD/store.py" "$@" < /dev/null; }
name() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || { echo "\"$1\" is no name of a folder"; exit 2; }; }
back=; [ "${1:-}" = back ] && { back=1; shift; }
kind=${1:-}; [ $# -ge 2 ] || help; shift
for x in "$@"; do name "$x"; done
T=$(mktemp -d "$FAST/away.XXXXXX"); trap 'rm -rf "$T"' EXIT

if [ "$kind" = clips ]; then
  set_=$1; shift; D=$CLIPS/$set_
  [ -d "$D" ] || { echo "there is no $D"; exit 2; }
  if [ -n "$back" ]; then
    [ $# -ge 1 ] || help
    for w in "$@"; do store get "work/clips/$set_/$w/clips" "$D/$w/clips"; done
    exit 0
  fi
  if [ $# = 0 ]; then for w in "$D"/*/; do w=$(basename "$w"); [ -d "$D/$w/clips" ] && set -- "$@" "$w"; done; fi
  : > "$T/list.tsv"
  for w in "$@"; do
    [ -d "$D/$w/clips" ] || { echo "$w: no clips here"; continue; }
    (cd "$D/$w" && find clips -type f -size +0 | sort) | while read -r f; do printf '%s\t%s\n' "$D/$w/$f" "work/clips/$set_/$w/$f"; done >> "$T/list.tsv"
  done
  [ -s "$T/list.tsv" ] || { echo "nothing to send"; exit 0; }
  store put "$T/list.tsv" 4
  store check "$T/list.tsv" || { echo "NOT EQUAL in the storage: everything stays here"; exit 1; }
  for w in "$@"; do rm -rf "${D:?}/${w:?}/clips"; done
elif [ "$kind" = host ]; then
  [ $# = 3 ] || help
  film=$2 lang=$3 X=$WORK/$1/data/$2/$3 N=$2-$3.tar
  if [ -n "$back" ]; then
    mkdir -p "$X"
    store get "work/host/$N" "$T"
    tar -xf "$(find "$T" -name "$N" | head -n 1)" -C "$X"
    echo "$film $lang: $(find "$X/host" -name '*.webp' | wc -l) pictures are back"
    exit 0
  fi
  [ -d "$X/host" ] || { echo "$film $lang: no cut-outs here"; exit 0; }
  n=$(find "$X/host" -name '*.webp' | wc -l)
  [ "$(find "$X/host" -name '*.webp' -size 0 | wc -l)" -eq 0 ] || { echo "$film $lang: there are empty pictures, everything stays"; exit 1; }
  tar -cf "$T/$N" -C "$X" host
  [ "$(tar -tf "$T/$N" | grep -c 'webp$')" -eq "$n" ] || { echo "$film $lang: the file is not whole, everything stays"; exit 1; }
  printf '%s\t%s\n' "$T/$N" "work/host/$N" > "$T/list.tsv"
  store put "$T/list.tsv" 4
  store check "$T/list.tsv" || { echo "NOT EQUAL in the storage: everything stays here"; exit 1; }
  rm -rf "${X:?}/host" "${X:?}/hostfit" "${X:?}/hostshadow"
  echo "$film $lang: $n pictures are in the storage"
elif [ "$kind" = rest ]; then
  [ $# -ge 2 ] && [ -z "$back" ] || help
  shop=$1; shift
  P=$(python3 -I -c 'import json, sys; print(json.load(open(sys.argv[1])).get("work") or sys.argv[2] + "/kit")' "$WORK/$shop/kit.local.json" "$FAST")/pieces
  D=$WORK/$shop/pieces; mkdir -p "$D"
  [ "$(stat -c %d "$P" 2>/dev/null || echo none)" != "$(stat -c %d "$D")" ] || { echo "the pieces lie on this disk already: no room to win"; exit 0; }
  for film in "$@"; do for x in "$P/$film"-??-uhd; do  # ?? is the language: another film may begin with the same name
    [ -d "$x" ] && [ ! -L "$x" ] || continue
    n=$(basename "$x"); mb=$(du -sm "$x" | cut -f1)
    [ "$(df -m "$D" | awk 'NR == 2 {print $4}')" -gt $((mb + 2500)) ] || { echo "$n: no room on the disk"; continue; }
    rm -rf "${D:?}/$n"
    # the copy is compared before the pieces in the memory go
    if cp -a "$x" "$D/" && diff -rq "$x" "$D/$n" > /dev/null && mv "$x" "$P/.old-$n" && ln -s "$D/$n" "$x" && rm -rf "$P/.old-$n"; then
      echo "$n: $mb MB went to the disk"
    else echo "LOOK: $n was not moved, see above"; fi
  done; done
else help; fi
df -h "$WORK" | awk 'NR == 2 {print "free now:", $4}'
