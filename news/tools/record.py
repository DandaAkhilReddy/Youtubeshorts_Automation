"""record.py: from the finished text to the voice with its pauses, in every language.

  python3 news/tools/record.py <story folder | date/slug> [--lang te]          free: checks the text, says the credits
  python3 news/tools/record.py <story folder | date/slug> [--lang te] --go     records. SPENDS ElevenLabs credits
  python3 news/tools/record.py <story folder | date/slug> [--lang te] --pretend     free, no account: a trial voice

--pretend: a murmur in place of the voice, with the times of every word at the usual pace. With it the whole way can be
tried before anything is paid: begin, figure, plan, stills, finish. It is kept apart from paid takes and never laid over a
real recording. When you record for real (--go), "begin" once more takes the real times; what you directed stays.

First it runs the two checks (verbatim.py, whole.py check). As long as one of them says no, nothing is recorded: a wrong
word costs nothing now and a whole new take afterwards. --anyway records all the same.
Then record_voice.mts records each language, and pauses.py sets the pauses. The last sentence ("Thank you for subscribing
...") is left out as soon as its finished recording lies in WORK/presenter/<you>/lines: pauses.py lays that one behind the
voice (last_line.py). Words that were recorded before are not paid again, so the same command may be given twice: it goes on
where it stopped.

DO NOT STOP IT and give it no time limit: one language takes one to three minutes, and a program that is stopped in
between loses a take that is already paid (restore_take.py brings it back).

Needs: Node 22.12 or newer, the packages of this repository (npm install), ffmpeg, numpy; with --go the environment variable
ELEVENLABS_API_KEY and "voices" in news/config.json.
Makes: WORK/voices/<slug>/<lang>/ (as recorded) and WORK/voices/<slug>/cut-<lang>/ (with the pauses, for the film).
Listen to cut-<lang>/voice.wav once from beginning to end: letters (A I), names, numbers.
"""

import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import last_line  # noqa: E402
import story as st  # noqa: E402
import where  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def main(args):
    go, anyway, pretend = "--go" in args, "--anyway" in args, "--pretend" in args
    args = [x for x in args if x not in ("--go", "--anyway", "--pretend")]
    if go and pretend:
        sys.exit("--go records your voice and spends, --pretend makes a trial voice: take one of them")
    only = None
    if "--lang" in args[:-1]:
        i = args.index("--lang")
        only = args[i + 1]
        del args[i : i + 2]
    if len(args) != 1:
        sys.exit(__doc__)
    folder = st.folder(args[0])
    slug = os.path.basename(folder)
    story = st.read(os.path.join(folder, "story.json"))
    langs = st.spoken_languages(story["scenes"])
    if only and only not in langs:
        sys.exit(
            f'"{only}" is not written in every scene of story.json, or it is not in "languages" of news/config.json'
        )
    missing = [x for x in where.LANGUAGES if x not in langs]
    wrong = []
    for tool in (["verbatim.py", folder], ["whole.py", "check", folder]):
        print(f"== {tool[0]}", flush=True)
        if subprocess.run([sys.executable, os.path.join(HERE, tool[0]), *tool[1:]]).returncode:
            wrong.append(tool[0])
    tsx = os.path.join(where.ROOT, "node_modules", ".bin", "tsx")
    if not shutil.which("node"):
        sys.exit("Node.js is not installed: https://nodejs.org, version 22.12 or newer")
    if not os.path.exists(tsx):
        sys.exit("the packages of the repository are missing: npm install")
    print("== the voice", flush=True)
    finished = {x for x in langs if last_line.ready_voice(x, story)}
    voice = lambda x, *more: subprocess.run(
        [tsx, os.path.join(HERE, "record_voice.mts"), folder, x, *more, *(["--without-last"] if x in finished else [])],
        cwd=where.ROOT,
    ).returncode
    todo = [only] if only else langs
    if not pretend and any([voice(x) for x in todo]):
        return 1
    if wrong and not anyway:
        print(f'NOTHING IS RECORDED before these say yes: {", ".join(wrong)}')
        return 1
    if missing and not only:
        print(
            f'not written yet: {", ".join(missing)}. The blocks of the presenter are chosen for all languages together'
        )
        if go and not anyway:
            print("NOTHING WAS RECORDED: write them first, or take one language with --lang")
            return 1
    name = f"{os.path.basename(os.path.dirname(folder))}/{slug}"
    if not go and not pretend:
        print(
            "nothing was recorded; with --go it records and spends these credits. No account yet? "
            "--pretend makes a trial voice, free, and the whole film can be tried with it"
        )
        return 0
    if not shutil.which("ffmpeg"):
        sys.exit('ffmpeg is not installed: "sudo apt install ffmpeg" (Linux, WSL) or "brew install ffmpeg" (macOS)')
    if go and not os.environ.get("ELEVENLABS_API_KEY"):
        sys.exit("the environment variable ELEVENLABS_API_KEY is not set (elevenlabs.io, your profile, API keys)")
    st.need_numpy()
    bad = 0
    for x in todo:
        if (
            voice(x, "--go" if go else "--pretend")
            or subprocess.run([sys.executable, os.path.join(HERE, "pauses.py"), slug, x]).returncode
        ):
            bad = 1
    if not bad:
        first = "" if pretend else f"listen to {where.VOICES}/{slug}/cut-*/voice.wav, "
        print(f"{first}then: npm run news -- shop w1 (once), npm run news -- begin w1 {name}")
    return bad


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
