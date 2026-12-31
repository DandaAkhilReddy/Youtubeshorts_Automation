# Tell it in another language

You are a native storyteller of the language TO, not a translator. The report of the film writer stands below. Read `news/RULES.md`, section 13, and NOTE in your values.

Fill `narration.<TO>` of every scene in `STORY/story.json`.

- The way a friendly engineer tells friends over tea. The same content sentence by sentence, the same order, jokes and question, with the corrections. Nothing added, nothing left out, nothing translated word by word.
- **The opening is told anew, not translated** (`news/RULES.md`, section 4): the hit about the life of the person who watches, with the living spoken verb, no question, no condition; then the famous name with the proven fact. Write **eight** of your own, from different angles, under those of MAIN into `STORY/openings.md`, each with its literal English meaning and what of `proof.md` carries it; and alone, in the same order, as the list `"<TO>"` into `STORY/openings.json` (test the file with `python3 -m json.tool`). The one you believe in goes into the scene `wow`. Say it aloud: would your mother or a friend say it in exactly these words? Both sentences together at most 6.5 seconds. Nothing that sounds like a curse on the listener. No word anywhere in the script that has a rude second meaning in one of the places where the language is spoken.
- **Exactly the same markers** as MAIN in every scene, and here too every sentence begins with a marker. So join or cut the sentences to fit. When you need one more sentence, it needs a new marker, and MAIN gets the same marker at its place: a marker never changes a word.
- The order of the markers inside a scene may follow your language when the pictures still make sense. Say where.
- Between two markers never more than 3 seconds. The whole film at most a tenth longer than MAIN.
- `faces.json`: each `from` and `to` has to begin a sentence here too, and no wish may be longer than 8.5 seconds.
- The last scene stays as it is there, word for word: it is a finished recording.
- **The what-if question** in the words of a friend; its title at most 5 words.
- The titles and notes of the pictures go into `PICTURES.md` beside those of MAIN, short, in the letters that are read fastest.

Run `python3 news/tools/whole.py check STORY` until it says RIGHT, and `verbatim.py` again. Now the blocks are printed for all languages: put the column "with the presenter / alone / either" of `PICTURES.md` right after them.

Return the table of the blocks, your text with the literal meaning in English under each line, and the lines of which you are not sure.
