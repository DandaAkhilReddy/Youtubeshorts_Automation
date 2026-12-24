/**
 * Which videos write the narration low on the frame (`brand.burnCaptions` 'low'), and what that changes: the 3-minute
 * Short and the lesson, on a shorter stage; the 59-second Short never, which keeps its whole stage and has none. The
 * owner has it on (config/channel.json). A channel without it changes nothing about its videos: the storyboards already
 * handed over (content/manual-posts.json) are checked on the full stage and find there what they found before.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {FORMATS, VIDEO_FORMAT_IDS, burnsCaptions, captionsOn, formatFor, lowCaptions} from '../../src/core/format';
import {resolveStoryboard} from '../../src/core/resolve';
import {anyStoryboardSchema} from '../../src/core/storyboard';
import {estimateTiming, formatOf} from '../../src/core/timing';
import {brandFor, configSchema, loadConfig} from '../../src/pipeline/config';
import {channelStage, inspectStoryboard} from '../../src/pipeline/inspect';
import {storyboardPath} from '../../src/pipeline/paths';
import {subscribeBox} from '../../src/video/chrome/Subscribe';
import {lintStoryboard} from '../../src/video/lint';
import {CAPTIONS, FOOTER, LOW_CAPTIONS, LOW_CAPTION_BAND, SAFE, STAGE, STAGE_LOW_CAPTIONS, STAGE_WITH_CAPTIONS, STRIP_REACH, calloutCentre, captionsFor, stageFor} from '../../src/video/theme';

const config = loadConfig();
/** The channel's config with another caption setting. */
const having = (burnCaptions: boolean | 'low') => configSchema.parse({...config, brand: {...config.brand, burnCaptions}});
const posts = (JSON.parse(fs.readFileSync('content/manual-posts.json', 'utf8')) as {posts: Array<{topicId: string; format?: 'short59' | 'short3'}>}).posts;
const handedOver = [...new Map(posts.map((post) => [`${post.topicId} ${post.format ?? 'short59'}`, {topic: post.topicId, format: post.format ?? 'short59'}] as const)).values()].filter(({topic, format}) =>
  fs.existsSync(storyboardPath(topic, format)),
);
const bottomOf = (rect: {y: number; height: number}): number => rect.y + rect.height;

describe('low captions in the committed config', () => {
  it('are on: written in the 3-minute Short and the lesson under the shorter stage, never in the 59-second Short', () => {
    expect(config.brand.burnCaptions).toBe('low');
    const brand = brandFor(config, 'en');
    expect(burnsCaptions(brand, 'short59')).toBe(false);
    expect(captionsFor(brand, 'short59')).toBeNull();
    expect(stageFor(brand, 'short59')).toBe(STAGE);
    expect(stageFor(brand, undefined)).toBe(STAGE);
    expect(channelStage('short59')).toBe(STAGE);
    for (const format of ['short3', 'lesson'] as const) {
      expect(burnsCaptions(brand, format), format).toBe(true);
      expect(captionsFor(brand, format), format).toEqual(LOW_CAPTIONS);
      expect(stageFor(brand, format), format).toBe(STAGE_LOW_CAPTIONS);
    }
    expect(channelStage('short3')).toBe(STAGE_LOW_CAPTIONS);
  });
});

describe('which videos write them', () => {
  it('those of a format that does, when the channel asks for them low: no other setting does it', () => {
    expect(VIDEO_FORMAT_IDS.filter((format) => FORMATS[format].lowCaptions)).toEqual(['short3', 'lesson']);
    for (const format of [undefined, ...VIDEO_FORMAT_IDS]) {
      expect(lowCaptions({burnCaptions: 'low'}, format), String(format)).toBe(format === 'short3' || format === 'lesson');
      for (const burnCaptions of [true, false]) expect(lowCaptions({burnCaptions}, format), String(format)).toBe(false);
    }
  });

  it('true burns them into every video, in the strip under the shortened stage; false into none', () => {
    for (const format of [undefined, ...VIDEO_FORMAT_IDS]) {
      expect(stageFor(brandFor(having(true), 'en'), format), String(format)).toBe(STAGE_WITH_CAPTIONS);
      expect(captionsFor(brandFor(having(true), 'en'), format), String(format)).toEqual(CAPTIONS);
      expect(stageFor(brandFor(having(false), 'en'), format), String(format)).toBe(STAGE);
      expect(captionsFor(brandFor(having(false), 'en'), format), String(format)).toBeNull();
    }
  });

  it('a sample asked for with captions has them where the channel writes them, or in the strip when it has none there', () => {
    expect(captionsOn({burnCaptions: 'low'}, 'short3')).toBe('low');
    expect(captionsOn({burnCaptions: 'low'}, 'short59')).toBe(true);
    expect(captionsOn({burnCaptions: false}, 'short3')).toBe(true);
  });

  it('takes true, false or "low" in the config, and nothing else', () => {
    for (const burnCaptions of ['always', 'high', 1]) expect(configSchema.safeParse({...config, brand: {...config.brand, burnCaptions}}).success, String(burnCaptions)).toBe(false);
  });
});

describe('the shorter stage', () => {
  it('leaves the line of captions room under its strip, inside the safe area, above the footer', () => {
    expect(STAGE_LOW_CAPTIONS).toEqual({x: 56, y: 380, width: 880, height: 656});
    const strip = calloutCentre(STAGE_LOW_CAPTIONS);
    expect(bottomOf(STAGE_LOW_CAPTIONS)).toBeLessThan(strip.y - STRIP_REACH);
    expect(LOW_CAPTION_BAND.y).toBeGreaterThan(strip.y + STRIP_REACH);
    expect(bottomOf(LOW_CAPTION_BAND)).toBeLessThanOrEqual(SAFE.bottom);
    expect(bottomOf(LOW_CAPTION_BAND)).toBeLessThanOrEqual(FOOTER.y);
  });

  it('keeps the small subscribe animation in the strip and the full one over the stage', () => {
    const small = subscribeBox('small', STAGE_LOW_CAPTIONS);
    expect(small.cy - small.h / 2).toBeGreaterThan(bottomOf(STAGE_LOW_CAPTIONS));
    expect(small.cy + small.h / 2).toBeLessThan(LOW_CAPTION_BAND.y);
    const full = subscribeBox('full', STAGE_LOW_CAPTIONS);
    expect(full.cy - full.h / 2).toBeGreaterThan(STAGE_LOW_CAPTIONS.y);
    expect(full.cy + full.h / 2).toBeLessThan(bottomOf(STAGE_LOW_CAPTIONS));
  });
});

describe('a channel without them', () => {
  it.each(handedOver)('leaves the handed-over $topic ($format) checked and resolved as before', ({topic, format}) => {
    const storyboard = anyStoryboardSchema.parse(JSON.parse(fs.readFileSync(storyboardPath(topic, format), 'utf8')));
    expect(formatOf(storyboard).id).toBe(format);
    const inspection = inspectStoryboard(storyboard, config.languages, {format, stage: STAGE});
    expect(inspection.ok, inspection.issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n')).toBe(true);
    // The layout's findings are those of the full stage, word for word.
    const layout = inspection.issues.filter((issue) => issue.path.startsWith('scenes['));
    const onFullStage = lintStoryboard(storyboard, {stage: STAGE, pace: () => 0.9, tempo: undefined}).map((issue) => `${issue.level} ${issue.path}`);
    for (const issue of layout) if (issue.level === 'error') expect(onFullStage).toContain(`${issue.level} ${issue.path}`);
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: brandFor(having(false), 'en'), episode: 1});
    expect(props.captions).toEqual([]);
    expect(formatFor(props.format).id).toBe(format);
  });

  it('covers every 3-minute storyboard handed over that is still in the repository', () => {
    expect(handedOver.filter((entry) => entry.format === 'short3').map((entry) => entry.topic).sort()).toEqual(['mcp-call-hardware', 'mcp-call-network', 'mcp-errors-hardware', 'mcp-errors-network', 'mcp-json-rpc', 'mcp-message-hardware', 'mcp-resources-hardware', 'mcp-resources-network', 'mcp-tool-errors', 'mcp-tools-hardware', 'mcp-tools-list', 'mcp-tools-network', 'mcp-tools-resources-prompts', 'mcp-transports', 'what-is-mcp']);
  });
});
