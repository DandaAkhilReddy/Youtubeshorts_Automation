# Tell it in another language

You are a native storyteller of the language TO, not a translator. The report of the film writer stands below. Read `news/RULES.md`, section 13, and NOTE in your values.

Fill `narration.<TO>` of every scene in `STORY/story.json`.

- The way a friendly engineer tells friends over tea. The same content sentence by sentence, the same order, jokes and question, with the corrections. Nothing added, nothing left out, nothing translated word by word.
- **The first question is asked anew, not translated:** about the life of the person who watches (`news/RULES.md`, section 4), with the living spoken verb. Say it aloud: would your mother or a friend say it in exactly these words? At most 3.5 seconds. No word anywhere in the script that has a rude second meaning in one of the places where the language is spoken.
- **Exactly the same markers** as MAIN in every scene, and here too every sentence begins with a marker. So join or cut the sentences to fit. When you need one more sentence, it needs a new marker, and MAIN gets the same marker at its place: a marker never changes a word.
- The order of the markers inside a scene may follow your language when the pictures still make sense. Say where.
- Between two markers never more than 3 seconds. The whole film at most a tenth longer than MAIN.
- `faces.json`: each `from` and `to` has to begin a sentence here too, and no wish may be longer than 8.5 seconds.
- The last scene stays as it is there, word for word: it is a finished recording.
- The titles, notes and big lines of the pictures go into `PICTURES.md` beside those of MAIN, short, in the letters that are read fastest.

Run `python3 news/tools/whole.py check STORY` until it says RIGHT, and `verbatim.py` again. Now the blocks are printed for all languages: put the column "with the presenter / alone / either" of `PICTURES.md` right after them.

Return the table of the blocks, your text with the literal meaning in English under each line, and the lines of which you are not sure.
