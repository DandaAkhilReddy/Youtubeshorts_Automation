# Databricks notebook source
# probe.py: what machine do we get, how long does it take, and can it reach the model weights? A few cents:
#   dbx.py notebook news/cloud/dbx/probe.py probe && dbx.py run probe A10 5 --go, then dbx.py out <run>
import json, os, shutil, subprocess, sys, time, urllib.request

t0 = time.time()
r = {'python': sys.version.split()[0]}


def sh(c):
    try:
        return subprocess.run(c, shell=True, capture_output=True, text=True, timeout=60).stdout.strip()
    except Exception as e:
        return 'failed: ' + str(e)[:200]


r['gpu'] = sh('nvidia-smi --query-gpu=name,memory.total,driver_version --format=csv,noheader')
r['cpus'] = os.cpu_count()
r['memory'] = sh("free -g | awk '/Mem/{print $2\" GB, free \"$7}'")
r['user'] = sh('id -un')
r['ffmpeg'] = sh('which ffmpeg')
r['disks'] = sh("df -h --output=target,size,avail | grep -vE 'proc|sys|dev/|Volumes' | head -14")
for d in ('/tmp', '/local_disk0', '/dev/shm', os.path.expanduser('~')):
    try:
        r['free ' + d] = round(shutil.disk_usage(d).free / 1e9)
    except Exception as e:
        r['free ' + d] = str(e)[:60]
try:
    import torch

    r['torch'] = torch.__version__ + ' cuda ' + str(torch.cuda.is_available())
except Exception as e:
    r['torch'] = str(e)[:120]
u = 'https://huggingface.co/Wan-AI/Wan2.1-I2V-14B-480P/resolve/main/models_t5_umt5-xxl-enc-bf16.pth'
try:
    s = time.time()
    n = 0
    with urllib.request.urlopen(urllib.request.Request(u, headers={'Range': 'bytes=0-1073741823'}), timeout=60) as f:
        while time.time() - s < 25:
            b = f.read(1 << 22)
            if not b:
                break
            n += len(b)
    r['weights_MB_per_s'] = round(n / 1e6 / (time.time() - s))
except Exception as e:
    r['weights_MB_per_s'] = 'failed: ' + str(e)[:200]
try:
    v = dbutils.widgets.get('volume')
    p = v + '/probe.txt'
    open(p, 'w').write('ok')
    r['volume'] = open(p).read()
    os.remove(p)
except Exception as e:
    r['volume'] = 'failed: ' + str(e)[:200]
r['seconds'] = round(time.time() - t0)
dbutils.notebook.exit(json.dumps(r))
