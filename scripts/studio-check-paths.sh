#!/bin/sh
# Checks what a pull request from the studio's fork (docs/PAPERCLIP.md) changes. It may add or change
# plain files in the paths the studio writes, and nothing else:
#
#   content/storyboards/<topic>.json, content/weeks/overrides.json, content/curriculum.json
#
# Refused: any other path, a deletion or a rename, a symbolic link, a submodule, an executable file,
# and a path git has to quote. CI runs it on every pull request from another repository, with the
# script as the base branch has it, never as the pull request has it:
#
#   git show HEAD^1:scripts/studio-check-paths.sh | sh -s -- HEAD^1 HEAD
#
# On a computer: sh scripts/studio-check-paths.sh <base commit> <head commit>.
# Prints one line per refused change and exits 1, or prints "ok" and exits 0; 2 when it cannot compare.
#
# Plain POSIX sh and git, so that it works the same under dash, bash and zsh: no arrays, and no
# word splitting of variables.

# Byte order for the ranges below, whatever the machine's language.
LC_ALL=C
export LC_ALL

base="$1"
head="$2"
if [ -z "$base" ] || [ -z "$head" ]; then
  echo 'usage: sh scripts/studio-check-paths.sh <base commit> <head commit>'
  exit 2
fi
if ! changes="$(git -c core.quotePath=true diff --raw --no-renames --no-abbrev "$base" "$head")"; then
  echo "git could not compare $base with $head"
  exit 2
fi

tab="$(printf '\t')"
refused="$(
  printf '%s\n' "$changes" | while IFS= read -r line; do
    [ -n "$line" ] || continue
    # ":<old mode> <new mode> <old blob> <new blob> <status><TAB><path>"
    meta="${line%%"$tab"*}"
    path="${line#*"$tab"}"
    rest="${meta#:}"
    rest="${rest#* }"
    new_mode="${rest%% *}"
    rest="${rest#* }"
    rest="${rest#* }"
    status="${rest#* }"

    why=''
    case "$path" in
      content/weeks/overrides.json | content/curriculum.json) ;;
      content/storyboards/*.json)
        name="${path#content/storyboards/}"
        name="${name%.json}"
        case "$name" in
          '' | *[!a-z0-9-]*) why='not a storyboard file name (content/storyboards/<topic>.json)' ;;
        esac
        ;;
      *) why='outside the paths the studio writes' ;;
    esac
    if [ -z "$why" ]; then
      case "$status" in
        A | M) ;;
        D) why='deleted' ;;
        *) why="changed in a way the studio never changes a file ($status)" ;;
      esac
    fi
    if [ -z "$why" ]; then
      case "$new_mode" in
        100644) ;;
        120000) why='a symbolic link' ;;
        160000) why='a submodule' ;;
        100755) why='an executable file' ;;
        *) why="not a plain file (mode $new_mode)" ;;
      esac
    fi
    if [ -n "$why" ]; then printf 'refused: %s %s: %s\n' "$status" "$path" "$why"; fi
  done
)"
count="$(printf '%s\n' "$changes" | grep -c "$tab")"

if [ -n "$refused" ]; then
  printf '%s\n' "$refused"
  echo 'Do not merge: this pull request changes more than the studio may (docs/PAPERCLIP.md, "Approvals, budgets and hard stops").'
  exit 1
fi
echo "ok: $count changed file(s), all plain files in the paths the studio writes"
exit 0
