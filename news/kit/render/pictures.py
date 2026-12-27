"""The presenter's pictures of a moment, made so that nothing can go wrong half way:
  pictures.py fit|shadow|slim <pictures> <out> <frames> <mark> <settings as JSON>
fit: the light of a room (fit.py); shadow: the soft shadow (shadows.py), settings {"canvas": [w, h], "head": true when
head.json is wanted here (the light is made in the browser)}; slim: the same pictures, smaller files, settings {"rows": share of the height that
is kept, "quality"}. These files draw, this one looks after the work:
  - two programs that want the same moment at the same time: one makes it, the other waits and then finds it finished;
  - a run that was cut off goes on where it stopped (<out>/begun.txt says for which mark, done.txt which pictures are there);
  - pictures with the same bytes are made once, the others are hard links: a clip of 25 a second has every sixth picture twice;
  - every picture is written beside its place and then renamed: none is ever empty or half. A full disk is said in plain words (exit 28).
At the end <out>/version.json holds the mark: the pictures are whole and belong to it."""

import ctypes
import errno
import fcntl
import hashlib
import json
import os
import signal
import sys
from concurrent.futures import ProcessPoolExecutor
from multiprocessing import get_context
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
LETTER = {"fit": "f", "shadow": "s", "slim": "f"}


def write(to, text):
    part = to.with_name(f".{to.name}.{os.getpid()}")
    try:
        part.write_text(text)
        os.replace(part, to)
    finally:
        part.unlink(missing_ok=True)


def alone(fd, parent):
    """A worker ends with the program that started it, and does not hold its lock."""
    if sys.platform == "linux":  # elsewhere there is no such call; a worker that is left over ends with its own picture
        ctypes.CDLL(None).prctl(1, signal.SIGKILL)
    if os.getppid() != parent:
        os._exit(1)
    os.close(fd)


def one(job):
    kind, k, src, to, o = job
    part = Path(to).with_name(f".part-{os.getpid()}.webp")
    try:
        if kind == "fit":
            import fit

            got = fit.fit((src, part, o))
        elif kind == "shadow":
            import shadows

            a = shadows.one((src, part, *o["canvas"]))
            got = shadows.head(a) if o.get("head") else (0, 0)
        elif kind == "slim":
            from PIL import Image

            im = Image.open(src).convert("RGBA")
            im.crop((0, 0, im.width, round(im.height * o["rows"]))).save(
                part, "WEBP", quality=o["quality"], alpha_quality=90, method=4
            )
            got = (0, 0)
        if not part.stat().st_size:
            raise OSError(errno.ENOSPC, "No space left on device")
        os.replace(part, to)
    finally:
        part.unlink(missing_ok=True)
    return k, got


def make(kind, src, out, n, mark, o):
    out.mkdir(parents=True, exist_ok=True)
    with open(out.parent / f".{out.name}.lock", "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"{out.name}: another program is making these pictures, waiting for it", flush=True)
            fcntl.flock(lock, fcntl.LOCK_EX)
        version, begun, done = out / "version.json", out / "begun.txt", out / "done.txt"
        if version.exists() and version.read_text() == mark:
            return 0
        if not (begun.exists() and begun.read_text() == mark):
            version.unlink(missing_ok=True)
            done.unlink(missing_ok=True)
            begun.unlink(missing_ok=True)
            for f in out.glob("*.webp"):
                f.unlink()
            write(begun, mark)
        for f in out.glob(".part-*"):
            f.unlink()
        got = {}
        for line in (done.read_text() if done.exists() else "").splitlines():
            v = line.split()
            if len(v) == 4 and v[3] == "." and (out / f"{LETTER[kind]}-{int(v[0]):04}.webp").exists():
                got[int(v[0])] = (float(v[1]), float(v[2]))
        place = lambda k: out / f"{LETTER[kind]}-{k:04}.webp"
        first, twin = {}, {}
        for k in range(n):
            f = src / f"f-{k:04}.webp"
            k0 = (
                first.setdefault(hashlib.sha256(f.read_bytes()).digest(), k) if f.exists() else k
            )  # one that is missing is said when its turn comes
            if k0 != k:
                twin[k] = k0
        jobs = [
            (kind, k, str(src / f"f-{k:04}.webp"), str(place(k)), o) for k in range(n) if k not in got and k not in twin
        ]
        if got:
            print(
                f"{out.name}: {len(got)} pictures of a run that was cut off are there, {len(jobs)} to make", flush=True
            )
        # an executor, not multiprocessing.Pool: when a picture fails, a Pool can wait for its dead workers for ever
        workers = ProcessPoolExecutor(2, get_context("fork"), alone, (lock.fileno(), os.getpid()))
        try:
            with open(done, "a") as said:
                for f in [
                    workers.submit(one, job) for job in jobs
                ]:  # in their order: what is finished is written down first
                    k, v = f.result()
                    got[k] = v
                    said.write(f"{k} {v[0]!r} {v[1]!r} .\n")
                    said.flush()
        finally:
            workers.shutdown(cancel_futures=True)
        for k, k0 in twin.items():
            part = out / f".part-{os.getpid()}.webp"
            part.unlink(missing_ok=True)
            os.link(place(k0), part)
            os.replace(part, place(k))
            part.unlink(missing_ok=True)  # they were one file already
            got[k] = got[k0]
        if kind == "fit":
            write(
                out / "head.json",
                json.dumps(
                    {"top": min(t for t, _ in got.values()), "mid": float(np.median([m for _, m in got.values()]))}
                ),
            )
        if o.get("head"):  # the usual height, not the highest of one nod: a jump cut keeps the eyes where they are
            write(
                out / "head.json",
                json.dumps(
                    {
                        "top": float(np.median([t for t, _ in got.values()])),
                        "mid": float(np.median([m for _, m in got.values()])),
                    }
                ),
            )
        write(version, mark)
        done.unlink()
        begun.unlink()
        return len(jobs)


if __name__ == "__main__":
    kind, src, out, n, mark, o = sys.argv[1:7]
    try:
        make(kind, Path(src), Path(out), int(n), mark, json.loads(o))
    except OSError as e:
        if e.errno != errno.ENOSPC:
            raise
        print(f"the disk is full ({out})", file=sys.stderr)
        sys.exit(28)
