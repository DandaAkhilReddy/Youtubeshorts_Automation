# Lips: timed, closed, judged

Made lips have two faults that nobody names and everybody feels: they come too early, and they stay open at m, b, p. Both can be measured and repaired without a graphics card.

```bash
bash news/presenter/lips/setup.sh                         # once
python3 news/presenter/works.py lips <work>               # all three, in this order:
#   setlate.py     how early are the lips of each clip? -> "late" in job.json
#   lipclose.py    closes open lips
#   lipjudge.py    LIKE REAL / GOOD / NOT GOOD ENOUGH
python3 news/presenter/lips/lipjudge.py film film.mp4 plan.json     # the finished film, with its own sound
python3 news/presenter/lips/lipjudge.py look clip.mp4 voice.wav mouths.jpg
```

## What is measured

1. **SyncNet**: a network that learned from television which mouth belongs to which sound. `conf` (higher is better), `dist` (lower is better).
2. **When**: how many ms the lips come before the sound.
3. **Closing**: a recogniser of speech sounds says when m, b, p are heard; face points say how far the lips are apart within 80 ms of that.

SyncNet alone is not enough. By its numbers our clips were as good as real videos while one in six m, b, p was open.

## Real, wrong and made

| | pieces | conf | dist | m, b, p closed |
|---|---|---|---|---|
| **real phone videos of one speaker** | 20 | **6.5** (5.0 to 8.0) | **7.8** (6.8 to 8.6) | **35 of 35** |
| the same, voice moved by 120 ms | 20 | -0.5 | 14.8 | 69% |
| the same, voice moved by 240 ms | 20 | 0.0 | 14.4 | 29% |
| the same, voice of another piece | 40 | 0.0 | 14.5 | 42% |
| **clips of the model, timing corrected** | 180 | **7.6** (5.1 to 10.0) | **7.7** (6.3 to 9.1) | **84%** of 330 |
| the same, voice moved by 120 ms | 180 | 0.0 | 15.2 | 46% |

In brackets the middle 80 percent. The limits come from the real pieces and nothing else: LIKE REAL is as good as three quarters of them, GOOD not worse than the worst. Measure your own videos (`lipjudge.py real`): another mouth has other numbers.

## The lips came 78 ms too early

- Real videos measured in the same way sit at +3 ms (-4 to +15). All raw clips sat at about +78 ms, whatever the clothes and the language. It is a property of the model.
- Proof by moving the voice by hand: not moved, `dist` 12.3, as bad as a wrong voice; 80 ms earlier, 7.9, as good as real.
- So the clip is shown later; the voice stays. The film shows the 25 pictures of a clip in 30 of its own, and a picture is 17 ms old on average when it is seen. That is why "2 pictures" become 1.5.
- **A trap in the model's code**: it counts pictures as `int(samples / 16000 * 25)`. For 506 pictures the computer gets 505.99999 and makes 505. The sound is then pressed onto one picture less, and the lips run ahead more and more, 36 ms at the sixth moment. `make.py` avoids such lengths.

## A second take?

| | closed at m, b, p |
|---|---|
| one take | 73% |
| the better of two | 77% |

The same words fail again, so a second take is not worth its money for open lips; `lipclose.py` is. Its first eleven clips went from conf 7.26 to 7.43, and eight of them became LIKE REAL. A second take does help when conf and dist are weak: `takes.py`.

## How far to trust it

- A clip has one to four closing sounds, some have none. One clip says little, thirty say much.
- The recogniser is right to about 20 to 30 ms, and now and then it hears a wrong sound. `look` at a clip before you pay for another one because of one sound.
- SyncNet likes large, clear movements. A higher conf than real videos have does not mean more real.
- It hears English a little better than other languages: conf 4.3 in Telugu was a borderline case, not a bad clip.
- Numbers do not watch films. Play one repaired moment with sound.
