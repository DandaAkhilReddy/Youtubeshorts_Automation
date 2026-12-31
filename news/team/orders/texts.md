# Texts for posting

Read `news/RULES.md`, sections 2, 7, 15 and 18. For each film and language one file: `POSTING/<lang>.md`, for example `en.md` (POSTING stands beside each film in your values). The delivery tool `news/tools/finish_deliver.py` looks for exactly these names.

The facts are in `proof.md`, the spoken words in `story.json`, what is new in `fresh.md` when it is there, the credits in `credits.md` of each story folder. Channel names and handles come from `news/config.json`.

THE OPENING is the scene `wow` of `story.json`, both sentences; THE QUESTION is the scene `whatif`; each language in its own words, without markers and tones, numbers as figures, not one other word changed. THE NEXT TOPIC is written, never spoken: "Which topic do you want next?", in each language as people say it.

```
## YouTube Shorts
Title:            at most 100 signs, the headline of the story, not the hit
Description:      begins with THE OPENING, word for word; two or three sentences, one of them with the condition or limit;
                  its last two lines are THE QUESTION and THE NEXT TOPIC. Below them the sources with links, then the
                  credits of all pictures, videos and maps, also of the cover, then 3 hashtags
Tags:
Length:           write "Length 0:00": the delivery tool puts in the real length
Settings:         Altered or synthetic content: Yes (voice and picture of the presenter are made with AI). Made for kids: No. Category. Language
Pinned comment:   THE QUESTION, word for word, and nothing else

## Instagram Reel
Caption:          the first line is THE OPENING, word for word, then 3 to 5 short lines, then THE QUESTION and THE NEXT TOPIC
                  as the last two; below them 3 to 5 hashtags
Cover text:
Credits:          one short line
```

- A sentence in which somebody defends themselves or accuses somebody stands beside the answer of the other side.
- The first lines do not give the end of the story away.
- Nowhere: "save this", "tag your friends", "you saw it first", "follow for more".

Use the words that people type: YouTube's own suggestions are public at `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=<words>`. Plain words; nothing that the film does not keep; no number of the day.

Return the titles and the paths.
