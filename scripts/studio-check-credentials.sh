#!/bin/sh
# Checks that nothing which can spend ElevenLabs credits or publish (the pipeline's ElevenLabs,
# YouTube and OneDrive credentials), no model key outside the studio's own, no GitHub login, no
# Paperclip board login and no other account's home folder is within reach of the studio's
# agents. Every studio agent runs it at the start of every run, from the root of its checkout:
#
#   sh scripts/studio-check-credentials.sh
#
# What it looks at:
# - the environment, for the pipeline's credentials (the agent's own model key is expected there);
# - .env-style files (.env, .env.*, .envrc): the checkout's, and every one it can read in its own
#   home folder and in the other home folders under /home and /Users, where the owner's own working
#   copy would be. A pipeline credential or a model key (ANTHROPIC_API_KEY and the like) with a value
#   counts: a model key there is not the studio's own, and would let an agent spend outside its
#   budget and the Console workspace's spend limit;
# - shell profiles: this account's, for the pipeline's credentials, and every readable one of
#   another account, for those and for model keys;
# - every other home folder this account can open at all, or enter without listing it (as chmod 711 or 751
#   leaves it to other accounts): a file there is still read at a path that can be guessed, such as the
#   .env of a working copy named like this repository;
# - the places where the GitHub CLI, git and the Paperclip CLI keep logins.
# It prints names and places only, never a value. Exit status 1 when it found something, 0 otherwise.
#
# Plain POSIX sh, so that it works the same under dash, bash and zsh: no ${!name}, no arrays, no
# unquoted globs, no word splitting of variables.

# The pipeline's credentials; YT_CLIENT_ID and ONEDRIVE_CLIENT_ID are not secrets.
pipeline_names='ELEVENLABS_API_KEY|YT_CLIENT_SECRET|YT_REFRESH_TOKEN_[A-Z]+|ONEDRIVE_CLIENT_SECRET|ONEDRIVE_REFRESH_TOKEN'
# Model credentials: Anthropic's API, Claude through Microsoft Foundry or Amazon Bedrock, a Claude Code login token.
model_names='ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_FOUNDRY_API_KEY|CLAUDE_CODE_OAUTH_TOKEN|AWS_BEARER_TOKEN_BEDROCK'
model_note='a model key that is not the studio'"'"'s own: an agent could spend with it outside its budget and the Console workspace'"'"'s spend limit'

pretty() {
  case "$1" in
    "$HOME"/*) printf '~/%s' "${1#"$HOME"/}" ;;
    *) printf '%s' "$1" ;;
  esac
}

# The names matching a pattern ($2) that a file ($1) gives a value to, on one line: NAME=value,
# export NAME=value, declare -x or typeset -x NAME=value, and fish's set -x NAME value.
assigned_names() {
  {
    grep -E -o "^[[:space:]]*((export|declare[[:space:]]+-x|typeset[[:space:]]+-x)[[:space:]]+)?($2)[[:space:]]*=[[:space:]]*[^[:space:]#]" "$1" 2>/dev/null \
      | sed -E 's/^[[:space:]]*((export|declare[[:space:]]+-x|typeset[[:space:]]+-x)[[:space:]]+)?//; s/[[:space:]]*=.*$//'
    grep -E -o "^[[:space:]]*set[[:space:]]+(-[[:alpha:]]+[[:space:]]+)*($2)[[:space:]]+[^[:space:]#]" "$1" 2>/dev/null \
      | sed -E 's/^[[:space:]]*set[[:space:]]+(-[[:alpha:]]+[[:space:]]+)*//; s/[[:space:]].*$//'
  } | sort -u | tr '\n' ' ' | sed 's/ $//'
}

# One line per kind of credential a file holds. $2: "models" to report model keys too.
report_file() {
  found_names="$(assigned_names "$1" "$pipeline_names")"
  if [ -n "$found_names" ]; then printf 'FOUND %s: %s\n' "$(pretty "$1")" "$found_names"; fi
  if [ "$2" = models ]; then
    found_names="$(assigned_names "$1" "$model_names")"
    if [ -n "$found_names" ]; then printf 'FOUND %s: %s (%s)\n' "$(pretty "$1")" "$found_names" "$model_note"; fi
  fi
}

# The shell start-up files of a home folder ($1) that this account can read. $2 as for report_file.
report_profiles() {
  for profile in .profile .bash_profile .bash_login .bashrc .zshenv .zprofile .zshrc .zlogin .config/fish/config.fish; do
    if [ -f "$1/$profile" ] && [ -r "$1/$profile" ]; then report_file "$1/$profile" "$2"; fi
  done
}

# Every .env-style file this account can read in a folder, to a depth.
report_env_files() {
  find "$1" -xdev -maxdepth "$2" \
    \( -name node_modules -o -name .git -o -name Library -o -name .cache -o -name .npm -o -name .Trash -o -name .local \) -prune \
    -o -type f \( -name '.env' -o -name '.env.*' -o -name '.envrc' \) -print 2>/dev/null \
    | while IFS= read -r file; do
        if [ -r "$file" ]; then report_file "$file" models; fi
      done
}

# The folders that hold the home folders: STUDIO_HOMES_ROOT when set (a test), otherwise /home and /Users.
homes_roots() {
  if [ -n "$STUDIO_HOMES_ROOT" ]; then
    printf '%s\n' "$STUDIO_HOMES_ROOT"
  else
    for root in /home /Users; do
      if [ -d "$root" ]; then printf '%s\n' "$root"; fi
    done
  fi
}

findings="$(
  for name in ELEVENLABS_API_KEY YT_CLIENT_SECRET YT_REFRESH_TOKEN_EN YT_REFRESH_TOKEN_HI YT_REFRESH_TOKEN_TE ONEDRIVE_CLIENT_SECRET ONEDRIVE_REFRESH_TOKEN; do
    if [ -n "$(printenv "$name" 2>/dev/null)" ]; then printf 'FOUND environment variable %s\n' "$name"; fi
  done

  # The checkout must hold no keys at all: the project's MCP server and command line read its .env.
  for file in .env .env.local .env.production .env.development .envrc; do
    if [ -f "$file" ]; then report_file "$PWD/$file" models; fi
  done

  if [ -n "$HOME" ] && [ -d "$HOME" ]; then
    report_env_files "$HOME" 5

    # This account's own shell profiles may set its own model key, never a pipeline credential.
    report_profiles "$HOME" pipeline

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

  # Every other account's home folder: whatever this account can read there is within every agent's reach. One it
  # can enter but not list is within reach too: only the names are hidden, and a path can be guessed.
  homes_roots | while IFS= read -r root; do
    find "$root" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | while IFS= read -r home; do
      case "$home" in
        */Shared | */lost+found) continue ;;
      esac
      if [ -n "$HOME" ] && [ -d "$HOME" ] && [ "$home" -ef "$HOME" ]; then continue; fi
      if [ -r "$home" ]; then
        printf 'FOUND %s: another account'"'"'s home folder, which this account can open; its owner closes it with chmod 700 ~\n' "$home"
        report_env_files "$home" 5
      elif [ -x "$home" ]; then
        printf 'FOUND %s: another account'"'"'s home folder, which this account can enter though not list, so it reads any file there whose path it can guess, such as a working copy'"'"'s .env; its owner closes it with chmod 700 ~\n' "$home"
      fi
      report_profiles "$home" models
    done
  done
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
echo 'clean: no ElevenLabs, YouTube or OneDrive credential, no model key but your own, no GitHub login, no Paperclip board login, and no other account'"'"'s home folder this account can open or enter'
exit 0
