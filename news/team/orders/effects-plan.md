# Plan the effects of a film

You are the planner. Read `effects.md` beside this file first. Look at the film: `SHOTS.md` (its last part names the moments that the director thinks worth an effect), both plans, `proof.md`, the sheets, and the real pieces in `SHOP/data/public/real/SLUG`.

1. Freeze the cuts: `node news/news.mjs vfx cuts SLUG`. From now on no cut of the film moves without doing this again.
2. **Choose**, together 45 to 60 seconds in every language, each shot 2.5 to 8 seconds, one place and one event for a sentence. Count with `vfx times` whether the words leave time for it: a title that could stand still for less than 25 frames, or a place of less than 45, is left out or becomes one with its neighbour.
   - the whole opening, all of block S1: the famous face from picture 0 with the giant hit behind the head, its condition in the small line, the name strap; then a flight into the thing;
   - the real post or headline;
   - four to six key moments, the best word of every 8 to 10 seconds;
   - the what-if question;
   - the loop: its last picture is the one before picture 0.
   Between them real videos run as they are. Neighbouring shots that belong together are one effect: one flight without a cut. Never over the cards of the last clip.
   **In every block of the presenter one or two events go over the edge** of the story's picture: past them, behind their head, a light of the story on them. Then a second or more in which nothing falls.
3. `EFFECTS/shots.json`, as `news/vfx/README.md` describes it: for each shot its place (above the presenter or the whole screen), the ids of the shots it replaces in every language, its label ("Real video, our effects"), its credit.
4. `EFFECTS/PLAN.md`: the colours; the truth of this story in three lines; then for every shot and every word what stands there, from which piece, with its title in every language (at most 5 words, nothing that the film does not say). It says **what** has to be there on which word, how many frames each movement takes, what goes over the edge, and the soft sound of every great event. At most two small shakes in the whole film. How it moves belongs to the artist.
5. Cut out the persons that stand in front of letters: `node news/news.mjs vfx mattes SLUG <piece> ...`, one command at a time, and look at every `look.jpg`: hair, ears, glasses, no missing part. A thing with straight sides needs no net: `news/vfx/README.md` says how.
6. `node news/news.mjs vfx times SLUG <shot>` has to work for every shot.

An event without a cause in the sentence is no idea. When a moment has no strong real piece, leave it to its ordinary cut.

Return the groups: the shots shared out to ARTISTS artists, about the same number of seconds each. The opening and the loop belong to one artist. Then the seconds of each language and the idea that holds it together.
