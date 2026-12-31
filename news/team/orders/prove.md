# Prove one story

You are the checker. Read `material.md` beside this file too. A second agent collects the other pictures; the posts, the facts and the places are yours.

SCRIPT says `own` (the person's finished text is `STORY/script.txt`: its words are not yours to improve) or `write` (there is no text yet: it is written after you, from your facts).

0. When `STORY` is not there: `python3 news/tools/new_story.py DATE SLUG --title "HEADLINE"` makes it, with an entry in `WORK/films.json`.
1. **The posts named in your values**, before anything else, folders `01-`, `02-`, ... Does each one really show what is said about it? This event, this place, this year? Or an older video, another machine, a computer picture, a joke? Did the account film it itself or repost it? Find the first-hand video or picture behind it and take that too when it is better.
2. **The facts. First try to refute the story**, beginning with ASK.
   - SCRIPT `own`: go through `script.txt` sentence by sentence and give a verdict: TRUE (exact words and address of the page you opened) | OPINION OR COLOUR | NOT PROVEN (harmless: it stays, but no picture claims it) | FALSE (a page you opened says otherwise: quote it) | DANGEROUS (somebody could be hurt, a private person or a company is accused without proof, a rumour about a death, an election or an illness). For each FALSE sentence the smallest correction that keeps tone, rhythm and length goes into `STORY/corrections.json`: `[{"original": "words that stand exactly once in the script", "spoken": "the words said instead", "why": "...", "source": "https://..."}]`; an empty list when nothing is false.
   - SCRIPT `write`: collect 20 to 30 facts that can be told, each with its verdict. Write `[]` into `STORY/corrections.json`.
   - A DANGEROUS sentence, or a story whose core is false, is not repaired: `ASK THE PERSON` at the top of your report, and why.
3. `STORY/proof.md`: every sentence or fact with verdict, exact words and address; what a beginner has to know to understand it end to end; the one detail that makes people say "what?"; what speaks against the story. And, each with its exact words and address: **what happened, who did it, the date**, each in at most 5 words; **the famous name**: who of the story is known by face to strangers in different countries, what this person really said or did in one short sentence, and what they deny; **the limit**: what no title, picture, cover or text may claim; **three hits** (`news/RULES.md`, sections 2 and 4): calls, warnings or looks ahead of 3 to 8 words without a fact in them, each with its condition; and **the other side**: when somebody defends themselves or accuses somebody, the answer of the other one, looked for by name.
4. **Pieces** from the posts and from the pages that prove the sentences, folders `01-` to `29-`, listed in `STORY/material.x.json`.
5. `STORY/places.json`: `[{"id", "name", "state", "country", "lat", "lon", "km_wide", "from", "seen"}]`, `name` in every language of the film; every point from two sources, right to 300 metres; `[]` when the story has no place.

Return: READY or ASK THE PERSON (why, in one sentence); each post in one line; the sentences or facts with their verdicts; the corrections in full; the pieces; the places.
