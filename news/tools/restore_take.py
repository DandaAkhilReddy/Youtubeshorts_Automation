"""restore_take.py: brings back a voice take that was paid for but never arrived. Free: reading the history costs nothing.

  python3 news/tools/restore_take.py                 lists the takes that are open
  python3 news/tools/restore_take.py <take>          looks in ElevenLabs' history and saves it
  python3 news/tools/restore_take.py forget <take>   removes the note: the next record.py --go pays for the text (again)

WHY. A take is one long request, one to three minutes. When the line breaks or the program is stopped in between, the
service has often finished and charged it, and only the answer is lost. ElevenLabs keeps what it made in its history,
with the sound and the time of every letter. record_voice.mts notes every request before it is sent
(WORK/takes/open/<take>.json) and refuses to send the same text again while the note is there.

It takes only an item whose text and voice are exactly those of the note, letter by letter. When the history has no
such item, probably nothing was made. Wait five minutes, look once more (a take that is still being made is not there
yet) and on ElevenLabs' own page; then "forget". The API key needs the right to read the history.
Needs the environment variable ELEVENLABS_API_KEY.
"""

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402
import where  # noqa: E402

TAKES = os.path.join(where.WORK, "takes")
OPEN = os.path.join(TAKES, "open")


def ask(path):
    key = os.environ.get("ELEVENLABS_API_KEY") or sys.exit("the environment variable ELEVENLABS_API_KEY is not set")
    request = urllib.request.Request("https://api.elevenlabs.io/v1/" + path, headers={"xi-api-key": key})
    try:
        with urllib.request.urlopen(request, timeout=60) as f:
            return f.read()
    except urllib.error.HTTPError as e:
        sys.exit(f"ElevenLabs answers {e.code} to {path.split('?')[0]}: nothing was changed")
    except OSError as e:
        sys.exit(f"ElevenLabs cannot be reached ({e}): nothing was changed")


def alignment_of(item):
    """The history writes how LONG a letter is (its field is called "end"); the take cache wants where it ends."""
    a = item["alignments"]["alignment"]
    starts, long = a["character_start_times_seconds"], a["character_end_times_seconds"]
    return {
        "characters": a["characters"],
        "starts": starts,
        "ends": [round(b + e, 3) for b, e in zip(starts, long)],
    }


def restore(take, get=ask):
    note = os.path.join(OPEN, take + ".json")
    if not os.path.exists(note):
        sys.exit(f"there is no open take {take} in {OPEN}")
    request, target = st.read(note), os.path.join(TAKES, take)
    if os.path.exists(os.path.join(target, "alignment.json")):
        os.remove(note)
        print(f"{take} is there already")
        return True
    voice = urllib.parse.quote(request["voiceId"])
    after = ""
    for _ in range(5):  # the newest 500 of this voice
        page = json.loads(get(f"history?page_size=100&voice_id={voice}{after}"))
        for x in page.get("history", []):
            if x.get("voice_id") != request["voiceId"] or (x.get("text") or "").strip() != request["text"].strip():
                continue
            item = json.loads(get("history/" + x["history_item_id"]))
            alignment = alignment_of(item)
            if "".join(alignment["characters"]) != request["text"]:
                continue
            sound = get(f'history/{x["history_item_id"]}/audio')
            os.makedirs(target, exist_ok=True)
            with open(os.path.join(target, "take.mp3"), "wb") as f:
                f.write(sound)
            st.write(os.path.join(target, "request.json"), request)
            st.write(os.path.join(target, "alignment.json"), alignment)  # last: only with it the take counts as there
            os.remove(note)
            print(
                f'{take} is back: {len(alignment["characters"])} letters, {alignment["ends"][-1]:.1f} s. npm run news -- record ... --go'
            )
            return True
        if not page.get("has_more") or not page.get("last_history_item_id"):
            break
        after = "&start_after_history_item_id=" + urllib.parse.quote(page["last_history_item_id"])
    age = (time.time() - os.path.getmtime(note)) / 60
    print(f"{take} is not in the history. It was sent {age:.0f} minutes ago")
    print("nothing was changed. After five minutes, when it is still not there: restore_take.py forget " + take)
    return False


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "forget":
        os.remove(os.path.join(OPEN, sys.argv[2] + ".json"))
        sys.exit(f"forgotten: {sys.argv[2]}. record --go sends this text again, and it is paid (again)")
    if len(sys.argv) == 2 and not sys.argv[1].startswith("-"):
        sys.exit(0 if restore(sys.argv[1]) else 1)
    if len(sys.argv) != 1:
        sys.exit(__doc__)
    notes = sorted(os.listdir(OPEN)) if os.path.isdir(OPEN) else []
    for x in notes:
        d = st.read(os.path.join(OPEN, x))
        print(f'{x[:-5]}  {d["language"]}  {len(d["text"])} characters: {d["text"][:70]} ...')
    print(f"{len(notes)} open takes")
