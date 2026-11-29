#!/bin/sh
# Checks that nothing which can spend ElevenLabs credits or publish (the pipeline's
# ElevenLabs, YouTube and OneDrive credentials), no GitHub login and no Paperclip board
# login is within reach of the studio's agents. Every studio agent runs it first, from
# the root of its checkout:
#
#   sh scripts/studio-check-credentials.sh
#
# It looks at the environment, the checkout's .env files, every .env file it can read in
# its own home folder and in the other home folders next to it (where the owner's own
# working copy would be, when Paperclip runs under an account of its own), and the places
# where the GitHub CLI, git and the Paperclip CLI keep logins. It prints names and places
# only, never a value. Exit status 1 when it found something, 0 otherwise.
#
# Plain POSIX sh, so that it works the same under dash, bash and zsh: no ${!name}, no
# arrays, no unquoted globs, no word splitting of variables.

# The pipeline's credentials; YT_CLIENT_ID and ONEDRIVE_CLIENT_ID are not secrets.
names_pattern='ELEVENLABS_API_KEY|YT_CLIENT_SECRET|YT_REFRESH_TOKEN_[A-Z]+|ONEDRIVE_CLIENT_SECRET|ONEDRIVE_REFRESH_TOKEN'

pretty() {
  case "$1" in
    "$HOME"/*) printf '~/%s' "${1#"$HOME"/}" ;;
    *) printf '%s' "$1" ;;
  esac
}

# The credential names a .env-style file gives a value to, on one line.
env_file_names() {
  grep -E -o "^[[:space:]]*(export[[:space:]]+)?($names_pattern)[[:space:]]*=[[:space:]]*[^[:space:]#]" "$1" 2>/dev/null \
    | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/[[:space:]]*=.*$//' \
    | sort -u | tr '\n' ' ' | sed 's/ $//'
}

report_env_file() {
  found_names="$(env_file_names "$1")"
  if [ -n "$found_names" ]; then printf 'FOUND %s: %s\n' "$(pretty "$1")" "$found_names"; fi
}

findings="$(
  for name in ELEVENLABS_API_KEY YT_CLIENT_SECRET YT_REFRESH_TOKEN_EN YT_REFRESH_TOKEN_HI YT_REFRESH_TOKEN_TE ONEDRIVE_CLIENT_SECRET ONEDRIVE_REFRESH_TOKEN; do
    if [ -n "$(printenv "$name" 2>/dev/null)" ]; then printf 'FOUND environment variable %s\n' "$name"; fi
  done

  for file in .env .env.local .env.production .env.development; do
    if [ -f "$file" ]; then report_env_file "$PWD/$file"; fi
  done

  if [ -n "$HOME" ] && [ -d "$HOME" ]; then
    # The folder that holds the home folders: other accounts' files are found wherever this
    # account may read them. Only /home and /Users, never a whole disk.
    homes="${STUDIO_HOMES_ROOT:-$(dirname "$HOME")}"
    case "$homes" in
      /home|/Users|"$STUDIO_HOMES_ROOT") depth=6 ;;
      *) homes="$HOME"; depth=5 ;;
    esac
    find "$homes" -xdev -maxdepth "$depth" \
      \( -name node_modules -o -name .git -o -name Library -o -name .cache -o -name .npm -o -name .Trash -o -name .local \) -prune \
      -o -type f \( -name '.env' -o -name '.env.*' \) -print 2>/dev/null \
      | while IFS= read -r file; do
          if [ -r "$file" ]; then report_env_file "$file"; fi
        done

    gh_dir="${GH_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/gh}"
    if [ -f "$gh_dir/hosts.yml" ] && grep -q 'oauth_token:' "$gh_dir/hosts.yml" 2>/dev/null; then
      printf 'FOUND %s: a GitHub CLI login, with all the rights of that GitHub account\n' "$(pretty "$gh_dir/hosts.yml")"
    fi
    if [ -s "$HOME/.git-credentials" ]; then
      printf 'FOUND %s: stored git logins\n' "$(pretty "$HOME/.git-credentials")"
    fi
    if [ -f "$HOME/.paperclip/auth.json" ] && grep -q '"token"' "$HOME/.paperclip/auth.json" 2>/dev/null; then
      printf 'FOUND %s: a Paperclip board login, with which an agent could decide approvals\n' "$(pretty "$HOME/.paperclip/auth.json")"
    fi
  fi
)"

notes="$(
  if [ -n "$HOME" ] && [ -d "$HOME/.paperclip" ]; then
    find "$HOME/.paperclip" -maxdepth 4 -type f -path '*/secrets/master.key' 2>/dev/null \
      | while IFS= read -r key; do
          if [ -r "$key" ]; then
            printf 'NOTE %s is readable: every secret stored in Paperclip, including the tokens bound to other agents, is within reach of every agent\n' "$(pretty "$key")"
          fi
        done
  fi
)"

if [ -n "$notes" ]; then printf '%s\n' "$notes"; fi
if [ -n "$findings" ]; then
  printf '%s\n' "$findings" | sort -u
  echo 'Stop: tell the owner what was found (the names and places above, never a value), and do nothing else in this run.'
  exit 1
fi
echo 'clean: no ElevenLabs, YouTube or OneDrive credential, no GitHub login and no Paperclip board login within reach'
exit 0
