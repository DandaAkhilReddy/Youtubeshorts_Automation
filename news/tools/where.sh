# where.sh: for the shell scripts of news/:  source "$(dirname "${BASH_SOURCE[0]}")/where.sh"
# Gives NEWS ROOT WORK FAST DAYS VOICES CLIPS PRESENTER FILMS KIT and PY (the Python with the packages), all from where.py.
_here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
eval "$(python3 -I - "$_here" <<'PY'
import shlex, sys
sys.path.insert(0, sys.argv[1])
import where
for k in ('NEWS', 'ROOT', 'WORK', 'FAST', 'DAYS', 'VOICES', 'CLIPS', 'PRESENTER', 'FILMS', 'KIT'):
    print(f'{k}={shlex.quote(getattr(where, k))}')
print(f'PY={shlex.quote(where.python())}')
PY
)"
export NEWS ROOT WORK FAST DAYS VOICES CLIPS PRESENTER FILMS KIT PY
mkdir -p "$WORK" "$FAST"
# kit <workshop> <command ...>: the film kit for one workshop
kit() { local w=$1; shift; KIT_CONFIG="$WORK/$w/kit.local.json" node "$KIT/kit.mjs" "$@"; }
