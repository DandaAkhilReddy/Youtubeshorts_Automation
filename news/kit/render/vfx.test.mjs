// node --test news/kit/render/vfx.test.mjs   pieces of our own effects in a film ("<film>.vfx-<shot>-<language>"), and what the last clip needs: cards for one to three accounts, words that stay together. No browser.
import './test-workshop.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {test} from 'node:test';
import {core, json, KIT, photos, PYTHON} from './lib.mjs';
import {drawnFrom} from './print.mjs';

const {planFilm, estimateWords, sameness, REGISTRY} = await core();
const example = json(join(KIT, 'examples/vfx.json'));
/** A finished piece as real/import.py enters it: a clip that says itself that it holds our effects. */
const piece = (id, label, size = [1080, 1920]) => ({
  ...photos.plates.desk,
  size,
  screens: {},
  pieces: {},
  real: {
    film: 'ex-vfx',
    id,
    kind: 'clip',
    is: 'clip',
    label,
    ground: 'ground.webp',
    dark: false,
    was: size,
    credit: {},
    source: 'Example Robots',
    fps: 30,
    frames: 300,
    files: Array.from({length: 300}, (_, i) => `f-${i}.webp`),
  },
});
const OUR = {en: 'Real video, our effects', te: 'Real video, మా effects'};
const plates = Object.fromEntries(
  ['en', 'te'].flatMap((l) =>
    ['door', 'hall'].map((n) => [
      `ex-vfx.vfx-${n}-${l}`,
      piece(`vfx-${n}-${l}`, OUR[l], n === 'door' ? [1080, 1000] /* above the presenter */ : undefined),
    ]),
  ),
);
const own = {...photos, plates: {...photos.plates, ...plates, 'ex-vfx.robot': piece('robot', undefined)}};
const planOf = (film, lang = 'en') => planFilm(film, lang, estimateWords(film, lang), REGISTRY, own);
const with_ = (change) => {
  const film = structuredClone(example);
  change(film.scenes, film);
  return film;
};
const bad = (change, text, lang = 'en') => {
  const got = planOf(with_(change), lang).problems.join('\n');
  assert.ok(got.includes(text), `wanted "${text}", got:\n${got}`);
};
const shot = (p, id) => p.shots.find((x) => x.id === id);
const shotOf = (scenes, id) => scenes.flatMap((x) => x.shots).find((x) => x.id === id);

test('the example: both languages, one flight under two shots with two labels, and nothing jumps', () => {
  for (const lang of ['en', 'te']) {
    const p = planOf(example, lang);
    assert.deepEqual(p.problems, [], lang);
    const [hit, who] = [shot(p, `hit-${lang}`), shot(p, `who-${lang}`)];
    assert.equal(hit.plate, who.plate);
    assert.equal(hit.to, who.from);
    assert.ok(Math.abs(who.extra.from - hit.extra.from - (who.from - hit.from) / 30) < 0.002);
    assert.notEqual(hit.extra.label, who.extra.label);
    assert.deepEqual(sameness(p), []);
  }
});
test('the same video that does not go on where it was is still a jump', () => {
  const jumps = (change) => sameness(planOf(with_(change))).some((x) => /who-en: the same photograph/.test(x));
  assert.ok(!jumps(() => {}));
  assert.ok(
    jumps((s) => (shotOf(s, 'who-en').from += 0.1)),
    'three pictures are left out',
  );
  assert.ok(
    jumps((s) => delete shotOf(s, 'who-en').move),
    'one of the two moves',
  );
  assert.ok(
    jumps((s) => (shotOf(s, 'who-en').crop = {box: [0, 0, 540, 960]})),
    'it is nearer',
  );
  assert.ok(
    jumps((s) => (shotOf(s, 'hit-en').speed = 0.5)),
    'its time runs slower',
  );
});
test('a label changes up to 40 frames before its word, and only in a piece of our effects', () => {
  const plain = planOf(with_((s) => delete shotOf(s, 'who-en').after));
  assert.equal(shot(plain, 'who-en').from - shot(planOf(example), 'who-en').from, 7); // 2 before the word without it, 9 here
  bad((s) => (shotOf(s, 'who-en').after = -41), '"after" is 1 to 30 frames after its cue');
  bad((s) => (shotOf(s, 'hit-en').after = -9), '"after" is 1 to 30 frames after its cue');
  bad((s) => (shotOf(s, 'who-en').plate = 'ex-vfx.robot'), '"after" is 1 to 30 frames after its cue');
});
test('a sound on every move: 24 of them, at any picture of the piece; elsewhere 4', () => {
  const sounds = (n, last = 60) =>
    Array.from({length: n}, (_, i) => ({
      at: '@start',
      act: 'sound',
      name: 'tick@-30',
      after: 1 + Math.round((last * i) / n),
    }));
  const p = planOf(with_((s) => (shotOf(s, 'hall-en').do = sounds(24))));
  assert.deepEqual(p.problems, []);
  assert.equal(p.sounds.filter((x) => x.shot === 'hall-en').length, 24);
  bad((s) => (shotOf(s, 'hall-en').do = sounds(25)), '25 actions; 24 at most');
  bad((s) => Object.assign(shotOf(s, 'hall-en'), {plate: 'ex-vfx.robot', do: sounds(5)}), '5 actions; 4 at most');
  bad(
    (s) =>
      Object.assign(shotOf(s, 'hall-en'), {
        plate: 'ex-vfx.robot',
        do: [{at: '@start', act: 'sound', name: 'tick', after: 30}],
      }),
    'anything later needs its own cue',
  );
  bad(
    (s) => (shotOf(s, 'hall-en').do = [{at: '@start', act: 'light', box: [0, 0, 9, 9], after: 30}]),
    'anything later needs its own cue',
  );
});
test('another sound under a piece of our effects asks for no new drawing; everywhere else it still does', () => {
  const of = (plate, name) => {
    const p = planOf(
      with_((s) => Object.assign(shotOf(s, 'hall-en'), {plate, do: [{at: '@start', act: 'sound', name}]})),
    );
    const x = shot(p, 'hall-en');
    return JSON.stringify(drawnFrom(p, x.from, x.to));
  };
  assert.equal(of('ex-vfx.vfx-hall-en', 'tick'), of('ex-vfx.vfx-hall-en', 'pop'));
  assert.notEqual(of('ex-vfx.robot', 'tick'), of('ex-vfx.robot', 'pop'));
});
test('the label of a piece of our effects may name the real thing in it; any other piece still has to be what its label says', () => {
  const said = (id, label) => {
    const p = planOf(with_((s) => Object.assign(shotOf(s, 'hall-en'), {plate: id, label, do: []})));
    return p.problems.join('\n');
  };
  assert.equal(said('ex-vfx.vfx-hall-en', 'Real post, our effects'), '');
  assert.match(said('ex-vfx.robot', 'Real post'), /says this is a real page/);
  assert.match(said('ex-vfx.vfx-hall-en', 'Company video of 2022, our effects'), /has 34 letters, 28 at most/);
});
test('"fade": how dark the top of a picture is, 0 to 1', () => {
  bad((s) => (shotOf(s, 'hall-en').fade = 2), '"fade" is 0 to 1');
  bad((s) => (shotOf(s, 'hall-en').fade = 'none'), '"fade" is 0 to 1');
});
test('the last clip: one to three accounts, one user name for each language, buttons that exist', () => {
  const follow = (s) => s.at(-1).shots[0];
  assert.equal(planOf(example, 'te').shots.find((x) => x.use === 'follow').extra.accounts[0].name, 'yourtelugu');
  assert.deepEqual(
    planOf(
      with_((s) => {
        follow(s).accounts.pop();
        follow(s).do.splice(2, 1);
      }),
    ).problems,
    [],
  );
  const text = '"accounts" is one to three of {"on": YouTube | Instagram | LinkedIn, "name": the user name}';
  bad((s) => (follow(s).accounts = []), text);
  bad((s) => follow(s).accounts.push({on: 'YouTube', name: 'fourth'}), text);
  bad((s) => (follow(s).accounts[0].on = 'Elsewhere'), text); // it would stand there with the sign of another network
  bad((s) => follow(s).accounts.pop(), '"tap": there is no card 3, there are 2');
  bad((s) => (follow(s).pressed = 1), '"pressed" is true or false');
});
test('captions "keep": these words stand on one card, also when the line shrinks for them; a sentence still ends its card', () => {
  const cards = (keep) => planOf(with_((_, f) => (f.captions.en.keep = keep))).cards.map((c) => c.text);
  const on = (list, text) => list.some((c) => c.includes(text));
  const all = cards([]);
  const cut = all.findIndex((c, i) => i > 0 && !/[.!?]$/.test(all[i - 1]));
  const pair = `${all[cut - 1].split(' ').at(-1)} ${all[cut].split(' ')[0]}`;
  assert.ok(!on(all, pair));
  assert.ok(on(cards([pair]), pair), `${pair}: ${cards([pair]).join(' | ')}`);
  // over the end of a sentence nothing is kept together, and no card grows for it
  assert.deepEqual(cards(['over! This']), all);
  const notes = planOf(with_((_, f) => (f.captions.en.keep = ['Nobody Says']))).notes.join('\n');
  assert.match(notes, /captions "keep": "nobody says" is never written/i);
  bad((_, f) => (f.captions.en.keep = 'Your Channel'), '"keep" is a list of words that stand together');
  const plain = with_((s, f) => {
    delete f.form;
    f.captions.en.keep = ['Your Channel'];
  });
  assert.match(planOf(plain).notes.join('\n'), /"keep" does nothing here/);
});

/** Python with the packages of the mix, or the test is left out. */
const mix = (code) => {
  const r = spawnSync(
    PYTHON,
    ['-c', `import sys\nsys.path.insert(0, sys.argv[1])\nimport numpy as np\nimport mix\n${code}`, join(KIT, 'audio')],
    {encoding: 'utf8'},
  );
  if (/No module named/.test(r.stderr)) return null;
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
};
test('voice first: while the voice speaks a loud effect steps back, between the words it is as loud as before; a film without effects is left alone', (t) => {
  const got = mix(`
import json
n = mix.SR * 3
r = np.random.default_rng(1)
voice = 0.1 * r.standard_normal(n)
voice[mix.SR : 2 * mix.SR] = 0.0  # it speaks in the first and in the third second
bed = (0.1 * r.standard_normal((n, 2))).astype(np.float32)
out, env = mix.voice_first(bed.copy(), voice)
less = lambda a, b: float(-20 * np.log10(np.abs(out[int(a * mix.SR):int(b * mix.SR)]).mean() / np.abs(bed[int(a * mix.SR):int(b * mix.SR)]).mean()))
quiet, _ = mix.voice_first(0.02 * bed, voice)
print(json.dumps(dict(on=less(0.4, 0.8), off=less(1.7, 1.8), most=float(env.max()), quiet=bool(np.array_equal(quiet, 0.02 * bed)),
    vfx=mix.has_vfx({"shots": [{"plate": "a.b"}, {"plate": "a.vfx-hit-en"}]}), none=mix.has_vfx({"shots": [{"plate": "a.b"}, {}]}))))`);
  if (!got) return t.skip('no Python packages: npm run news -- setup');
  assert.ok(got.on > 6 && got.on < 14, `${got.on} dB under the voice`);
  assert.ok(got.off < 1, `${got.off} dB between the words`);
  assert.ok(got.most <= 15 + 1e-9);
  assert.ok(got.quiet, 'what is quiet enough stays the same to the last bit');
  assert.deepEqual([got.vfx, got.none], [true, false]);
});
