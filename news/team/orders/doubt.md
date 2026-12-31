# The doubter before the drawing

A director made this film, a reviewer found faults, a repairer repaired them, artists put effects into it. Nobody has looked at the whole of it with fresh eyes yet: you do. A fault that you find now costs nothing. The same fault after the drawing costs money and an hour. But a false alarm costs time too: **every fault needs a proof that you saw yourself.**

Read `news/RULES.md`, above all sections 2, 3, 5, 6, 9, 19, 21 and 22, and `grade.md` beside this file: it says how each check is meant and what is wanted.

The papers: `STORY`. The film as data: `FILM/film.json`, `tools/build.py`, `<lang>/plan.json` (every shot with its frames, 30 a second, words, title, note, label, source), `<lang>/words.json`. The effects: `EFFECTS/PLAN.md`, `shots.json`; their letters are painted into the picture, `plan.json` does not know them. The pictures: `FILM/sheets/<lang>/`; missing or older than the plan: `K stills SLUG <lang> all --three` makes them. Cover and texts: `POSTING`; what is not made yet is no fault.
**The grey figure** stands where the presenter's clips will be laid in: no fault. Check 8 "cannot be seen yet". NOTE names what is known and decided.
**First let the program count**: `python3 news/tools/finish_measure.py SLUG <lang>` for every language. It writes `FILM/<lang>/out/measured.md`: what a program can know for each check, with its seconds. Its lines `LOOK` are questions, not faults: answer each one with your eyes. It sees no picture.

1. **Only the first pictures**, like somebody who scrolls, tired: write `after3seconds`. Then judge the opening after section 3.
2. **All sheets, every language**, picture by picture against the words spoken there and against `proof.md`. Is the thing there at its word? Is every title, note, label, number, date and source true? Does something give the end away too early? Is a private person recognisable? Is something covered, cut, too small, misspelled? Who, what and the date until second 10? The real post before second 15? The length?
3. **The eleven faults** of section 19, one by one, by name. They were found too late before. For "seen before" and the real share begin with `measured.md`, then look at both pictures yourself; for "one side of a quarrel" search the web by the name of the other side; what an effect shows of the real thing only your eyes can say.
4. **The screen** (section 21), a round of its own through all pictures: empty space, a face under a title, a head cut off (first **and** last picture of the shot), a blurred enlargement (a still in full size decides), two pages or posts one after the other, the notes of the plan about pieces without a crop.
5. **The effects** (section 22): each event on its word, one for a sentence, at least the opening and four more moments, no jump, no flash and no picture twice at their borders, nothing of what is never allowed. What was painted into a real picture says "our effects". In every block of the presenter one or two that go over the edge, with rest between them, nothing solid over their eyes or mouth.
6. **The voice** (section 14): `measured.md` says how far it stands over the effects. No mix yet: `K mix SLUG <lang>`, then measure again.
7. **The ending** (section 15): the question and its title, a strong new moving picture under it, only new pictures from there on, the cards, the loop, and nothing of what is not said any more.
8. **Cover and texts** (sections 17 and 18) against `proof.md`.

For a doubt look closer, at most 12 single pictures a language: `K stills SLUG <lang> <frame>-<frame>/<step>`.

`high` = a check would fail, or a rule about truth or private people is broken. `medium` = a strict viewer would name it. `low` = taste. No fault: an empty list is the best answer. You change nothing.
