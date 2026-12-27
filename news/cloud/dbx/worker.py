# Databricks notebook source
# worker.py: runs ON a rented graphics card (a Databricks notebook, or an Azure machine through ../vm/agent.py).
# The card stays on and runs job after job from queue/<worker>/ on the volume: packages, weights and tools stay warm
# between the jobs, so only the first one waits for them. dbx.py worker starts it, dbx.py send gives it a job.
# A job: code/<job>/ on the volume (req.txt = packages, setup.sh = one more step) and a command. The command sees
# IN, OUT, WORK, VOL and SHARED. The log goes to out/<job>/job.log as it runs, out/<job>/exit.json says that it is over.
# It ends itself after its minutes, after `idle` minutes without a job, or when queue/<worker>/stop is there.
import hashlib, json, os, shutil, signal, subprocess, sys, threading, time

T0 = time.time()
g = dbutils.widgets.get
V, NAME, END, IDLE = g('volume'), g('worker'), T0 + float(g('minutes')) * 60, float(g('idle')) * 60


# the paid time is over: this program ends, whatever hangs in it (copying, a killed process)
def hard():
    time.sleep(max(0, END + 60 - time.time()))
    os._exit(1)


threading.Thread(target=hard, daemon=True).start()
Q = f'{V}/queue/{NAME}'
R = '/local_disk0/tmp/gp'
for d in (Q, R + '/bin', R + '/hf'):
    os.makedirs(d, exist_ok=True)
STATE = {'began': T0, 'since': time.strftime('%H:%M:%S', time.gmtime()), 'job': None}


def beat():
    while STATE['job'] != 'ended':
        try:
            open(Q + '/alive.txt', 'w').write(
                json.dumps(
                    dict(
                        STATE,
                        now=time.strftime('%H:%M:%S', time.gmtime()),
                        minutes_left=round((END - time.time()) / 60, 1),
                    )
                )
            )
        except Exception:
            pass
        time.sleep(10)


def quiet(c):
    return subprocess.run(
        c, shell=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, executable='/bin/bash'
    ).returncode


threading.Thread(target=beat, daemon=True).start()
# uv, ffmpeg, ffprobe kept on the volume: nothing from the internet once they are there
TOOLS = V + '/models/tools'


def kept(n, d):
    if not os.path.exists(f'{TOOLS}/{n}'):
        return False
    os.makedirs(os.path.dirname(d), exist_ok=True)
    shutil.copyfile(f'{TOOLS}/{n}', d)
    os.chmod(d, 0o755)
    return True


if not kept('uv', R + '/uv/bin/uv'):
    quiet(f'{sys.executable} -m pip install -q --target {R}/uv uv==0.14.0')
# one fixed build, checked against its sum; the builds of the last day of a month stay there for two years. launch.py too
FFMPEG = (
    'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45/'
    'ffmpeg-N-129410-g7deb6639f9-linux64-gpl.tar.xz'
)
FFSUM = 'd6f0959892078e58b7e1c7f90c00a8385c69bbcbfbce7a26f53892523ab972d7'
FF = threading.Thread(
    target=lambda: (kept('ffmpeg', R + '/bin/ffmpeg') and kept('ffprobe', R + '/bin/ffprobe'))
    or quiet(
        f'curl -fsSL --retry 3 -o {R}/ffmpeg.tar.xz {FFMPEG} && echo "{FFSUM}  {R}/ffmpeg.tar.xz" | sha256sum -c --quiet && '
        f'tar xJf {R}/ffmpeg.tar.xz -C {R}/bin --strip-components=2 --wildcards "*/bin/ffmpeg" "*/bin/ffprobe"; '
        f'rm -f {R}/ffmpeg.tar.xz'
    )
)
FF.start()
UV = f'{R}/uv/bin/uv'
if not os.path.exists(R + '/bin/uv') and os.path.exists(UV):
    os.symlink(UV, R + '/bin/uv')


def fresh(src, dst):  # copies what is new or changed
    os.makedirs(dst, exist_ok=True)
    for n in os.listdir(src):
        a, b = f'{src}/{n}', f'{dst}/{n}'
        if os.path.isdir(a):
            fresh(a, b)
        elif (
            not os.path.exists(b)
            or os.path.getsize(a) != os.path.getsize(b)
            or os.path.getmtime(a) > os.path.getmtime(b)
        ):
            shutil.copyfile(a, b)


def work(q):
    J, t0 = q['job'], time.time()
    W, OUT = f'{R}/{J}', f'{V}/out/{J}'
    end = min(END - 15, t0 + float(q['minutes']) * 60)
    for d in (W, OUT):
        os.makedirs(d, exist_ok=True)
    LOG = W + '/job.log'
    f = open(LOG, 'w', buffering=1)
    live = [True]

    def say(m):
        f.write(f'[{time.time() - t0:7.1f}] {m}\n')

    def push():
        try:
            shutil.copyfile(LOG, OUT + '/job.log')
        except Exception:
            pass

    def pusher():
        while live[0]:
            push()
            time.sleep(8)

    threading.Thread(target=pusher, daemon=True).start()
    E = dict(
        os.environ,
        PATH=f'{W}/venv/bin:{R}/bin:' + os.environ['PATH'],
        UV=UV,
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
        VOL=V,
        SHARED=R,
        T0=str(t0),
        PYTHONPATH='',
        VIRTUAL_ENV=W + '/venv',
    )
    E.pop('PYTHONHOME', None)

    def sh(c):
        say('$ ' + c[:300])
        t = time.time()
        p = subprocess.Popen(
            c,
            shell=True,
            env=E,
            cwd=W,
            stdout=f,
            stderr=subprocess.STDOUT,
            executable='/bin/bash',
            start_new_session=True,
        )
        while p.poll() is None:
            if time.time() > end or os.path.exists(f'{Q}/kill-{q["id"]}'):
                os.killpg(p.pid, signal.SIGKILL)
                p.wait()
                say('STOPPED: time limit or a kill file')
                return 124
            time.sleep(0.5)
        say(f'-> {p.returncode} in {time.time() - t:.0f} s')
        return p.returncode

    code = 1
    try:
        fresh(f'{V}/code/{J}', W + '/code')
        fresh(f'{V}/in', W + '/in')
        say('files are here')
        FF.join()
        if not os.path.exists(R + '/bin/ffmpeg'):
            say('no ffmpeg: the download failed, or it is not the file that was expected')
        sh('nvidia-smi --query-gpu=name,memory.total,memory.used,driver_version --format=csv,noheader')
        req = W + '/code/req.txt'
        mark = q['python'] + (hashlib.sha1(open(req, 'rb').read()).hexdigest() if os.path.exists(req) else '')
        if not os.path.exists(W + '/venv.mark') or open(W + '/venv.mark').read() != mark:
            if sh(f'rm -rf {W}/venv; {UV} venv -q --python {q["python"]} {W}/venv'):
                raise RuntimeError('no Python ' + q['python'])
            if os.path.exists(req) and sh(f'{UV} pip install -q --python {W}/venv/bin/python -r code/req.txt'):
                raise RuntimeError('packages failed')
            if os.path.exists(W + '/code/setup.sh') and sh('bash code/setup.sh'):
                raise RuntimeError('setup.sh failed')
            open(W + '/venv.mark', 'w').write(mark)
        say(f'READY after {time.time() - t0:.0f} s')
        code = sh(q['cmd'])
    except Exception as e:
        say('STOPPED: ' + repr(e)[:500])
    live[0] = False
    f.flush()
    push()
    json.dump(
        {'id': q['id'], 'job': J, 'code': code, 'seconds': round(time.time() - t0), 'worker': NAME},
        open(OUT + '/exit.json', 'w'),
    )


done, last, n = set(), time.time(), 0
while time.time() < END - 60 and time.time() - last < IDLE and not os.path.exists(Q + '/stop'):
    new = sorted(x for x in os.listdir(Q) if x.startswith('job-') and x.endswith('.json') and x not in done)
    if not new:
        time.sleep(2)
        continue
    done.add(new[0])
    try:
        q = json.load(open(f'{Q}/{new[0]}'))
    except Exception:
        time.sleep(1)
        done.discard(new[0])
        continue
    STATE['job'] = q['job'] + ' ' + q['id']
    work(q)
    STATE['job'] = None
    last = time.time()
    n += 1
    os.replace(f'{Q}/{new[0]}', f'{Q}/did-{new[0]}')
STATE['job'] = 'ended'
dbutils.notebook.exit(json.dumps({'jobs': n, 'seconds': round(time.time() - T0)}))
