/**
 * The Sketch header: the topic, the language tag and the channel's mark share one line under the title. The mark is
 * on every video and the tag on every one that is not in English. Whatever the title, topic, episode and language,
 * they must keep apart and stay on the board, and the mark must never be dropped.
 */
import fs from 'node:fs';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {LANGUAGES, LANGUAGE_INFO} from '../../src/core/languages';
import {MARK_LEAST, NATIVE_NAMES, TAGGED, languageTagFace, sketchHeaderLayout} from '../../src/video/design/sketch/Header';
import {canDraw} from '../../src/video/kit/text';
import {HEADER, applyTemplate, theme} from '../../src/video/theme';

type Topic = {title: string; kicker: string | null};
const curriculum = JSON.parse(fs.readFileSync('content/curriculum.json', 'utf8')) as {topics: Topic[]};
/** The channel's mark as config/channel.json has it, and a longer one of the length it had before. */
const config = JSON.parse(fs.readFileSync('config/channel.json', 'utf8')) as {brand: {watermark: string | null}};
const MARKS = [...new Set(['Akhilreddydanda', ...(config.brand.watermark ? [config.brand.watermark] : [])])];

/** The cases: every topic of the curriculum, and a few made to be as hard as they come. */
const CASES: Array<{title: string; kicker: string | null; episode: number | null}> = [
  ...curriculum.topics.map((topic, index) => ({title: topic.title, kicker: topic.kicker, episode: index + 1})),
  // A topic is at most 24 characters long (see the storyboard schema).
  {title: 'Write-Through & Write-Behind', kicker: 'Distributed Transactions', episode: 133},
  {title: 'Consistent Hashing With Virtual Nodes Explained', kicker: 'WWWWWWWWWWWWWWWWWWWWWWWW', episode: 1000},
  {title: 'CDN', kicker: null, episode: null},
  {title: 'Rate Limiting', kicker: 'Observability & Tracing!', episode: 7},
];

beforeAll(() => applyTemplate('sketch'));
afterAll(() => applyTemplate(DEFAULT_BRAND.template));

describe('the Sketch header', () => {
  it('measures every language name the handwriting cannot write', () => {
    for (const language of LANGUAGES) {
      const name = LANGUAGE_INFO[language].nativeName;
      if (theme.display && canDraw(name, theme.display.metrics)) continue;
      // A changed name has to be measured again: see NATIVE_NAMES.
      expect(NATIVE_NAMES[name], `${language}: "${name}"`).toBeDefined();
      expect(languageTagFace(language).face.family).toBe(LANGUAGE_INFO[language].fontFamily);
    }
    expect(languageTagFace('en').face.family).toBe(theme.display?.family);
  });

  it('keeps the topic, the language tag and the mark apart, on the board, and never drops the mark', () => {
    for (const c of CASES) {
      for (const [language, MARK] of LANGUAGES.flatMap((l) => MARKS.map((m) => [l, m] as const))) {
        const what = `${c.title} / ${c.kicker} / ${language} / ${MARK}`;
        const layout = sketchHeaderLayout({...c, watermark: MARK, language});
        const {topic, tag, mark, line, title} = layout;
        expect(mark, what).not.toBeNull();
        if (!mark) continue;
        expect(mark.size, what).toBeGreaterThanOrEqual(MARK_LEAST);
        expect(mark.right, what).toBeLessThanOrEqual(HEADER.width);
        expect(line.baseline, what).toBeLessThanOrEqual(HEADER.height);
        if (topic) {
          // The topic gives way to the tag and the mark, but stays readable.
          expect(topic.size, what).toBeGreaterThanOrEqual(c.kicker === 'WWWWWWWWWWWWWWWWWWWWWWWW' ? 16 : 24);
          expect(topic.x, what).toBeGreaterThanOrEqual(title.x);
        }
        // An English video says nothing of its language: the topic and the mark have the line to themselves.
        if (!TAGGED(language)) {
          expect(tag, what).toBeNull();
          if (topic) expect(topic.x + topic.width + 12, what).toBeLessThan(mark.right - mark.width);
          continue;
        }
        expect(tag, what).not.toBeNull();
        if (!tag) continue;
        if (topic) expect(topic.x + topic.width, what).toBeLessThan(tag.x - 8);
        expect(tag.x, what).toBeGreaterThanOrEqual(0);
        // The tag is tilted by a few degrees, so keep a little more than its corners rise.
        expect(tag.x + tag.w + 12, what).toBeLessThan(mark.right - mark.width);
        // Below the progress line (it bows by up to 4 px and is 6 px wide) and inside the header.
        expect(tag.y - 4, what).toBeGreaterThan(layout.under.from.y + 7);
        expect(tag.y + tag.h + 8, what).toBeLessThanOrEqual(HEADER.height);
      }
    }
  });

  it('names the language of a Hindi or a Telugu video and leaves an English one unnamed', () => {
    const tagOf = (language: (typeof LANGUAGES)[number]) => sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scalability', episode: 1, watermark: 'Akhilreddydanda', language}).tag;
    expect(tagOf('en')).toBeNull();
    expect(tagOf('hi')?.text).toBe(LANGUAGE_INFO.hi.nativeName);
    expect(tagOf('te')?.text).toBe(LANGUAGE_INFO.te.nativeName);
    // Without the tag the topic is written at its full size, as on a board that names no language at all.
    expect(sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scalability', episode: 1, watermark: 'Akhilreddydanda', language: 'en'}).topic?.size).toBe(34);
  });

  it('draws no tag and no mark when it is given neither', () => {
    const layout = sketchHeaderLayout({title: 'Load Balancing', kicker: 'Scalability', episode: 1, watermark: null, language: null});
    expect(layout.tag).toBeNull();
    expect(layout.mark).toBeNull();
    expect(layout.topic?.size).toBe(34);
  });
});
