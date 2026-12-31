"""made_up.py: a story that never happened, in a work folder that is thrown away. For the tests in this folder.

Importing it first points NEWS_WORK at the empty folder, so no test ever touches your own films, and it sets the
languages to English and Telugu whatever news/config.json says. The "Telugu" text is the English one: the tools only
count and compare, and the Telugu voice is slower, so the two languages still differ in length.
"""

import atexit
import os
import shutil
import sys
import tempfile
import wave

WORK = tempfile.mkdtemp(prefix="news-test-")
atexit.register(shutil.rmtree, WORK, True)
os.environ["NEWS_WORK"] = WORK
os.environ["NEWS_FAST"] = os.path.join(WORK, "fast")
os.environ.setdefault("NEWS_PYTHON", sys.executable)  # the thrown-away folder has no Python environment of its own
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import story as st  # noqa: E402
import where  # noqa: E402

st.LANGUAGES, st.LEAD = ["en", "te"], "en"
where.LANGUAGES = st.LANGUAGES
where.CONFIG = {
    "languages": st.LANGUAGES,
    "channel": {"en": {"title": "Test Channel"}, "te": {"title": "Test Channel"}},
    "accounts": [{"on": "YouTube", "name": {"en": "test", "te": "testte"}}, {"on": "Instagram", "name": "test"}],
    "outfits": ["blazer"],
}

SCRIPT = """Your lighthouse knows your name! The robot Pip already says good evening to every single ship!

Every night it climbs the stairs, and it waves at the ships. Nobody told it to do that. It started in March, after a storm broke the big lamp. The robot weighs 12 kg.

Here is how it works. Pip has one camera and one lamp. When a ship comes near, it looks for the name on the side. Then it blinks a greeting.

The first captain thought it was a mistake. He blinked back for fun. The next night Pip used his name.

Now 83 ships have written to the town. Some of them send postcards. One of them sent a very large cheese.

But here is the catch. The greeting costs power, and the island has only a few batteries. So every winter the town has to choose. Do they want warm water, or a polite lighthouse?

Last week they voted. Almost everybody came. The oldest woman on the island spoke first. She said that warm water is nice, but a friend is better.

So Pip keeps its lamp. The ships now bring batteries with them. A school wants to build a second robot.

It is a small thing. Still, sailors say the sea feels less empty. You could learn something from that.

So think about it honestly. Would you give up a hot shower for a robot that says hello? Or is that a silly trade? Tell me in the comments! Thank you for subscribing to Test Channel!
"""


def make(slug="made-up", date="2026-01-31"):
    """The story in its folder, both languages written. -> the folder"""
    import new_story

    source = os.path.join(WORK, "text.txt")
    with open(source, "w", encoding="utf-8") as f:
        f.write(SCRIPT)
    new_story.new(date, slug, "A polite lighthouse", None, source)
    folder = os.path.join(where.DAYS, date, slug)
    data = st.read(os.path.join(folder, "story.json"))
    for s in data["scenes"]:
        s["narration"]["te"] = s["narration"]["en"]
    st.write(os.path.join(folder, "story.json"), data)
    return folder


def line(folder, text, frames=100, pictures=100, **more):
    """A finished sentence, as news/presenter/ending.py makes one: a steady sound, empty pictures."""
    words = [{"text": w, "start": 0.1 + n * 0.3, "end": 0.35 + n * 0.3} for n, w in enumerate(text.split())]
    st.write(folder + "/line.json", {"text": text, "frames": frames, "words": words, **more})
    os.makedirs(folder + "/cut", exist_ok=True)
    for n in range(pictures):
        open(f"{folder}/cut/f-{n:04d}.webp", "wb").close()
    with wave.open(folder + "/voice.wav", "wb") as f:
        f.setparams((1, 2, 48000, 0, "NONE", ""))
        f.writeframes((st.need_numpy().ones(frames * 1600) * 500).astype("<i2").tobytes())


def words_file(scenes, lang, pace, frames_after=14):
    """words.json as the kit writes it, with steady words at `pace` letters a second."""
    words, parts, at = [], [], 0.24
    for s in scenes:
        text = st.TONE.sub(" ", s["narration"][lang])
        first, cues, ready = len(words), {}, []
        for x in st.re.split(r"(\{[^}]*\})", text):
            if x.startswith("{"):
                ready.append(x[1:-1])
                continue
            for w in x.split():
                long = (len(w) + 1) / pace
                words.append({"text": w, "start": at, "end": at + long * 0.9, "frame": round(at * 30)})
                cues.update({k: words[-1]["frame"] for k in ready})
                ready = []
                at += long + (0.25 if st.ends_sentence(w) else 0)
        parts.append({"id": s["id"], "firstWord": first, "lastWord": len(words) - 1, "cues": cues})
    return {"frames": round(words[-1]["end"] * 30) + frames_after, "scenes": parts, "words": words}
