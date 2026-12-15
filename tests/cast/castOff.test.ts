/**
 * The cast is off until the owner turns it on, and while it is off nothing about the channel's videos changes: the
 * storyboards already handed over (content/manual-posts.json) are checked on the stage they were checked on, find
 * what they found before, and resolve to props with no cast and no words.
 */
import fs from 'node:fs';
import {describe, expect, it} from 'vitest';
import {formatFor} from '../../src/core/format';
import {resolveStoryboard} from '../../src/core/resolve';
import {anyStoryboardSchema} from '../../src/core/storyboard';
import {estimateTiming, formatOf} from '../../src/core/timing';
import {brandFor, castOf, loadConfig} from '../../src/pipeline/config';
import {channelStage, inspectStoryboard} from '../../src/pipeline/inspect';
import {storyboardPath} from '../../src/pipeline/paths';
import {lintStoryboard} from '../../src/video/lint';
import {STAGE, castLaneFor, stageFor} from '../../src/video/theme';

const config = loadConfig();
const posts = (JSON.parse(fs.readFileSync('content/manual-posts.json', 'utf8')) as {posts: Array<{topicId: string; format?: 'short59' | 'short3'}>}).posts;
const handedOver = [...new Map(posts.map((post) => [`${post.topicId} ${post.format ?? 'short59'}`, {topic: post.topicId, format: post.format ?? 'short59'}] as const)).values()].filter(({topic, format}) =>
  fs.existsSync(storyboardPath(topic, format)),
);

describe('the cast while the channel has none', () => {
  it('is off in the committed config: no format draws it, and every stage is the one it always was', () => {
    expect(castOf(config)).toBeUndefined();
    const brand = brandFor(config, 'en');
    for (const format of ['short59', 'short3', 'lesson'] as const) {
      expect(castLaneFor(brand, format), format).toBeNull();
      expect(stageFor(brand, format), format).toBe(STAGE);
      expect(channelStage(format), format).toBe(STAGE);
    }
  });

  it.each(handedOver)('leaves the handed-over $topic ($format) checked and resolved as before', ({topic, format}) => {
    const storyboard = anyStoryboardSchema.parse(JSON.parse(fs.readFileSync(storyboardPath(topic, format), 'utf8')));
    expect(formatOf(storyboard).id).toBe(format);
    const inspection = inspectStoryboard(storyboard, config.languages, {format});
    expect(inspection.ok, inspection.issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n')).toBe(true);
    // The layout's findings are those of the full stage, word for word.
    const layout = inspection.issues.filter((issue) => issue.path.startsWith('scenes['));
    const onFullStage = lintStoryboard(storyboard, {stage: STAGE, pace: () => 0.9, tempo: undefined}).map((issue) => `${issue.level} ${issue.path}`);
    for (const issue of layout) if (issue.level === 'error') expect(onFullStage).toContain(`${issue.level} ${issue.path}`);
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand: brandFor(config, 'en'), episode: 1});
    expect('speech' in props).toBe(false);
    expect('cast' in props.brand).toBe(false);
    expect(formatFor(props.format).id).toBe(format);
  });

  it('covers every 3-minute storyboard handed over', () => {
    expect(handedOver.filter((entry) => entry.format === 'short3').map((entry) => entry.topic).sort()).toEqual(['mcp-host-client-server', 'mcp-tool-call-flow', 'what-is-mcp']);
  });
});
