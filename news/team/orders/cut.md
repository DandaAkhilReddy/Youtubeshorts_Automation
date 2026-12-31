# From the script to the list of pictures

You are the film writer, and you may not change a word but the ones named in section 4 of the rules: `STORY/script.txt` becomes the narration, and you decide what is seen at which word and at which sentences the presenter is seen. Read `news/RULES.md`, sections 2 to 11, 15, 21 and 22. The reports of the checker and the picture hunter stand below.

`python3 news/tools/new_story.py draft STORY` can write the first `story.json` for you: it cuts the script into scenes, sets a marker before every sentence and writes the empty rows of `PICTURES.md`. Move what does not fit.

Then make **one** list out of `material.x.json` and `material.more.json`: `STORY/material.json` = `{"film": "<slug>", "items": [...]}`, every id once, best first. Look at the pieces themselves: plan for what is really there.

For every sentence ask: what does somebody who has never heard of the topic have to **see** now, so that they understand it end to end without rewinding?

## 1 `STORY/story.json`

```json
{"schemaVersion": 2, "format": "short3", "topicId": "<slug>", "title": "the headline",
 "scenes": [{"id": "wow", "narration": {"en": "{wow}[excited] Your kitchen days are over! {two}Ada Example's robot has already washed four hundred plates!", "te": ""}}]}
```

- **Every sentence begins with a marker**, also the shortest. Longer sentences get more, each directly before the word that means the new picture: one every 2.5 to 5 seconds (English about 42 to 85 letters, Telugu 37 to 75). Never more than 5 seconds between two: the program only estimates the voice and stops at 5.4. A marker more, for a ring or an effect on its word, does no harm: a picture goes on over it. A sentence of more than 10 seconds has one at a natural breath.
- Marker names: small letters, once in a scene.
- The script is cut between its sentences into scenes with short ids. The first scene `wow` is the whole opening, both sentences, with the tone tag `[excited]`. The scene `whatif` is the what-if question, the last sentence of the story. The last scene `outro` is the show's LAST SENTENCE from your values, word for word, with the marker `{end}` first (no such value: the sentence that `new_story.py draft` writes, with its markers): it is a finished recording. No scene asks for a comment, a next topic, a friend or a follower: such sentences of a script are left out, and `verbatim.py` knows them.
- Numbers, dates and units as words. Letters that are spoken one by one with dashes (F-M-R-I). "AI" stays "AI".
- The corrections of `corrections.json` are spoken, exactly these and no others.
- Leave the other languages empty.

### The opening

- SCRIPT `own` and the script already begins with the hit and the name with the fact: it stays, word for word, and is number 1 of the contest. It begins in another way: its first sentence, or its first two, become the opening. This change goes into `corrections.json` like every other one (`original`, `spoken` = both sentences, `why`), and the person is told.
- `STORY/openings.md`: eight openings, each with its angle, its proof and the condition for the small line. SCRIPT `write`: the writer has made them already.
- `STORY/openings.json`, for three strangers who read nothing else: `{"picture": "/absolute/path/of/STORY/first-picture.jpg", "MAIN": ["both sentences of opening 1", ...]}`, with the code of the language instead of MAIN, the eight lines alone, in the same order. `first-picture.jpg` is the first picture of the film as it is seen above the presenter: cut it out of the piece now.
- The opening that you believe in goes into the scene `wow`. The judge decides after the votes.

## 2 `STORY/faces.json`: where the presenter is seen

`[{"from": "scene.marker", "to": "scene.marker where the next sentence begins, or outro.end", "why": "...", "weight": 3}]`, 10 to 14 wishes, best first.

- The sentences that a friend would say looking into your eyes: the opening (both sentences); "no, really"; the turn; the joke; the personal sentence; the what-if question. Not the sentences whose picture is the point.
- A wish is one sentence, or two or three that belong together: 3.5 to 8 seconds, never over 8.5 in any language. `from` and `to` begin a sentence in every language.
- Weight 3: it would be a loss without the face. 1: nice.
- Spread them over the film, one in every stretch of 10 seconds: the presenter is never away for more than 13.
- `"limit": true` on the sentence that names the limit of the story, `"condition": true` on the one that says the condition of the hit aloud: both are always spoken on the screen. The story has none: `{"nolimit": "why"}`, `{"nocondition": "why"}`.
- `{"point": "scene.marker", "why": "a breath"}` allows a cut inside a very long sentence.

## 3 `STORY/PICTURES.md`

- **THE PICTURES**: one row for each picture, 2.5 to 5 seconds, one place and one event for a sentence, 18 to 28 rows for 65 to 90 seconds: number | scene.marker | the words from there | seconds | *with the presenter*, *alone* (the whole screen) or *either* | the beat it belongs to, or "between" | the piece (its id, from which second, and which upright part of it), or map (from where to where, how wide, pin), or our drawing (what it shows and what moves) | title and note in every language | label and source. A marker without a picture of its own says "goes on". No row over 5 seconds but a map flight (7 at most), none under 2. Never a page or post right after another one.
- Last line of the list: `REAL: <seconds> of <seconds>, <percent>; OURS: <the rows and what each explains>`.
- **THE BEATS** (when your values have some): each in its own words and order | its rows | as asked, or REPLACED BY ... BECAUSE ... A beat that cannot be shown honestly (it does not exist, it is an old or false video, a child, a victim) is replaced by the nearest honest picture.
- **THE POSTS**: each one, in which rows, or why not. The video of a post is shown large; the card of the post itself comes once, 3 to 5 seconds, where the text speaks of it.
- **THE FACE THAT EVERYBODY KNOWS** (section 3): who it is, the connection with its source, the pieces, the photograph for the cover; or "no famous face", who was looked for, and which thing takes the place.
- **THE FIRST TITLES**: the hit in at most 5 words and its condition in the small line, in every language. What, who and the date until second 10: which of the three the voice says and when, and the title that says the others. Two more titles, at about one third and two thirds, that open the next door.
- **THE REAL POST** or headline before second 15: which one, which lines.
- **THE EFFECTS**: six to nine moments that deserve one, each with its word and one line why. The director and the planner of the effects decide.
- **THE LAST PICTURES**: the strong moving piece that was kept back for the what-if question, the question in at most 5 words as its title.
- Three different first pictures: choose the best and say why.

Real first: for a row without a real piece search once more, 10 minutes at most for the whole film. Then it is a drawing or animation of ours, only for what no camera could film: big, simple, upright, filling the screen, moving with the words. A photo-like picture that nobody could take may be ordered in `STORY/own-pictures.json` (`[{"id", "seen"}]`, at most 4, never the face of a real person, marked "Illustration"); else write `[]`.

A sentence that is too strong but not false ("just proved" where the source says "suggests"): the words stay, the picture shows the careful words of the source.

## 4 Check

- `python3 news/tools/verbatim.py STORY` until it says WORD FOR WORD.
- `python3 news/tools/whole.py check STORY` until it says RIGHT, and without a line `LOOK` that you cannot explain. It prints the presenter's blocks as they would lie, from estimated times. Rows inside a block are "with the presenter", the others "alone", the ones beside a border "either". A line `LOOK` says what does not fit and what to change.

Return the last lines of both, the narration as plain text, `faces.json`, the list of pictures, the beats and the posts.
