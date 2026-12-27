# Teach the model your own mouth

Everybody gets good clips without this. After a few weeks you see what is missing: the mouth of the model is not yours. This is how we trained it, what it cost and what we would do again. In a blind test with eight judges the trained model was preferred in 25 of 32 pairs, about 1.3 points of 10.

Only with videos of yourself, or of a person who agreed in writing to exactly this. The trained parts are as private as the portrait: they are your face.

## What we learned, in short

1. **Train two small parts, not the model.** LoRA, rank 16. The part *mouth* changes only the layers through which the voice moves the face; it cannot change the look. The part *look* changes the layers for picture and text.
2. **Mouth from real videos, look from the best finished clips.** 180 s of phone video were enough for the mouth (147 pieces of 2 s). For the look 23 clips without any fault at eyes and teeth (47 pieces).
3. **Leave the timing alone.** The training sound is laid 80 ms later than in the real video, because the model is always early and the films correct that. Else the training pulls at the timing.
4. **800 steps for the mouth, 400 for the look.** 400 to 800 brought the most. A mouth part of 400 steps at double strength was equally good on paper, but made the skin paler. A full 800 at strength 1.0 left the colours alone.
5. **A part copies the faults of its examples.** Nearly all our well graded clips shared a slightly worried brow. We chose by "no fault", not by the highest grade.
6. **Test blind, on sentences that are not in the training.** Whoever knows which one is new, sees what they hope for.

## The numbers

Grades of 1 to 10 for "could this be a camera recording of a real person?". They compare only inside one round.

| Round | Versions (human / mouth / same person) |
|---|---|
| mouth 400 steps, 4 sentences, 4 judges | old 5.31 / 5.12 / 7.56; x1.0 5.84 / 5.59 / 7.72; x2.0 6.97 / 6.78 / 8.12; x3.0 7.09 / 7.03 / 8.09 |
| mouth 800, the same sentences | x1.0 7.06 / 6.91 / 8.16; x2.0 6.78 / 6.56 / 8.12; x1.5 6.59 / 6.56 / 7.94; mouth 400 x2.0 6.19 / 5.91 / 7.72 |
| four other sentences (human) | mouth 400 x2.0 7.03; 800 x1.5 6.56; 800 x1.0 6.41; old 6.09; 800 x0.7 5.97 |

The last round: all eight sentences, six versions, eight judges.

| Version | human | mouth | same person | first place |
|---|---|---|---|---|
| **mouth 800 x1.0 + look 400 x1.0** | **6.84** | **6.69** | **8.12** | **5 of 8** |
| mouth 800 + look 400 x1.5 | 6.62 | 6.47 | 8.11 | 1 |
| mouth 800 + look 400 x0.5 | 6.48 | 6.33 | 8.02 | 1 |
| mouth 800 + look 200 x1.0 | 6.44 | 6.27 | 8.00 | 0 |
| mouth 800 alone | 6.33 | 6.23 | 7.95 | 1 |
| the model as it comes | 5.64 | 5.22 | 7.38 | 0 |

Same judge, same sentence: the winner against the old model +1.34 (+- 0.26); all eight judges put it above. One of the eight sentences stayed better with the old model (very bright teeth), so go on looking.

Measured: lip distance 7.68 (old 7.92; the mouth alone 7.47); eyes shut 7.8 percent of the time (real 7.5, old 10 to 13); likeness 0.936 (old 0.930). Open lips at m and p were as many as before: `lipclose.py` is still needed. Still there: the brow, half-shut eyes now and then, bright teeth in wide shapes.

**What it cost**: about 40 dollars for nine hours of an A100 80 GB, and about 15 for the test clips on an H100. 400 steps are 2 to 2.6 hours.

## Step by step

Videos of yourself, lists and results belong into `news/work/`, never beside the code: git ignores only that folder.

```bash
T=news/presenter/training
# 1  how do you really move? the target                                          (free)
python3 $T/measure.py real=news/work/me.mp4::0::40::720:720:0:300
# 2  the pieces for the mouth                                                    (free)
python3 $T/cut_real.py news/work/videos.json news/work/pieces/mouth
# 3  on a machine with 80 GB: WORK=/data bash setup.sh once, then                (costs money)
WORK=/data bash run.sh mouth pieces/mouth results
# 4  after 400 and 800 steps: results/mouth-800.safetensors -> WORK/presenter/<you>/trained/, and a test round
python3 $T/round.py order news/work/rounds/m800 news/work/plan.json                        # then the card (costs money)
python3 $T/round.py take news/work/rounds/m800 clips
python3 $T/round.py measure news/work/rounds/m800
python3 $T/sheets.py blind news/work/rounds/m800                                 # then judges.js, or four people
python3 $T/verdict.py blind news/work/rounds/m800 news/work/answers.json
# 5  the look: new clips with the trained mouth, graded, the faultless ones cut
python3 $T/sheets.py grade news/work/grade <work> <work> ...                     # judges.js, job "grade"
python3 $T/verdict.py grades news/work/grade news/work/answers.json news/work/graded.json            # throw out every clip with a fault
python3 $T/cut_look.py news/work/graded.json news/work/pieces/look
WORK=/data bash run.sh look pieces/look results                                  # costs money
```

6. A last round with all eight sentences. Take the new face only when it beats the old one there, and look at every picture of it once.
7. Write it into your `character.json`; from then on every order takes it: `"trained": {"mouth-800": 1.0, "look-400": 1.0}`. Finished lines made with the old face should be made again: at the seam people see two faces.

`gpu/wear.py` lays the parts into the loaded model and takes them out again exactly, so one run can make all versions of a round.
