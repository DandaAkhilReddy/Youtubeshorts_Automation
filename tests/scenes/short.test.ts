/**
 * The whole video as `Short` draws it (src/video/Short.tsx): what it hands each scene. Remotion's `Sequence` is
 * played here as Remotion plays it, so that every scene is drawn at the frames it is on screen, counted from its
 * own start, without a browser.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {shapeOf} from '../../src/core/format';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
import {brandFor, loadConfig} from '../../src/pipeline/config';
import {Short} from '../../src/video/Short';
import {sceneRuns} from '../../src/video/scenes/runs';
import {CARRY_FRAMES} from '../../src/video/scenes/transition';
import {applyTemplate, stageFor} from '../../src/video/theme';
import {CARRIED, CARRIED_ROWS} from './carried';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createContext, createElement, useContext} = await import('react');
  // The frame a component is drawn at: the video's, less the start of every `Sequence` it is in.
  const Frame = createContext<number | null>(null);
  const useCurrentFrame = (): number => useContext(Frame) ?? clock.frame;
  // What is in a `Sequence` is drawn from its `from` on, for `durationInFrames` frames, and counts frames from there.
  const Sequence = ({from = 0, durationInFrames = Infinity, children}: {from?: number; durationInFrames?: number; children?: ReactNode}): ReactNode => {
    const frame = useCurrentFrame() - from;
    return frame < 0 || frame >= durationInFrames ? null : createElement(Frame.Provider, {value: frame}, children);
  };
  // A photo is drawn with <Img>, which waits in a composition: here a plain <img>.
  const Img = (props: Record<string, unknown>) => createElement('img', props);
  return {...remotion, useCurrentFrame, Sequence, Img};
});
// The font files are for the browser that renders the video; here nothing is measured with them.
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

/** Every line of SVG text in some markup, with the face and the size it is written in. */
const textsIn = (html: string): Array<{text: string; setting: string}> =>
  Array.from(html.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g), (match) => {
    const attr = (name: string): string => new RegExp(`\\b${name}="([^"]*)"`).exec(match[1]!)?.[1] ?? '';
    return {text: match[2]!.replace(/&amp;/g, '&').replace(/&quot;/g, '"'), setting: `${attr('font-family').replace(/&quot;/g, '"')} at ${attr('font-size')}`};
  });

describe('the video, as Short draws it', () => {
  it('hands the scenes that draw one picture what they set alike, so that nothing they share changes face or size at the cut', () => {
    let checked = 0;
    for (const board of [CARRIED, CARRIED_ROWS]) {
      const storyboard = validateStoryboard(board).storyboard!;
      const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch'}, episode: 1});
      const runs = sceneRuns(
        props.scenes.map((scene) => scene.visual),
        stageFor(props.brand, props.format),
      );
      props.scenes.forEach((scene, index) => {
        if (!runs[index]!.carried) return;
        // The entries, keys and stored rows the two scenes set alike, as the frames on either side of the cut and
        // through the dissolve, while both scenes are drawn, write them.
        const {texts, rows} = runs[index]!.alike;
        const alike = new Set([...texts, ...Object.values(rows).flat()]);
        const seen = new Map<string, {settings: Set<string>; before: boolean; after: boolean}>();
        for (let frame = scene.from - 3; frame < scene.from + CARRY_FRAMES + 3; frame++) {
          clock.frame = frame;
          for (const {text, setting} of textsIn(renderToStaticMarkup(React.createElement(Short, props)))) {
            if (!alike.has(text)) continue;
            const known = seen.get(text) ?? {settings: new Set<string>(), before: false, after: false};
            seen.set(text, known);
            known.settings.add(setting);
            if (frame < scene.from) known.before = true;
            if (frame >= scene.from + CARRY_FRAMES) known.after = true;
          }
        }
        const shared = [...seen].filter(([, known]) => known.before && known.after);
        expect(shared.length, `${props.scenes[index - 1]!.id} into ${scene.id}`).toBeGreaterThan(1);
        for (const [text, known] of shared) expect([...known.settings], `${props.scenes[index - 1]!.id} into ${scene.id}: ${text}`).toHaveLength(1);
        checked += shared.length;
      });
    }
    // x=1 and y=2 in the log, user:7 and cart:3 on the ring, x=1, id:7 and v1 under the store.
    expect(checked).toBe(7);
  });

  it('draws exactly what it drew before the subscribe animation and the footer existed, when a video asks for neither', () => {
    // A fingerprint of the markup of the whole video at these frames, taken before RenderProps had `subscribe` and the
    // brand had `footer`: a video that asks for no subscribe animation, or for an empty list of them, and a channel
    // with no footer, draw it unchanged. Update it only on purpose, as the design fingerprints in templates.test.ts.
    // It was bc9d57c6f3def692 while the header of an English video carried a language tag. Taking the tag off is the
    // one thing that changed it: with the tag put back, this markup hashes to that again. It was 03133031ff0ebe30 until
    // the boxes of the whiteboard were drawn as the things they are (src/video/design/sketch/symbols), which made it
    // 655adf8e0d658e7f. Three things changed it since, each on a branch of its own: the hook's note held to the strip's
    // band as it peels off (frame 75 is one of its last ten frames), which with the symbols made it 2391e67793fc2c1e;
    // the white of a person's head faded with its drawing, its body clipped clear of the head, which with the symbols
    // made it 2f378f942821aba3; and all of them together made it a3854877064a63a4, with the channel's mark of before in
    // the header. The mark it is drawn with is now a neutral one of the same length, which made it 379e0e9896e36cae.
    // The Sketch look's fills (filled bodies, dark outlines, numbered step badges, group tabs, solid ticks) make it
    // this; with `fills: null` in src/video/templates/sketch.ts it hashes to 379e0e9896e36cae again.
    // The mark is the channel's name since 24 December 2026; with the neutral one it hashes to 894691e5f431f912 again.
    const FINGERPRINT = '47389b53a59097af';
    const storyboard = validateStoryboard(CARRIED).storyboard!;
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch', watermark: 'Akhilreddydanda'}, episode: 1});
    const frames = [0, 30, 75, 200, 420, props.voiceEndFrame + 40, 1769];
    const draw = (shown: typeof props): string =>
      frames
        .map((frame) => {
          clock.frame = frame;
          return renderToStaticMarkup(React.createElement(Short, shown));
        })
        .join('\n');
    const before = draw(props);
    expect(draw({...props, subscribe: []})).toBe(before);
    expect(draw({...props, brand: {...props.brand, footer: null}})).toBe(before);
    expect(crypto.createHash('sha1').update(before).digest('hex').slice(0, 16)).toBe(FINGERPRINT);
  });

  it('draws a subscribe animation only in its window, and the footer on every frame', () => {
    const storyboard = validateStoryboard(CARRIED).storyboard!;
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en'), {brand: {...DEFAULT_BRAND, template: 'sketch', footer: 'example.com'}, episode: 1});
    const shown = {...props, subscribe: [{from: 300, durationInFrames: 90, size: 'small' as const}, {from: 1620, durationInFrames: 150, size: 'full' as const}]};
    const at = (frame: number): string => {
      clock.frame = frame;
      return renderToStaticMarkup(React.createElement(Short, shown));
    };
    for (const frame of [0, 299, 390, 1000, 1619]) expect(at(frame), `at ${frame}`).not.toContain('data-subscribe');
    for (const frame of [301, 340, 386, 1621, 1700, 1765]) expect(at(frame), `at ${frame}`).toContain('data-subscribe');
    for (const frame of [0, 340, 1700]) expect(at(frame)).toContain('example.com');
  });
});

describe("the channel's marks, as config/channel.json has them", () => {
  it("are one, the watermark, written at the top of every frame of a 3-minute Short, nothing at the foot, and the channel's signature on the summary", () => {
    const brand = brandFor(loadConfig(), 'en');
    expect(brand.watermark).toBeTruthy();
    expect(brand.footer).toBeNull();
    const mark = `>${brand.watermark}</text>`;
    const storyboard = storyboardV2Schema.parse(JSON.parse(fs.readFileSync('tests/fixtures/shorts3/handed-over/what-is-mcp.json', 'utf8')));
    const props = resolveStoryboard(storyboard, estimateTiming(storyboard, 'en', 0.9), {brand, episode: 1});
    const outro = props.scenes.at(-1)!;
    // The hook with its strip, a teach scene, the subscribe line, the outro under the full card, and the last frame.
    const ask = props.scenes[storyboard.scenes.findIndex((scene) => scene.role === 'subscribe')]!;
    for (const frame of [0, 75, props.scenes[3]!.from + 20, ask.from + 30, outro.from + 30, shapeOf(props).durationInFrames - 1]) {
      clock.frame = frame;
      const html = renderToStaticMarkup(React.createElement(Short, props));
      expect(html.split(mark).length - 1, `at ${frame}`).toBe(1);
    }
    // The summary of the recap is signed with the name the settings give (brand.signature, or else the spoken
    // name): once, there, beside the mark at the top, which is the same name.
    const recap = props.scenes[storyboard.scenes.findIndex((scene) => scene.role === 'recap')]!;
    clock.frame = recap.from + recap.durationInFrames - 1;
    const signed = renderToStaticMarkup(React.createElement(Short, props));
    expect(brand.signature).toBeTruthy();
    expect(signed.split(`>${brand.signature}</text>`).length - 1).toBe(brand.signature === brand.watermark ? 2 : 1);
  });
});

