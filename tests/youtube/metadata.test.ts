import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import type {Storyboard} from '../../src/core/storyboard';
import {validateStoryboard} from '../../src/core/validate';
import {storyboardPath} from '../../src/pipeline/paths';
import {
  YOUTUBE_LIMITS,
  buildVideoMetadata,
  checkVideoMetadata,
  countTagCharacters,
  utf8Bytes,
} from '../../src/youtube/metadata';

const example = (): Storyboard => {
  const result = validateStoryboard(JSON.parse(fs.readFileSync(storyboardPath('load-balancing'), 'utf8')));
  if (!result.ok) throw new Error('the example storyboard no longer validates');
  return result.storyboard;
};

type Meta = Storyboard['youtube']['en'];

/** The example storyboard with one language's YouTube block replaced. The type allows more than the schema does, on purpose. */
const withMeta = (language: 'en' | 'hi' | 'te', meta: Partial<Meta>): Storyboard => {
  const storyboard = example();
  return {...storyboard, youtube: {...storyboard.youtube, [language]: {...storyboard.youtube[language]!, ...meta}}};
};

const isWellFormed = (text: string): boolean => !/\p{Cs}/u.test(text);
const DEVANAGARI_MARK = /^[ऺ-ॏऀ-ः]/u;
const TELUGU_MARK = /^[ా-ౖఀ-ఄ]/u;

describe('buildVideoMetadata', () => {
  it('passes the example storyboard through for all three languages and appends episode and hashtags', () => {
    const storyboard = example();
    for (const language of ['en', 'hi', 'te'] as const) {
      const source = storyboard.youtube[language]!;
      const built = buildVideoMetadata(storyboard, language, {episode: 7});
      expect(built.title).toBe(source.title);
      expect(built.tags).toEqual(source.tags);
      expect(built.description).toBe(`${source.description}\n\nEpisode 7\n${source.hashtags.join(' ')}`);
      expect(checkVideoMetadata(built)).toEqual([]);
    }
  });

  it('leaves the episode line out when there is no episode number', () => {
    const storyboard = example();
    const built = buildVideoMetadata(storyboard, 'en', {episode: null});
    expect(built.description).toBe(`${storyboard.youtube.en.description}\n\n${storyboard.youtube.en.hashtags.join(' ')}`);
    expect(buildVideoMetadata(storyboard, 'en', {episode: 0}).description).not.toContain('Episode');
  });

  it('says which block to add when a language has no YouTube metadata', () => {
    const storyboard = example();
    const {te: _removed, ...rest} = storyboard.youtube;
    expect(() => buildVideoMetadata({...storyboard, youtube: rest}, 'te', {episode: 1})).toThrow(/youtube\.te.*load-balancing\.json/s);
  });

  describe('title: 100 characters', () => {
    it('keeps a title of exactly 100 characters and shortens 101', () => {
      const exact = 'a'.repeat(100);
      expect(buildVideoMetadata(withMeta('en', {title: exact}), 'en', {episode: null}).title).toBe(exact);
      const shortened = buildVideoMetadata(withMeta('en', {title: 'a'.repeat(101)}), 'en', {episode: null}).title;
      expect(shortened).toHaveLength(100);
      expect(shortened.endsWith('…')).toBe(true);
    });

    it('cuts a long Latin title at a word and marks the cut', () => {
      const title = Array.from({length: 30}, (_, i) => `word${i}`).join(' ');
      const built = buildVideoMetadata(withMeta('en', {title}), 'en', {episode: null}).title;
      expect(built.length).toBeLessThanOrEqual(YOUTUBE_LIMITS.titleChars);
      expect(built).toMatch(/word\d+…$/);
      expect(title.startsWith(built.slice(0, -1))).toBe(true);
      expect(title[built.length - 1]).toBe(' ');
    });

    it('never splits a Devanagari syllable', () => {
      const title = 'Load Balancing क्या है और यह कैसे काम करता है, round robin से requests कैसे बँटते हैं, health checks क्यों ज़रूरी हैं और server crash होने पर क्या होता है';
      expect(title.length).toBeGreaterThan(100);
      const built = buildVideoMetadata(withMeta('hi', {title}), 'hi', {episode: null}).title;
      expect(built.length).toBeLessThanOrEqual(100);
      expect(isWellFormed(built)).toBe(true);
      const kept = built.slice(0, -1);
      expect(title.startsWith(kept)).toBe(true);
      // What was cut off must not begin with a vowel sign or virama that belongs to the last kept letter.
      expect(title.slice(kept.length).trimStart()).not.toMatch(DEVANAGARI_MARK);
    });

    it('never splits a Telugu syllable, with or without spaces to cut at', () => {
      const spaced = 'Load Balancing అంటే ఏమిటి, round robin తో requests ని ఎలా పంచుతుంది, health checks ఎందుకు అవసరం, server crash అయితే ఏమవుతుంది అని 59 seconds లో అర్థం చేసుకోండి';
      const unbroken = 'అర్థంచేసుకోండిస్త్రీక్ష్మ'.repeat(12);
      for (const title of [spaced, unbroken]) {
        expect(title.length).toBeGreaterThan(100);
        const built = buildVideoMetadata(withMeta('te', {title}), 'te', {episode: null}).title;
        expect(built.length).toBeLessThanOrEqual(100);
        expect(isWellFormed(built)).toBe(true);
        const kept = built.slice(0, -1);
        expect(title.startsWith(kept)).toBe(true);
        const rest = title.slice(kept.length);
        expect(rest).not.toMatch(TELUGU_MARK);
        // A cut right after a virama would leave half of a conjunct such as క్ష behind.
        expect(kept.endsWith('్')).toBe(false);
      }
    });

    it('never leaves half an emoji', () => {
      const title = `${'x'.repeat(98)}🚀🚀🚀`;
      const built = buildVideoMetadata(withMeta('en', {title}), 'en', {episode: null}).title;
      expect(built.length).toBeLessThanOrEqual(100);
      expect(isWellFormed(built)).toBe(true);
    });

    it('replaces angle brackets, line breaks and control characters', () => {
      const built = buildVideoMetadata(withMeta('en', {title: '  Cache <hit> vs\n<miss>\u0000  '}), 'en', {episode: null}).title;
      expect(built).toBe('Cache ‹hit› vs ‹miss›');
      expect(checkVideoMetadata({title: built, description: '', tags: []})).toEqual([]);
    });

    it('never produces an empty title', () => {
      const storyboard = example();
      for (const title of ['', '   ', '\n\t', '\u0000']) {
        expect(buildVideoMetadata(withMeta('en', {title}), 'en', {episode: null}).title).toBe(storyboard.title);
      }
      const nameless = {...withMeta('en', {title: ' '}), title: ''};
      expect(buildVideoMetadata(nameless, 'en', {episode: null}).title).toBe('load-balancing');
      expect(buildVideoMetadata({...nameless, topicId: ''}, 'en', {episode: null}).title.length).toBeGreaterThan(0);
    });

    it('treats a title of invisible characters as empty', () => {
      const storyboard = example();
      for (const title of ['\u200b', '\u200b\u200d \ufeff', '\u0301']) {
        expect(buildVideoMetadata(withMeta('en', {title}), 'en', {episode: null}).title).toBe(storyboard.title);
      }
      // Zero-width joiners inside real text are part of the spelling and stay.
      const joined = 'క్\u200dష explained';
      expect(buildVideoMetadata(withMeta('te', {title: joined}), 'te', {episode: null}).title).toBe(joined);
    });

    it('keeps part of a letter that alone is longer than the limit, instead of a bare ellipsis', () => {
      const built = buildVideoMetadata(withMeta('en', {title: `a${'\u0301'.repeat(150)} tail`}), 'en', {episode: null}).title;
      expect(built.startsWith('a')).toBe(true);
      expect(built.endsWith('…')).toBe(true);
      expect(built.length).toBe(100);
      expect(isWellFormed(built)).toBe(true);
      expect(checkVideoMetadata({title: built, description: '', tags: []})).toEqual([]);
    });
  });

  describe('description: 5000 bytes of UTF-8', () => {
    it('counts bytes, so 2000 Latin letters fit', () => {
      const description = 'word '.repeat(400).trim();
      const built = buildVideoMetadata(withMeta('en', {description}), 'en', {episode: 3});
      expect(built.description.startsWith(description)).toBe(true);
      expect(utf8Bytes(built.description)).toBeLessThanOrEqual(5000);
    });

    it('trims a Devanagari description that is under 2000 letters but over 5000 bytes, keeping the hashtags', () => {
      const description = 'सर्वर क्रैश होने पर लोड बैलेंसर ट्रैफ़िक को दूसरे सर्वर पर भेज देता है। '.repeat(27).trim();
      expect(description.length).toBeLessThanOrEqual(2000);
      expect(utf8Bytes(description)).toBeGreaterThan(5000);
      const storyboard = withMeta('hi', {description});
      const built = buildVideoMetadata(storyboard, 'hi', {episode: 12});
      const footer = `\n\nEpisode 12\n${storyboard.youtube.hi!.hashtags.join(' ')}`;
      expect(utf8Bytes(built.description)).toBeLessThanOrEqual(5000);
      expect(utf8Bytes(built.description)).toBeGreaterThan(4900);
      expect(built.description.endsWith(footer)).toBe(true);
      const body = built.description.slice(0, -footer.length);
      expect(body.endsWith('…')).toBe(true);
      expect(description.startsWith(body.slice(0, -1))).toBe(true);
      expect(description.slice(body.length - 1).trimStart()).not.toMatch(DEVANAGARI_MARK);
      expect(isWellFormed(built.description)).toBe(true);
      expect(checkVideoMetadata(built)).toEqual([]);
    });

    it('trims an unbroken Telugu description on a whole syllable', () => {
      const description = 'క్ష్మీస్త్రీర్థం'.repeat(120);
      expect(utf8Bytes(description)).toBeGreaterThan(5000);
      const built = buildVideoMetadata(withMeta('te', {description, hashtags: ['#telugu']}), 'te', {episode: null});
      expect(utf8Bytes(built.description)).toBeLessThanOrEqual(5000);
      const body = built.description.slice(0, -'…\n\n#telugu'.length);
      expect(description.startsWith(body)).toBe(true);
      expect(description.slice(body.length)).not.toMatch(TELUGU_MARK);
      expect(body.endsWith('్')).toBe(false);
      expect(isWellFormed(built.description)).toBe(true);
    });

    it('lands exactly on the limit when the text fits to the byte', () => {
      const footer = '\n\n#a';
      const description = 'é'.repeat((5000 - utf8Bytes(footer)) / 2);
      const built = buildVideoMetadata(withMeta('en', {description, hashtags: ['#a']}), 'en', {episode: null});
      expect(utf8Bytes(built.description)).toBe(5000);
      expect(built.description).toBe(`${description}${footer}`);
    });

    it('replaces angle brackets and normalises line endings', () => {
      const built = buildVideoMetadata(withMeta('en', {description: 'p99 < 10ms\r\nif hits > misses\r\n\r\n\r\n\r\nend', hashtags: []}), 'en', {episode: null});
      expect(built.description).toBe('p99 ‹ 10ms\nif hits › misses\n\nend');
    });

    it('does not repeat a hashtag the description already contains, and drops malformed ones', () => {
      const built = buildVideoMetadata(
        withMeta('en', {description: 'Intro #SystemDesign', hashtags: ['#systemdesign', '#Backend', '#backend', 'cache', '#', '#a<b>']}),
        'en',
        {episode: null},
      );
      expect(built.description).toBe('Intro #SystemDesign\n\n#Backend #cache #ab');
    });
  });

  describe('tags: 500 characters, commas counted, 2 extra for a tag with a space', () => {
    it('counts the way the API documents it', () => {
      expect(countTagCharacters([])).toBe(0);
      expect(countTagCharacters(['Foo-Baz'])).toBe(7);
      expect(countTagCharacters(['Foo Baz'])).toBe(9);
      expect(countTagCharacters(['Foo-Baz', 'Foo Baz'])).toBe(7 + 1 + 9);
    });

    it('keeps tags up to exactly 500 and drops what does not fit', () => {
      // 50 tags of 9 characters: 450 + 49 commas = 499.
      const tags = Array.from({length: 50}, (_, i) => `tag${String(i).padStart(6, '0')}`);
      expect(countTagCharacters(tags)).toBe(499);
      expect(buildVideoMetadata(withMeta('en', {tags}), 'en', {episode: null}).tags).toEqual(tags);

      const built = buildVideoMetadata(withMeta('en', {tags: [...tags, 'zz', 'y']}), 'en', {episode: null}).tags;
      expect(built).toEqual(tags);
      expect(countTagCharacters(built)).toBeLessThanOrEqual(500);
    });

    it('charges the quotes of spaced tags against the limit', () => {
      // 40 tags "aaaaaaaaa b" (11 characters + 2 quotes) = 520 + 39 commas, so only some fit.
      const tags = Array.from({length: 40}, (_, i) => `aaaaaaa${String(i).padStart(2, '0')} b`);
      const built = buildVideoMetadata(withMeta('en', {tags}), 'en', {episode: null}).tags;
      expect(built.length).toBe(35);
      expect(countTagCharacters(built)).toBe(35 * 13 + 34);
      expect(countTagCharacters([...built, tags[35]!])).toBeGreaterThan(500);
    });

    it('handles Devanagari and Telugu tags', () => {
      const hindi = Array.from({length: 60}, (_, i) => `सिस्टम डिज़ाइन ${i}`);
      const telugu = Array.from({length: 60}, (_, i) => `సిస్టమ్ డిజైన్ ${i}`);
      for (const [language, tags] of [['hi', hindi], ['te', telugu]] as const) {
        const built = buildVideoMetadata(withMeta(language, {tags}), language, {episode: null}).tags;
        expect(built.length).toBeGreaterThan(10);
        expect(built.length).toBeLessThan(60);
        expect(countTagCharacters(built)).toBeLessThanOrEqual(500);
        expect(built).toEqual(tags.slice(0, built.length));
      }
    });

    it('cleans tags: no brackets, commas, blanks or duplicates', () => {
      const built = buildVideoMetadata(
        withMeta('en', {tags: ['  load   balancing ', 'Load Balancing', 'a<b>c', 'x,y', '', '  ', '"quoted"']}),
        'en',
        {episode: null},
      ).tags;
      expect(built).toEqual(['load balancing', 'abc', 'x y', 'quoted']);
    });
  });
});

describe('checkVideoMetadata', () => {
  const fine = {title: 'Load Balancing', description: 'How it works', tags: ['load balancing']};

  it('accepts metadata at the limits', () => {
    expect(checkVideoMetadata(fine)).toEqual([]);
    expect(checkVideoMetadata({title: 'a'.repeat(100), description: 'క'.repeat(1666), tags: ['a'.repeat(500)]})).toEqual([]);
  });

  it('names each limit that is broken', () => {
    expect(checkVideoMetadata({...fine, title: ''})).toEqual([expect.stringContaining('title is empty')]);
    expect(checkVideoMetadata({...fine, title: '\u200b'})).toEqual([expect.stringContaining('title is empty')]);
    expect(checkVideoMetadata({...fine, title: 'a'.repeat(101)})).toEqual([expect.stringContaining('101 characters')]);
    expect(checkVideoMetadata({...fine, title: 'a < b'})).toEqual([expect.stringContaining('title contains')]);
    expect(checkVideoMetadata({...fine, description: 'క'.repeat(1667)})).toEqual([expect.stringContaining('5001 bytes')]);
    expect(checkVideoMetadata({...fine, description: '<b>'})).toEqual([expect.stringContaining('description contains')]);
    expect(checkVideoMetadata({...fine, tags: ['a'.repeat(499), 'b']})).toEqual([expect.stringContaining('501 characters')]);
    expect(checkVideoMetadata({...fine, tags: ['a,b']})).toEqual([expect.stringContaining('comma')]);
  });
});
