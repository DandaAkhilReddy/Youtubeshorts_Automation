# The presenter: your own talking face

This folder makes a talking presenter out of one portrait of yours and a recorded voice: the lower 40 percent of the screen in the news films. The face is made by an open model on a graphics card that you rent for some minutes. Everything else runs on your own computer and is free.

## Before you begin

- **Only your own face and your own voice, or those of a person who has agreed in writing.** `character.py` asks for it and writes it down.
- **Mark the videos.** Set the label for altered or synthetic content wherever a platform has one (YouTube, Instagram, TikTok, LinkedIn).
- **Never to deceive.** The face says what you wrote and stand behind. No made-up statements of real people, no pretending that a scene was filmed.
- Portrait, voice, clips and trained parts lie in `news/work/`, which git never sees. Keep them out of public places: with them anybody can make you say anything.

## What is here

| Path | What it does |
|---|---|
| `character.py` | a photograph of you becomes the character: portrait, outline, the picture the model starts from |
| `wardrobe/` | other clothes: `dress.py` (picture model), `outfit.py`, `proof.py` (is the cut-out good? without a card) |
| `make.py` | the voice of a film becomes orders, finished clips become pictures in the film |
| `gpu/` | the only part for the machine with the card: `setup.sh` once, `start.sh <orders> <clips>` |
| `lips/` | the lips measured, timed, closed, judged ([lips/README.md](lips/README.md)) |
| `works.py` | all steps between finished clips and the film, in the right order |
| `takes.py` | weak clips again with other seeds, the better one wins |
| `ending.py`, `earvoice.py` | sentences that every video uses |
| `face/` | cut-out, mouth, eyes, check (called by the others) |
| `training/` | teach the model your own mouth ([training/README.md](training/README.md)) |
| `character.example.json` | every setting, with its proven value |
| `tests/` | `npm run news -- test presenter`: free, no model, no face |

Each program says at its top what it needs, what it makes and why. Folders: `WORK` is `news/work`, `FAST` a folder for short-lived files (`python3 news/tools/where.py` shows them).

## 1. Your computer, once

Linux, macOS, or Windows through WSL; Python 3.11 or newer; ffmpeg. `setup face` puts the packages into an environment of its own, `news/work/venv`. You may still write `python3`: a tool that does not find them starts itself again with the Python of that environment.

```bash
npm run news -- setup face                            # the packages into news/work/venv, and the small models (460 MB), free
python3 news/presenter/make.py doctor                 # what is still missing
```

## 2. The character, once

The portrait matters more than every setting: the model copies what it sees in it into every clip. `character.py` lists what a good photograph is. The three things that go wrong most: an open mouth, a wall that is as dark as the hair, arms that do not reach the edges of the picture.

```bash
python3 news/presenter/character.py new news/work/me.jpg --consent "my own face" \
  --who "A woman with short dark hair" --wear "wearing a grey suit and a white shirt" --pronouns "She her"
python3 news/presenter/wardrobe/proof.py              # then LOOK at film.png and close.png
```

Put the photograph into `news/work/` before you begin. Git never sees that folder; from any other place in the repository one `git add .` would publish your face.

More clothes: put them on, take a photograph in the same place, and `character.py clothes navy-blazer news/work/photo.jpg --wear "wearing a navy blazer"`. Or let a picture model change only the clothes: `wardrobe/dress.py` (about 0.20 dollars each). Plain cloth: fine patterns flicker.

Everything lands in `WORK/presenter/<name>/`:

```
character.json   portrait.png   portrait-mask.npz   drive.png
outfits/<id>/    the same for other clothes, and lines/ in them
lines/<lang>/<name>/     finished sentences: voice.wav, line.json, cut/
instructions/    what the text model made of the instruction (so that no card has to read it again)
trained/         your own trained parts, if you have any
```

## 3. The card

Any machine with an NVIDIA card will do; `news/cloud` rents them for you at two providers. By hand, at any provider:

1. Rent Linux (x86_64) with an NVIDIA card of 24 GB or more and its driver. For the **first** start it needs 120 GB of main memory, 60 GB on a disk that stays (`MODELS`) and 160 GB on a fast one (`SCRATCH`). Later 64 GB of memory should do and 60 GB of `SCRATCH`.
2. Copy `news/presenter/gpu/` there and run `MODELS=/disk/that/stays SCRATCH=/fast/disk bash gpu/setup.sh`. It installs Python 3.11 with fixed versions (`gpu/requirements.txt`), downloads the open models from their makers (95 GB) and writes a ready-made pack (56 GB). About 30 to 60 minutes, once. Every model file is fixed to one version, and its size and sha256 are checked before anything opens it. Another file is deleted and the start stops. The list stands in `gpu/official.py`.
3. For every order: copy the folder of orders there, `MODELS=... SCRATCH=... bash gpu/start.sh orders clips`, copy the folder `clips` back. A stopped run goes on where it was.
4. **Switch the machine off.** The most expensive minutes are the forgotten ones.

**The versions.** The packages that make the pictures (torch 2.4.1, diffusers, transformers, xformers, flash-attn) are old on purpose: every clip was measured with them, and nobody has compared newer ones on a card. Security scanners name known weaknesses in them, most of all in `torch.load`. They need a prepared model file or a program that reads the internet. Here only the makers' model files and files that this program wrote itself are opened, and after the downloads the model libraries work offline. So never open model files or trained parts of strangers with this Python, and run nothing else on that machine. Everything around them (Python, pillow, certifi and other helpers) was renewed on 27 December 2026. That was tried without a card: the programs import with the processor build of torch and with stand-ins for xformers and flash-attn, and reading a picture, reading a voice and writing a clip give the same numbers as before. The packages for the card itself and the cut-out model were not loaded, and no clip has been made with this list yet. So make one short clip first and look at it.

| Card | one piece (2.9 s) | start | our price | a piece costs |
|---|---|---|---|---|
| A10, 24 GB | 231 s | 100 s | 4.90 $/h | 0.32 $ |
| A100, 80 GB | 78 s | 270 s | 4.45 $/h | 0.10 $ |
| H100, 80 GB | 40 to 49 s | 200 s | 7.00 $/h | 0.08 to 0.10 $ |

Measured in December 2026 with 816 x 624 and 4 steps. A film with the presenter for 40 percent of two minutes is about 20 pieces: 2 dollars on a big card.

## 4. One film

`news/tools/begin_film.py` chooses when the presenter is seen and calls `make.py new`. By hand it is:

```bash
M=news/presenter/make.py; W=news/work/clips/today/robotsen
python3 $M new robotsen voice.wav moments.json $W --outfit navy-blazer      # free
python3 $M order $W news/work/orders-today                                  # free: pieces, minutes, dollars
bash gpu/start.sh orders-today clips-today                                  # on the card: this costs money
python3 $M take news/work/clips-today $W
python3 news/presenter/works.py film w1 $W:my-film:en                       # lips, check, cut-out, into the film
python3 news/presenter/works.py look w1 my-film en                          # and look
```

Order several films, languages and outfits in one go: starting costs as much as five pieces. Then read `$W/judge.txt` and look at `$W/mouths.jpg`. For weak clips: `takes.py weak`, the card once more, `takes.py choose`.

**The money.** 2.92 s of speech are one piece, 3.0 s are two. Cut the moments for that. Begin every clip 12 pictures before it is seen: the model always blinks in its first 5 pictures.

## 5. The settings, and why

They stand in `character.example.json`; your `character.json` wins. Found with many blind comparisons of one face, so they are a good beginning, not a law.

| Setting | Value | What we saw |
|---|---|---|
| `size` | 816 x 624 | 1088 px costs more than twice as much and was judged worse; 736 px is softer |
| `steps` | 4 | with the lightx2v LoRA; the model as its makers give it needs 40 |
| `shift` | 1.5 | 2.0 at this size brought wide smiles |
| `k` | 0.8 | how strongly the voice moves the face. 1.0 gave teeth like a comb |
| `instruction` | `calm` | "reads the evening news, almost without opening the mouth" took away the grin. Name only what shall be there |
| `audio_scale` | 1.0 | more would need a second model call at every step, twice the price; `k` does the same for free |
| `soften` | 0.26 / 0.30 | the few very wide mouths are made smaller after the cut-out |
| `seeds` | 42, 7, 43 ... | a seed changes expression and blinks, not the faults of a sentence |

## 6. The sentence at the end of every video

"Thank you for subscribing to Your Channel!" It is seen a thousand times, so it is worth an hour once. It is made once in every outfit and language and then costs nothing: no voice, no card. Three to six seconds are enough. Name it `<lang>/thanks` (`en/thanks`): `record` then leaves this sentence out of every new recording, `begin` lays the line into every film (`"ending"` in story.json asks for another one) and puts the cards with your accounts over it. The words come from `news/tools/story.py`; words of your own: `"thanks"` in `news/config.json`.

The commands stand at the top of `ending.py`; this is the way that worked, in the order in which we found it:

1. **Record it well.** One take of the voice for all outfits. What the viewer hears is never changed afterwards.
2. **See which sound stays open.** Six seeds, `works.py lips`, `ending.py mouths` around every m, b, p. When a sound is open in *all* seeds, no other seed will help: the model does not hear it. In our sentence it was the soft second b of "subscribe".
3. **Close it by hand, or give the model a clearer sound.** `lips/lipclose.py strip` shows the mouth round one second and the loudness under it: a short dip is where the lips touch, and `works.py lips <work> --sure <id>:<second>` closes them there. That was enough for "subscribing". When it is not, `ending.py ear` lays the release of a clearly spoken b of the same voice over the soft one, at exactly the same moment, only for the model's ear. When a whole word is mumbled, `ending.py ear-word` lays a clear one over it, sound by sound: s, u, b, s, k, r, i, b, each stretched to the time it has in the recording. Stretching the word as a whole did not work.
4. **Silence in front.** `ending.py lead` gives 0.4 s: the lips can close before the first sound. If they still begin open, a short closed "mm" right before it (`ending.py ear-hum`).
5. **Two to six seeds in one outfit**, `ending.py leadoff` (the silence away, the original voice back), then the lips timed, closed and judged *with the original voice*.
6. **Blind judges.** `ending.py sheets` puts letters instead of names. Numbers choose the three best, people choose the one. Calm brows, a moderate mouth and open eyes in the last picture won over "livelier": our livelier takes had a worried brow, or closed eyes at the end.
7. **Then every outfit** with the same voice, two or more seeds each. A seed that is best in one outfit is not the best in another.
8. `ending.py finish` takes a clip only when every closing sound is closed. `ending.py ready` shows every outfit and language, and what is missing. A fault that somebody sees later: `ending.py no <outfit> <lang>/thanks "<why>"`, and no film uses it.

**You have a longer last sentence already**, and the thank-you stands at its end? `ending.py short` cuts it out for every outfit: voice, words, clip and pictures together, without a recording and without a card.

**An outfit a day.** `"outfits"` in `news/config.json` is a list, `"first_day"` the day on which the first one is worn; after the last one it begins again. An outfit whose last clip is not finished is jumped over, so make the clip a day before: two short clips a language can go behind the works of a story on the same card. `news/tools/outfit_of_day.py --list` shows the next days. Without `"first_day"` the first outfit is the usual one, as before.

**From before.** A story whose last scene still says "Subscribe to ..." (marker `{sub}`, no `{end}`) keeps looking for the line `subscribe`, and the older way to write the accounts, `{"linkedin": "yourname", "instagram": "yourname"}`, still works. A finished line called `subscribe` stays usable for new stories too: `"ending": "subscribe"` in story.json, with its words in the last scene.

## 7. What is not solved

- The face is good, not perfect: a slightly worried brow, now and then bright teeth in a wide "ee". A head that moves less than a real one.
- Hair that falls on the shoulders, fair hair on a light wall, glasses and hands were not tried by us.
- `lips/lipjudge.py` hears English a little better than other languages.
- A clip of a person who is not you is not only a legal question. Do not make it.

## Projects and licences

Nothing of them lies in this repository; every program downloads or installs them from their own place, and you accept their terms there.

| Project | What for | Licence |
|---|---|---|
| [InfiniteTalk](https://github.com/MeiGen-AI/InfiniteTalk), MeiGen-AI, code and weights | the talking face | Apache-2.0 |
| [Wan 2.1 I2V 14B 480P](https://huggingface.co/Wan-AI/Wan2.1-I2V-14B-480P) | the video model under it | Apache-2.0 |
| [lightx2v LoRA](https://huggingface.co/Kijai/WanVideo_comfy) | 4 steps instead of 40 | Apache-2.0 |
| [chinese-wav2vec2-base](https://huggingface.co/TencentGameMate/chinese-wav2vec2-base) | the model's ear (it hears every language) | MIT |
| [BiRefNet](https://huggingface.co/ZhengPeng7/BiRefNet) | the mask of every clip | MIT |
| [MODNet](https://github.com/ZHKKKe/MODNet) | the outline of a portrait | Apache-2.0 |
| [MediaPipe](https://github.com/google-ai-edge/mediapipe) Face Landmarker | points on a face | Apache-2.0 |
| [syncnet_python](https://github.com/joonson/syncnet_python); SyncNet and S3FD weights from [VGG, Oxford](https://www.robots.ox.ac.uk/~vgg/software/lipsync/) | do lips and sound belong together | code MIT; the weights' page names no licence: read it, for more than research ask them |
| [wav2vec2-lv-60-espeak-cv-ft](https://huggingface.co/facebook/wav2vec2-lv-60-espeak-cv-ft) | which sound is heard when | Apache-2.0 |
| [SFace](https://github.com/opencv/opencv_zoo) | is it still the same face | Apache-2.0 |
| [SimpleTuner](https://github.com/bghira/SimpleTuner) | the training, installed as a program | AGPL-3.0 |

The licences are as we knew them in December 2026. Look before you use something for money.
