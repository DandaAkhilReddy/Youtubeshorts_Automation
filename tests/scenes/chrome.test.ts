import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DRAWABLE_CHARS} from '../../src/core/glyphs.gen';
import {loadConfig} from '../../src/pipeline/config';
import {PATHS} from '../../src/pipeline/paths';
import {loadCurriculum} from '../../src/pipeline/topics';
import {endCardScale} from '../../src/video/chrome/EndCard';
import {badgeWidth, fitSeriesLabel, fitTitle, seriesLabel} from '../../src/video/chrome/headerLayout';
import {stripClear} from '../../src/video/kit/Callout';
import {textWidth} from '../../src/video/kit/text';
import {HEADER, STAGE} from '../../src/video/theme';

const topics = fs.existsSync(PATHS.curriculum) ? loadCurriculum().topics : [];
const seriesName = loadConfig().brand.seriesName;

describe('header title', () => {
  it('opens large for a short title and settles at full size', () => {
    const fit = fitTitle('Load Balancing');
    expect(fit.fontSize).toBe(92);
    expect(fit.peak).toBeCloseTo(1.16, 6);
  });

  it('shrinks a long title to fit and lets it open no wider than the header', () => {
    const title = 'Context Window Management';
    const fit = fitTitle(title);
    expect(fit.fontSize).toBeLessThan(92);
    expect(fit.peak).toBeLessThan(1.16);
    expect(fit.peak).toBeGreaterThanOrEqual(1);
    expect(textWidth(title, fit.fontSize, 'heavy') * fit.peak).toBeLessThanOrEqual(HEADER.width + 1e-6);
  });

  it('keeps every title of the curriculum inside the header on every frame', () => {
    expect(topics.length).toBeGreaterThan(0);
    for (const topic of topics) {
      const fit = fitTitle(topic.title);
      // Wide enough to read: a 28-character title of wide letters still gets a headline size.
      expect(fit.fontSize, topic.title).toBeGreaterThanOrEqual(56);
      expect(textWidth(topic.title, fit.fontSize, 'heavy') * fit.peak, topic.title).toBeLessThanOrEqual(HEADER.width + 1e-6);
    }
  });

  it('fits the widest title the format allows', () => {
    const title = 'W'.repeat(28);
    const fit = fitTitle(title);
    expect(textWidth(title, fit.fontSize, 'heavy') * fit.peak).toBeLessThanOrEqual(HEADER.width + 1e-6);
  });
});

describe('series label', () => {
  const widthOf = (label: string, episode: number | null): number => {
    const fit = fitSeriesLabel(label, episode);
    return textWidth(label, fit.fontSize, 'mono') + Array.from(label).length * fit.letterSpacing;
  };

  it('is drawn at its usual size when there is room', () => {
    expect(fitSeriesLabel(seriesLabel(seriesName, 'Scalability'), 1).fontSize).toBe(27);
  });

  it('never reaches the episode badge, for every area of the curriculum and the longest one allowed', () => {
    const kickers = [...new Set(topics.map((topic) => topic.kicker)), 'W'.repeat(24)];
    for (const kicker of kickers) {
      for (const episode of [null, 7, 133, 1000]) {
        const label = seriesLabel(seriesName, kicker);
        expect(widthOf(label, episode) + badgeWidth(episode) + (episode === null ? 0 : 24), `${kicker} #${episode}`).toBeLessThanOrEqual(HEADER.width + 1e-6);
        expect(fitSeriesLabel(label, episode).fontSize, kicker).toBeGreaterThanOrEqual(20);
      }
    }
  });

  it('uses only characters the bundled fonts can draw', () => {
    for (const char of seriesLabel(seriesName, 'Scalability')) expect(DRAWABLE_CHARS, `"${char}"`).toContain(char);
  });
});

describe('the strip under the stage', () => {
  it('is free for a note unless the hook or the end card has it', () => {
    const busy = [[0, 76], [900, Infinity]] as const;
    expect(stripClear(40, busy)).toBe(0);
    expect(stripClear(76, busy)).toBe(0);
    expect(stripClear(79, busy)).toBeCloseTo(0.5, 6);
    expect(stripClear(82, busy)).toBe(1);
    expect(stripClear(500, busy)).toBe(1);
    // The note has gone by the time the end card arrives, and stays away.
    expect(stripClear(894, busy)).toBe(1);
    expect(stripClear(897, busy)).toBeCloseTo(0.5, 6);
    expect(stripClear(900, busy)).toBe(0);
    expect(stripClear(5000, busy)).toBe(0);
  });

  it('is always free when nothing else uses it', () => {
    expect(stripClear(0)).toBe(1);
    expect(stripClear(123, [])).toBe(1);
  });

  it('shrinks the end card only when its line and handle would not fit side by side', () => {
    const line = loadConfig().brand.endCard;
    expect(endCardScale(line, null, STAGE)).toBe(1);
    expect(endCardScale(line, '@systemdesign59', STAGE)).toBe(1);
    const long = endCardScale(line, '@a_very_long_channel_handle_here', STAGE);
    expect(long).toBeLessThan(1);
    expect(long).toBeGreaterThan(0.6);
  });
});
