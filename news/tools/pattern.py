"""pattern.py: does a story begin and end the way a film of ours does? What a program can see of it, in English and Telugu. Free.

  python3 news/tools/pattern.py <story folder | date/slug>      a line for everything that is another way; nothing is changed

"check" (whole.py) prints the same lines before a recording, verbatim.py takes the calls of an older ending out of a finished
script, finish_measure.py looks for them in the words, titles and labels of a film. RULES.md, sections 4 and 15, says why:

THE BEGINNING. Two short sentences, together 4 to 6.5 seconds. First the hit: 3 to 8 words straight at the viewer, ending with
"!". No question (people answer "no" and swipe on), no "if" or "when" (a condition in front takes the force away: it stands
small under the first title, and the presenter says it later). Then the famous name with the proven fact.
THE END. One what-if question is the last sentence of the story; after it only the finished "Thank you for subscribing".
Every call before that (comment, follow, share, save, tag a friend, which topic next, you saw it first) costs viewers at the
moment it is spoken. In the posting text the question for the next topic may stand.

WHAT IT CANNOT KNOW: whether the hit is true, whether it hits, and whether the name is a famous one. It says LOOK, never WRONG:
you may have a reason.
"""

import os
import re
import sys
import unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # also with "python3 -I"
import story as st  # noqa: E402

plain = lambda text: " ".join(st.MARKER.sub("", st.TONE.sub(" ", text)).split())


def sentences(text):
    """The sentences of a text without markers and tones; the point of 2.5 or Dr. ends none."""
    out, now = [], []
    for w in plain(text).split():
        now.append(w)
        if st.ends_sentence(w):
            out.append(" ".join(now))
            now = []
    return out + ([" ".join(now)] if any(re.search(r"\w", w) for w in now) else [])


# ---- the calls of an older ending

# A sentence in small letters, one space before and after every word. These only count where somebody is asked to do it, at the
# beginning of a sentence: "The share price fell" and "He follows the robot" are news.
ASKED = r"^ (?:(?:and|so|now|please|then|just|go|also|but|ok|okay|hey|guys|friends|do|even|quickly|dont forget to|remember to|make sure to) )*"
SOMEBODY = r"(?:friends?|buddy|someone|somebody|anyone|everyone|everybody|family|parents|brother|sister|mother|father|mom|dad|colleagues?|boss|person|one)"
IT = r"(?:this|it|(?:this|the|my|our) (?:video|reel|film|clip|short|post|story|news))"
DO = r"(?:చేయండి|చెయ్యండి|చేసుకోండి|చేసేయండి|చేసేసుకోండి|చేసిపెట్టుకోండి|అవ్వండి|అవండి|అయిపోండి)"
SAY = r"(?:చెప్పండి|చెప్పేయండి|రాయండి|రాసేయండి|పెట్టండి|పెట్టేయండి|తెలియజేయండి|చేయండి|చెయ్యండి)"
CALLS = [
    (what, re.compile(p))
    for what, p in (
        (
            "comments",
            ASKED + r"(?:tell|write|say|let|drop|leave|type|put|share|answer|post|give|vote) (?:\S+ ){0,12}comments? ",
        ),
        ("comments", ASKED + r"comment (?:below|your|down|what|which|if|yes|no|now|and) "),
        ("comments", r"^ (?:\S+ ){0,3}in the comments (?:tell|write|say|let) "),
        ("comments", r" (?:comments?|కామెంట్\S*) (?:\S+ ){0,6}" + SAY + r" "),
        (
            "the next topic",
            r" (?:which|what) (?:\S+ ){0,2}(?:topics?|story|stories|videos?) (?:\S+ ){0,6}(?:next|want) ",
        ),
        ("the next topic", r" (?:next topic|topic next) "),
        (
            "the next topic",
            r"^(?=.* (?:topics?|టాపిక్\S*) )(?=.* (?:తర్వాత|తరువాత|next|నెక్స్ట్|కావాలి) )(?=.* (?:ఏ|ఏం|ఏది|ఏంటి|which|what|కావాలి) )",
        ),
        ("for more like this", r"^ (?:and |so )?for more (?:\S+ ){0,5}(?:news|stories|videos|reels|films) "),
        ("for more like this", r"^ (?:ఇలాంటి|ఇలాంటివి) (?:\S+ ){0,5}(?:కావాలంటే|కోసం|చూడాలంటే) "),
        (
            "follow",
            ASKED
            + r"(?:like and )?follow (?:me|us|this (?:page|channel|account)|my|our|for|along|now|here|and (?:subscribe|share|like)) ",
        ),
        ("follow", r" (?:follow|ఫాలో) " + DO + r" "),
        ("subscribe", ASKED + r"(?:(?:like|follow) and )?(?:(?:hit|press|click|tap) )?(?:the )?subscribe "),
        ("subscribe", r" (?:subscribe|సబ్స్క్రైబ్\S*) " + DO + r" "),
        ("share", ASKED + rf"(?:share|send|forward|show) {IT} (?:\S+ ){{0,5}}{SOMEBODY} "),
        ("share", ASKED + rf"(?:share|send) {IT} $"),
        ("share", r" (?:share|షేర్) " + DO + r" "),
        ("share", r" (?:friends?|ఫ్రెండ్\S*|స్నేహితు\S*) (?:\S+ ){0,6}(?:పంపండి|పంపించండి|పంపేయండి) "),
        (
            "save this",
            ASKED + rf"(?:save|bookmark) (?:{IT} $|{IT} (?:for|so|now) |(?:this|the) (?:video|reel|post|film|clip) )",
        ),
        ("save this", r" (?:save|సేవ్) " + DO + r" "),
        ("you saw it first", r" (?:saw|seen|heard) (?:it|this) (?:here )?first "),
        ("tag somebody", ASKED + rf"tag (?:\S+ ){{0,3}}{SOMEBODY} "),
        ("tag somebody", r" (?:tag|ట్యాగ్) " + DO + r" "),
        (
            "thank you",
            r"^ (?:and |so )?(?:thank you|thanks) (?:\S+ ){0,5}(?:for (?:watching|subscribing|following|joining|staying|your)|everyone|everybody|all) ",
        ),
        ("thank you", r" (?:subscribe|సబ్స్క్రైబ్\S*) చేసుకున్న "),
    )
]


def simple(sentence):
    text = unicodedata.normalize("NFC", plain(sentence)).lower()
    text = re.sub("['’‘]", "", text)
    return " " + " ".join("".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in text).split()) + " "


def call(sentence):
    """What the sentence asks the viewer for ("share", ...), or None. The what-if question itself may carry a call ("Tell me
    in the comments: would you let it in?"): that is None too, because taking the sentence out would take the question.
    """
    text = simple(sentence)
    if "?" in sentence and re.search(r" (?:what if|would you|could you|will you|can you) ", text):
        return None
    return next((what for what, p in CALLS if p.search(text)), None)


def calls(text):
    """[(sentence, what it asks for), ...]"""
    return [(x, what) for x in sentences(text) if (what := call(x))]


# ---- the beginning

IF = {
    "en": re.compile(r"\b(?:if|when|whenever|unless|once|until)\b", re.I),
    "te": re.compile(r"(?:(?<![యై])తే|కుంటే|(?<![ఀ-౿])(?:ఉంటే|వుంటే)|(?:పాడ|మాయమ|ఫెయిల)ైతే)(?![ఀ-౿])"),
}


def hit(sentence, lang):
    """What is wrong with the first sentence of a film."""
    out, words = [], len(plain(sentence).split())
    if "?" in sentence:
        out.append("it asks: it has to tell")
    elif not sentence.rstrip(st.QUOTES).endswith("!"):
        out.append('it does not end with "!"')
    if not 3 <= words <= 8:
        out.append(f"{words} words, 3 to 8 hit")
    found = next((w for w in plain(sentence).split() if lang in IF and IF[lang].search(w)), None)
    if found:
        out.append(
            f'a condition stands in it ("{found}"): it belongs small under the first title and later into the film'
        )
    return out


def of_story(story, seconds=None, times=None):
    """Every line that is another way, for all languages. seconds: {lang: how long the film will be}, times: {lang: (the
    markers with their second, the end)}, as whole.py estimates them before a recording."""
    out, scenes = [], story["scenes"]
    own = [s for s in scenes if s["id"] != "outro"]
    for lang in st.spoken_languages(scenes):
        said = [x for s in own for x in sentences(s["narration"][lang])]
        if not said:
            continue
        for fault in hit(said[0], lang):
            out.append(f'{lang}: the hit "{said[0]}": {fault}')
        first = sentences(own[0]["narration"][lang])
        if len(first) != 2:
            out.append(
                f"{lang}: the first scene has {len(first)} sentence{'s' * (len(first) != 1)}: the hit, then the famous name with the fact"
            )
        begins = [m["at"] for m in (times or {}).get(lang, ([],))[0] if m["full"]]
        # up to the third sentence: the longer pauses behind the first two (breathe.py) are 0.8 seconds more
        if len(first) == 2 and len(begins) > 2 and not 4 <= begins[2] <= 7.3:
            out.append(f"{lang}: the first two sentences take about {begins[2]:.1f} s, 4 to 6.5 are right")
        if not said[-1].rstrip(st.QUOTES).endswith(("?", "?!", "!?")):
            out.append(f'{lang}: the last sentence before the thank-you is no what-if question: "{said[-1]}"')
        for x, what in (y for s in own for y in calls(s["narration"][lang])):
            out.append(f'{lang}: "{x}" belongs to an older ending ({what}): out, or small and unspoken on the picture')
    if any(s["id"] in ("tell", "share") for s in own):
        out.append('a scene "tell" or "share" belongs to an older ending')
    return out


def main(args):
    if len(args) != 1 or args[0].startswith("-"):
        sys.exit(__doc__)
    story = st.read(os.path.join(st.folder(args[0]), "story.json"))
    if not st.spoken_languages(story["scenes"]):
        sys.exit("no language is written in every scene yet")
    looks = of_story(story)
    print("\n".join("LOOK: " + x for x in looks) or "beginning and end are as they should be")
    return 1 if looks else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
