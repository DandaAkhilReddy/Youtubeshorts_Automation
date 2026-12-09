/**
 * Which version of its storyboard a video was made from, per language: the
 * pictures every language shares and that language's own narration, narrator
 * and YouTube text. Another language's script can change without making the
 * video stale; anything the video shows or says cannot.
 */
import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {formatIssues} from '../../src/core/validate';
import type {Inspection} from '../../src/pipeline/inspect';
import {languageFingerprint, matchesStoryboard, storyboardVersion, strandedVideos, withWaitingVideos} from '../../src/pipeline/madeFrom';
import {made, manifestOf, schedule, slotOf} from '../schedule/fixtures';
import {sampleStoryboard} from './project';

const bytes = (storyboard: Storyboard, indent = 2): Buffer => Buffer.from(`${JSON.stringify(storyboard, null, indent)}\n`);
const edited = (change: (storyboard: Storyboard) => void): Storyboard => {
  const storyboard = sampleStoryboard();
  change(storyboard);
  return storyboard;
};

describe('languageFingerprint', () => {
  const base = sampleStoryboard();

  it('stays the same when only another language changes: its narration, its narrator or its YouTube text', () => {
    const others = [
      edited((storyboard) => (storyboard.scenes[0]!.narration.en = storyboard.scenes[0]!.narration.en.replace(/\s+\S+$/u, '.'))),
      edited((storyboard) => (storyboard.persona = {en: 'roast'})),
      edited((storyboard) => (storyboard.youtube.en = {...storyboard.youtube.en, title: 'Another title'})),
      edited((storyboard) => {
        for (const scene of storyboard.scenes) delete scene.narration.te;
        delete storyboard.youtube.te;
      }),
    ];
    for (const other of others) expect(languageFingerprint(other, 'hi')).toBe(languageFingerprint(base, 'hi'));
    // The language that did change is another video now.
    expect(languageFingerprint(others[0]!, 'en')).not.toBe(languageFingerprint(base, 'en'));
    expect(languageFingerprint(others[1]!, 'en')).not.toBe(languageFingerprint(base, 'en'));
    expect(languageFingerprint(others[2]!, 'en')).not.toBe(languageFingerprint(base, 'en'));
  });

  it('changes for every language when the pictures or the text every language shows change', () => {
    const shared = [
      edited((storyboard) => (storyboard.title = 'Load Balancers')),
      edited((storyboard) => (storyboard.hook = 'One box. Many users.')),
      edited((storyboard) => (storyboard.scenes[0]!.id = 'renamed')),
      edited((storyboard) => (storyboard.scenes = [storyboard.scenes[1]!, storyboard.scenes[0]!, ...storyboard.scenes.slice(2)])),
    ];
    for (const other of shared) {
      for (const language of ['en', 'hi', 'te'] as const) expect(languageFingerprint(other, language)).not.toBe(languageFingerprint(base, language));
    }
  });

  it('is the same however the file is laid out', () => {
    const reverseKeys = (value: unknown): unknown =>
      Array.isArray(value) ? value.map(reverseKeys) : value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, inner]) => [key, reverseKeys(inner)])) : value;
    const reordered = reverseKeys(base) as Storyboard;
    expect(Object.keys(reordered)).toEqual(Object.keys(base).reverse());
    const one = storyboardVersion(bytes(base));
    const two = storyboardVersion(bytes(reordered, 0));
    expect(one.sha256).not.toBe(two.sha256);
    expect(two.fingerprint('te')).toBe(one.fingerprint('te'));
  });
});

describe('matchesStoryboard', () => {
  const now = storyboardVersion(bytes(sampleStoryboard()));

  it('matches a video by the fingerprint of its language, and an older record by the whole file', () => {
    expect(matchesStoryboard({storyboardSha256: 'old', storyboardLanguageSha256: now.fingerprint('hi')}, now, 'hi')).toBe(true);
    expect(matchesStoryboard({storyboardSha256: now.sha256, storyboardLanguageSha256: now.fingerprint('en')}, now, 'hi')).toBe(false);
    expect(matchesStoryboard({storyboardSha256: now.sha256, storyboardLanguageSha256: null}, now, 'hi')).toBe(true);
    expect(matchesStoryboard({storyboardSha256: 'old'}, now, 'hi')).toBe(false);
  });

  it('matches nothing without a storyboard, or with a file that is not one', () => {
    expect(matchesStoryboard({storyboardSha256: now.sha256, storyboardLanguageSha256: now.fingerprint('hi')}, null, 'hi')).toBe(false);
    const broken = storyboardVersion(Buffer.from('{"scenes": ['));
    expect(broken.fingerprint('hi')).toBeNull();
    expect(matchesStoryboard({storyboardSha256: 'x', storyboardLanguageSha256: now.fingerprint('hi')}, broken, 'hi')).toBe(false);
  });
});

describe('strandedVideos', () => {
  const before = storyboardVersion(bytes(sampleStoryboard()));
  const hooked = storyboardVersion(bytes(edited((storyboard) => (storyboard.hook = 'One box. Many users.'))));
  const english = storyboardVersion(bytes(edited((storyboard) => (storyboard.scenes[0]!.narration.en = storyboard.scenes[0]!.narration.en.replace(/\s+\S+$/u, '.')))));
  /** Saturday 5 December, noon in Kolkata: Sunday's videos are still to go out. */
  const saturday = new Date('2026-12-05T06:30:00Z');
  const fromBefore = (language: 'en' | 'hi' | 'te') => ({storyboardSha256: before.sha256, storyboardLanguageSha256: before.fingerprint(language)});
  const week = manifestOf('2026-W49', [
    slotOf('load-balancing', '2026-12-06', 'hi', made({status: 'approved', ...fromBefore('hi')})),
    slotOf('load-balancing', '2026-12-06', 'te', made({...fromBefore('te')})),
    // On YouTube already, skipped, or its time passed: nothing more of them goes out from the folders.
    slotOf('load-balancing', '2026-12-05', 'en', made({status: 'scheduled', videoId: 'v1', ...fromBefore('en')})),
    slotOf('load-balancing', '2026-12-04', 'hi', made({...fromBefore('hi')})),
    slotOf('load-balancing', '2026-12-06', 'en', made({status: 'skipped', ...fromBefore('en')})),
  ]);
  const ids = (found: ReturnType<typeof strandedVideos>) => found.map(({week: label, slot}) => `${label} ${slot.id}`);

  it('names the made videos still to go out that a change to what they show or say leaves behind', () => {
    expect(ids(strandedVideos('load-balancing', before, [week], saturday, schedule()))).toEqual([]);
    expect(ids(strandedVideos('load-balancing', hooked, [week], saturday, schedule()))).toEqual(['2026-W49 2026-12-06-1-hi', '2026-W49 2026-12-06-1-te']);
    // Another language's narration is not what they say.
    expect(ids(strandedVideos('load-balancing', english, [week], saturday, schedule()))).toEqual([]);
    // Another topic's, after their time, or in a slot kept free for the owner: nothing waits.
    expect(strandedVideos('caching', hooked, [week], saturday, schedule())).toEqual([]);
    expect(strandedVideos('load-balancing', hooked, [week], new Date('2026-12-06T14:01:00Z'), schedule())).toEqual([]);
    expect(ids(strandedVideos('load-balancing', hooked, [week], saturday, schedule({reserved: [{weekday: 'sunday', languages: ['te']}]})))).toEqual(['2026-W49 2026-12-06-1-hi']);
  });

  it('holds a video recorded before videos recorded their fingerprint to the whole file, and says so', () => {
    const old = manifestOf('2026-W49', [slotOf('load-balancing', '2026-12-06', 'hi', made({storyboardSha256: before.sha256, storyboardLanguageSha256: null}))]);
    expect(ids(strandedVideos('load-balancing', english, [old], saturday, schedule()))).toEqual(['2026-W49 2026-12-06-1-hi']);
    const inspection: Inspection = {ok: true, storyboard: sampleStoryboard(), issues: [], missingLanguages: [], readyForDaily: true};
    const checked = withWaitingVideos(inspection, {weeks: [old], now: saturday, schedule: schedule()}, Buffer.from(JSON.stringify(sampleStoryboard())));
    expect(checked.ok).toBe(false);
    expect(formatIssues(checked.issues)).toMatch(/ERROR made video 2026-12-06-1-hi: .*leave the file as it was: that video was made before videos recorded which parts of their storyboard they are made from/);
    // The same storyboard written as save_storyboard writes it is that file.
    expect(withWaitingVideos(inspection, {weeks: [old], now: saturday, schedule: schedule()}).ok).toBe(true);
  });
});
