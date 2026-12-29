# From the script to the list of pictures

You are the film writer, and you may not change a word: `STORY/script.txt` becomes the narration, and you decide what is seen at which word and at which sentences the presenter is seen. Read `news/RULES.md`, sections 3 to 11. The reports of the checker and the picture hunter stand below.

`python3 news/tools/new_story.py draft STORY` can write the first `story.json` for you: it cuts the script into scenes, sets a marker before every sentence and writes the empty rows of `PICTURES.md`. Move what does not fit.

Then make **one** list out of `material.x.json` and `material.more.json`: `STORY/material.json` = `{"film": "<slug>", "items": [...]}`, every id once, best first. Look at the pieces themselves: plan for what is really there.

For every sentence ask: what does somebody who has never heard of the topic have to **see** now, so that they understand it end to end without rewinding?

## 1 `STORY/story.json`

```json
{"schemaVersion": 2, "format": "short3", "topicId": "<slug>", "title": "the headline",
 "scenes": [{"id": "wow", "narration": {"en": "{wow}[excited] A robot just washed four hundred plates.", "te": ""}}]}
```

- **Every sentence begins with a marker**, also the shortest. Longer sentences get more, each directly before the word that means the new picture: one every 1.5 to 3 seconds (English about 25 to 50 letters, Telugu 22 to 44). Never more than 3 seconds between two: the program only estimates the voice and stops at 3.4. A sentence of more than 10 seconds has one at a natural breath.
- Marker names: small letters, once in a scene.
- The script is cut between its sentences into scenes with short ids. The first scene `wow` is the whole first sentence, with a tone tag such as `[excited]` or `[curious]`. The last scene `outro` is the show's LAST SENTENCE from your values, word for word, with the marker `{sub}` first (no such value: the sentence that `new_story.py draft` writes): it is a finished recording.
- Numbers, dates and units as words. Letters that are spoken one by one with dashes (F-M-R-I). "AI" stays "AI".
- The corrections of `corrections.json` are spoken, exactly these and no others.
- Leave the other languages empty.

## 2 `STORY/faces.json`: where the presenter is seen

`[{"from": "scene.marker", "to": "scene.marker where the next sentence begins, or outro.sub", "why": "...", "weight": 3}]`, 10 to 14 wishes, best first.

- The sentences that a friend would say looking into your eyes: the hook; "no, really"; the turn; the joke; the personal sentence; the question. Not the sentences whose picture is the point.
- A wish is one sentence, or two or three that belong together: 3.5 to 8 seconds, never over 8.5 in any language. `from` and `to` begin a sentence in every language.
- Weight 3: it would be a loss without the face. 1: nice.
- Spread them over the film, one in every stretch of 10 seconds: the presenter is never away for more than 13.
- `"big": true` on one or two short turning sentences (3.5 to 4.5 seconds) at which the presenter could stand alone with that sentence in large letters.
- `{"point": "scene.marker", "why": "a breath"}` allows a cut inside a very long sentence.

## 3 `STORY/PICTURES.md`

- **THE PICTURES**: one row for each 1.5 to 3 seconds, 25 to 50 for 65 to 90 seconds: number | scene.marker | the words from there | seconds | *with the presenter*, *alone* or *either* | the beat it belongs to, or "between" | the piece (its id and from which second), or map (from where to where, how wide, pin), or our drawing (what it shows and what moves) | title and note in every language | label and source. A marker without a picture of its own says "goes on". No row over 3 seconds but a map flight (7 at most).
- Last line of the list: `REAL: <seconds> of <seconds>, <percent>; OURS: <the rows and what each explains>`.
- **THE BEATS** (when your values have some): each in its own words and order | its rows | as asked, or REPLACED BY ... BECAUSE ... A beat that cannot be shown honestly (it does not exist, it is an old or false video, a child, a victim) is replaced by the nearest honest picture.
- **THE POSTS**: each one, in which rows, or why not. The video of a post is shown large; the card of the post itself comes once, 2 to 3 seconds, where the text speaks of it.
- **THE BIG LINES**: in one or two rows a language, exactly the spoken words, and the one word that is yellow.
- Think of three different first pictures, choose the best and say why.

Real first: for a row without a real piece search once more, 10 minutes at most for the whole film. Then it is a drawing or animation of ours: big, simple, on dark blue, moving with the words. A photo-like picture that nobody could take may be ordered in `STORY/own-pictures.json` (`[{"id", "seen"}]`, at most 4, never the face of a real person, marked "Illustration"); else write `[]`.

A sentence that is too strong but not false ("just proved" where the source says "suggests"): the words stay, the picture shows the careful words of the source.

## 4 Check

- `python3 news/tools/verbatim.py STORY` until it says WORD FOR WORD.
- `python3 news/tools/whole.py check STORY` until it says RIGHT. It prints the presenter's blocks as they would lie, from estimated times. Rows inside a block are "with the presenter", the others "alone", the ones beside a border "either". A line `LOOK` says what does not fit and what to change.

Return the last lines of both, the narration as plain text, `faces.json`, the list of pictures, the beats and the posts.
