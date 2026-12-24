/**
 * Burned-in captions: the first design draws them as it always has; the whiteboard writes each word in a face that
 * can draw it, measured with the widths Chrome really sets, and never runs past its strip, in any script.
 */
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {captionWordsByFace} from '../../scripts/caption-words';
import {DEFAULT_BRAND, TEMPLATE_IDS} from '../../src/core/brand';
import {LANGUAGES, type Language} from '../../src/core/languages';
import {splitWords} from '../../src/core/narration';
import {buildCaptionPages, captionWords, resolveStoryboard, type CaptionPage} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {undrawnInCaptions, validateStoryboard} from '../../src/core/validate';
import {Captions} from '../../src/video/chrome/Captions';
import {design} from '../../src/video/design';
import type {CaptionsProps} from '../../src/video/design/types';
import {SketchCaptions} from '../../src/video/design/sketch/Captions';
import {CAPTION, FADE_FRAMES, HOLD_FRAMES, captionStates, captionText, layoutCaptions, pageWritten, wordFace, wordWidth, type CaptionLayout, type PlacedWord} from '../../src/video/design/sketch/captionLayout';
import {WIDTH_SLACK, indicWidth} from '../../src/video/kit/scripts';
import {textWidth} from '../../src/video/kit/text';
import {TEMPLATES} from '../../src/video/templates';
import {CAPTIONS, STAGE, STAGE_WITH_CAPTIONS, applyTemplate, stageFor, type Rect} from '../../src/video/theme';

// Components are drawn at a frame of the test's choosing.
const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => ({...(await importOriginal<typeof import('remotion')>()), useCurrentFrame: () => clock.frame}));

afterEach(() => applyTemplate(DEFAULT_BRAND.template));

const ROOT = path.resolve(__dirname, '../..');
const draw = (piece: React.FC<CaptionsProps>, pages: CaptionPage[], language: Language, frame: number, where: {box: Rect; backing: Rect | null} = {box: CAPTIONS, backing: null}): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(piece, {pages, language, accent: '#22D3EE', ...where}));
};

/** A page of words, each `step` frames after the one before and `length` frames long. */
const page = (texts: string[], from = 10, step = 12, length = 10): CaptionPage => ({
  from,
  to: from + step * (texts.length - 1) + length + 8,
  words: texts.map((text, index) => ({text, from: from + step * index, to: from + step * index + length})),
});

type ShownPage = {name: string; language: Language; page: CaptionPage};

/** Every caption page of a storyboard file, in every language it is narrated in, paged as a video pages it. */
function pagesOf(file: string): ShownPage[] {
  const name = path.basename(file);
  const result = validateStoryboard(JSON.parse(fs.readFileSync(file, 'utf8')));
  if (!result.ok) throw new Error(`${name} is not valid`);
  const storyboard = result.storyboard;
  return LANGUAGES.filter((language) => storyboard.scenes.every((scene) => scene.narration[language] !== undefined)).flatMap((language) =>
    resolveStoryboard(storyboard, estimateTiming(storyboard, language), {brand: {...DEFAULT_BRAND, burnCaptions: true}}).captions.map((page) => ({name, language, page})),
  );
}

/** The channel's storyboards: today's, and every one written after the widths below were measured. */
const STORYBOARDS = path.join(ROOT, 'content', 'storyboards');
const storyboardFiles = (): string[] =>
  fs
    .readdirSync(STORYBOARDS)
    .filter((name) => name.endsWith('.json'))
    .map((name) => path.join(STORYBOARDS, name));
/** Narration that does not change, in all three languages, whose every word was measured: written by a reviewer from the guide alone. */
const MEASURED_NARRATION = path.join(ROOT, 'tests', 'llm', 'written-from-guide.json');

/** Widths of words in thousandths of an em, by the name of the face's widths: devanagari, telugu, shantell, latin. */
type Widths = Record<string, Record<string, number>>;
/** Chrome's widths of words in the caption faces, each word in the face the whiteboard writes it in (scripts/measure-caption-widths.mjs). */
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'measured', 'caption-widths.json'), 'utf8')) as {faces: Record<string, string>} & Record<string, unknown>;
const measured: Widths = Object.fromEntries(Object.keys(fixture.faces).map((face) => [face, fixture[face] as Record<string, number>]));
/** How wide Chrome sets a word in the face it is written in, if it measured it there. */
const measuredWidth = (word: PlacedWord, widths: Widths): number | undefined => widths[word.face.metrics]?.[word.text];
/** The widths without these words, as if Chrome had never measured them. */
const withoutWords = (widths: Widths, words: readonly string[]): Widths =>
  Object.fromEntries(Object.entries(widths).map(([face, table]) => [face, Object.fromEntries(Object.entries(table).filter(([word]) => !words.includes(word)))]));

/**
 * What a laid-out page takes across on screen, line by line: a word at the width Chrome sets it at. A word Chrome
 * has not measured, such as one of narration written since, is taken at what the layout counted for it, its font
 * tables' width with the margin kept for error (`WIDTH_SLACK`), to which the ratio tests below hold Chrome. With
 * `unmeasured: 'refused'` such a word is a mistake of the test: the fixed words it lays out must all be measured.
 */
const realWidths = (layout: CaptionLayout, unmeasured: 'counted' | 'refused', widths: Widths = measured): number[] =>
  layout.lines.map((line) => {
    const words = line.words.map((word) => {
      const real = measuredWidth(word, widths);
      if (real !== undefined) return (real * layout.fontSize) / 1000;
      if (unmeasured === 'refused') throw new Error(`"${word.text}" has no width measured in Chrome; run node scripts/measure-caption-widths.mjs again`);
      return word.width * (1 + WIDTH_SLACK);
    });
    return words.reduce((sum, width) => sum + width, 0) + layout.gap * (words.length - 1);
  });

/** Everything a page may not do: more than two lines, wider or taller than the strip, larger than the first design's. */
function expectFits(layout: CaptionLayout, what: string): void {
  expect(layout.lines.length, what).toBeGreaterThanOrEqual(1);
  expect(layout.lines.length, what).toBeLessThanOrEqual(2);
  expect(layout.fontSize, what).toBeLessThanOrEqual(CAPTION.max);
  expect(layout.pitch * layout.lines.length, what).toBeLessThanOrEqual(CAPTIONS.height + 0.01);
  // The highlighter reaches past the first and the last word of a line; it stays in the strip too.
  for (const line of layout.lines) expect(line.width + 2 * layout.reach, what).toBeLessThanOrEqual(CAPTIONS.width + 0.01);
}

/**
 * A page of narration laid out as the whiteboard lays it out, held to everything a page may not do, with its words
 * as wide as Chrome sets them wherever it has measured them. Whatever the narration says: a word nobody measured
 * and a page too long for one large line are both allowed, since the layout shrinks or breaks such a page. A page
 * with nothing to write is not: punctuation typed as a word of its own never makes a page (captionWords).
 */
function expectPageFits(texts: readonly string[], what: string, widths: Widths = measured): CaptionLayout {
  const layout = layoutCaptions(texts, CAPTIONS);
  expectFits(layout, what);
  for (const real of realWidths(layout, 'counted', widths)) expect(real + 2 * layout.reach, what).toBeLessThanOrEqual(CAPTIONS.width);
  return layout;
}

const shownAs = ({name, language, page: shown}: ShownPage): string => `${name} ${language} "${shown.words.map((word) => word.text).join(' ')}"`;

describe('captions as a piece of the design', () => {
  it('is the first design\'s in every look but the whiteboard', () => {
    for (const id of TEMPLATE_IDS) {
      applyTemplate(id);
      expect(design().Captions, id).toBe(TEMPLATES[id].design === 'sketch' ? SketchCaptions : Captions);
    }
  });

  it('draws the first design\'s pages exactly as before', () => {
    applyTemplate('midnight');
    const pages = [page(['Every', 'request,', 'हर'])];
    expect(draw(design().Captions, pages, 'en', 5)).toBe('');
    expect(draw(design().Captions, pages, 'en', 10)).toMatchInlineSnapshot(`"<div style="position:absolute;left:76px;top:1304px;width:840px;height:150px;display:flex;align-items:center;justify-content:center"><div style="display:flex;flex-wrap:wrap;justify-content:center;column-gap:18px;padding:10px 26px;border-radius:22px;background:rgba(6, 10, 20, 0.82);transform:scale(0.920);font-family:&quot;Anek Latin&quot;, sans-serif;font-weight:800;font-size:62px;line-height:1.25"><span style="color:#22D3EE">Every</span><span style="color:rgba(248, 250, 252, 0.55)">request</span><span style="color:rgba(248, 250, 252, 0.55)">हर</span></div></div>"`);
    expect(draw(design().Captions, pages, 'en', 25)).toMatchInlineSnapshot(`"<div style="position:absolute;left:76px;top:1304px;width:840px;height:150px;display:flex;align-items:center;justify-content:center"><div style="display:flex;flex-wrap:wrap;justify-content:center;column-gap:18px;padding:10px 26px;border-radius:22px;background:rgba(6, 10, 20, 0.82);transform:scale(0.999);font-family:&quot;Anek Latin&quot;, sans-serif;font-weight:800;font-size:62px;line-height:1.25"><span style="color:#F8FAFC">Every</span><span style="color:#22D3EE">request</span><span style="color:rgba(248, 250, 252, 0.55)">हर</span></div></div>"`);
    expect(draw(design().Captions, pages, 'hi', 40)).toMatchInlineSnapshot(`"<div style="position:absolute;left:76px;top:1304px;width:840px;height:150px;display:flex;align-items:center;justify-content:center"><div style="display:flex;flex-wrap:wrap;justify-content:center;column-gap:18px;padding:10px 26px;border-radius:22px;background:rgba(6, 10, 20, 0.82);transform:scale(1.000);font-family:&quot;Anek Devanagari&quot;, &quot;Anek Latin&quot;, sans-serif;font-weight:800;font-size:62px;line-height:1.25"><span style="color:#F8FAFC">Every</span><span style="color:#F8FAFC">request</span><span style="color:#22D3EE">हर</span></div></div>"`);
  });
});

describe('caption pages: punctuation typed as a word of its own', () => {
  /** A scene whose words are said 0.4 s apart from `start` on, each for 0.3 s. */
  const scene = (texts: readonly string[], start = 1) => ({start, end: start + 0.4 * texts.length, cueTimes: {}, words: texts.map((text, index) => ({text, start: start + index * 0.4, end: start + 0.3 + index * 0.4}))});
  const paged = (language: Language, ...scenes: Array<readonly string[]>): CaptionPage[] =>
    buildCaptionPages({language, source: 'estimate', scenes: scenes.map((texts, index) => scene(texts, 1 + 6 * index))});
  const textsOf = (pages: readonly CaptionPage[]): string[][] => pages.map((shown) => shown.words.map((word) => word.text));
  const saysSomething = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

  it('never makes a page of "।", "...", "—" or "?" alone, wherever in a scene it is typed after a space', () => {
    applyTemplate('sketch');
    const words = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'];
    let narrations = 0;
    for (const mark of ['।', '...', '—', '?']) {
      for (let at = 0; at <= words.length; at++) {
        // The mark first, after every word and last; also after a word that ends a clause, which ends its page, and
        // before a word too long to share a page with anything.
        const plain = [...words.slice(0, at), mark, ...words.slice(at)];
        const variants = [plain, plain.map((word, index) => (index === at - 1 ? `${word},` : word)), plain.map((word, index) => (index === at + 1 ? 'Kubernetes-operators' : word))];
        for (const texts of variants) {
          const what = texts.join(' ');
          const pages = paged('en', texts);
          narrations += 1;
          for (const shown of pages) {
            // Every word of a page says something, so the board writes every page and the first design never shows an empty chip.
            expect(shown.words.every((word) => saysSomething(word.text)), what).toBe(true);
            expectPageFits(shown.words.map((word) => word.text), what);
            expect(draw(SketchCaptions, [shown], 'en', shown.from + 1), what).not.toBe('');
          }
          // Nothing is lost or reordered: the mark is on the word before it, or on the word after it when it opens the scene.
          const expected = at === 0 ? [`${mark}${texts[1]}`, ...texts.slice(2)] : [...texts.slice(0, at - 1), `${texts[at - 1]}${mark}`, ...texts.slice(at + 1)];
          expect(pages.flatMap((shown) => shown.words.map((word) => word.text)), what).toEqual(expected);
        }
      }
    }
    expect(narrations).toBe(4 * 8 * 3);
  });

  it('pages the narration reviewers found as if it had been typed without the space', () => {
    const page = (language: Language, text: string): string[][] => textsOf(paged(language, splitWords(text).map((word) => word.text)));
    // Before, "।" and "..." were pages of their own, with nothing to write.
    expect(page('hi', 'हर user को error दिखता है ।')).toEqual([['हर', 'user', 'को'], ['error', 'दिखता', 'है।']]);
    expect(page('en', 'Your app runs on one server. Then it goes ... viral.')).toEqual([['Your', 'app', 'runs'], ['on', 'one', 'server.'], ['Then', 'it', 'goes...'], ['viral.']]);
    expect(page('te', 'Viral అయిన రోజే down అవుతుంది ?')).toEqual([['Viral', 'అయిన', 'రోజే'], ['down', 'అవుతుంది?']]);
  });

  it('keeps the time of the word a mark goes onto, and never moves a mark into another scene', () => {
    const pages = paged('hi', ['सब', 'ठीक', 'है', '।'], ['...', 'फिर', 'crash']);
    expect(textsOf(pages)).toEqual([['सब', 'ठीक', 'है।'], ['...फिर', 'crash']]);
    // "है।" starts when "है" is said (1.8 s) and is marked until the full stop is over (2.5 s); "...फिर" starts with "फिर" (7.4 s).
    expect(pages[0]!.words[2]).toEqual({text: 'है।', from: 54, to: 75});
    expect(pages[1]!.words[0]).toEqual({text: '...फिर', from: 222, to: 231});
  });

  it('puts an opening bracket or a currency sign on the word after it, and shows no caption for a scene of marks alone', () => {
    expect(textsOf(paged('en', ['costs', '₹', '5000', '(', 'about', '$', '60', ')', 'today']))).toEqual([['costs', '₹5000', '(about'], ['$60)', 'today']]);
    // Marks with no word after them close the word before them, in the order they were typed.
    expect(textsOf(paged('en', ['wait', '(', '...', ')']))).toEqual([['wait(...)']]);
    expect(paged('en', ['...', '?'])).toEqual([]);
    expect(textsOf(paged('en', ['...', '?'], ['next']))).toEqual([['next']]);
    // The words it was given are left as they were.
    const words = scene(['done', '।']).words;
    captionWords(words);
    expect(words.map((word) => word.text)).toEqual(['done', '।']);
  });
});

describe('whiteboard captions: the face of each word', () => {
  it('writes Hindi and Telugu words in the Indic faces and keeps English terms in the handwriting', () => {
    applyTemplate('sketch');
    expect(wordFace('सर्वर')).toMatchObject({family: '"Anek Devanagari", "Shantell Sans", "Anek Latin", sans-serif', weight: 600, metrics: 'devanagari'});
    expect(wordFace('है?')).toMatchObject({metrics: 'devanagari'});
    expect(wordFace('సర్వర్‌కి')).toMatchObject({family: '"Anek Telugu", "Shantell Sans", "Anek Latin", sans-serif', weight: 600, metrics: 'telugu'});
    expect(wordFace('server')).toMatchObject({family: TEMPLATES.sketch.display!.family, metrics: 'shantell'});
    expect(wordFace('p99')).toMatchObject({metrics: 'shantell'});
    // A word with any Indic letter is set in that script's face; the browser draws the rest of it with the faces after it.
    expect(wordFace('API-కి')).toMatchObject({metrics: 'telugu'});
  });

  it('writes the English part of a word with a Hindi or Telugu ending in the handwriting, and measures it so', () => {
    applyTemplate('sketch');
    // One word each: an English term with the ending that says "to the API" or "in the server".
    for (const [word, indic, face] of [
      ['API-कि', 'कि', '"Anek Devanagari"'],
      ['API-కి', 'కి', '"Anek Telugu"'],
      ['server‌లో', '‌లో', '"Anek Telugu"'],
    ] as const) {
      // The Indic face draws the letters of its script, and the browser draws the rest with the next face of the stack.
      expect(wordFace(word).family, word).toBe(`${face}, "Shantell Sans", "Anek Latin", sans-serif`);
      const english = word.slice(0, word.length - indic.length);
      expect(wordWidth(word, 1000, wordFace(word)) - wordWidth(indic, 1000, wordFace(indic)), word).toBeCloseTo(textWidth(english, 1000, 'shantell'), 6);
    }
    // A character the handwriting lacks goes on to the label font, in the stack and in the count.
    expect(wordWidth('कि→', 1000, wordFace('कि→')) - wordWidth('कि', 1000, wordFace('कि'))).toBeCloseTo(textWidth('→', 1000, 'latin'), 6);
    // A look without a handwriting has none in the stack.
    applyTemplate('midnight');
    expect(wordFace('API-కి').family).toBe('"Anek Telugu", "Anek Latin", sans-serif');
  });

  it('falls back to the label font for a word the handwriting cannot draw', () => {
    applyTemplate('sketch');
    // Shantell Sans draws every character a label may have; an arrow is not one of them.
    expect(wordFace('in→out')).toMatchObject({family: '"Anek Latin", sans-serif', weight: 700, metrics: 'latin'});
    applyTemplate('midnight');
    // A look without a handwriting writes English in the label font.
    expect(wordFace('server')).toMatchObject({family: '"Anek Latin", sans-serif', weight: 700, metrics: 'latin'});
  });

  it('measures each word with the widths of the face it is in', () => {
    applyTemplate('sketch');
    expect(wordWidth('server', 60, wordFace('server'))).toBeCloseTo(textWidth('server', 60, 'shantell'), 9);
    expect(wordWidth('सर्वर', 60, wordFace('सर्वर'))).toBeCloseTo(indicWidth('सर्वर', 60, 'devanagari'), 9);
    expect(wordWidth('సర్వర్', 60, wordFace('సర్వర్'))).toBeCloseTo(indicWidth('సర్వర్', 60, 'telugu'), 9);
    // A question mark after a Hindi word is drawn, and measured, in the next face of the stack that has one.
    expect(wordWidth('है?', 1000, wordFace('है?')) - wordWidth('है', 1000, wordFace('है'))).toBeCloseTo(textWidth('?', 1000, 'shantell'), 9);
    expect(indicWidth('है?', 1000, 'devanagari') - indicWidth('है', 1000, 'devanagari')).toBeCloseTo(textWidth('?', 1000, 'latin'), 9);
  });
});

describe('whiteboard captions: widths against how Chrome sets the words', () => {
  // Each word as the whiteboard measures it: in the face it writes the word in, with the rest of that face's stack.
  const counted = (word: string): number => {
    applyTemplate('sketch');
    return wordWidth(word, 1000, wordFace(word));
  };
  it('has the widths of each word in the face the whiteboard writes it in, and only there', () => {
    applyTemplate('sketch');
    // A width Chrome measured in another face than the word is drawn in says nothing about it (such as "₹5000" in the
    // handwriting, which cannot draw "₹": the board writes all of it in the label font). So does one of another weight.
    expect(Object.keys(measured)).toEqual(expect.arrayContaining(['devanagari', 'telugu', 'shantell']));
    for (const [face, table] of Object.entries(measured)) {
      for (const word of Object.keys(table)) {
        const written = wordFace(word);
        const what = `"${word}" was measured as ${face} in ${fixture.faces[face]}; the board writes it as ${written.metrics} in ${written.family} ${written.weight}. Run node scripts/measure-caption-widths.mjs again`;
        expect(written.metrics, what).toBe(face);
        expect(`${written.family} ${written.weight}`, what).toBe(fixture.faces[face]);
      }
    }
  });

  it('measures the words of narration as caption pages hold them, each in the face the whiteboard writes it in', () => {
    const faces = captionWordsByFace([{scenes: [{narration: {hi: 'हर {who}user को ₹5000 का error दिखता है ।', en: 'Then it goes ... viral.'}}]}], ['Throughput']);
    expect(Object.fromEntries(Object.entries(faces).map(([face, {words}]) => [face, words]))).toEqual({
      devanagari: ['का', 'को', 'दिखता', 'हर', 'है'],
      shantell: ['Then', 'Throughput', 'error', 'goes', 'it', 'user', 'viral'],
      latin: ['₹5000'],
    });
    expect(faces.latin).toMatchObject({family: '"Anek Latin", sans-serif', weight: 700});
    expect(`${faces.devanagari!.family} ${faces.devanagari!.weight}`).toBe(fixture.faces.devanagari);
  });

  it('counts a consonant with no half form at its full width before a virama, and a pair stacked into one glyph as it did', () => {
    const width = (word: string): number => indicWidth(word, 1000, 'devanagari');
    // Chrome sets ट्स as wide as ट and स: Anek Devanagari has no half form of ट and writes the virama under it.
    expect(width('ट्स')).toBeCloseTo(width('ट') + width('स'), 6);
    expect(width('नोड्स')).toBeCloseTo(width('नो') + width('ड') + width('स'), 6);
    // A consonant with a half form is narrower before a virama; a stacked pair, and ra after one, stay counted as a
    // half form and the full second letter, wider than Chrome sets them.
    expect(width('क्स')).toBeLessThan(width('क') + width('स'));
    expect(width('द्ध')).toBeLessThan(width('द') + width('ध'));
    expect(width('ट्र')).toBeLessThan(width('ट') + width('र'));
  });

  it('counts an emoji, an arrow, a CJK character, a check mark or pi at least as wide as Chrome set it in a fallback font', () => {
    // Set in the label font's stack by a font of the machine: an emoji at 1248 thousandths of an em, an arrow or a
    // CJK character at 1000, a check mark at 884, pi at 766. Counted with the margin, none is wider than counted.
    for (const char of ['😀', '→', '中', '✓', 'π']) expect(textWidth(char, 1000, 'latin') * (1 + WIDTH_SLACK), char).toBeGreaterThanOrEqual(1248);
  });

  it('counts a flag, or emoji joined by a zero-width joiner, once, as the browser draws it', () => {
    applyTemplate('sketch');
    // Chrome drew each of these as one glyph, 1248 thousandths of an em wide, as it drew "😀"; counted once per
    // character, a flag came to twice that and "👨‍💻" to three times.
    for (const glyph of ['🇮🇳', '👨‍💻', '✓️']) {
      expect(textWidth(glyph, 1000, 'latin'), glyph).toBe(textWidth('😀', 1000, 'latin'));
      expect(wordWidth(`है${glyph}`, 1000, wordFace(`है${glyph}`)) - wordWidth('है', 1000, wordFace('है')), glyph).toBe(textWidth('😀', 1000, 'latin'));
    }
    // A cluster with a letter the tables have, "W" and a combining acute, is counted at least as wide as that letter.
    expect(textWidth('W\u0301', 1000, 'latin')).toBeGreaterThanOrEqual(textWidth('W', 1000, 'latin'));
  });

  it('keeps "⟶", "√" and every other character no caption face draws out of narration and out of the widths measured in Chrome', () => {
    // Chrome set "⟶" at 1341 thousandths of an em and "√" at 549, each in a font of the machine. Counted at one width,
    // as a character the tables lack is, one of them breaks the margin or the floor of the ratios above: no one width
    // fits both, and another machine sets them otherwise.
    const counted = textWidth('⟶', 1000, 'latin');
    expect(textWidth('√', 1000, 'latin')).toBe(counted);
    expect(1341 / counted > 1 + WIDTH_SLACK || 549 / counted <= 0.5).toBe(true);
    // So validate refuses narration that has one, in any language,
    const said = (language: Language, text: string): string[] => {
      const storyboard = JSON.parse(fs.readFileSync(path.join(STORYBOARDS, 'load-balancing.json'), 'utf8'));
      storyboard.scenes[0].narration[language] += ` ${text}`;
      return validateStoryboard(storyboard).issues.filter((issue) => issue.level === 'error' && issue.path === `scenes[0].narration.${language}`).map((issue) => issue.message);
    };
    expect(said('en', 'Latency ⟶ grows with the square root √ of load.')).toEqual([expect.stringMatching(/^the narration has "⟶", "√", which no font of the captions can draw/)]);
    expect(said('hi', 'Latency ≈ दो second है, 🇮🇳 के हर user को।')).toEqual([expect.stringMatching(/^the narration has "≈", "🇮🇳", which/)]);
    // and the words measured in Chrome never have one: not from narration, where a caption writes "up⟶" and "like√"
    // as one word each, and not from a list given by hand.
    const faces = captionWordsByFace([{scenes: [{narration: {en: 'It goes up ⟶ like √ n.'}}]}], []);
    expect(Object.values(faces).flatMap((face) => face.words)).toEqual(['It', 'goes', 'n']);
    expect(() => captionWordsByFace([], ['⟶'])).toThrow('"⟶" has "⟶", which no caption face draws');
    for (const [face, table] of Object.entries(measured)) for (const word of Object.keys(table)) expect(undrawnInCaptions(word), `${face} "${word}"`).toEqual([]);
  });

  for (const face of Object.keys(measured)) {
    // The faces of the words of each language. The label font only writes a word the handwriting cannot draw, such as
    // "₹5000", and counts a character its tables lack, such as "₹", wider than it is, on purpose: that face is held to
    // the margin only. A character no caption face draws is never measured (see above).
    const main = ['devanagari', 'telugu', 'shantell'].includes(face);
    it(`never counts a word in ${face} narrower than it is, beyond the margin kept for it`, () => {
      const width = counted;
      const words = Object.entries(measured[face]!);
      expect(words.length).toBeGreaterThan(main ? 150 : 0);
      const ratios = words.map(([word, real]) => ({word, ratio: real / width(word)}));
      for (const {word, ratio} of ratios) {
        expect(ratio, word).toBeLessThanOrEqual(1 + WIDTH_SLACK);
        // Stacked conjuncts are counted wider than they are; nothing is counted absurdly wide.
        expect(ratio, word).toBeGreaterThan(0.5);
      }
      // On the whole the count is close, so that pages are not made smaller than they need to be.
      const mean = ratios.reduce((sum, {ratio}) => sum + ratio, 0) / ratios.length;
      if (main) expect(mean).toBeGreaterThan(0.93);
    });
  }
});

describe('whiteboard captions: laying out a page', () => {
  // A new storyboard is committed several times a week, by the daily job too. Its pages are checked like the
  // others, but with nothing it says ruled out in advance: no word has to be measured and no page has to fit one line.
  it('fits every page of every storyboard of the channel inside its strip, in every language', () => {
    applyTemplate('sketch');
    const pages = storyboardFiles().flatMap(pagesOf);
    expect(new Set(pages.map((entry) => entry.language))).toEqual(new Set(LANGUAGES));
    for (const shown of pages) expectPageFits(shown.page.words.map((word) => word.text), shownAs(shown));
  });

  it('checks a page with words Chrome has not measured against the font tables, so a new storyboard needs no browser', () => {
    applyTemplate('sketch');
    const pages = [
      ['Every', 'Kubernetes', 'user'],
      ['हर', 'कुबेरनेट्स', 'cluster'],
      ['ప్రతి', 'కుబెర్నెటీస్‌లో', 'pod'],
    ];
    // As if Chrome had never measured these terms, whatever the fixture holds: measuring again once a storyboard
    // has one of them must not change what this test finds.
    const unmeasured = withoutWords(measured, ['Kubernetes', 'कुबेरनेट्स', 'కుబెర్నెటీస్‌లో']);
    for (const words of pages) expectPageFits(words, words.join(' '), unmeasured);
    // Such a word is taken at what the layout counted for it, with the margin kept for error.
    const alone = layoutCaptions(['Kubernetes'], CAPTIONS);
    expect(realWidths(alone, 'counted', unmeasured)[0]).toBeCloseTo(alone.lines[0]!.width, 6);
    expect(() => realWidths(alone, 'refused', unmeasured)).toThrow('"Kubernetes" has no width measured in Chrome; run node scripts/measure-caption-widths.mjs again');
  });

  it('writes narration whose every word was measured at full size, on one line, no wider than Chrome sets it', () => {
    applyTemplate('sketch');
    const pages = pagesOf(MEASURED_NARRATION);
    expect(new Set(pages.map((entry) => entry.language))).toEqual(new Set(LANGUAGES));
    expect(pages.length).toBeGreaterThan(150);
    for (const shown of pages) {
      const what = shownAs(shown);
      const layout = layoutCaptions(shown.page.words.map((word) => word.text), CAPTIONS);
      expectFits(layout, what);
      for (const real of realWidths(layout, 'refused')) expect(real + 2 * layout.reach, what).toBeLessThanOrEqual(CAPTIONS.width);
      expect(layout.lines, what).toHaveLength(1);
      expect(layout.fontSize, what).toBe(CAPTION.max);
    }
  });

  const long: Array<[string, string[]]> = [
    ['three long Hindi terms', ['डिस्ट्रिब्यूटेड', 'इन्फ्रास्ट्रक्चर', 'कॉन्फ़िगरेशन']],
    ['a long Hindi sentence', ['स्केलेबिलिटी', 'ऑप्टिमाइज़', 'करने', 'के', 'लिए', 'load', 'balancer', 'हर', 'server', 'को', 'traffic']],
    ['three long Telugu terms', ['ఇన్‌ఫ్రాస్ట్రక్చర్', 'డిస్ట్రిబ్యూటెడ్', 'కాన్ఫిగరేషన్']],
    ['a long Telugu sentence', ['రిక్వెస్ట్‌లు', 'సర్వర్‌కి', 'వెళ్తాయి', 'కాష్‌లో', 'లేటెన్సీ', 'తక్కువ', 'ఆర్కిటెక్చర్', 'స్పష్టంగా']],
    ['stacked Telugu conjuncts', ['స్త్రీ', 'శ్రీ', 'రాష్ట్రం', 'ఆర్కిటెక్చర్', 'స్ట్రీమ్', 'server']],
    ['one Telugu word longer than any narration has', ['ఇన్‌ఫ్రాస్ట్రక్చర్ఇన్‌ఫ్రాస్ట్రక్చర్']],
  ];
  for (const [what, words] of long) {
    it(`keeps ${what} inside the strip, on at most two lines`, () => {
      applyTemplate('sketch');
      const layout = layoutCaptions(words, CAPTIONS);
      expectFits(layout, what);
      expect(layout.lines.flatMap((line) => line.words.map((word) => word.text))).toEqual(words);
      // What Chrome sets is narrower still, wherever the words were measured.
      if (words.every((word) => Object.values(measured).some((table) => table[word] !== undefined))) {
        for (const real of realWidths(layout, 'refused')) expect(real + 2 * layout.reach).toBeLessThanOrEqual(CAPTIONS.width);
      }
    });
  }

  it('breaks a page too long for one large line into two lines of about the same length', () => {
    applyTemplate('sketch');
    const layout = layoutCaptions(['load', 'balancer', 'हर', 'server', 'को', 'traffic', 'भेजता'], CAPTIONS);
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines.map((line) => line.words.map((word) => word.text).join(' '))).toEqual(['load balancer हर', 'server को traffic भेजता']);
    const [first, second] = layout.lines.map((line) => line.width) as [number, number];
    expect(Math.abs(first - second)).toBeLessThan(0.3 * Math.max(first, second));
    expect(layout.fontSize).toBeGreaterThan(CAPTION.oneLine);
  });

  it('keeps a page that fits one line at a large size on one line', () => {
    applyTemplate('sketch');
    const layout = layoutCaptions(['डिस्ट्रिब्यूटेड', 'इन्फ्रास्ट्रक्चर', 'कॉन्फ़िगरेशन'], CAPTIONS);
    expect(layout.lines).toHaveLength(1);
    expect(layout.fontSize).toBeGreaterThanOrEqual(CAPTION.oneLine);
    expect(layout.fontSize).toBeLessThan(CAPTION.max);
  });

  it('shrinks a single word too long for the strip rather than letting it run over', () => {
    applyTemplate('sketch');
    const word = 'Pneumonoultramicroscopicsilicovolcanoconiosis';
    const layout = layoutCaptions([word], CAPTIONS);
    expectFits(layout, word);
    expect(layout.lines).toHaveLength(1);
    expect(layout.fontSize).toBeLessThan(CAPTION.oneLine);
  });

  it('writes words without the punctuation that ends a clause, and leaves out a word that is only punctuation', () => {
    applyTemplate('sketch');
    expect(captionText('server.')).toBe('server');
    expect(captionText('है।')).toBe('है');
    expect(captionText('कैसे?')).toBe('कैसे?');
    const layout = layoutCaptions(['down', '।', 'again,'], CAPTIONS);
    expect(layout.lines[0]!.words.map((word) => [word.index, word.text])).toEqual([
      [0, 'down'],
      [2, 'again'],
    ]);
    expect(layoutCaptions(['।'], CAPTIONS).lines).toEqual([]);
  });

  it('puts the highlighter band over the body of the letters, inside each word\'s box', () => {
    applyTemplate('sketch');
    for (const words of [['server'], ['सर्वर', 'server'], ['సర్వర్', 'server']]) {
      const layout = layoutCaptions(words, CAPTIONS);
      expect(layout.band.top).toBeGreaterThan(0);
      expect(layout.band.top + layout.band.height).toBeLessThanOrEqual(layout.pitch);
      expect(layout.band.height).toBeGreaterThan(0.6 * layout.fontSize);
    }
  });
});

describe('whiteboard captions: the word being said', () => {
  const shown = page(['Every', 'request', 'lands'], 10, 12, 10);

  it('marks the word being said, inks the words said, and writes the ones to come lighter', () => {
    expect(captionStates(shown, 9).map((state) => state.ink)).toEqual(['next', 'next', 'next']);
    expect(captionStates(shown, 10).map((state) => state.ink)).toEqual(['now', 'next', 'next']);
    expect(captionStates(shown, 25).map((state) => state.ink)).toEqual(['said', 'now', 'next']);
    expect(captionStates(shown, 40).map((state) => state.ink)).toEqual(['said', 'said', 'now']);
  });

  it('keeps the mark on a word until the next one starts, so it never blinks off between words', () => {
    // "Every" ends at frame 20 and "request" starts at 22.
    for (let frame = 10; frame < 22; frame++) expect(captionStates(shown, frame)[0]!.ink, `frame ${frame}`).toBe('now');
    for (let frame = 10; frame < 50; frame++) expect(captionStates(shown, frame).some((state) => state.ink === 'now'), `frame ${frame}`).toBe(true);
  });

  it('lets go of a word a moment after it ends when a pause follows', () => {
    const paused = page(['Stop.', 'Then'], 10, 40, 10);
    expect(captionStates(paused, 10 + 10 + HOLD_FRAMES - 1)[0]!.ink).toBe('now');
    expect(captionStates(paused, 10 + 10 + HOLD_FRAMES)[0]!.ink).toBe('said');
    expect(captionStates(paused, 10 + 10 + HOLD_FRAMES + FADE_FRAMES)[0]!.strength).toBe(0);
  });

  it('pulls the highlighter across a word from its first frame and fades it once the word is over', () => {
    const first = (frame: number) => captionStates(shown, frame)[0]!;
    expect(first(9)).toEqual({ink: 'next', drawn: 0, strength: 0});
    expect(first(10).drawn).toBeGreaterThan(0);
    expect(first(10).drawn).toBeLessThan(1);
    expect(first(16).drawn).toBe(1);
    expect(first(22).strength).toBeLessThan(1);
    expect(first(22 + FADE_FRAMES).strength).toBe(0);
  });

  it('writes a page onto the board from the left as it comes up', () => {
    expect(pageWritten(shown, 9)).toBe(0);
    expect(pageWritten(shown, 10)).toBeGreaterThan(0);
    expect(pageWritten(shown, 10)).toBeLessThan(1);
    expect(pageWritten(shown, 20)).toBe(1);
  });
});

describe('whiteboard captions: drawing a page', () => {
  it('draws one highlighter stroke, behind the word being said, and each word in its own face', () => {
    applyTemplate('sketch');
    const html = draw(SketchCaptions, [page(['Viral', 'होते', 'ही'])], 'hi', 25);
    expect(html.match(/<path /g)).toHaveLength(1);
    // Each word is set twice: the ring round its letters (the look's caption ink) first, then the word's ink. The
    // stroke is drawn between the two, so the word is written over it and its ring stays under it.
    expect(html.match(/data-caption-halo="true"/g)).toHaveLength(3);
    expect(html.indexOf('>होते<')).toBeLessThan(html.indexOf('<path '));
    expect(html.indexOf('<path ')).toBeLessThan(html.lastIndexOf('>होते<'));
    expect(html.indexOf('<path ')).toBeGreaterThan(html.lastIndexOf('>Viral<'));
    expect(html).toContain('font-family:&quot;Shantell Sans&quot;');
    expect(html).toContain('font-family:&quot;Anek Devanagari&quot;, &quot;Shantell Sans&quot;, &quot;Anek Latin&quot;, sans-serif;font-weight:600');
    // No panel behind the words: ink on the board.
    expect(html).not.toMatch(/background/);
  });

  it('draws the same frame the same way every time, and nothing between pages', () => {
    applyTemplate('sketch');
    const pages = [page(['Every', 'request', 'lands'])];
    expect(draw(SketchCaptions, pages, 'en', 27)).toBe(draw(SketchCaptions, pages, 'en', 27));
    expect(draw(SketchCaptions, pages, 'en', 9)).toBe('');
    expect(draw(SketchCaptions, pages, 'en', pages[0]!.to)).toBe('');
  });
});

describe('the stage of a channel that burns captions in', () => {
  it('is the shorter one, which leaves the strip for the captions', () => {
    expect(stageFor({burnCaptions: false}, undefined)).toBe(STAGE);
    expect(stageFor({burnCaptions: true}, undefined)).toBe(STAGE_WITH_CAPTIONS);
    expect(stageFor({burnCaptions: true}, 'short3')).toBe(STAGE_WITH_CAPTIONS);
    expect(STAGE_WITH_CAPTIONS.y + STAGE_WITH_CAPTIONS.height).toBeLessThan(CAPTIONS.y);
    expect(CAPTIONS.x).toBeGreaterThan(STAGE.x);
    expect(CAPTIONS.x + CAPTIONS.width).toBeLessThan(STAGE.x + STAGE.width);
  });
});
