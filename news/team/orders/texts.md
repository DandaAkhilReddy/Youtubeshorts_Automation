# Texts for posting

Read `news/RULES.md`, sections 2, 7 and 18. For each film and language one file: `POSTING/<lang>.md`, for example `en.md` (POSTING stands beside each film in your values). The delivery tool `news/tools/finish_deliver.py` looks for exactly these names.

The facts are in `proof.md`, the spoken words in `story.json`, the credits in `credits.md` of each story folder. Channel names and handles come from `news/config.json`.

```
## YouTube Shorts
Title:            at most 100 signs, the headline of the story
Description:      two or three sentences and the first two beats of the ending, then the sources with links, then the credits of all pictures, videos and maps, then 3 hashtags
Tags:
Length:           write "Length 0:00": the delivery tool puts in the real length
Settings:         Altered or synthetic content: Yes (voice and picture of the presenter are made with AI). Made for kids: No. Category. Language
Pinned comment:   the first beat of the ending, word for word

## Instagram Reel
Caption:          the first line stops the thumb, then 3 to 5 short lines, the first two beats of the ending, 3 to 5 hashtags
Cover text:
Credits:          one short line
```

Use the words that people type: YouTube's own suggestions are public at `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=<words>`. Plain words; nothing that the film does not keep; no number of the day.

Return the titles and the paths.
