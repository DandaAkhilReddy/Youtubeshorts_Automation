"""The 28 sounds made of real recordings: a steel door, stones, a siren, paper, thunder ... Free, once for all films.

  npm run news -- sounds          fetches the 40 packs of recordings that are not here yet (67 MB, a few minutes), then makes the sounds
  npm run news -- sounds make     makes them again out of the packs that are here
  npm run news -- sounds check    says what is here; fetches and changes nothing

The packs come from their own pages on opengameart.org (packs.json has every address, author and sum). The licence is read on each page
before anything is taken: a pack that does not say CC0, the public domain, and nothing else is left out, and so is a file that is not the
one we know. Everything goes into WORK/sounds, never into the repository: packs/ with what was fetched (you may delete it afterwards), one
.wav for each sound, and samples.json, which says for each sound its recordings, their authors, its sum and the second of its hit.
CREDITS.md names everybody.
The mix takes the sounds from there by itself. Without them, or when a pack is gone, it plays a calculated sound of the same kind.
Five packs are .7z archives. They need one of the programs 7z, 7zz, 7za, bsdtar (Linux: sudo apt install 7zip; a Mac has bsdtar), or the
Python package py7zr.
"""

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "..", "tools"))
sys.path.insert(0, os.path.join(HERE, ".."))
import where  # noqa: E402

try:
    import numpy as np
    from scipy.io import wavfile

    import recorded  # noqa: E402
    import layers  # noqa: E402
    import recipes  # noqa: E402
except ImportError as gone:
    where.again(gone.name)

FOLDER, INDEX = recorded.FOLDER, recorded.INDEX
KEPT = os.path.join(FOLDER, "packs")
UA = {"User-Agent": "news-kit/1.0 (automated client)"}
SITES = ("opengameart.org",)
LICENCE = "CC0 1.0 (public domain)"
# what is not only recorded
NOTES = {
    "ball_bounce": "the hollow ring of the ball is calculated, the blow is recorded",
    "riser_big": "recorded iron, glass, air and a gong played backwards, a quiet calculated tone under them",
    "siren": "one rise of the siren and its own mirror; its maker does not say whether it was recorded or made with a synthesizer",
}
NO_7Z = "no program here opens its .7z archive"


class Fault(Exception):
    pass


def packs():
    with open(os.path.join(HERE, "packs.json"), encoding="utf-8") as f:
        return json.load(f)


def load(address):
    if urllib.parse.urlsplit(address).hostname not in SITES:
        raise Fault(f"{address} is not a page this tool knows")
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(address, headers=UA), timeout=120) as r:
                return r.read()
        except (OSError, urllib.error.URLError) as e:
            fault = e
            if getattr(e, "code", 0) in (403, 404, 410):
                break
            time.sleep(2 + 3 * k)
    raise Fault(f"{address} could not be read: {fault}")


def licences(page):
    """The names of all licences that a page of opengameart.org gives for its pack."""
    field = re.search(r"field-name-field-art-licenses(.*?)(?:field-name-|Collections|$)", page, re.S)
    return re.findall(r"license-name[\"']?>([^<]+)<", field.group(1)) if field else []


def home(pack, file):
    return os.path.join(KEPT, pack, os.path.basename(urllib.parse.unquote(urllib.parse.urlsplit(file["address"]).path)))


def is_right(path, file):
    if not os.path.exists(path) or os.path.getsize(path) != file["bytes"]:
        return False
    with open(path, "rb") as f:
        return hashlib.sha256(f.read()).hexdigest() == file["sha256"]


def fetch(name, pack):
    """The files of one pack that are not here yet; its page is read first."""
    wanted = [f for f in pack["files"] if not is_right(home(name, f), f)]
    if not wanted:
        return "is here"
    found = licences(load(pack["page"]).decode("utf-8", "replace"))
    if found != ["CC0"]:
        raise Fault(f"its page says {', '.join(found) or 'no licence'}, not only CC0: not taken")
    for file in wanted:
        data, path = load(file["address"]), home(name, file)
        if hashlib.sha256(data).hexdigest() != file["sha256"]:
            raise Fault(f"{file['address']} is another file now than the one we know: not taken")
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path + ".part", "wb") as f:
            f.write(data)
        os.replace(path + ".part", path)
        time.sleep(1)  # one pack after the other, without hurry: the pages are free for everybody
    return f"fetched, {sum(f['bytes'] for f in wanted) / 1e6:.1f} MB"


def unpack(path, members, folder):
    """Takes only these members out of an archive. Gives {member: its file in `folder`}, under names of our own."""
    out = {member: os.path.join(folder, f"{k:03d}{os.path.splitext(member)[1]}") for k, member in enumerate(members)}

    def keep(there):
        """`there`: (name in the archive, a file object or a path). An archive may have its files in a folder of the pack's name."""
        for name, content in there:
            for member, file in out.items():
                if name == member or name.endswith("/" + member):
                    with open(file, "wb") as f, content() as c:
                        shutil.copyfileobj(c, f)

    if path.endswith(".zip"):
        with zipfile.ZipFile(path) as z:
            keep((n, lambda n=n: z.open(n)) for n in z.namelist())
    else:
        inside = os.path.join(folder, "all")
        os.makedirs(inside)
        seven = next((p for p in ("7zz", "7z", "7za") if shutil.which(p)), None)
        tar = next(
            (p for p in ("bsdtar", "tar") if shutil.which(p) and (p == "bsdtar" or sys.platform == "darwin")), None
        )
        if seven or tar:
            call = [seven, "x", "-y", f"-o{inside}", path] if seven else [tar, "-xf", path, "-C", inside]
            r = subprocess.run(call, capture_output=True, text=True)
            if r.returncode:
                raise Fault(f"{os.path.basename(path)} could not be opened: {(r.stderr or r.stdout).strip()[-200:]}")
        else:
            try:
                import py7zr
            except ImportError:
                raise Fault(NO_7Z) from None
            with py7zr.SevenZipFile(path) as z:
                z.extractall(inside)
        files = [os.path.join(d, n) for d, _, names in os.walk(inside) for n in names]
        real = [f for f in files if not os.path.islink(f)]  # a link in an archive could lead out of it
        keep((os.path.relpath(f, inside).replace(os.sep, "/"), lambda f=f: open(f, "rb")) for f in real)
    return {member: file for member, file in out.items() if os.path.exists(file)}


def decode(path):
    call = ["ffmpeg", "-v", "error", "-i", path, "-t", "70", "-ar", "48000", "-ac", "2", "-f", "f32le", "-"]
    x = np.frombuffer(subprocess.run(call, capture_output=True).stdout, np.float32).reshape(-1, 2)
    if len(x) < 400:
        raise Fault(f"{path} has no sound in it")
    return x.astype(np.float64)


class Recordings:
    """Every recording by its name in packs.json. An archive is opened when the first of its recordings is asked for."""

    def __init__(self, folder):
        self.folder, self.of, self.why, self.files, self.used = folder, {}, {}, {}, []
        for pack, p in packs().items():
            for file in p["files"]:
                take = file["take"]
                for name in [take] if isinstance(take, str) else take:
                    self.of[name] = (pack, p, file)

    def file(self, name):
        pack, _, file = self.of[name]
        if pack in self.why:
            raise Fault(self.why[pack])
        if name not in self.files:
            path, take = home(pack, file), file["take"]
            try:
                if not is_right(path, file):
                    raise Fault("not fetched")
                if isinstance(take, str):
                    self.files[name] = path
                else:
                    inside = tempfile.mkdtemp(dir=self.folder)
                    there = unpack(path, list(take.values()), inside)
                    lost = [v for v in take.values() if v not in there]
                    if lost:
                        raise Fault(f"{lost[0]} is not in {os.path.basename(path)}")
                    self.files.update({n: there[member] for n, member in take.items()})
            except Fault as e:
                self.why[pack] = f"{pack}: {e}"
                raise Fault(self.why[pack]) from None
        return self.files[name]

    def __call__(self, name):
        x = decode(self.file(name))
        if name not in self.used:
            self.used.append(name)
        return x


def make():
    """All sounds whose recordings are here, and samples.json. The others keep their calculated sound."""
    entries, faults = {}, {}
    os.makedirs(FOLDER, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=FOLDER) as folder:
        recordings = layers.recording = Recordings(folder)
        for name, (family, first, what, bus, echo) in recipes.SOUNDS.items():
            takes = []
            for k, recipe in enumerate([first, *recipes.MORE.get(name, [])]):
                recordings.used = []
                try:
                    y, anchor = layers.finish(recipe(), *recipes.FAMILY[family])
                except Fault as e:
                    faults.setdefault(str(e), []).append(name)
                    break
                file = f"{name}{f'-{k + 1}' if k else ''}.wav"
                path = os.path.join(FOLDER, file)
                wavfile.write(path + ".part", layers.SR, np.round(y * 32767).astype(np.int16))
                os.replace(path + ".part", path)
                with open(path, "rb") as f:
                    total = hashlib.sha256(f.read()).hexdigest()
                takes.append(
                    dict(file=file, anchor=round(anchor / layers.SR, 6), sum=total, recordings=list(recordings.used))
                )
            if len(takes) <= len(recipes.MORE.get(name, [])):
                continue
            of = [recordings.of[r][1] for t in takes for r in t["recordings"]]
            entries[name] = dict(
                takes[0],
                what=what,
                bus=bus,
                **echo,
                author=", ".join(sorted({p["author"] for p in of}, key=str.lower)),
                licence=LICENCE,
                address=sorted({p["page"] for p in of}),
                **({"note": NOTES[name]} if name in NOTES else {}),
                **({"more": takes[1:]} if takes[1:] else {}),
            )
            print(f"  {name}: {what}", flush=True)
    with open(INDEX + ".part", "w", encoding="utf-8") as f:
        json.dump(entries, f, indent=1, ensure_ascii=False)
        f.write("\n")
    os.replace(INDEX + ".part", INDEX)
    for why, names in faults.items():
        print(f"  LEFT OUT {', '.join(dict.fromkeys(names))}: {why}")
    if any(NO_7Z in why for why in faults):
        print(
            f"  For .7z: sudo apt install 7zip, or {sys.executable} -m pip install py7zr. Then: npm run news -- sounds make"
        )
    print(f"{len(entries)} of {len(recipes.SOUNDS)} sounds are in {FOLDER}")
    return 0 if len(entries) == len(recipes.SOUNDS) else 1


def check():
    here = [n for n, p in packs().items() if all(is_right(home(n, f), f) for f in p["files"])]
    made = recorded.samples()
    print(
        f"{len(here)} of {len(packs())} packs are fetched, {len(made)} of {len(recorded.STAND_IN)} sounds are made ({FOLDER})"
    )
    lent = [n for n in recorded.STAND_IN if n not in made]
    if lent:
        print(f"calculated sounds stand in for: {', '.join(lent)}")
    return 0


def main(argv):
    if argv == ["check"]:
        return check()
    if argv not in ([], ["make"]):
        raise SystemExit(__doc__)
    if not shutil.which("ffmpeg"):
        raise SystemExit("ffmpeg is missing: npm run news -- doctor")
    if not argv:
        for k, (name, pack) in enumerate(packs().items(), 1):
            try:
                said = fetch(name, pack)
            except Fault as e:
                said = f"LEFT OUT: {e}"
            print(f"{k:3d}/{len(packs())}  {name} by {pack['author']}: {said}", flush=True)
    return make()


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
