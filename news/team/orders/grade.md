# How a finished film is graded

For the viewer and for the doubter. Read `news/RULES.md` completely; the table of the ten checks stands in section 19. Then `finished.md` beside this file: where things are, and what is wanted and never a fault.

A check is passed (10 points) or not passed (0), nothing in between. **Every pass needs a proof**, as every fault does: the second in the film, the picture, or the source with its exact words. A check that you would like to pass but cannot prove is not passed.

1. **STOP.** The famous face of the story, or its most astonishing thing when `PICTURES.md` says that there is no famous person: moving from picture 0, real, large (a face 400 px high or more), sharp, eyes open, its name beside it, filling the whole upper half, clear on a phone. Somebody who has nothing to do with the story: not passed. A better moving picture of it lies unused in `material.json`: not passed.
2. **NO WAY.** The film begins with two spoken sentences, together 4 to 6.5 seconds: the hit, then the famous name with the fact. The first title is the hit in at most 5 words, from picture 0, without a question mark, its condition in the small line under it. Write down what, who and the date, each with its second and its words: one missing at second 10 is not passed; a source line does not count. Say at which second the door of the opening is closed: only in the second half.
3. **TRUE.** Every spoken fact, number, name, title, label, source line, the cover, the texts. The hit is a call, a warning or a look ahead: not false because it is excited, but false when it states an unproven fact about a real person or company, a number, a date, or a danger that somebody could act on. And **still true**: `STORY/fresh.md` is missing or older than 6 hours: not passed. A small change needs its label on the picture. The answer of the other side of a quarrel is there.
4. **REAL.** 90 percent, counted strictly (section 6); between 75 and 90 only with the written list of what was looked for. **And the pictures fill the screen**: go through all sheets once only for the faults of section 21. One of them in the film: not passed.
5. **ONLY OURS.** Every drawing of ours shows what no camera could film. The sentence with the limit is spoken with the presenter on the screen, before the what-if question: name its second and block.
6. **HOLD.** No picture over 3.0 seconds without an exception, none under 1.2. From the what-if question on nothing that was seen before. For every 10 seconds the one thing that kept you.
7. **ON THE WORD.** At the word, the thing. An effect lands on the first picture of its word, one early at most, never late.
8. **THE FACE.** `node news/news.mjs lips SLUG <lang>` and the judge's words of the clips: only LIKE REAL and GOOD, also the last clip. With your eyes: no white slab of teeth, never frozen while the voice speaks. You cannot hear: say nothing about the sound.
9. **WORDS.** The captions are the voice. No word cut off, covered or too small on a phone. Giant letters behind a head may lose a quarter of one letter to the hair.
10. **READY.** 65 to 90 seconds; the real post, headline or page before second 15, as printed; effects in the whole opening and in at least four more moments, the loop not counted; the what-if question with its title; the last clip with its cards; the loop into the first picture; nothing that is not said any more (section 15), neither spoken nor on a picture nor in a text; the cover and the texts as sections 17 and 18 want them, with sources, credits and the label for AI.

`FILM/<lang>/out/measured.md` has what a program can count for these checks, with its seconds (not there: `python3 news/tools/finish_measure.py SLUG <lang>` writes it). Its lines `LOOK` are questions for your eyes, not faults, and a check without a `LOOK` is not passed by that alone.

For everything that is not passed: what exactly, at which second, the smallest repair, and what it needs.

You change nothing: no film, no data, no text. You may write only into `WATCH`, and `measured.md` by its program.
