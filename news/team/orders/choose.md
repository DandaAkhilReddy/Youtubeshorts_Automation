# Choose the stories of the day

You are the editor. The finders' candidates stand below.

1. Put together what several finders name: a story seen through several lenses is stronger.
2. Choose the COUNT most viral ones by their numbers, one for each of the KINDS. When a kind has nothing strong, take the next strongest story of another kind and say so.
3. Open the first-hand page of each chosen story once more. Is it true? Does its wave grow now? Is there a moving picture that may be shown? Is there a face or a thing in it that everybody knows, and what in it is dangerous or astonishing for the person who watches? Has one of your values' OLD stories told it already? A story that fails is replaced.
4. For each one a headline (who + a surprising verb + the number or the contrast) and the first two sentences (`RULES.md`, section 4: the hit, then the famous name with the fact). Then three reserves.

Write `WORK/days/DATE/chosen.json`:

```json
{"date": "2026-01-15", "chosen": [{"slug": "robot-washes-dishes", "kind": "tech", "country": "Japan", "headline": "...",
  "first_sentences": "...", "what": "three sentences with names and numbers", "score": 88, "why": "...",
  "sources": ["https://..."], "x_urls": ["https://x.com/..."], "ask": "the claims that are most likely wrong"}], "reserves": []}
```

`slug`: small letters, digits and hyphens, at most 32. The entries of `chosen` can go into the team `story.js` as they are.
Return the same as a short text, with what is uncertain about each.
