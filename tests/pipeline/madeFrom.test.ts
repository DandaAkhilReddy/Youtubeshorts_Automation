/**
 * Which version of its storyboard a video was made from, per language: the
 * pictures every language shares and that language's own narration, narrator
 * and YouTube text. Another language's script can change without making the
 * video stale; anything the video shows or says cannot.
 */
import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {languageFingerprint, matchesStoryboard, storyboardVersion} from '../../src/pipeline/madeFrom';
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
