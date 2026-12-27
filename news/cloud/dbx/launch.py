# Databricks notebook source
# launch.py: runs ON a rented Databricks graphics card, for ONE job folder of the volume (dbx.py launch starts it):
# its own Python, its own packages, its own ffmpeg; the log goes to the volume as it runs. For a series of jobs take
# worker.py: it keeps everything warm. It ends itself when its minutes are over, whatever hangs in it.
import json, os, shutil, subprocess, sys, threading, time

T0 = time.time()
g = dbutils.widgets.get
V, J, PY, CMD = g('volume'), g('job'), g('python'), g('cmd')
# the work stops itself here; waiting for a machine is not counted
END = T0 + float(g('minutes')) * 60 - 20


# the paid time is over: this program ends, whatever hangs in it (copying, a killed process)
def hard():
    time.sleep(max(0, END + 80 - time.time()))
    os._exit(1)


threading.Thread(target=hard, daemon=True).start()
# for dbx.py state
try:
    os.makedirs(f'{V}/queue/{J}', exist_ok=True)
    open(f'{V}/queue/{J}/alive.txt', 'w').write(json.dumps({'began': T0}))
except Exception:
    pass
R = '/local_disk0/tmp/gp'
W = f'{R}/{J}'
OUT = f'{V}/out/{J}'
for d in (W, OUT, R + '/bin', R + '/hf'):
    os.makedirs(d, exist_ok=True)
LOG = W + '/job.log'
f = open(LOG, 'w', buffering=1)
live = [True]


def say(m):
    f.write(f'[{time.time() - T0:7.1f}] {m}\n')


def push():
    try:
        shutil.copyfile(LOG, OUT + '/job.log')
    except Exception:
        pass


def pusher():
    while live[0]:
        push()
        time.sleep(12)


threading.Thread(target=pusher, daemon=True).start()
E = dict(
    os.environ,
    PATH=f'{W}/venv/bin:{R}/bin:' + os.environ['PATH'],
    UV_CACHE_DIR=R + '/uvc',
    UV_PYTHON_INSTALL_DIR=R + '/py',
    UV_LINK_MODE='hardlink',
    HF_HOME=R + '/hf',
    HF_XET_HIGH_PERFORMANCE='1',
    HF_HUB_DISABLE_PROGRESS_BARS='1',
    HF_HUB_ENABLE_HF_TRANSFER='0',
    PYTHONUNBUFFERED='1',
    TOKENIZERS_PARALLELISM='false',
    IN=W + '/in',
    OUT=OUT,
    WORK=W,
    T0=str(T0),
    PYTHONPATH='',
    VIRTUAL_ENV=W + '/venv',
)
E.pop('PYTHONHOME', None)


def sh(c, cwd=W):
    say('$ ' + c[:300])
    t = time.time()
    p = subprocess.Popen(
        c,
        shell=True,
        env=E,
        cwd=cwd,
        stdout=f,
        stderr=subprocess.STDOUT,
        executable='/bin/bash',
        start_new_session=True,
    )
    try:
        k = p.wait(timeout=max(1, END - time.time()))
    except subprocess.TimeoutExpired:
        import signal

        os.killpg(p.pid, signal.SIGKILL)
        p.wait()
        k = 124
        say('TIME LIMIT: stopped')
    say(f'-> {k} in {time.time() - t:.0f} s')
    return k


code = 1
try:
    shutil.copytree(f'{V}/code/{J}', W + '/code', dirs_exist_ok=True)
    shutil.copytree(f'{V}/in', W + '/in', dirs_exist_ok=True)
    say('files are here')
    sh('nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader')
    a = sh(f'{sys.executable} -m pip install -q --target {R}/uv uv==0.14.0 2>&1 | grep -i error')
    UV = f'{R}/uv/bin/uv'
    # one fixed build, checked against its sum: the same as in worker.py
    ff = (
        'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/'
        'ffmpeg-N-129410-g7deb6639f9-linux64-gpl.tar.xz'
    )
    ffsum = 'd6f0959892078e58b7e1c7f90c00a8385c69bbcbfbce7a26f53892523ab972d7'
    t = threading.Thread(
        target=lambda: sh(
            f'curl -fsSL --retry 3 -o {R}/ffmpeg.tar.xz {ff} && echo "{ffsum}  {R}/ffmpeg.tar.xz" | sha256sum -c --quiet && '
            f'tar xJf {R}/ffmpeg.tar.xz -C {R}/bin --strip-components=2 --wildcards "*/bin/ffmpeg" "*/bin/ffprobe"'
        )
    )
    t.start()
    if sh(f'{UV} venv -q --python {PY} {W}/venv'):
        raise RuntimeError('no Python ' + PY)
    if os.path.exists(W + '/code/req.txt') and sh(f'{UV} pip install -q --python {W}/venv/bin/python -r code/req.txt'):
        raise RuntimeError('packages failed')
    if os.path.exists(W + '/code/setup.sh') and sh('bash code/setup.sh'):
        raise RuntimeError('setup.sh failed')
    t.join()
    say(f'READY after {time.time() - T0:.0f} s')
    code = sh(CMD)
except Exception as e:
    say('STOPPED: ' + repr(e)[:500])
live[0] = False
f.flush()
push()
tail = open(LOG, errors='replace').read()[-3500:]
json.dump({'job': J, 'code': code, 'seconds': round(time.time() - T0)}, open(OUT + '/exit.json', 'w'))
dbutils.notebook.exit(json.dumps({'code': code, 'seconds': round(time.time() - T0), 'tail': tail}))
