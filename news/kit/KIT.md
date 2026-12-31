# The film kit: a film is data, one engine draws it in English and Telugu

`K` = `npm run news -- kit <workshop>`, run in the repository's folder, such as `npm run news -- kit w1 plan my-film en`. A workshop is a folder `news/work/<workshop>`; a new name makes a new one, with its settings (`kit.local.json`). `D` = its data folder, `news/work/<workshop>/data`. A film is `D/<film>/film.json`; everything of a language is in `D/<film>/en` and `/te`. (`K` is short for `node news/kit/kit.mjs` with `KIT_CONFIG` set to the workshop's settings.)

New here? `npm run news -- example` first: a small finished film. Then read `news/example/film.json`: about twenty lines, one for each picture. Everything below explains what else such a line can say.

**The words used here.** *Plate*: the photograph (or real video, page, drawing) of a shot. *Crop*: which part of it is seen. *Cue*: a mark in the narration, `{db}database`; every picture begins on one. *Closer shot*: the same picture again, clearly larger (`"closer": true`). *Presenter*: the person on the screen, you. *Moment* or *block*: a time in which they are seen. *Seam*: the soft dark edge between the picture above and the presenter below. *px of the stage*: the film is 1080 x 1920, drawn twice as large for delivery.

## The way of a film
1. `K photos woman phone night` finds photographs. `K types` lists every shot type, screen and action with its fields. Write `film.json`.
2. `K plan <film> en` and `te`, a third of a second each: every frame is set, and it says in plain words what to change. No voice yet? The times come from the text.
3. `K stills <film> en <shot, scene or all>`, then look at the sheet. `K check <film> en`: zones, the presenter, captions, texts, tags, printed labels, photographs, measured in the browser. Only shots that changed are measured again (`--again`: all). Stills and checks take turns, two at a time on one computer. Read the plan's **notes** too: a quiz without its answer, a closer shot nobody sees, a caption rule that never meets a word are notes, not problems.
4. Voice there: `K words <film> te --take <folder with voice.wav, timing.json, script.json>`, plan, look and check again; `K captions <film> te` shows every caption large. The sound makes itself ("Voice, sound and captions" below).
5. `K render <film> en` (only what changed is drawn), `K render <film> en hook shop --excerpt` some scenes with their sound, `--uhd` the same in 2160x3840 (deliver every film in both), `--half` for a fast look.

## film.json
Top: `film` (the same as the folder's name, else every command stops), `version` (write `2` in every new film: today's rules for a closer shot after a lean, for `{"box"}` and for real pieces; a film without it is planned as it always was), `title`, `gold` (the one value highlighted everywhere, "42"), `clock` ("Tue 22 Dec 10:14"), `captions`, `music` (a quiet bed, "News: music"), `share` (`40`: the daily films, the presenter on the screen for 40 percent of the time), `form` (`"reel"`: look B, the usual one, a section of its own; left away: look A; `"split"`: an older form), `upper` (`60`: in look B the story has the upper 60 percent of the screen while the presenter is there, and the pace is slow), `scenes`.
`captions.<lang>`: `write` {"forty two": "42"} (spoken: written), `tone` {"Nope.": "danger", "Click!": "success"} (the pill's colour), `breakBefore` [words that begin a new line], `keep` ["Your Channel"]: these words stand on one card, in looks B and "split"; the line shrinks for them if it has to.
A scene: `id`, `narration` per language with `{cue}` marks and `[tone]` tags, `shots`, `moments`.

**Only cues, never numbers.** A cue stands before the word that means the thing, in every language: `{db}database`. Moving or adding a marker never changes the voice. In Telugu words come in another order: the planner sorts the shots by their cues. Where picture and word would part, name a cue per language: `"at": {"en": "sub", "te": "dont"}` for a shot, an action or its `until`; one language alone, `{"te": "dont"}`: only there.

| Field of a shot | Meaning |
|---|---|
| `at` | the cue it cuts in on (2 frames before the word). The first shot of a scene: `"@start"` |
| `after` | 1 to 30: cut that many frames after the cue instead (into a pause, where no word is). On a scene's first shot (`"at": "@start"`) the whole scene cuts in that much later: for eyes that are still closed; a big line has its first word all the same. A piece of our effects: -40 to 60, see "Pieces of our own effects" |
| `use` | the shot type |
| `plate` | the photograph |
| `crop` | `wide` the room, `mid`, `screen` (usual), `line` one part of the screen, a framing by eye of that photograph (`box` on `server`), or `{"part": "ai"}`, `{"box": [x, y, w, h]}`, `{"focus": [x, y], "zoom": 1.3}` in the photograph's px (zoom 1 = its width fills the screen), or `{"above": "screen"}`: as that framing is above the presenter's head |
| `move` | slow camera: `in` (usual), `out`, `reveal`, `truck`, `hold` |
| `enter` | `cut` (usual), `whip`, `flash`. Whips are for a change of place, at most 4 a film |
| `screen` | `{"app": ..., its fields}`; two laptops: `screens: {"silver": {...}, "black": {...}}` |
| `print` | words on blank paper of the photograph: `{"label": ["ORDER", "42"]}` |
| `do` | up to 4 actions (24 on a piece of our effects) `{"at": cue, "act": name, its arguments}`. `after`: -12 to 20 frames after the cue. `until`: the cue (or `@end`) at which it is finished; the cue of the next cut means until the cut. `"at": "@start", "after": -12`: it has happened before the shot begins (a stamp that is on the parcel already). `on`: which of two screens. Numbers (`row`, `line`, `card`, `box` ...) count from 1 and have to exist |
| `about` | the idea on screen in a few plain words (needed; a reader checks it against the spoken words) |
| `closer` | `true`: the same photograph, clearly closer (1.15 times at least, else the plan says so and names parts that are), going on where the shot before it is. It has its `plate`, `screen` and past actions already: write only what is new |
| `optional` | dropped first when a language has no time for it |
| `keep` | what must stay readable, for the check: a part of the screen, `"screen"`, a box in the photograph's px, `"none"`. Usual: the screen, or the part of a `line` crop; nothing on photographs without one clear subject (`switch_cables`, `servers3` `names` and `boxes`: their entry says `open`) |
| `id` | only to call a shot by a name; letters first, once in the film, no scene's or moment's name |

**What an action brings is not there before it; everything else is there from the start.** `{"ai": "Yes."}` with a `reply` action streams at that cue; without one it stands there already. Several of a kind: the last ones wait, in order.

**The presenter's moments**: `{"id": "M3", "from": cue, "to": cue or "@end", "line": a finished sentence, optional}`. Start a shot at both cues; where a language needs its own: `"to": {"en": "@end", "te": "tell"}`; a moment whose `from` and `to` name one language exists only in it. About eight a film, 40 to 87 frames each (over 87 costs two GPU pieces). In them the subject is framed above the presenter's head by itself: use `screen` or `line`, not `wide`. `D/<film>/<lang>/moments.json` is the list for the presenter: frames and words with times. Their pictures: `host/M3/f-0000.webp` ... and `host/host.json` `{"M3": {"frames": 83, "version": 1, "canvas": [1200, 1290]}}`; until then a grey figure stands there. Clips cut from the raw voice: add `"clip"`, the raw frame of their first picture; the edges may hold a picture for 5 frames. Where a finished sentence was laid into the voice, `words.json` says so: `"moved": [{"at": raw frame, "by": frames}]`.

### A whole film (one scene)
```json
{"film": "example", "gold": "42", "clock": "Tue 22 Dec 10:14",
 "captions": {"en": {"write": {"forty two": "42"}, "tone": {"shipped": "success"}}, "te": {"write": {"forty two": "42"}}},
 "scenes": [{"id": "ask",
  "narration": {
   "en": "[curious] So you {type}type: {q}where is order forty two? {app}The app {wants}wants to look it up. {check}Check it. {yes}Say yes. {srv}Your server {looks}looks in the {found}database. {back}And {reply}there it is: shipped yesterday. [pause] {trust}Would you trust that?",
   "te": "[curious] మీరు {type}type చేస్తారు: {q}order forty two ఎక్కడ? {app}App {wants}వెతకాలి అంటోంది. {check}చూడండి. {yes}Yes అనండి. {srv}మీ server {looks}database లో {found}చూస్తుంది. {back}ఇదిగో {reply}సమాధానం: నిన్నే ship అయింది! [pause] {trust}మీరు నమ్ముతారా?"},
  "shots": [
   {"at": "@start", "use": "laptop", "plate": "type_a", "about": "you type the question", "keep": "box",
    "screen": {"app": "chat", "talk": [{"you": "Where is order 42?"}]}, "do": [{"at": "type", "act": "type"}]},
   {"at": "q", "closer": true, "optional": true, "crop": "line", "keep": "box", "about": "the question in the box"},
   {"at": "app", "use": "laptop", "plate": "screen", "about": "the app asks for permission",
    "screen": {"app": "chat", "talk": [{"you": "Where is order 42?"}, {"call": "find_order 42"}],
               "ask": {"title": "Run find_order?", "line": "order_number: 42", "note": "Reads your orders.\nChanges nothing."}},
    "do": [{"at": "app", "act": "call"}, {"at": "wants", "act": "ask", "after": 4}]},
   {"at": "check", "closer": true, "optional": true, "about": "read it before you say yes", "do": [{"at": "yes", "act": "press", "after": 6}]},
   {"at": "srv", "use": "terminal", "plate": "server", "enter": "whip", "about": "the server looks it up",
    "screen": {"app": "terminal", "lines": [{"text": "[key:find_order] 42", "size": "big", "note": "tools/call"},
               {"text": "[word:SELECT] status", "size": "wide", "under": "FROM orders WHERE order_number = 42"}, {"text": "1 row  [ok:shipped]", "size": "big"}]},
    "do": [{"at": "srv", "act": "print"}, {"at": "looks", "act": "print"}, {"at": "found", "act": "print", "after": 6}]},
   {"at": "back", "use": "laptop", "plate": "hands", "about": "the answer",
    "screen": {"app": "chat", "talk": [{"you": "Where is order 42?"}, {"ai": "Order 42 shipped yesterday.", "used": "used find_order"}]},
    "do": [{"at": "back", "act": "think"}, {"at": "reply", "act": "reply"}]},
   {"at": "trust", "closer": true, "crop": "line", "about": "would you trust it?", "do": [{"at": "trust", "act": "light", "part": "ai", "after": 20}]}],
  "moments": [{"id": "M1", "from": "trust", "to": "@end"}]}]}
```
Whole films as data, both languages, one shot a line: `news/example/film.json` (26 s, with the presenter) and `news/kit/fixtures/what-is-mcp/film.json` (three minutes, 146 shots). Copy a scene from them.

### What the planner holds you to
A shot lasts 16 to 90 frames (about 2 s is right; a `map` up to 210); something changes at least every 75; texts are finished before their picture ends; a too short shot starts up to 6 frames earlier, else an `optional` one goes, else it is an error. In a whole film a photograph fills 12% at most. The same photograph and crop comes 4 times at most; one with a live screen, which shows something else every time, in one shot of ten. Never twice in a row without `closer` (over the edge of two scenes: with another crop), except one video that goes on without a gap ("Pieces of our own effects").
**The loop.** The film ends on its own first picture: last shot on the same photograph and software, one step earlier (the question is typed: `{"at": "it", "act": "type", "from": 13, "until": "@end"}`), and `{"at": "it", "act": "lean", "to": {"above": "screen"}, "until": "@end"}` when the first shot belongs to a moment.
On screens: short English labels, plain Latin letters, made-up apps and names, `.example` addresses. Nothing important right of x 940 below y 950, or below y 1600.

## Shot types and screens (`K types` has every argument)
| `use` | Photographs | Own actions |
|---|---|---|
| `laptop` | `desk` whole desk with printer, `screen` only the screen, `hands` hand on the trackpad (follows `point`), `type_a` typing hands (needed for `type`; only the lower half of the screen matters), `desk2` two laptops | `printer` |
| `phone` | `phone` lies on the desk, `customer_type` typing thumbs, `customer` held; crop `chat` on `phone` | `buzz` |
| `terminal` | `server` (crop `box`: the box below), `servers3`, `server_cage`: see "The machines" | `arrive` `leave` `wave` `boot` `down` `reach` |
| `monitor` | `racks`, `model_bay`: the AI model, see "The machines" | `arrive` `leave` `work` |
| `photo` | any: plugs, cables, buildings, people | |
| `clip` `picture` `post` | real videos, photographs, pages of others, `"film.id"`: see "Real videos, photographs and posts" | `ring` `arrow` `light` `mark` `name` `off` `play` `slow` `freeze` `wipe` `next` `count` `share` |
| `dive` | `desk` (into the glass, out at the router), `cable_out` (into the hole in the wall) | `into` `out` |
| `plugin` | `usbc` (a hand, a phone; screen `battery`), `conn_laptop` (a hand-made adapter; print `tag`) | `plugin` |
In every shot: `only` {part} (everything but one part of the screen goes dark), `lean` {to: crop}, `shake`, `flash`, `lamp`, `glow` {spot}, `run` {path}, `dark`, `piece` {piece, by}, `swap` {piece}. Spots, paths, pieces and papers: `K photos <name>`.

| `app` | Fields | Actions |
|---|---|---|
| `chat` | `talk` [you, ai (+used), call (+tag, allowed), result, card], or `board`; over it `servers` or `ask`; `name`, `dark`, `hello`, `box` | `type` `send` `think` `reply` `call` `allow` `leave` `result` `card` `light` `focus` `point` `ask` `press` `open` `paste` `add` `connect` `rows` `grow` `date` `wake` |
| `messages` | `who`, `talk` [me, them], `keyboard`, `color` | `wake` `open` `type` `send` `think` `reply` `read` |
| `terminal` | `lines` (`"$ cmd"`, `[key:a] [dim:b] [ok:c] [bad:d] [word:e]`, or {text, size, note, under}), `tab`, `bottom` | `print` `type` `light` `wake` |
| `model` | `view: "name"`, or `in`, `out`, or a page: `rows` or `tool`, `out`, `args`, `note`; `title`, `place`, `round` | `wake` `dock` `read` `think` `write` `args` `note` `miss` `light` |
| `battery` | `low` ("2%"), `word` ("charging"): a phone that is plugged in | `wake` `charge` `pulse` |
| `cinema` | `cards` [{lines, by}], `off`, `sign`, `name`, `length`, `time`, `playing`, `hidden`, `veil`, `clear`: a film that plays, see "A film on a screen" | `play` `pause` `wake` `off` `sign` `next` `hide` `show` `write` `alarm` |
Also: chat `code` {file, lines, suggest} with the act `suggest`: an app for code, its file at the left (`desk2` black); `type` with `upto`: it stops after that many letters; list `alarm` with `note`: the small line it shows then; `phone_raw` with `"finger": "waits"`: the finger is there from the start (`"waits, stays"`: and does not leave); `tag` {to: 6, until}: counts evenly; model `think` without `write`: it has not written yet; model with `tool`: `light` {row: 2}; print lines `"size": "huge"` for one word alone.
chat with `color` ("#C7476B") and `icon`: an app that is neither of the two; on an upright phone every chat has a phone's status bar and header, its Servers card at the top, and a row that `connect` brings; `sleep`: the screen goes dark.
**Light answers by itself**: Yes, a result, the green card, `done` turn the keys green; `notice`, `break`, `alarm` red; a line or a light that lands washes the rack under a server's screen; `wave` and `boot` keep the lamps bright for 13 frames; `leave` on `desk` flies to the router and lights it. Nothing to write.
Typing hands: `type_a` close, `hands` from further away. Chat, list, cards, editor and form on a phone draw themselves twice as large.
Framings chosen by eye: `sources3` `socket`, `servers3` `names`, `desk2` `black`, `rack_tools` `screen` `tags`; the parcel whole: `{"box": [197, 839, 1118, 950]}`.
Parts for `crop`, `keep`, `point`, `light`: chat `you1 ai1 call1 result1 card1` (without number: the last), `tag box button title count rows servers row1 ask yes no header`; messages `m1 last talk box banner top`; terminal `line1`; model `in out panels`. With two laptops: `silver.servers`.

## The desk: laptops, code, cards, labels
Whole examples: `examples/<name>.json` (copy to `D/ex-<name>/film.json` and draw it). Every argument: `K types`.

| Use it for | Data, one line |
|---|---|
| typing hands with any screen (chat, editor, terminal, form) | `{"use": "laptop", "plate": "type_a", "screen": {...}, "do": [{"at": "type", "act": "type"}]}` |
| the hand wakes the laptop | `"plate": "hands", "do": [{"at": "wake", "act": "touch"}, {"at": "wake", "act": "wake"}]` |
| two apps side by side | `"plate": "desk2", "crop": "wide", "screens": {"silver": {...}, "black": {..., "dark": true}}, "do": [{"at": "brk", "act": "notice", "on": "silver"}]`; closer: `"crop": {"part": "black.notice"}` |
| something broke (red bar, red light on the keys) | chat: `"notice": {"title": "Orders connector broke", "line": "cannot reach db.shop.example"}`, act `notice` |
| `editor`: code | `{"app": "editor", "files": [{"name": "orders-db.js", "lines": ["const db = connect(", "  \"new-db.shop.example\");"]}], "status": "2 of 6 broken", "tone": "bad"}`; acts `type` {line, insert: "new-"}, `pour`, `break` {line}, `light` {line, file: 2}, `status` {text, tone}. The lines are the code as it ends up: at most 10 of 34 letters; two files: 4 each |
| `editor`: files of a project | `"tree": [{"folder": "servers/", "files": ["orders-mcp.js"]}], "numbers": true`; acts `item`, `tick`, `strike`, `break` {item} |
| `list`: tools, permissions, settings | `{"app": "list", "title": "Tools from your server", "icon": "server", "rows": [{"name": "find_order", "note": "Use when someone asks", "icon": "search", "badge": "reads only", "tone": "good"}, {"name": "Refunds", "on": true}]}`; acts `row`, `light`, `toggle`, `alarm` {row, text: "not run"}, `leave` |
| `cards`: 2 to 4 choices or files | `{"app": "cards", "title": "Pick one", "cards": [{"title": "Radio", "icon": "radio"}, ...]}`; acts `card`, `pick`, `out`, `stamp` {card, text, tone} |
| `form`: sign in, order, refund | `{"app": "form", "title": "Sign in", "fields": [{"label": "Email", "value": "you@shop.example"}, {"label": "Password", "value": "secret", "secret": true}], "button": "Sign in", "done": {"title": "Welcome"}}`; acts `type`, `press`, `done` |
| `card`: a printed card in a hand | `{"use": "card", "plate": "card_hand", "lines": ["find_order", "---", "Use when someone asks"], "next": [...], "do": [{"at": "@start", "act": "bring"}, {"at": "when", "act": "light", "line": 3}]}`; acts also `swap` (to `next`), `sign` {text}, `stamp` {text, tone: "bad"}, `away` |
| `printer`: a label, a bill | `{"use": "printer", "plate": "printer", "lines": ["ORDER 42", "---", {"text": "database", "right": "3 ms"}], "do": [{"at": "bill", "act": "feed", "to": 1}, {"at": "db", "act": "feed"}]}`; acts also `mark` {line}, `snip` |
| a drawer of chargers | `{"use": "photo", "plate": "chargers", "crop": "mid", "keep": "none", "do": [{"at": "drawer", "act": "piece", "piece": "bunch", "by": [0, -30], "rot": -0.8}]}`; crops `round`, `flat` |
| an address on a sealed letter | `{"use": "photo", "plate": "sealed_envelope", "crop": "screen", "print": {"address": "TO 203.0.113.8"}}` |
| a developer at night | `"use": "laptop", "plate": "developer_monitors"`, crops `wide` `mid` `screen`; at most 3 short lines on its screen. `developer_monitors_2`: only crop `screen` |

Print lines (card, printer): the first is big; `"---"` a rule; `{"text", "size": "big|mid|small", "code": true, "right": "2.0 s"}`; `{"boxes": [1, 10]}`. Lines are counted with their rules.
`enlarge` in a photograph's entry is the largest crop zoom that stays sharp in the 1080 film (`hd`) and in 4K (`uhd`).

## Voice, sound and captions
- **`K words <film> <lang>`** alone estimates from the text. `--take <folder>` makes `words.json` and `voice.wav` from a recording: every word start is found in the sound (`audio/align.py`; measured against a table made by hand: 2 ms off on average, ten of 517 words more than 50 ms). It says when the text of film.json is not what was recorded; only markers may be added. A film with some of the scenes gets only those. `K new <film> --script <story.json>` begins a film.json with the narrations.
- **Finished sentences.** A moment with `"line": "tap-subscribe"` (or `{"en": ..., "te": ...}`) gets the voice and the pictures of `<config lines>/<lang>/<name>`. `words` finds the sentence in the narration (it has to say it word for word), lays its voice in at the level of the recording around it, moves everything after it by whole frames and writes `lines` and `moved`. The moment runs from the sentence's first word to the next cut after it. If the sentence is not there yet, `words` says so and the narration's own reading stays: run it again later.
- **Sound.** Actions bring their own. An author adds only what is heard: `{"at": cue, "act": "sound", "name": "riser@-22", "until": cue}`, `{"act": "hush", "db": -16, "until": cue}` (the room goes quiet), `{"act": "stop"}` (everything stops for 11 frames). `until` may lie after the shot, inside the scene. The room's tone comes from the photograph's name (`core/sounds.ts`) or from `room` in its entry: desk, home, street, hub, server, datahall, cage. `K mix <film> <lang>` (render does it when something changed; about 2 minutes for 3) writes `mix.wav` and `mix.json`, and names every sound that is loud under the voice. In a film with `"upper": 60` or with pieces of our effects everything steps back under the voice by itself. `piano_note`: five in a row go up, for things that light up one after the other (with `"upper": 60` the mix keeps only one sound in 0.95 s: put such notes a second apart, or take one). Without a voice there is no mix.
- **Recorded sounds.** 28 names (`K sounds` marks them RECORDED) are made of real recordings: `steel_slam`, `steel_open`, `rubble`, `rumble`, `stone_hit`, `boom`, `riser_big`, `siren`, `lamp_on`, `lamp_off`, `breaker`, `electric`, `engine_start`, `paper_fly`, `page_flip`, `stamp_hit`, `glass_break`, `metal_rattle`, `gold_clank`, `mask_breath`, `wind_storm`, `thunder`, `ball_bounce`, `bed_drop`, `door_knock`, `heartbeat`, `swish`, `whip_big`. `npm run news -- sounds` fetches the recordings once (67 MB, all CC0, from opengameart.org; it reads the licence on every page) and makes the sounds in `news/work/sounds`; who recorded them: `audio/sounds/CREDITS.md`. Until then a calculated sound of the same kind stands in for each, and the mix says so. Write them like any other sound, on the picture on which the thing is SEEN: their hit or loudest moment falls on it, so a riser begins 1.5 s before and ends there. The second stone in a film is another take, or a little higher or lower. `until` cuts one short.
- **Captions** need no work. One line, 78 px, smaller only when it has to be; Telugu in Anek Telugu 800, the sister of the English face, with a taller pill for its signs. `write` for numbers, `tone` for a shout. A Telugu ending written apart (`database {..}కి`) stays with its word when there is room. `K captions <film> <lang>` draws them all on sheets, needs no shots, and measures the ink of every word against its pill and band; `--presenter` on the chest.
- **The presenter's layer.** `K host <film> <lang>` says for every moment what is there and what is missing. `moments.json` beside `voice.wav` is what the presenter's `make.py new` takes. Pictures from it: `<film>/<lang>/host`. Pictures cut from the raw voice under other names: `K host <film> te --from <folder> --prefix mt --clips <pieces.json>`.

## The world, phones, and drawings of time and networks
One example of each: `examples/<name>.json` (a film of its own). Drawings fit themselves to a phone (upright) or a laptop and a monitor (wide); `"dark": true` for a monitor in a dark hall. Crop `{"part": "all"}` shows a drawing whole, `"line"` its heart.

| `use` | What it is | Own actions |
|---|---|---|
| `world` (`photo` is the same) | any photograph outside: people, cafe, bus stop, crowd, queue, watch, hourglass, towers, city, highway, fibers, buildings. City lights, traffic, rain, sand, a tower's lamp and the watch move by themselves (`"still": true` stops it) | `signal` {from, to} radio rings, `send` {from, to or path, chip} a message flies, `stream` {path} many lights, `burst` fiber tips fire, `ping` the phone lights the face, `spot` {spot} all else goes dark, `tag` {spot, text} (it goes to another side by itself when it would leave the picture; `check` names one that still touches caption, face or edge), `race` the watch's hand |
| `phone` | `phone_raw`: a finger comes by itself and taps what `press`, `pick` or `send` touch (`"finger": "stays"`); `phone` buzzes, `customer_type` types, `customer` is held | `buzz` |
| `next` | the parcel of the next video on the belt: `title` | `roll` `leave` `reveal` `scan` |
| `map` | a flight over real satellite pictures: see "The map" | `fly` `light` `also` `pin` `name` `ring` `words` `route` `day` |

`{"use": "world", "plate": "phone_to_tower", "about": "...", "do": [{"at": "flies", "act": "signal", "from": "phone", "to": "antenna"}, {"at": "ask", "act": "send", "from": "phone", "to": "antenna", "chip": "order 42?"}]}`

| `app` | Example | Actions |
|---|---|---|
| `clock` stopwatch, countdown, limit | `{"title": "ORDER 42", "to": 2}` ; down: `"from": 3, "to": 0` | `run` (until a cue, also through a closer shot) `alarm` {text} `pulse` |
| `timebar` who used the time; `"view": "compare"`: several times at one scale | `{"title": "Where did they go?", "total": "2.0 s", "parts": [{"name": "AI model", "s": 1.6, "tone": "violet"}, {"name": "Trips", "s": 0.4, "tone": "cyan"}]}` | `total` `split` `part` `light` {part} |
| `wave` height and timing carry bits | `{"title": "Radio wave", "bits": "10 01 11 00"}` | `run` `taller` `later` `bits` `noise` |
| `bits` letters, numbers, bits; or `words` as numbers that are multiplied | `{"text": "H"}`, `{"words": ["Where", "is", "order", "42"]}` | `word` `numbers` `bits` `send` `multiply` {text} |
| `cipher` a message that is locked; address stays readable | `{"text": "Where is order 42?", "address": "your-ai.example"}` | `lock` `read` `refuse` {text} `unlock` |
| `listen` the stranger's screen (`cafe_stranger`) | `{"from": ["phone", "tablet"]}` | `catch` `try` `fail` {text} `busted` {text} |
| `suspects` list with stamps | `{"title": "Who took 2 seconds?", "rows": [{"name": "Radio", "note": "0.03 s"}, {"name": "AI model"}]}` | `row` `stamp` {row, text} `light` {row} |
| `guess` cards with a countdown; `answer` needs its action: `{"at": "its", "act": "answer", "after": -12}` | `{"ask": "How many refunds?", "options": ["One", "Two"], "answer": 2}` | `option` `run` `pick` {n} `answer` |
| `channel` portrait, name, Subscribe; from the config | `{}` or `{"next": "Inside the hardware"}` | `press` `next` `grow` |
| `pay` one request, one button | `{"title": "Refund the scarf?", "amount": "$24", "button": "Yes, refund", "id": "ID r7"}` | `press` `wait` `done` {text} `fail` {text} `id` |
| `comments` a laptop has room for three; `"tone": "danger"`: a red one | `{"ask": "Ever tapped Pay twice?", "list": [{"name": "Meera", "text": "Twice.", "likes": 214}], "mine": "..."}` | `light` `comment` `type` `send` |

On a laptop `timebar`, `suspects` and `comments` are a page of an app: mark, `name` (default "Shop Assistant", "Comments") and clock; `"dark": true` has no bar.

Parts: `ring` clock, `bar rows part1` timebar, `wave bits`, `card text address` cipher, `rows row1` suspects, `cards option1 ask` guess, `card button face` channel, `card button` pay, `ask box top c1` comments, `rows signal` listen; nearly all have `all`.
Points, paths and close framings (`near`, `watch`) of these photographs: `K photos <name>`. `core` is the heart of a picture (face and phone, the tower's head): its framings are built round it and `check` measures it. Above the presenter everything fits but `hourglass` and `fiber_worker`. The phone in `customer` is taller than the subject area: name a part (`{"part": "card"}`). How far each may be enlarged is its `enlarge`: 1216 px wide ones fill the screen sharply in 1080 and are a little soft in 4K; the `_2` set (1024 px) is for 1080, its empty upper half is for the presenter or a drawing.

## The machines: model, servers, database, locks, cables, chips
Whole examples: `examples/{monitor,terminal,cage,lock,cable,hardware,keys}.json`. Every argument: `K types`.

| `use` | Photographs | Data, one line |
|---|---|---|
| `monitor`: the model at work | `racks`, `model_bay` | `"screen": {"app": "model", "rows": [["question", "Where is order 42?"], {"tool": "find_order", "text": "Use when someone asks"}], "out": "find_order", "args": "{\"order_number\": \"42\"}", "note": "just text"}, "do": [{"at": "reads", "act": "read", "until": "then"}, {"at": "then", "act": "think"}, {"at": "writes", "act": "write"}, {"at": "with", "act": "args"}]`. One tool: `"tool": {"name", "when", "needs"}`, `read`, `miss`. `work`: the hall works hard |
| `terminal`: servers | `server`, `servers3` (print `1` `2` `3`), `server_cage` (print `cage`) | `"do": [{"at": "one", "act": "boot", "box": 1}, {"at": "down", "act": "down", "box": 2}]`; `wave` {box}; `reach`: a light over the floor wakes the cage. Shows any screen |
| `cage`: databases | `cage_open` + `table`; `cage_locked`: print `sign`, `"inside": "42"`, `show`, `rattle`; `sources3`: print `near` `middle` `far` | `{"use": "cage", "plate": "sources3", "crop": "wide", "keep": "none", "print": {"near": ["YOUR DATABASE", "db.shop.example"]}, "do": [{"at": "code", "act": "lit", "cage": "far"}, {"at": "code", "act": "connect", "cage": "far", "after": 6}, {"at": "move", "act": "move", "to": "new-db.shop.example"}, {"at": "broke", "act": "fail", "cage": "near"}]}` |
| `lock` | `lock_shut` (opens, crop `key`), `padlock_box` (HTTPS; never opens) | `{"use": "lock", "plate": "lock_shut", "print": {"brass": "DATABASE", "tag": ["DATABASE", "KEY"]}, "do": [{"at": "opens", "act": "open"}, {"at": "opens", "act": "lean", "to": "key", "after": 2}]}`; `rattle`, `swing`, `glint`, `light` |
| `cable`: ports and plugs (`light`: the plate with the name lights up with a gleam) | `port_out`, `port_in` (print `label` `flagLeft` `flagRight`; crop `label`) | `{"use": "cable", "plate": "port_out", "print": {"label": "MCP", "flagLeft": ["SHOP", "ASSISTANT"], "flagRight": ["CODE", "HELPER"]}, "do": [{"at": "way", "act": "near"}, {"at": "click", "act": "plug"}]}`; `link`; `pulse` {cable: "left"} |
| `cable`: tangle, torn out | `tangle6` (print by `chat_orders` ... `helper_code`), `snap_in` (print `left` `right`) | tags `["1", "CHAT", "ORDERS"]`; `tag` counts them, dark until then; `unplug`; `snap` with `"keep": "none"` |
| `cable`: light | `fiber_tips`, `switch_cables` (cables `blue1` `blue2` `blue3` `yellow`), `plug`, `cable_out` | `fibers`; `stream`, `pulse` {cable, color, back} |
| `hardware` | `dc_aisle_blue`, `dc_aisle_bright`, `gpu_tray`, `gpu_row`, `chip_macro` (crop `chip`), `phone_board` | `{"use": "hardware", "plate": "chip_macro", "crop": "chip", "print": {"lid": "x7#qK?9"}, "do": [{"at": "unlocks", "act": "work"}, {"at": "unlocks", "act": "turn", "to": "order 42"}]}`; `core` {n}, `light`; `run` {path: "racks"} on the aisles. Mostly `"keep": "none"` |

| `app` | One line | Actions |
|---|---|---|
| `table` | `{"app": "table", "name": "orders", "columns": ["order", "status"], "rows": [["41", "delivered"], ["42", "[ok:shipped]"]], "hide": 2, "note": "2 refunds"}` | `find` {row}, `known`, `add`, `refuse` {says}, `light` {row}, `note` |
| `traffic` | `{"app": "traffic", "title": "SALE DAY", "waiting": 1000, "copies": ["copy 1", "copy 2", "copy 3"]}` | `rush`, `add` {all}, `balance`, `share`, `fail` {copy} |
| `keys` | `{"app": "keys", "left": {"name": "Your phone", "secret": "6", "result": "8"}, "right": {"name": "Data center", "secret": "15", "result": "19"}, "key": "2"}`; on `desk2` each laptop with `"side"` | `secret`, `math`, `swap`, `never`, `key` |
| `certificate` | `{"app": "certificate", "name": "ai.example", "rows": [["signed by", "Trusty Root"]], "note": "prove it: 7K2-XQ9", "signed": "no private key", "verdict": "BUSTED"}`; without `signed` a signature is drawn | `show`, `check` {row, no}, `note`, `sign`, `pass`, `fail` |

**A server that gets help**, step by step (what no action brings is there from the start: `traffic` without `rush` is overloaded, without `add` all copies stand there; the plan notes it):
```json
{"at": "one", "use": "terminal", "plate": "server", "about": "one server, too many customers", "screen": {"app": "traffic", "title": "SALE DAY", "waiting": 1000, "copies": ["copy 1", "copy 2", "copy 3"]}, "do": [{"at": "sale", "act": "rush", "until": "slow"}, {"at": "copies", "act": "add", "all": true}]},
{"at": "balancer", "closer": true, "crop": {"part": "balancer"}, "about": "a load balancer in front", "do": [{"at": "balancer", "act": "balance"}, {"at": "shares", "act": "share"}]}
```
`YOUR SERVER` on the tape of `server` and the names on `servers3` show themselves only where they are clear of the caption and the channel's name.

**A light between two shots** (`monitor`, `terminal`, `cage`): `{"at": cue, "act": "arrive", "part": "line2", "from": "right", "color": "violet"}` lands after 8 frames, so what it brings has `"after": 8`; `"along": "cablePath"` (on `servers3` `"cable.1"`) comes by the cable; `leave` the other way; `chip`: a short text it carries. Another shot type gets it from `video/Flight.tsx`.
**How close.** `enlarge` in the plates file. The 1216 px photographs (names without `_2`) are for the whole screen: 0.9 stage px per photo px, 1.8 in 4K, so soft there. The `_2` ones are 1024 px, enlarged 1.25 at best, and their subject lies under the caption: only for a moment without one, or behind a drawing.

## A film on a screen: `cinema`
A film that plays on a wall screen (`lunch_hall`, `grandpa_hand`), a laptop or a phone, with `use` `laptop` or `phone`. Whole example, both languages: `examples/cinema.json`.
```json
{"at": "@start", "use": "laptop", "plate": "lunch_hall", "crop": "screen", "about": "the old name goes, the right one comes",
 "screen": {"app": "cinema", "length": "1:36", "time": "0:41", "playing": true,
            "cards": [{"lines": ["May your home", "be full of light"], "by": "Uncle Mohan, page 7"}, {"lines": ["Dear Priya", "and [[Ramesh]]"], "by": "Grandma, page 212"}]},
 "do": [{"at": "wish", "act": "next"}, {"at": "old", "act": "write", "word": "Ramesh", "to": "Ravi", "until": "new"}]}
```
- **A card**: one to three lines of large words, `by` a small line under them. `[[...]]` is gold, the film's gold value by itself. Words are as large as they fit; `plan` refuses what would be smaller than a server's large lines.
- **Dark**: `"off": true` until `play`, `wake` (the picture, standing still) or `alarm`; `sign` brings the quiet play sign and takes it away again (`until`). `off` as an action: dark again. Cards and `length` are named already in the dark shot, its closer shots go on from it.
- **Time**: `length` brings the bar; it runs with the frames from `time`, from `play` or with `"playing": true`, and stands at `pause`. A new photograph of the same film says its own `time`.
- **Wishes**: each `next` brings one more card, with a soft change; the last ones wait, in order.
- **A word that waits**: with a `show` it is covered until then; `hide` covers it; `"hidden": "Ramesh"`: covered all the time. `"veil": "cover"`: a strip instead of the blur. `write` rubs it out letter by letter and writes `to`. On two cards: add `"card": 2`.
- **Too early**: `alarm` (with a few words, `"text": "Too early!"`): red, on the keys or the table too, and it runs.
- **Header**: `"name": "Chintu's film"` in a laptop's window or on a phone; a wall screen has none.
- **Out of focus** (`soft` in the photograph): only words are drawn, no bar, no signs; the planner sees to it. `"clear": "right"`: the words keep out of a fifth of the screen there, where a hand stands before it (`grandpa_hand`).
- **Telugu**: here a text may be Telugu, or one for each language: `{"en": "Ramesh", "te": "రమేష్"}`, in lines, `by`, `word`, `to` and `text`. (A text for each language works in every app; Telugu letters only here.)
- **Closer on a wall screen**: closer with `"crop": {"part": "card"}` (or `gold`), which keeps every wish of the shot whole and is measured. Come from `wide` or `mid`: `screen` is hardly less close than that. The framing `near` cuts the ends of the lines on both photographs, and `check` measures nothing in the photographs' own open framings (all of `grandpa_hand`, `wide` and `near` of `lunch_hall`): look at those.
- Parts for `crop` and `keep`: `card` (all cards of the shot), `line1 line2 line3 by gold` (of the last card), `bar header all`.

## News layouts: "split" and "alone"
Example: `examples/layouts.json` (one split, two alone, one layer). `"format": "news"` at the top of film.json: 40 to 180 seconds (a problem otherwise); 24 to 34 shots a minute and five moments (notes). A moment without `style` is the layer, as before; styles work in any film. The films of every day: the next two sections. **Every new film gets look B**; look A comes first here because B is built on it. Both are whole from their first frame to their last: a cut in, a cut out.

| Field of a moment | |
|---|---|
| `"style": "split"` | the shots' pictures above a soft dark seam at y 1000, the presenter below in a blurred room, the caption on the seam. The pictures may cut, closer and whip above while the presenter stays. Every framing goes into the lower place `[60, 170, 1020, 905]` by itself, `@presenter` ones too. Best: `screen` or `mid`, few large words |
| `"style": "alone"` | the presenter fills the screen. Its one shot is `{"at": "@start", "use": "presenter", "plate": "desk", "about": "..."}`; `plate` is the room. No caption: the big line has the words |
| `"big"` | only alone: `{"en": ["How can an AI", "do that?"], "yellow": "do", "then": "Yes or no?"}`. One or two rows, the spoken words in their order; each comes with the voice. A "So" or "But" at the beginning may be left out. `yellow`: one word, once in the line; there the picture jumps a little closer (without it: at the last word). `then`: a few words that nobody says, on the chest 3 frames after the voice; leave 14 frames of pause. `yellow` and `then` may be one per language. A short deep hit at the cut comes by itself |
| `"near"` | only alone: 1 to 1.3, the presenter this much nearer (1.15 for a second question). The hair begins at the same height, so the line stays free |
| `"stay": true` | only without `style`: the presenter does not slide down again. For the last moment of a film that loops |
| `"room"` | the photograph behind them; usual: the shot's `plate` (alone), the first with a `behind` entry (split) |

A row is 132 px at most, 76 at least: about 20 letters. Put the short row where the head's middle is. A Telugu last row with letters joined below it stands a little higher by itself.
**The room** is a picture file made once (`render/behind.py`, `D/public/behind`): a lens blur, no CSS. What of the photograph is seen is chosen by eye in its entry (`D/photos-by-eye.json`, or your own `news/work/photos/plates.json`): `"behind": {"lamp": "left", "glow": 1, "shine": [x, y, reach], "split": {"box": [x, y, w, h], "blur": 15, "light": 0.6, "cover": [[from x, y, w, h, to x, y]]}, "alone": {...}}`, then `K photos --build`. `cover` lays one part over another before the blur (a laptop goes away behind one more shelf). `box` may begin above the photograph: its edge goes on. There are two: `desk` (shelves and a lamp, the usual one) and `developer_monitors` (a studio in the evening: lamp, plant, screens). Take the studio when the picture above is itself on the desk (`desk`, `desk2`, `screen`, `hands`), or the same lamp stands there twice. A photograph without the entry shows its middle, so a room of your own needs nothing: `K photos --add studio my-room.jpg`, then `"room": "studio"`.
**The presenter's light** (`render/fit.py`, `<lang>/hostfit`): their pictures once more with a warm edge on the lamp's side, cooler on the other, darker low down; made by themselves, about half a second a picture, again when pictures or room change. Pictures are delivered as for a layer: same `host/<moment>` folder, same canvas.
The font of the big line is IBM Plex Serif Bold (SIL Open Font License, `ui/serif/`).

## Look A: cards on a quiet ground, the presenter 40 percent of the time
The older look, whole and tested; a film that has begun in it keeps it: cards with a title and a note, true labels, source lines, dark blurred grounds, map flights, "Our drawing" pictures, rings, marker, music, sounds. The presenter comes and goes in blocks. Top of film.json: `"version": 2, "format": "news", "share": 40`, NO `form`. `share` changes no picture; it only tells the plan what to count.

**The presenter**: blocks `S1`, `S2` ..., the same in both languages (a tool chooses them out of the recorded voice: `news/DAY.md`): `{"id": "S2", "from": "ship", "to": "where.record", "style": "split", "room": "developer_monitors"}`. Once their clips are made on the graphics card, `id`, `from` and `to` stay as they are (they are paid): a shot begins wherever a block begins and wherever one ends. The clip is the same for every style, so the director chooses:
- `"style": "split"`, below with a picture above: the usual one. Rooms `desk` and `developer_monitors` in turn.
- `"style": "alone"` with a big line, for a short turning sentence: a block of up to 4.5 s in both languages, its one shot is `presenter` (one in each scene when the block goes on into the next scene). (The big line is the first sentence; what is spoken after it comes as a caption.) It counts as "ours" below: one or two in a film.
- the layer over the map or the round Earth: take `style` AND `room` away. For a short block.

**The pictures**: a new one every 1.5 to 3 s. A picture that was above the seam and stands alone now may be too small: `"fill": false` or a larger one. The other way round an upright piece made for the whole screen loses its top above the presenter: of 1080 x 1920 the rows 425 to 1330 are seen, the first 375 of them under label, title and source. `check` does not always see it (nothing with `stay` or `keep` "none"). `"crop": {"box": ...}` without `stay` moves it down when there is free ground; otherwise make the piece a second time, lower and more compact.

**What the plan says** (`core/share.ts`):
- always one note `real: 84 percent of the seconds (video 27, photo 34, document 13, map 10, ours 16)`, counted up to the finished last sentence. Under 90, the goal, it names the shots that are ours or stock; under 75 it is a PROBLEM. Real: `clip`, `picture` and `post` with a piece whose `kind` is clip, photo, still, chart, page, post or screenshot; the map; `marked`: a drawing whose label begins with the real thing under it ("Photo + our line"). Ours: drawings, illustrations, screens, every other shot type, the presenter alone. Stock: a label with the word "stock". Good films of ours had 73 to 84.
- a note when the presenter is there for less than 34 or more than 46 percent, for more than 14 s without them, for under 20 or over 40 shots a minute (with `"upper": 60`, look B: under 12 or over 24).

## Look B: `"form": "reel"`, the usual look: every picture fills the screen
The look of every new film: `begin` writes it by itself (`"look": "A"` in `news/config.json` takes the older one). Top of film.json: `"version": 2, "format": "news", "form": "reel", "upper": 60, "share": 40`. Where another section speaks of a card, of a smaller picture on a ground or of `"fill": false`, that is look A; here this section counts. Two layouts take turns: **split**, in the presenter's blocks: they stand below, a picture above; **FULL**, everywhere else: the picture 1080 x 1920 from edge to edge, the voice and the captions go on. A shot says nothing about the layout: inside a block it stands above the seam, outside it has the whole screen. Whole example in both languages: `examples/reel-film.json` (material: `robots`; its map: `maps/fetch.py`); it has no `upper`, and is right with it too.
The same as in look A: the blocks, the map, rings, marker, music, sounds, and the counting (`core/share.ts`): the note `real: N percent` (90 the goal, under 75 a PROBLEM), the notes about the presenter's share (34 to 46), about more than 14 s without them and about the shots a minute.

**`"upper": 60`: forty and sixty.** In the split the story has the upper 60 percent of the screen, seen down to y 1152, and the presenter the lower 40: smaller, the hair at y 1246, the mouth at about 1529, the chin at 1606. The caption stands on the seam, y 1082 to 1246: on the story's picture it would take 8 of the 60 percent away, and nobody would see them. A piece that fills is cut to 1080 x 1214; of an upright one of 1080 x 1920 the rows 353 to 1435 are seen above the caption, the first 375 of them under label, title and source. The presenter comes up from below at the beginning of a block and goes down at its end, by itself. It is 60 or left away. A film without it keeps the older place and is drawn as it always was: seam at y 1000, caption 902 to 1066, rows 425 to 1330, the faster pace, the older mix.
- **The pace is slow**: a picture stays 2.5 to 5 s, a drawing or a place of our own effects that moves gently up to 7, none under 2. The plan names what is over 5 or under 2 s, and refuses more than 7. 12 to 24 shots a minute. In a film without `upper`: 1.5 to 3 s, over 4 refused, 20 to 40 shots a minute.
- **The voice is always on top** (`thin` and `voice_on_top` in `audio/mix.py`). Of two sounds within 0.95 s the weaker one is left out (two on the same picture may stay, letters of a typed text always). While the presenter speaks every effect stays 23 dB under the voice in the band of speech (500 to 4000 Hz) and 17 dB outside it; only the first 50 ms of a great hit (-13 dB or louder, one in a second) come nearer, never over the voice; in a real pause all of it comes up slowly. `K mix` prints "the voice ... dB over the rest": it has to be 17 or more, 9 or more at the tightest 5 %, and it says LOOK when it is not.

**The crop makes this look.** Choose the upright part in which the thing itself stands LARGE above the caption (y 1218):
| The piece | A `"crop"` that fills the screen |
|---|---|
| a video 1920 x 1080 | `{"box": [x, 0, 608, 1080]}`: `[640, ...]` six robots in a row, `[1300, ...]` the person with the cable |
| a video 1280 x 720 | `{"box": [x, 0, 405, 720]}`, 5.3 times enlarged in 4K: only when there is no copy of 1080 lines, and looked at in full size |
| a photograph 3240 x 2192 | `{"box": [1560, 0, 1233, 2192]}`, the whole height |
| a photograph 1221 x 1706 | `{"box": [130, 0, 960, 1706]}` |
| a photograph 2200 x 1451 | `{"box": [955, 0, 816, 1451]}` |
| upright, square, 3 : 4 | nothing: it fills by itself |
Rule: width = height x 0.5625. Look at a picture of the piece for x; over two seconds of a video the thing has to stay inside. When not all of a box can be seen, the plan names the piece with the widest box that can ("up to 613 px wide, its middle at y 685 or higher"). Another box, not as high as the screen, is seen whole too when it is narrow enough and its upper half stands over the caption; a note says when the caption lies on its lower part. **Never over a face or the words of a post.** Enlarged at most 5.4 times in 4K (videos; above the presenter 4.6), 3.4 (photographs).
- **Closer than the whole height** (a `closer` on the whole screen): a box about as wide as high round the thing itself, `[420, 1300, 900, 800]` of 1440 x 2560. It is laid between the title and the caption, as large as that room allows. An upright box that is lower than the piece brings nothing nearer: it is higher than that room.
- **Our illustrations** with `picture`, not `art` (whose label and title stand lower here and in another colour), and with `"source": "yourname"`: else "Source: Illustration" stands beside "Illustration".
- **No empty space above or below a picture.** A strip in the middle of a dark screen looks small on a phone, and people scroll on. In BOTH layouts every video, photograph and drawing fills its place from edge to edge, and the plan does it by itself: a wide piece without a `"crop"` is cut out of its middle (a note names it: look, and give the box in which the thing itself stands), and of a box that is too wide its middle is seen. REFUSED: a piece that is too small for its place, `"fill": false`, and on the whole screen a drawing of ours that is not upright. A chart, a screenshot, a page and a piece with a `count` keep their shape and stand as wide as the screen. `mid` and `wide` do nothing there.
- **One single piece of a film may stand as a strip** over a soft, darker copy of itself (`video/Copy.tsx`): the only proof, and nowhere to be had larger. Its author says why: `"strip": "the only film of the landing, 480 px wide"`. In ONE shot: a `closer` on it is a second one, and the plan refuses two.
- **A film that was drawn before this rule** (its wide pieces without a box stood as strips, small ones and `"fill": false` were allowed, a page above the presenter had no picture behind it): without a word it is drawn in the new way now, or refused. `"strips": true` at the top of its film.json keeps every one of these pictures as it was. Never in a new film.
- **No title over a face**, from the forehead to the chin. Label, source and title lie on the picture, in its upper 480 px (above the presenter in the upper 375). So look at every picture with a person: the face stands to the right of the title or under it (another box, the person at the right edge), or the picture has no title. No program sees this: `stills` and your eyes.
- **Posts and pages** are 1036 px wide; a very tall one goes on under the caption's edge. Behind them lies, soft, the real picture shown last, in both layouts; `"under": "film.id"` names another one. Never two of them one after the other without a video between them.
- **Maps** go over the whole height; the place stands at y 685. A flight with its closer shots 3 to 7 s (over 7 refused). Between about 300 and 1300 km across the yearly satellite picture has straight edges of colour in some countries (north India at 25.6 N): look, and stop at 1400 km or go nearer. A pin's `after` is 20 at most.
- **Our own moment**: one or two in a film, a drawing of ours that moves. Made upright (1080 x 1920, "kind": "drawing") it fills the screen, and the plan lets it stand up to 7 s with `"upper": 60` (without it 6, a real video 4). What matters in it stands between y 300 and 1205: over it label and title, at 1218 to 1382 the caption; the ground goes on to all edges. Look A's caption stands 112 px lower: a drawing made for A may lie under it in B. Our screens and drawings of the kit (`phone`, `world`, `art`, `fields` ...) stand 110 px higher than in A by themselves. Above the presenter an upright drawing loses its top and its lower part, as in look A: the plan names it with the rows that are seen (with `"upper": 60` the rows 353 to 1435 of 1920, the first 375 of them under label, title and source). Better in FULL, or a second time, lower and more compact.
- **Titles** are few, because the caption says it already: one to four large words (six at most), 108 px, never under 84, up to three rows. Label and source: one small row at the top, at the same place in both layouts.

**The blocks** `S1`, `S2` ...: `{"id": "S2", "from": "catch", "to": "rocket.weld", "style": "split", "room": "developer_monitors"}`, the last one the finished `line`; the same `from` and `to` in both languages. **Only `"style": "split"`**: "alone" with a big line and the layer are refused (they belong to look A). A PROBLEM too: the presenter not on the first or the last picture, a block under 3.2 or over 14 s, less than 2.7 s between two blocks, a layout that changes inside a shot. Every second block is 11 % nearer by itself. `K plan` prints the share and the pieces of the graphics card.
**The change is a hard cut**; `whip` is refused there. Best of all: the same video goes on, above the presenter, then on the whole screen: `{"at": "cable", "closer": true, "crop": {"box": [1300, 0, 608, 1080]}}`. The camera does not travel over the cut, and rings, arrows, names and light of the old layout are gone by themselves (the marker on a page stays).
**A video with a cut inside**: `import.py` finds the hard cuts of a piece ("changes to another scene at second 2.4"), and the plan says which shot runs over one: another `from`, slower, or the next shot begins there.
**Captions**: 98 px, the spoken word on yellow, 2 to 5 words; in FULL always at the same height (band 1218 to 1382), above the presenter at 1164 (without `upper`: 984). None runs over a change.
**`K host --slim`** after the clips are in: 51 MB became 31 for three clips; the room's light is made while drawing, there is no `hostfit`.

## The last clip: "Thank you for subscribing", `follow`, and the way back

Every film ends with the same short sentence, right after its last question: "Thank you for subscribing to Your Channel!" It is a *finished sentence* ("Voice, sound and captions"), recorded and filmed once for each language and each outfit, and laid into every film. Over it stand two shots:

| `at` | Shot |
|---|---|
| `@start` of the scene `outro` (its first word has the marker `{end}`) | `follow`: a card for each of your accounts. The buttons are pressed at `follow`, `sub` and a moment later, a marker runs under the names at `name` |
| `last`, `"after": 14` (less where the cards would stand longer than 4 s) | the loop: the first picture of the film again. Many people see a film twice when they do not notice its end |

```json
{"at": "@start", "use": "follow", "title": "FOLLOW + SUBSCRIBE", "plate": "desk", "keep": "none", "about": "where to find the presenter",
 "accounts": [{"on": "YouTube", "name": {"en": "yourchannel", "te": "yourtelugu"}}, {"on": "Instagram", "name": "yourname"}, {"on": "LinkedIn", "name": "yourname"}],
 "do": [{"at": "follow", "act": "tap", "n": 1, "after": 2}, {"at": "sub", "act": "tap", "n": 2, "after": 2}, {"at": "sub", "act": "tap", "n": 3, "after": 11}, {"at": "name", "act": "mark", "after": 8}]}
```

Nobody writes this by hand: `news/tools/last_line.py` makes both shots from `accounts` in `news/config.json`. Whole example: the end of `examples/reel-film.json`.
- **`accounts`**: one to three, `on` is `YouTube`, `Instagram` or `LinkedIn` (these have their sign); `name` may be one for each language. One or two cards are large; three stand closer together. All of them end above the caption.
- **`tap`** {n} presses the button of card n: Follow becomes "Following", on YouTube Subscribe becomes "Subscribed". **`mark`** runs a marker under the user names. `"pressed": true`: the cards stand there from the first picture on and every button is pressed, for a second time in one film.
- **`"part": true`** at the top of a film.json: no whole film but one piece that is joined to films later, such as another ending. The rules for the length and the opening of a film do not count there.

## Pieces of our own effects (VFX)

An effect (giant letters behind a head, a flight through a window into the next place, things that light up on their word) is painted over the story's real pictures by the programs of `news/vfx/`, one finished clip for each language. The kit knows such a piece by the name of its plate: `<film>.vfx-<shot>-<en|te>`. `npm run news -- vfx lay <film>` imports the pieces and writes the shots, never you by hand; first the film is whole with its ordinary cuts. Whole example, both languages: `examples/vfx.json` (what `vfx lay` writes; the times in it belong to a film without a voice).

```json
{"id": "who-en", "at": {"en": "who"}, "after": -9, "use": "clip", "plate": "ex-vfx.vfx-door-en", "from": 1.633335, "stay": true, "fill": true, "move": "hold", "keep": "none", "fade": 0,
 "label": "Photo, our effects", "source": "Example Robots", "about": "...", "do": [{"at": "@start", "act": "sound", "name": "whoosh_long@-14"}, {"at": "@start", "act": "sound", "name": "glint@-18", "after": 40}]}
```

In the kit it is an ordinary `clip`. What is different:
- **One flight, several shots.** The same piece goes on over the cut when `from` goes on with it (`from` of the shot before + its frames / 30), both have `"move": "hold"` and no `speed`. Then nothing jumps, no `closer` is needed, and it counts once however many shots it has. Each shot has its own `label` and `source`: they name the real thing that is seen now.
- **`after`** may be -40 to 60 here (not on a scene's first shot): the label changes where the picture does, not on the word.
- **`label`**: "Real video, our effects", "Photo, our effects" (28 letters at most, everywhere). In a piece whose own label says "our effects" the plan takes your word for what real thing is in it. So look yourself: a label that is not true is the worst fault of a film.
- **`fade`** (0 to 1, usual 1; for every real piece): how strong the dark at the top of a picture that fills is. 0 here: the giant letters are part of the picture and stay bright. For the same reason no `title` beside them.
- **Over the edge**: `front` and `behind` name two more rows of pictures of the same piece, see-through and as large as the whole screen: `front` lies before the presenter, `behind` between them and their room, so that something can fall out of the story's picture past them. They run on the clock of the piece, and their plates are called like it: `<film>.vfx-<shot>-<lang>-front`. `"shake": [{"picture": 45, "k": 1}]`: a hit throws the whole picture for nine frames, the presenter too; caption and name stand still. `picture` is the number in the piece, `k` how hard, 0.3 to 1.6. In the program of the shot these are `front(f, T)` and `behind(f, T)`, and `shakes(T)`, `calm(T)` and `sounds(T)` in the small file `<shot>_sound.py` beside it (`news/vfx/README.md`); `vfx lay` writes the fields. `calm` says when a layer rests: it is done to the pictures, the kit has no field for it.
- **Sounds**: 24 in a shot (4 elsewhere), `after` up to 600 frames from `"@start"`. They are only heard, so another sound asks for no new drawing.
- **The effects step back under the voice** (`voice_first` in `audio/mix.py`): in a film with such a piece and without `"upper": 60`, which has the stricter rule of look B, everything else stays 7 dB under the voice while it speaks. The first 40 ms of a hit pass, then its tail goes down; between the words all of it comes up again. `K mix` says by how much. A film without both sounds as it always did.
- **The import**: a piece `vfx-...` may be 20 s long whatever its licence (how long every source is in it, you have to count), and `KIT_CLIP_QUALITY=95` keeps its fine letters sharp (80 is usual).
- **Each language has its own shots** (`"at": {"en": "who"}` and another one with `{"te": "who"}`), because the pieces of the two languages have other lengths.

## An older form: `"form": "split"`, the presenter below all the time
Look A and B are better to watch: a face for two minutes without a break tires. The form stays because it is whole and tested.

The screen is divided from the first frame to the last. Above, quick real pictures; below, the presenter speaks all the time; on the seam, large captions with the spoken word on yellow. Whole example in both languages: `examples/split-film.json` (its material: `robots`). Top of film.json: `"version": 2, "form": "split"` (and `"format": "news"` as before: 40 to 180 s).

**The presenter below.** Moments `S1`, `S2` ... follow each other without a gap: `{"id": "S1", "from": "@start", "to": "rocket.weld", "style": "split", "room": "desk"}`; `to` = the scene and cue where the next one begins (a shot begins there too), the last one `"to": "@end"` with the finished sentence: `"line": {"en": "subscribe-en", "te": "subscribe-te"}`. One moment = one clip: 14 s at most. The plan refuses a frame without the presenter, another `style`, a longer moment, and says at which frames and words. Take one `room` for the whole film.
**The jump cut comes by itself**: every second moment stands 11 % nearer, room and all, the eyes at the same height, the hair clear of the caption. An author writes nothing for it (`near` is refused).

**The pictures above** (`core/split.ts`):
- 1.5 to 3 s each. Over 3.0 s or under 1.4 s: a note; over 4 s: a PROBLEM (a flight of the map: 5 s). A `closer` is a new picture too. Something need not "change" inside such a short picture.
- A real video, photograph, still or illustration of ours fills the upper half from edge to edge by itself when it is large enough (3.4 times in 4K at most: from about 640 px wide and 625 high) and not more than half of it would be cut away. A chart, drawing, screenshot, page, post, before-and-after or a piece with a `count` keeps its shape. `"fill": false` or `true` says it by hand. A small video (television, from about 470 px wide) stands as wide as the screen, 4.6 times in 4K at most: leave `crop` and `fill` away; never two of them in a row.
- What fills is cut (a wide video shows about 57 % of its width, an upright one 55 % of its height). **Say what has to be seen**: `"crop": {"box": [x, y, w, h]}` in px of the piece: all of it stands over the captions when the piece allows it. Without it the middle is shown, and the plan names those shots. When the box is larger than what could be seen, the piece becomes a card and shows it all.
- Label and source stand small in one row at the top, the title under them. A page or post is as wide as the screen allows; a long one begins at its top and goes on under the edge; go to the words with `"closer": true, "crop": "line"` and `mark`.
- Six large words at a time (a title with more is a PROBLEM; title, note and names together: a note). `check` finds what lies under the caption. Good titles have one to three words.

**Captions**: 98 px (78 before), fatter, in the middle of the screen between x 136 and 944 (YouTube's buttons begin there), y 902 to 1066. Two to five words; one alone only when it is said alone ("Wait!"). They are cut for a whole sentence at once: commas and breaths first, no "the" or Telugu ending torn off. A long Telugu pair shrinks to 78 px rather than stand one by one. `write`, `tone`, `breakBefore` as always; `write` also for numbers.

**Room on the disk.** Such a film has about 3,900 pictures of the presenter in each language.
- `K host <film> <lang> --slim`, once after the clips are in and before the first stills: keeps only what the lower half shows (the top 1060 of 1290), quality 90, equal pictures stored once (a clip has every sixth picture twice). Measured with 606 pictures: 50 MB before, 30 MB after. A film of 130 s: about 200 MB a language instead of 330. It can be stopped and called again; a moment that was cut anew is done again by the next call. The finished sentences in the library stay as they are.
- There is no `hostfit` in these forms: the room's light is made while a frame is drawn (`video/Lit.tsx`, the same light as `render/fit.py`). That saves about 340 MB a language and a quarter of an hour. Drawing a frame takes about 0.2 s of processor time more. Only the small shadows (`hostshadow`, 13 MB) are files. Moments of other forms have `hostfit`.
- Pictures that are not as high as `host.json` says are refused with the command that puts it right.

## News: music
A quiet bed under the voice, made by code (`audio/music.py`): a low pulse, a light tick, a warm chord far back that changes every two bars. One key (A minor), only tones of the chord, no melody. Whole example: `examples/music.json`. A film without `music` sounds as before.
```json
"music": {"bpm": 100, "level": -18, "parts": [
  {"from": "what.@start", "to": "turn.@start", "mood": "news", "enter": "soft"},
  {"from": "catch.@start", "to": "try.@start", "mood": "thin", "leave": "stop"},
  {"from": "try.@start", "to": "question.@start", "mood": "soft", "leave": "ring"}]}
```
- **`from`, `to`**: `"scene.cue"`, `"scene.@start"` (its first cut), `"scene.@end"`; a cue alone when only one scene has it; `"@start"`, `"@end"` of the film; or one per language, `{"en": ..., "te": ...}`. Where no part is, there is no music.
- **Beats.** A part's first beat lies on the cut of `from`; it ends on the last beat before `to`, so up to 0.6 s earlier, never later: name the cut after the pause and the stop falls into the pause. At `bpm` 100 a beat is 18 frames. 4 beats at least; the plan names a stop inside a word.
- **`mood`**: `news` (pulse, soft kick, tick, chord), `thin` (single beats, a far chord; quieter), `soft` (mostly chord, a beat now and then).
- **`enter`**: `cut` (usual, it is there on the cut) or `soft` (it grows over two bars, tick and kick come later). **`leave`**: `stop` (usual, dead in 70 ms with a short room) or `ring` (the last chord dies away over two beats).
- **Two parts at one cue** (`to` of one = `from` of the next): the beat goes on and only the mood changes, on the nearest beat. With `"leave": "stop"` written there is a real stop, and the next part begins on its cut.
- **`level`** (-30 to -16, usual -18): dB beside the voice while it speaks. In pauses the bed comes up 3.5 dB; under a word said softly it goes down further, so a film measures about 2 dB lower than `level`. `hush` and `stop` work on it too. `K mix` prints what it measured; `--stems` also writes `mix-music.wav`.

Sounds of this kind of film: `bigline@-13` at the cut of a line of large words (short, deep, dry), `card@-18` when a page lands, `marker@-22` with an `until` (as long as the pen runs). For a stamp: `stamp_thud@-14 + slap@-24`. New sound on a dead stop is heard best: put `bigline` on the cut after it.

## News: what stands on screen
Whole example: `examples/evidence.json`, every part in it. All of it also stands above the seam of a `split` moment.

| Use it for | Data, one line |
|---|---|
| `source`: where the story comes from. A white page of our own over a photograph out of focus (made by itself, once) | `{"use": "source", "plate": "racks", "enter": "flash", "title": "Helper Network: ...", "publisher": "Acme newsroom", "date": "21 Dec 2026", "lines": ["It works only if both say yes"], "note": "Our card.", "do": [{"at": "@start", "act": "land"}, {"at": "name", "act": "mark", "words": "Helper Network"}]}` |
| the same page, closer: who and when | `{"at": "who", "closer": true, "crop": {"part": "publisher"}, "do": [{"at": "who", "act": "mark", "words": "Acme"}, {"at": "date", "act": "ring"}]}` |
| a further line, stamps | `{"act": "line"}`, `{"act": "mark", "line": 1, "until": "@end"}`, `{"act": "stamp", "text": "NOT TESTED BY US", "tone": "bad"}` (two at most: `plain` blue, `good`, `bad`) |
| `week`: a calendar, best on a laptop; on a phone the plate `phone` | `{"app": "week", "title": "This week", "free": {"You": ["Tue", "Thu"], "Ravi": ["Thu", "Sat"]}, "time": "7 pm"}`; acts `light`, `second`, `match` {day}; closer: `"crop": {"part": "match"}` |
| `pair`: two laptops that talk | `{"use": "pair", "plate": "desk2", "right": "FRIEND'S AI", "talk": [{"left": "Dinner this week?"}, {"right": "Yes! Thursday?"}], "do": [{"at": "@start", "act": "say", "from": 0.35, "until": "talk"}, {"at": "friends", "act": "say"}]}` |
| both have to say yes | `pair` with `"ask": {"left": "Connect with Ravi?", "right": "Connect with Asha?"}`; acts `yes` {side}, `join` (a line of light) |
| two machines, dark between them | `{"use": "pair", "plate": "model_bay", "other": "server_cage", ...}`; messages fly over the dark. On `desk2` the act `apart` lets the dark fall |
| `talk`: the whole talk on one screen | `{"app": "talk", "title": "What they said", "names": {"left": "YOUR AI", "right": "FRIEND'S AI"}, "talk": [...]}`; act `mark` until a cue: line after line; `{"n": 2}` only one; `say` brings a message. On `customer` (a tall phone) name one message in `keep`: `"m3"` |
| rows with ticks | `list` with `"tick": false` in a row and `{"act": "tick", "row": 1}`; `"badge": "soon"` |
| switches for each friend | `list` with `"on": false` and `{"act": "toggle", "row": 1}` |
| `game`: our own drawn world, marked "Drawing" by itself | `{"app": "game", "n": 17}`: small robots by a lake; `"couple": true`: two large under a large arch; acts `come`, `wed`, `guest` {text}, `say` {text: "two\nrows"}, `visit` {n, text}, `leave` {n}. `"view": "crowd", "n": 47, "lit": 19, "thing": "page", "word", "litWord", "under"`: a number and its crowd (robots light up with a heart, pages with a quotation mark); acts `come`, `mark`. `"view": "song", "sign"`; act `play`. Laptop, monitor or phone |

- **The marker follows the voice.** When the `words` of a `mark` are spoken at its cue, the pen has their recorded times; give no `until`. Said another way than it is written ("December twenty-first"): use `until`, or `ring`.
- **`from` of `say`**: this share of its way is done already, so it is in the air on the first frame. Without `until` a flight lasts 14 frames. **`to`** (with `until`): only this share is done then, so it is still in the air on the last frame: `"to": 0.66, "until": "@end"` at the end meets `"from": 0.66` on frame 0.
- Crops of `source`: `screen`, `mid`, `wide`, `line` (what is marked) or `{"part": "title" | "publisher" | "date" | "line1" | "stamp"}`. Closer than the width of its words it never goes. `light`: how bright the photograph behind is (0.6).
- **`"stack": true`** with `other`: the two photographs one above the other, each screen nearly as wide as the picture; much better to read than side by side. `check` measures the lower one.
- A `closer` of `pair` on `{"part": "silver.all"}` shows one side large; nothing flies then, the message comes on its screen.
- `talk` with `"side": "right"` on an upright phone or a monitor: that AI alone (`"talk": []`: its name and ball). On a phone the messages begin under the name.
- **A real product**: our invented screens never carry its name. Name them "Your AI", and give a phone's chat `"mark": "Example"` (a small word in its header).
- chat `notice` with `"tone": "good"` or `plain`: bring it with the act `tell` (a chime); `notice` buzzes like an error.
- chat `ask`: `{"act": "press", "answer": "no"}`: the finger presses No, it turns red, the question closes.
- `pair` on two photographs has only its own actions and the crops `wide` and usual: no `closer`, no `lean`.
- `asleep: "right"` and the act `wake` {side}: the second laptop wakes up. Its screens for a closer crop: `{"part": "black.all"}`, `silver.all`.
- A shot type may write its own screens (`fill`) or have a page with parts and a framing of its own (`parts`, `framing`); an action may be timed by spoken words (`says`): `core/types.ts`. `longest` (`ShotExtras` in `core/schema.ts`): it moves by itself and may stand so many frames.

## Real videos, photographs and posts: `clip`, `picture`, `post`
Somebody else's pieces, always with their source. Whole example, both languages: `examples/real.json` (its material: `robots`). All three also stand above the seam of a `split` moment and behind the presenter as a layer, upright and wide. In look B a piece fills its place by itself. In look A a wide or square piece with a title and a note becomes a small card above the seam: `"fill": true` makes it as wide as the screen.

**1. Bring it in.** A folder with the files, a `credit.json` for each (`{"what", "url", "author", "date", "license", "credit"}`, all six) and `material.json`:
```json
{"film": "robots", "items": [
  {"id": "rover", "kind": "clip", "file": "rover/rover.mp4", "from": 0, "seconds": 4.5, "blur": [{"follow": [[0, 1690, 300, 120, 120], [4.5, 1650, 300, 120, 120]]}]},
  {"id": "headline", "kind": "page", "file": "headline/page.png"},
  {"id": "delhi-1989", "kind": "photo", "file": "a.jpg", "crop": [0, 0, 2400, 3000]}, {"id": "delhi-2018", "kind": "photo", "file": "b.jpg", "crop": [0, 0, 2400, 3000]},
  {"id": "delhi", "kind": "set", "of": ["delhi-1989", "delhi-2018"]}]}
```
`KIT_CONFIG=news/work/<workshop>/kit.local.json news/work/venv/bin/python -I news/kit/real/import.py <folder>` makes the pictures (a video at exactly 30 a second), the quiet ground of their own colours, and puts the names `"robots.rover"` ... into `D/photos.json`: from then on they are photographs for the kit (`D/public/real/<film>`, `credits.txt` there is for the posting text). It changes only what is new; `--again`: all. What is not in the list any more goes.
- It refuses a piece of somebody else over 6 seconds (our own effects: 20), says when something is too small ("enlarged 5.4 times in 4K"), and never enlarges.
- `blur`: boxes in the px of the FILE, before `crop`; `[x, y, w, h]`, `{"box", "from", "to"}` or `{"follow": [[second, x, y, w, h], ...]}` for a face that moves (seconds from the piece's own beginning). Done in the files: nothing can be brought back, and hidden words are not in the data. Look at every hidden face in the pictures.
- **A page**: `node news/kit/real/page.mjs <address> <folder> --pick <css> --high 640` takes a clean picture of a public page with the place of every word (`words.json`). Without that file the import reads the words (OCR, English and numbers, when `"ocr"` in `kit.local.json` or `KIT_OCR` names a folder with `rapidocr-onnxruntime`: `pip install --no-deps --target <folder> rapidocr-onnxruntime pyclipper shapely six pyyaml`); Telugu pictures need a `box`.
- `set`: two to four photographs or pages under one name: before and after (same `crop` in both), or pages one after the other.

**True labels.** `kind` says what the piece truly IS, and the label follows from it in both languages:

| `kind` | label (en / te) | shown by |
|---|---|---|
| `clip` a real video | Real video | `clip` |
| `photo` | Real photo | `picture` |
| `still` one picture out of a real video | Real video, still | `picture` |
| `chart` | Company chart | `picture` |
| `drawing` ours | Our drawing / మా drawing | `picture`, `art` |
| `illustration` our own picture that looks like a photograph | Illustration | `art`, `picture` |
| `screenshot` | Screenshot | `post`, `picture` |
| `page`, `post` | Real page, Real post | `post` |

- A photo, still, chart, drawing ... that we made into a video file (`"file": "our-count.mp4"`) keeps its true kind and is shown by `clip`: `{"id": "count", "kind": "drawing", "file": "our-count.mp4"}`.
- When the usual words do not fit (the chart of a university, the drawing of the company): `"label": {"en": "Chart of the study", "te": "Study లోని chart"}` in `material.json`, or `label` in the shot. Our own drawings and pictures say `"source": "yourname"` in both languages.
- The plan refuses a label that begins with "Real photo", "Real video" or "Real page" on something else, a set of several kinds without a `label`, and a real photograph in `art`. `check` (and in `"version": 2` the plan) stops at a piece without a kind: import it again with `--again`.

**The ground behind the cards.** `"ground": "hall"`: another piece of the list, out of focus and dark; `"own"`: the piece itself; `{"of": "hall", "x": 0.3, "light": 60}`: which part (0 left, 1 right), how bright (74; 30 to 110); `"#1C2740"`: a colour; nothing: a dark plain. Beside `"film"` it counts for every piece without its own: `{"film": "robots", "ground": "hall", "items": [...]}`.

**Same bytes, same date.** `import.py`, `page.mjs`, `maps/fetch.py` and `render/wide.py` leave a file alone when its bytes would be the same, and a piece that comes out the same keeps its entry: finished pieces of the film stay good, also after `--again`. A tool of your own does the same: write beside it, compare, then replace.

**The source line** gets a quiet dark plate by itself where the picture behind it is bright or busy. `"marks": [[1500, 40, 380, 90]]` (px of the file): a watermark, a logo, a date in the picture; the source line then goes to another place. A crop does not know it: look that no closer picture cuts a watermark in half.

**2. Show it.**

| Use it for | Data, one line |
|---|---|
| a video plays; upright ones from edge to edge, wide ones cut to the screen (look B) or large on their ground (look A) | `{"use": "clip", "plate": "robots.rover", "title": {"en": "It drives by itself", "te": "ఇది తానే నడుస్తుంది"}, "when": "April 2022", "from": 1.2, "speed": 0.6, "do": [{"at": "eyes", "act": "ring", "box": [540, 150, 150, 190]}]}` |
| look here, closer | `{"at": "walk", "closer": true, "crop": {"box": [1300, 230, 560, 640]}, "do": [{"at": "walk", "act": "off"}, {"at": "hose", "act": "arrow", "box": [1690, 300, 160, 480], "from": "left"}]}` |
| a ring that goes along | `{"act": "ring", "follow": [[0, 770, 540, 400, 400], [2.9, 790, 540, 400, 400]]}`: seconds of the clip, so it stays right when the clip is slow |
| `play` (it stood still until now), `slow` {speed}, `freeze` | `{"at": "finds", "act": "freeze"}` |
| a photograph, moving in depth | `{"use": "picture", "plate": "robots.summit", "title": "Bharat Mandapam, New Delhi", "when": "16 Feb 2026"}`; `"fill": true`: from edge to edge |
| before and after, a line runs over them | `{"use": "picture", "plate": "robots.delhi", "names": ["1989", "2018"], "do": [{"at": "now", "act": "wipe"}]}`; `"to": 0.5` stops in the middle; without `wipe` it stands there. `"show": "both"`: one above the other, the second with `next` |
| a page, headline, post; the marker under the spoken words | `{"use": "post", "plate": "robots.headline", "when": "2 Mar 2026", "do": [{"at": "@start", "act": "land"}, {"at": "six", "act": "mark", "words": "6 lakh attendees in person"}]}` |
| closer on the marked line | `{"at": "gpus", "closer": true, "crop": "line", "do": [{"at": "gpus", "act": "mark", "words": "20,000 GPUs"}]}`; `{"part": "point"}`: closer still |
| several pages as a pile | `{"use": "post", "plate": "robots.pages", "do": [{"at": "two", "act": "next"}, {"at": "three", "act": "next"}]}`; `"pile": false`: the one before slides away |
| a number beside it | `"count": {"to": 600000, "lakh": true, "what": {"en": "people came", "te": "మంది వచ్చారు"}, "when": "16-21 Feb 2026"}`, act `count` {until}. `"short": true`: "2.4M" (with `lakh`: "6 lakh") |
| the share arrow, for a film that asks to be sent on (the usual ending does not) | `{"use": "clip", "plate": "robots.rover", "about": "...", "do": [{"at": "send", "act": "share", "text": {"en": "TO ONE FRIEND", "te": "ఒక FRIEND కి"}}]}` |

- In all three: `ring`, `arrow` {from}, `light` (the rest goes dark; a second one moves the light), `mark`, `name` {text, side}, `off`; where: `box` [x, y, w, h] in the px of the imported picture (`import.py` prints its size), `words`, `to` [x, y] or `follow`. Colours: `"tone": "red"` (usual), `white`, `yellow`, `green`.
- **`share`** {text, place} (also in `art`): a white arrow on a round button of dark glass, our own drawing, nobody's logo. It flies in on its word, gives one small push the way it points, and stays until the shot ends (no `until`, `off` leaves it, one in a shot); it needs 26 frames. `text`: at most 4 words and 24 letters, or leave it away. `place`: `right` (usual: low at the right, over the caption and left of YouTube's buttons; above the seam or the presenter's head inside the picture), `left`, `high-right`, `high-left`. It keeps off the caption by itself. `check` says when it lies on a title, the source line or another text, or on what a ring, a marker or a name shows; a face nobody measures: look at the stills and take another `place`. Only films that use it are drawn with its file (`shots/sharing.tsx`).
- `note`: one smaller line under the title: `"note": "A person sits inside it"`.
- `label` (usual: by its `kind`, see "True labels"; `""`: none), `source` (usual: `credit` of the piece), `when`: its date, needed when the thing is older than two days. The word "Source:" comes by itself.
- Crops: `screen` (all of it), `mid`, `wide` (smaller), `line` and `{"part": "point"}` (what the last ring, marker ... is about), `{"box"}`, `{"focus", "zoom"}`. A closer crop stops by itself before the picture is enlarged too much; the plan refuses what is soft already.
- "Enlarged N times in 4K" is measured where the picture stands in the end: a small piece may fill the place above the seam of a `split` moment although it is too small for the whole screen. `fields` only says it (`check`: "soft in 4K").
- `"version": 2`, on a picture that fills the film: `{"box": [x, y, w, h]}` in `crop` and `lean` is what one SEES, all of it, as large as the screen allows (before, it was fitted into the middle 770 px). And a `closer` after a `lean` goes from there to its own `crop`: `{"at": "seat", "closer": true, "crop": {"box": [300, 900, 500, 500]}}`. Without version 2 the lean goes on through the closer shot; `plan` and `check` say "its crop ... is never seen".
- A clip may stand up to 6 seconds in one shot. When it is over too early the plan says so: slower, an earlier `from`, or `"stay": true`.
- A video with several pictures inside it, or a cut in it: `crop`, `from` and `seconds` in `material.json` take the good part.
- Every text of a shot may be one for each language. `photo` is still the shot for our own library.
- A 4K frame takes 0.7 to 1.2 s here with one tab, before and after 1.7.

### The small word "Illustration" on our own pictures
Every shot type of ours that shows a photo-like picture (`world`, `photo`, `laptop`, `phone`, `monitor`, `hardware`, `cable`, `lock` ...) takes `word`: `"word": true` ("Illustration", small, top left), `"word": "Our picture"`, `"word": {"at": "right"}` or `"low"` (over the caption) when something stands there. `art` has it always. `check` says "look: ..." when such a picture without it (and without a `mark` on its screen) stands beside the name of a real place, company or event, and a PROBLEM when the word lies on another text. Only films that use it are drawn with its file (`shots/small.tsx`).

## The map
Whole example: `examples/map.json` (space to a port, a sea route, a followed land route, before and after, night, New York). Real satellite pictures on the round Earth, one flight, everything over them drawn sharp by us.

**1. The places stand once in the film**, beside `scenes`:
```json
"map": {
 "places": {"port": {"at": [17.69, 83.28], "name": {"en": "Visakhapatnam Port", "te": "విశాఖపట్నం పోర్ట్"}, "in": "Andhra Pradesh, India"}, "singapore": {"at": [1.29, 103.85], "name": "Singapore"}},
 "areas": {"india": {"is": "India", "name": "INDIA", "label": [22.6, 79.2]}, "ap": {"is": "Andhra Pradesh, India", "name": "Andhra Pradesh"}},
 "routes": {"sea": {"through": ["port", [13.2, 83.4], [6.35, 95.4], "singapore"], "kind": "sea", "approximate": true}}}
```
`at` is [latitude, longitude], right to 300 m, from two sources. An area is a country or "state, country"; `label`: where its name stands. A route goes smoothly through places and points (`kind`: `sea` cyan, `land` amber, `air` white); `approximate`: the words stand under the counter; `km`, `ms`: the true numbers when they are known (else the length of the line, and the time of light in glass). Over the date line write the longitudes as they are (175.5, then -160). An area may have `also`: a second name ("(Kerala)"), for the act `also`. A place may have `also` (a second line on its card), `day` ("2026-11-22": the clearest day near it; "2026-11-22!": exactly that day; a place without one takes the day of a place less than 25 km away, so a flight between them stays in one light), `days` {"before": "2018-02-15"} (the act `day`), `"usgs": true` (United States: from 12 km down pictures from an aeroplane).

**2. Its pictures are fetched once** (1 to 5 minutes a film, 15 to 80 MB, where there is internet): `news/work/venv/bin/python -I news/kit/maps/fetch.py D <film>`. It reads from the shots how near each place is seen. Again after a new place, area, or nearer view; what is there is kept (`--again`: all anew). It writes `D/public/maps`, the entry `map-<film>` in `D/photos.json` and `D/<film>/map-credits.txt`: these lines belong in the posting text.

**No holes.** Sentinel's yearly picture (EOX) has places without a picture: flat dark blue in shallow sea, white blocks of cloud. fetch.py finds them in every sheet it makes, fills them with NASA's picture of the same place (tone, contrast and grain of the ground round it, soft edge, the coast stays) and says where: `s2-9-419-200-12x16.webp: 12 holes filled ...  white with cloud, 121 km wide, round 30.52, 115.21`. Snow, salt, sand, cities and water that was really seen stay as they are. Single small puffs may stay. Snow that lay only in one winter picture (Tibet) counts as cloud where NASA's summer picture is bare. About 30 s more for a sheet. For sheets that are there already:
- `fetch.py D <film> --holes` only looks (or one file instead of the film: `D/public/maps/s2-....webp`); `--mend` repairs them where they lie, and the film's map pieces are drawn again; `--keep` (also without `--mend`) leaves the untouched sheet in `D/public/maps/before`.
- The fresh day of a place lays all squares of that day together (a town on the edge of two squares is no "no clear day" any more), goes softly over into the open sea where nobody photographed, and fills a few small clouds with the same ground on the next clear day. Each is said in one line. The deep sea of the day is nearly black: it takes NASA's blue from 1.5 km off the coast on. Look at the flight all the same, every 6th frame: `K stills <film> en 290-552/6 --cols 11`.

**3. Shots.** `{"at": "@start", "use": "map", "about": "...", "view": {"to": "port", "across": 9, "tilt": 38}, "do": [...]}`: no `plate`, no `crop`. `across` is the km across the screen and the only measure of height: 14500 the whole Earth, 9 a port, 1.6 a building in the United States. Space: `"view": {"at": [4, 50], "across": 14500}`.

| Action | |
|---|---|
| `fly` {to, across, tilt, turn, count} | to a place, area, route (these fit themselves) or [lat, lon]; needs `until`, the cue at which the camera stands. Out, over and in by itself. Two in a row: the second begins where the first ended. `"count": "height"`: the camera's height runs along |
| `light` {area, states} | the area lights up, its border is drawn, the rest darker; the next one takes the light over. `"states": true`: thin state borders (India) |
| `pin` {place, text}, `name` {place} | the pin lands, its card opens; or a small point with its name |
| `route` {route, count, follow, tilt} | the line grows until its cue, its places show their names as the light passes. `count`: "km" or "ms". `follow`: 420: the camera goes with it at that many km across |
| `also` {area} | the area's second name (its `also` in "map") comes under the first one, at its own cue, without a dot; the area is lit in the same shot |
| `ring` {place, km} | a yellow ring is drawn round a place, `km` wide on the ground (left out: as wide as a thumb); goes at `until` |
| `words` {text, place} | one line of your own: "possible route", "0.1 s". At the top, under the counter when one runs, the next line takes its place; with `place` it lies on the ground there, under the `ring` when the place has one. Gone at `until` |
| `day` {show} | another day of the same place, "before" or "now"; the date stands on it |

- What lies behind a tilted camera is not drawn, nor a pin whose place is far out of the picture. A `ring` or `words` at a place that is out of the picture all the time is a PROBLEM in `plan`. The counter stands at the top: a pin that opens while it runs stands at y 740 or lower; `check` says when the two, or your own words, lie on each other.
- A shot of a map may last 210 frames and hold 8 actions. Longer: `"closer": true`, there it means "the flight goes on", without a cut.
- Calm: 60 to 150 frames a flight, then a second of standing (it drifts by itself). From space to a street stop once or twice: country, state, place.
- It stands above the presenter's head or the seam by itself, in the wide format too. Enter with `cut` or `flash`, never a whip, in or out.
- `"mood": "night"` is for 1500 km across and more. Clouds of a real day (20 March 2026) are seen only from space.
- Sharp enough: Sentinel sees 10 m a px, so about 2.5 km across is the nearest for the world and 1 km for the United States when the aeroplane pictures came (their service is often slow: fetch again later). The plan says so.
- **Borders**: the map shows India as India's own maps do, because that is what an Indian audience expects; for another audience this is the place to change. Countries only from Natural Earth's India file, India's states from DataMeet. `fetch.py D --proof` shows point by point that Gilgit, Skardu, Muzaffarabad, Aksai Chin, Shaksgam, Siachen, Tawang and Kibithu lie in India; without one of them the tool stops.
- **Pictures and their licences**: far away NASA Blue Marble, VIIRS clouds, city lights (public domain); nearer EOxCloudless 2016 by EOX (CC BY 4.0; 2018 and later are NonCommercial: never); from 60 km down one clear Sentinel-2 scene of the last weeks (Copernicus). The small line on the picture says what is seen now.
- Time: 4K about 1.2 to 2.2 s a frame with one tab, 1080p 0.8. Each tab needs about 0.6 GB more than a photograph.
- How it is made: `shots/map-eye.tsx` (camera, numbers only), `map-globe.tsx` (the ball: WebGL 2 in software, the program SwiftShader that the browser of the kit has), `map.tsx` (the words of the film and what lies over the ground). Same frame, same picture, in any order.

## The full video
One a day, 1920 x 1080, 8:02 to 8:30 (from 8:00 YouTube allows advertisements in the middle), made from the day's three Shorts: their plans, voices and clips of the presenter. Nothing is recorded or filmed for it. A phone stands whole in its room only with one large thing on it (clock, guess, channel, one message). Its framing is computed (`video/wide.ts`), nobody frames 370 shots by hand. No panels, no lists: one photograph fills the frame; only a message that travels from one machine to another divides it, for up to three seconds.

**Every day** (`F` = `node news/kit/render/full.mjs` with `KIT_CONFIG` as above; the three Shorts are planned and have their voices and pictures of the presenter):
1. `F new day2-full <short 1> <short 2> <short 3> --next "Tomorrow's topic" --title "One|Two|Three" --title-te "..|..|.." --plates "a|b|c"` writes `D/day2-full/day.json`. Without `--plates` the chapters show the usual photographs (a note says so). A PROBLEM about "one picture, half of it would have to go" means that a Short says two things in one shot: divide that shot in the Short.
2. `K plan day2-full en` and `te`: length, crossings, problems. `F table`: the film as a list, `F joints`: where the voices meet and how silent it is there. Listen to every joint once.
3. `K check day2-full en`: the merge, sameness, and in the browser two frames of every shot against the wide zones (name shots and every frame that matters is measured). At its end the list "to look at" of the framing rule: draw those, `K stills day2-full en 1.fix.1 3.lock`, and look.
4. What is wrong goes into `fix` of the day file, by shot id; plan and check again. `K stills day2-full en all --three --scale 0.25 --out <folder>` once a film; Telugu by itself.
5. `K render day2-full en` (1920 x 1080) and `--uhd` (2560 x 1440, for delivery: YouTube gives that size a better picture). `--status`, `--only`, `--join`, a scene or piece by name, `--excerpt`: as with a Short. It can be stopped at any time and called again WITHOUT names: finished pieces stay (a piece that is named is always drawn anew). It joins, makes the sound, and `verify.py` is the gate; `K verify day2-full en [--uhd] [--sheets]` runs it alone.
6. Beside `plan.json`: `chapters.txt` for the description, `subtitles.srt`. Set YouTube's end screen from "Subscribe to" on: two videos at the right.

**The day file** (`core/day.ts` has every field; whole example: `news/kit/fixtures/day1-full/day.json`):
```json
{"film": "day1-full", "format": "wide", "gold": "42", "clock": "Tue 22 Dec 10:14", "next": "Inside an MCP message",
 "items": [{"film": "what-is-mcp", "from": "hook"},
  {"chapter": 1, "title": {"en": "What MCP really is", "te": "..."}, "plate": "cable_out", "frames": 60},
  {"film": "what-is-mcp", "from": "shop", "to": "answer", "drop": ["ask", "answer.12"]}],
 "crossings": 8, "end": {"hold": 270}, "fix": {"3.radio.6": {"crop": "screen", "lean": false}, "3M6": {"side": "left"}}}
```
**Time to think**: `"think": {"2.quiz.3": 40}` (or `{"en": 40, "te": 30}`) puts so many silent frames after a shot that asks something: the picture, its caption and its countdown go on, a clock ticks. Never in a shot with the presenter. `F new` uses it before it puts in a second recap to reach eight minutes. **One story**: `"to": "Priya's Mom\n14 Lake Road"` prints one receiver on every parcel with the day's value; `"names": {"Customer": "Priya"}` renames whole texts on screens. A chapter may have `"line"`, a small line under its title that says where the story goes back to. What is kept has to end with a sentence, else the plan has a PROBLEM.

Ids get the number of their Short in front: shot `1.shop.2`, scene `1.shop`, moment `1M3`. `fix` of a shot: `use` `plate` `screens` `print` `acts` ({"tag": [{"side": "left"}]}: other arguments for its first tag) `crop` `move` `keep` `enter` `extra`, `view` {s, focus, at} (stage px per photograph px, its point `focus` at stage point `at`), `"lean": false`, `cross` (`false`: none here); of a moment: `side`. A photograph for a chapter has its thing on one side and a quiet other side. A change of a Short (`film.json`, voice, pictures of the presenter) comes into the full video by itself with the next `K plan`.

**Its stage** (`core/zones.ts`, after `setStage('wide')`): subject [96, 44, 1824, 896]; caption [260, 938, 1660, 1042], 66 px, one line; the presenter 0.62, right (from x 1384) or left (from x -62) for a whole moment, things beside them in [60, 44, 1490, 896] or [440, 44, 1860, 896]; name bottom left, bottom right while they stand left; beside the presenter a caption is 1100 px at most and moves to their free side as far as it has to (`LINE_BESIDE`); they stand left when a photographed finger comes from the right; in the last picture x 1180 to 1836 stays empty.
**What check says and what to do.** The rule itself keeps faces, a phone in a raised hand, tags that fall and the time under a phone's message clear, and puts the presenter on the free side of a person. "is behind the presenter": another `side`, or `crop`. "covers": a `view` with a smaller `at` y. "the picture jumps": another `plate` or `crop`. "soft": another photograph, or it stays under 1.5 s. "lies where YouTube puts the next videos": only in the last picture; nothing may.
**A copy of the workshop** needs its own `D/public/film` (the other folders of `public` may be links): two copies on one folder turned each other's links to the presenter's pictures, so the kit refuses it now. Before a whole render: commit, start no other copy on this data, change no code of the kit (every change makes all pieces old).

**For builders.** Never keep W, H or a zone in a constant at the top of a file: the stage changes in one process. The Shorts may not change by one px: `node news/kit/render/proof.mjs` (5 to 8 minutes; `--plans` in seconds) before and after work on `video/`, `shots/`, `screens/`, `core/`. Tests: `kit.test.mjs`, `share.test.mjs`, `reel.test.mjs`, `split.test.mjs`, `vfx.test.mjs` and `wide.test.mjs`. A crossing's second machine is a shot inside `cross.other`: whatever walks over the shots of a plan has to look there too (`withOther` in `render/lib.mjs`).
**Time and size** (a film of 14,600 frames, four processor cores). One tab: 1080p about 1.2 s a frame, 1440p 1.9 to 2.7; three tabs, 1080p: 0.5. So one language takes 2 to 5 hours in 1080p. On three rented computers (`news/cloud/`) 30 to 45 minutes. At most 10 Mb/s and 18 Mb/s: 0.6 GB and 1.1 GB. `K captions <film> te --every 8` draws the wide captions on sheets.

## What check finds, and how fast
`K check <film> te` prints `PROBLEM` for every fault; its last line is `all clear` only when there is none, and says so when only some shots were looked at.
- **In seconds, after a small repair.** `K check <film> en --only ask.3,M4,467-522`: these shots, moments or frames alone. Or keep the plan before you begin, `cp D/<film>/en/plan.json /dev/shm/x/old.json`, and `K check <film> en --since /dev/shm/x/old.json` looks at the shots that are another picture than in it (other data, or a picture file newer than that plan). A whole check that is cut off goes on where it stopped: every finished shot is kept. Check needs none of the presenter's pictures drawn; it never waits for their light.
- **Without the browser, at once** (`render/faults.mjs`): a big line that leaves before the voice has said its last word, stands less than half a second with it, or stops in the middle of its sentence; a word (`text` of an action) or a counted number that stands less than half a second; a title, screen or source line of a drawing that names the channel of the other language (config `channel`): give each language its own piece or a `source` on the shot; the first picture of the film: an empty title, the presenter's pictures missing or standing still.
- **No fault**: a caption on its way in or out with the presenter; a pin or a tag that the camera has left behind, or that `off` has taken away. A place of a map that is never on the screen is one.
- **`K verify`** looks for green screens only in shots whose photograph has a screen to fill (a hose, tiles, a cube of a real picture are green themselves). A real clip that is dark itself is a `note` with its shot, a picture that is black though its source is not is a `FAIL`. Last line: `ALL OK`, or `SOMETHING FAILED`.
- **`"mark": "our drawing"`** on a screen: a small grey word at a quiet place (between clock and battery, under the name of a chat, in the lower right corner of a laptop, in the tab bar of a terminal). For every screen whose words are ours and could be taken for real ones: messages, chat, comments, talk, pay, week, bits, list, cards, form, editor, table, terminal. English or Telugu, or one for each: `{"en": "our drawing", "te": "మా బొమ్మ"}`; 18 letters at most.
- `tag` (world, photo) and the card of a `pin` may be Telugu: the kit's Telugu face, measured with its own widths. Long ones: a smaller `size`.
- **The presenter's pictures** (light of the room, shadow; `render/pictures.py`): two programs that want the same moment do not disturb each other, one waits; a run that was cut off goes on where it stopped; no file is ever empty or half, "the disk is full" is said in these words and the same command goes on after there is room.

## For builders
**One file, one line.** A shot type is `shots/<use>.tsx` and a line in `shots/index.ts`; a screen is `screens/<app>.tsx` and a line in `screens/index.ts`. End its lines there with `// +name`: then they count in the fingerprint only of films that use it, and no older piece is drawn again (its `examples/<name>.json` never counts; lines of `video/Measure.tsx` that end in `// +check` only measure and do not count either). A screen gets the field `mark` by `export const x = marked({...})` (`screens/mark.tsx`). Export a const of the file's name (`phone.tsx`: `phone`). Helpers of one type stay in its file or in a file of their own beside it. A file that does not compile is left out with a warning, so nobody is stopped. All types: `core/types.ts`.
```tsx
export const phone: ShotDef = {use: 'phone', does: '...', fields: {}, acts: {buzz: {does: '...', sound: 'phone_buzz@-16.5', args: {}, frames: 14}}, check: (shot, plate) => [], draw: (p) => <Phone {...p} />};
export const terminal: ScreenDef<Data> = {app: 'terminal', does: '...', fields: {'lines!': '...'}, acts: {...}, check: (data) => [], parts: (p) => ({line1: rect}), line: (data, acts) => 'line1', draw: ({t, w, h, data, acts, big, cut}) => ...};
```
- **Time.** `t` is seconds on the SHOT's clock: 0 at its cut, going on through a closer shot (`cut`, `end` are there too). Never film time. Same data, same `t`: same picture in both languages. No state, `Math.random`, `Date`, timers, CSS blur.
- **Actions.** `acts.at('send')` is its time, `Infinity` if the shot has none; `acts.when('send')` is long past instead (what no action brings is there). Then `prog(t, acts.at('send'), 0.2)`, `bump(...)` of `ui/time.ts`. A second one: `acts.at('print', 1)`. Arguments: `acts.get('print')?.line`.
- **Text over time.** `types: (data, act, acts) => ({text, kind: 'key' | 'phone' | 'token'})` in the action's spec and `typed(t, text, kind, act)` while drawing: length, end and the sound of every letter follow from it.
- **Sounds.** `sound: 'pop@-20 + glint@-26'` (name@dB) in the spec; the planner writes them with frames into plan.json `sounds`, letters included. `K sounds` lists all names; a new one is a line in `audio/names.json` and in `play` of `audio/mix.py`. One made of recordings: its pack with address, author and sum in `audio/sounds/packs.json` (CC0 only), a recipe in `recipes.py`, its stand-in in `audio/recorded.py`, its line in `CREDITS.md`; never a recording in this repository. `python audio/mix.py --names` plays them all once.
- **`fields`, `args`** are the documentation and the check: an unknown one is refused, one ending in `!` is needed. `check` runs in Node (no DOM): say in plain words what to change. `hints(data, acts)` of a screen runs after planning and gives notes: what an author may not have meant. `refuse(data, acts, size, now)` (with `telugu`: `Extras` in `core/schema.ts`) gives problems that show only with the actions and the size of the screen.
- **Stage.** One system of px: 1080 x 1920, zones in `core/zones.ts`. Inside a photograph: its own px. On a screen: canvas px `w` x `h`.
- **A shot** is nearly always `<ScreenShot p={p} look={LAPTOP} spill="#C9D6FF" over={(t) => hands} >{(t) => lights}</ScreenShot>` (`video/ScreenShot.tsx`): photograph, camera, crop, moves, closer, moment, common actions, keep marks come with it. `shots/laptop.tsx` is the pattern. The camera for a light that leaves the glass: `camOf(p, t)`, `screenPoint(plate, cam, x, y)`, drawn in `<Over>`. Moving cut-outs: `Cut` in `video/pieces.tsx`; print: `video/Paper.tsx`; lights: `ui/Travel.tsx`.
- **What a type may say beside its ShotDef** is in `ShotExtras` (`core/schema.ts`): `longest`, `actions`, `own` (fields the plan adds: a true label in this language), `enlarged` (how large its picture stands, measured after the moments are known).
- **Colours** `ui/tokens.ts`, `ui/look.ts`; widths without a browser `ui/text.ts`; the gold value `withGold(text)`, `splitGold(text)`: never write 42. Nothing about a topic, a person, an account or a path in the code.
- `ui/`, `video/`, `core/` are shared: add, do not change what others use.
- Types: `node_modules/.bin/tsc -p news/kit/tsconfig.json`. `node --test news/kit/render/*.test.mjs` (fingerprints, values of film.json). Then `K stills` in both languages, `K check`, and look.

**A photograph** is known by `D/photos.json` (made by `K photos --build`, see "Your own photographs"). What you measure or choose by eye goes into `D/photos-by-eye.json`: `crops` {name: {s, focus, at}} (`s` stage px per plate px, plate point `focus` at stage point `at`; `name@presenter` for the moments), `subject` [x, y, w, h], `loose` (pieces the bare picture lacks: all are drawn when one moves), `pivot` {piece: point it hangs from}, `screens` {main: {quad, canvas, `soft`, `bloom`}} (`bloom` 0 to 1: how much of a lit screen's glow lies on what is round it, 0 where a hand stands before it; `soft`: the screen is out of focus, edge sigma in photograph px, such as `grandpa_hand`: live text is drawn as soft as the picture, by its own shadow; lines and pictures on it stay sharp, so give it large words, no app with frames), `after` (the photograph once the stamp is down), `points`, `open` [framings that need no `keep`], `paper` with `paperLook`, `pieces`, `big`, `exposure`. Then build again.

## Commands
`K plan|check|stills|render|verify|words <film> <en|te> [what] [options]`, `K photos`, `K types`, `K help`. For 4K `check` also names shots whose photograph is enlarged a lot: city, data-center and people photographs (1216 px wide) are for whole-screen shots, not for `line`.
What: `ask.3`, `ask`, `M3`, `moments`, `all`, `467`, `467-522/5`.
Check: `--only shop.2,M3` `--since <old plan.json>` `--again` `--plain`. Stills: `--three` `--zones` `--bare` `--nohost` `--scale 1` `--cols 6` `--out dir`. Render: `--status` `--only` `--join` `--half` `--uhd` `--draft` `--sheets`. `K words <film> en --from <words.json>` takes this film's scenes out of a longer film, voice too.
Pieces (a scene, cut at the moments) lie in the work folder, known by what they are drawn from: the code of their shot types, their part of the plan, and what is IN their pictures (the presenter's too), not the dates: a picture that is written again with the same bytes makes nothing old (`<work>/contents.json` remembers what was read; it may be deleted). So a scene that only moved is not drawn again. One render at a time: the lock is taken by itself.

## Your own photographs
The kit knows about 120 photographs by name (`K photos` lists them: a desk with a laptop, a phone in a hand, servers, streets ...): where their screens and papers are, how the camera may stand. The pictures themselves are NOT in this repository. In their place stands a drawing made by code, once, when a shot needs it (`render/stand_ins.py`), so every shot type works at once.
- **Put your own there**: `news/work/photos/library/<name>.webp` (the name that `D/photos.json` gives under `photo`), the same size in px, the screen at the same corners (`quad`). Then `K photos --build`. A photograph with a screen has a second file, `<name>_fg.webp`: the same picture with the screen cut out (transparent). Make them in any picture program or with an image model; the corners in the entry tell you where the screen has to be.
- **Add one**: `K photos --add <name> <file>`. Use it as `"plate"` of the shot types `photo` and `world`, or as `"room"` behind the presenter. Its entry is in `news/work/photos/plates.json`; add there what you need: `"see"` (a line for the search), `"subject"`, `"points"`, `"screens": {"main": {"quad": [[x, y] four corners from the upper left, clockwise], "canvas": [1200, 800]}}` with `"fg"`, `"behind"`, `"crops"`.
- News films hardly need them: their pictures are real videos, photographs and pages (`clip`, `picture`, `post`) and the map.

## Setup
`npm run news -- setup`, then `npm run news -- doctor`. The settings of a workshop, `news/work/<workshop>/kit.local.json`, are written by themselves from `news/config.json` (`render/config.mjs` explains every field); delete the file and it is written anew. `data`, `work` (a fast disk; it may be deleted at any time), `browser` and `python` (empty: found by itself), `channel` for each language {name: small on every picture, title, handle, portrait, motto}, `pace` {en, te} (how fast a voice speaks, for estimates), `photos`, `lines` (the finished sentences), `lock` (one file for several workshops: one render at a time), `ocr` (a folder with rapidocr-onnxruntime, only for pictures of posts without `words.json`). Generated: `D/photos.json`, `D/public`, `plan.json`, `moments.json`.
The kit speaks English (`en`) and Telugu (`te`). Another language needs its letters measured (`core/captions.ts`, `ui/text.ts`), its labels (`shots/labels.tsx`), and its name in `kit.mjs` and `render/`.
Tests: `npm run news:test`. They need no photograph, no film and no setting of yours (`render/test-workshop.mjs`).

## Whose work is in here
Remotion (https://www.remotion.dev, its own licence: free for people and small companies, larger ones need a paid one) draws the frames. Fonts: Anek Latin and Anek Telugu, JetBrains Mono, IBM Plex Serif, all SIL Open Font License 1.1 (`ui/serif/LICENSE-ibm-plex-serif.txt`). The signs of LinkedIn and Instagram: simple-icons (CC0); the names and signs belong to their owners. Map pictures are fetched from their makers and never stored here: see "Pictures and their licences" above. The music and nearly every sound are made by the kit's own code; the 28 recorded sounds are fetched by you from their own pages, all in the public domain (CC0), their makers are named in `audio/sounds/CREDITS.md`.
