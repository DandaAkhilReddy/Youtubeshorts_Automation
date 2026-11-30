/**
 * The whole video as `Short` draws it (src/video/Short.tsx): what it hands each scene. Remotion's `Sequence` is
 * played here as Remotion plays it, so that every scene is drawn at the frames it is on screen, counted from its
 * own start, without a browser.
 */
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {estimateTiming} from '../../src/core/timing';
import {validateStoryboard} from '../../src/core/validate';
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
  return {...remotion, useCurrentFrame, Sequence};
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
        stageFor(props.brand),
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
});
