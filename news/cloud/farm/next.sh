#!/bin/bash
# next.sh <group> <workshop> <budget $> <minutes> <film> <language> [<language>] [kit <film> <language> ...] --go
# Films in a line for one group of drawing computers (farm.py): waits until the group has nothing to do, draws the film in
# 4K, deletes the computers. Start as many as you like, in the background; each takes a ticket, the oldest goes first.
# FIRST=1 in front of the command goes to the front of the line. Three groups draw three films at the same time.
#   nohup news/cloud/farm/next.sh farm2 w1 3 90 my-film en te --go > my-film.log 2>&1 &
# SPENDS with --go: at most the budget. Without it: only the plan. A broken line to the money book is tried again.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
source "$HERE/../../tools/where.sh"
go=; args=(); for x in "$@"; do if [ "$x" = --go ]; then go=1; else args+=("$x"); fi; done
[ ${#args[@]} -ge 6 ] || { sed -n '2,7p' "${BASH_SOURCE[0]}"; exit 2; }
group=${args[0]} shop=${args[1]} budget=${args[2]} minutes=${args[3]}; jobs=("${args[@]:4}")
case "${jobs[0]}" in kit | kit:*) ;; *) jobs=(kit "${jobs[@]}") ;; esac # "kit:<ids> <film> <language>" names the pieces itself
farm() { python3 "$HERE/farm.py" "$@" --group "$group" --shop "$shop" < /dev/null; }
[ -n "$go" ] || { farm run "${jobs[@]}"; exit; }
line=$FAST/line-$group; mkdir -p "$line"
now=$(python3 -c 'import time; print(time.time_ns())'); [ -z "${FIRST:-}" ] || now=0$now
me=$line/$now-$$; echo "${jobs[*]}" > "$me"; log=$(mktemp "$FAST/next.XXXXXX"); trap 'rm -f "$me" "$log"' EXIT
mine() { # the oldest ticket whose program still lives
  local t
  for t in $(ls "$line" | sort); do kill -0 "${t##*-}" 2> /dev/null || { rm -f "$line/$t"; continue; }; [ "$line/$t" = "$me" ]; return; done
}
code=1
for try in 1 2 3 4 5 6 7 8; do
  until mine; do sleep 10; done
  farm run --go --budget "$budget" --minutes "$minutes" "${jobs[@]}" 2>&1 | tee "$log"; code=${PIPESTATUS[0]}
  grep -q "REFUSED: the shared money book\|already working" "$log" || break
  sleep 25
done
exit "$code"
