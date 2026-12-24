#!/bin/sh
# Brings the studio agents' shared checkout up to date with its branch on GitHub without
# losing anyone's work. Run from anywhere inside the checkout:
#
#   sh scripts/studio-sync-checkout.sh
#
# The studio's storyboards reach GitHub as a pull request the owner merges, while the same
# files are still saved, uncommitted, in this checkout, so a plain "git pull" refuses to
# update. Here a local file that GitHub now has byte for byte is taken as up to date; any
# other local change is left exactly as it is, and when one is in the way the update stops
# and names the file. Nothing is reset, stashed, cleaned or deleted.
#
# git does not read GH_TOKEN by itself. When the agent has GH_TOKEN (the read-only
# studio-read token) and the GitHub CLI, git signs in through the CLI for the fetch only,
# which a private repository needs. Nothing is written to the git configuration.
#
# Exit status: 0 up to date, 2 could not fetch or not on a branch, 3 local changes in the way.

cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || { echo 'not inside a git checkout'; exit 2; }

branch="$(git symbolic-ref --quiet --short HEAD 2>/dev/null)"
if [ -z "$branch" ]; then
  echo 'this checkout is not on a branch. It is not the shared checkout, or someone switched it: leave it as it is and tell your manager.'
  exit 2
fi

# Another git process works in the checkout: wait for it, as the skill says, up to four times.
wait_seconds="${STUDIO_SYNC_WAIT_SECONDS:-15}"
lock="$(git rev-parse --git-path index.lock)"
tries=0
while [ -e "$lock" ] && [ "$tries" -lt 4 ]; do
  tries=$((tries + 1))
  sleep "$wait_seconds"
done
if [ -e "$lock" ]; then
  echo 'another git process is still working in this checkout (index.lock). Never delete the lock; try again in your next run and say so on your task.'
  exit 2
fi

if [ -n "$GH_TOKEN" ] && command -v gh >/dev/null 2>&1; then
  git -c credential.helper= -c 'credential.helper=!gh auth git-credential' fetch --quiet origin "$branch"
else
  git fetch --quiet origin "$branch"
fi
if [ $? -ne 0 ]; then
  echo "could not fetch origin/$branch. For a private repository this needs GH_TOKEN (the studio-read token) and the gh command. Work with what the checkout has and say so on your task."
  exit 2
fi

remote="origin/$branch"
{ git diff --name-only HEAD --; git ls-files --others --exclude-standard; } | sort -u | while IFS= read -r file; do
  [ -f "$file" ] || continue
  theirs="$(git rev-parse --quiet --verify "$remote:$file" 2>/dev/null)" || continue
  if [ "$(git hash-object -- "$file")" = "$theirs" ]; then
    git checkout --quiet "$remote" -- "$file"
  fi
done

if output="$(git merge --ff-only --quiet "$remote" 2>&1)"; then
  echo "up to date with $remote at $(git rev-parse --short HEAD)"
  exit 0
fi
printf '%s\n' "$output"
echo "the update stopped: the local changes named above differ from GitHub. Leave them as they are, and say so on your task."
exit 3
