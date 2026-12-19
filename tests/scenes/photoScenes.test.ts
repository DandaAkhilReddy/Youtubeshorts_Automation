/**
 * Scenes over photos (src/core/photo.ts, src/video/chrome/ScenePhotos.tsx, the "sketch" design's Photo.tsx): the
 * photo is drawn under the header, the scenes and the cast, the scene over it is drawn as overlays in the same places,
 * a video without photos is drawn exactly as before, and every template says how it draws over a photo.
 */
import fs from 'node:fs';
import React, {type ReactNode} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {afterAll, describe, expect, it, vi} from 'vitest';
import {DEFAULT_BRAND, TEMPLATE_IDS} from '../../src/core/brand';
import {resolveStoryboard} from '../../src/core/resolve';
import {storyboardV2Schema, type StoryboardV2} from '../../src/core/storyboard';
import {estimateTiming} from '../../src/core/timing';
import {brandFor, loadConfig} from '../../src/pipeline/config';
import {Short} from '../../src/video/Short';
import {lintStoryboard} from '../../src/video/lint';
import {TEMPLATES} from '../../src/video/templates';
import {HEADER, applyTemplate, stageFor, tempoOf} from '../../src/video/theme';

const clock = vi.hoisted(() => ({frame: 0}));
vi.mock('remotion', async (importOriginal) => {
  const remotion = await importOriginal<typeof import('remotion')>();
  const {createContext, createElement, useContext} = await import('react');
  const Frame = createContext<number | null>(null);
  const useCurrentFrame = (): number => useContext(Frame) ?? clock.frame;
  const Sequence = ({from = 0, durationInFrames = Infinity, children}: {from?: number; durationInFrames?: number; children?: ReactNode}): ReactNode => {
    const frame = useCurrentFrame() - from;
    return frame < 0 || frame >= durationInFrames ? null : createElement(Frame.Provider, {value: frame}, children);
  };
  const Img = (props: Record<string, unknown>) => createElement('img', props);
  // A clip: the frame of it the player is asked for, as the frame its timeline is at (a Freeze sets it).
  const OffthreadVideo = (props: Record<string, unknown>) => createElement('video', {...props, 'data-clip-frame': useCurrentFrame()});
  const Freeze = ({frame, children}: {frame: number; children?: ReactNode}): ReactNode => createElement(Frame.Provider, {value: frame}, children);
  const staticFile = (file: string): string => `/static/${file}`;
  return {...remotion, useCurrentFrame, Sequence, Img, OffthreadVideo, Freeze, staticFile};
});
vi.mock('../../src/video/fonts.gen', () => ({fontsLoaded: Promise.resolve([])}));

afterAll(() => applyTemplate(DEFAULT_BRAND.template));

const read = (file: string): StoryboardV2 => storyboardV2Schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
const demo = (): StoryboardV2 => read('tests/fixtures/shorts3/photo-demo.json');
const brand = () => brandFor(loadConfig(), 'en');
const propsOf = (story: StoryboardV2) => resolveStoryboard(story, estimateTiming(story, 'en'), {brand: brand(), episode: 1});
const drawAt = (props: ReturnType<typeof propsOf>, frame: number): string => {
  clock.frame = frame;
  return renderToStaticMarkup(React.createElement(Short, props));
};

describe('a scene over a photo', () => {
  const props = propsOf(demo());
  const [hook, shop, wall, connector, pileup, usbc] = props.scenes;

  it('is handed its photo, and a scene without one has no key for it', () => {
    expect(hook!.photo).toEqual({
      src: 'photos/photo-demo/night-gate.webp',
      fg: 'photos/photo-demo/night-gate-fg.webp',
      focus: {x: 0.6, y: 0.62},
      motion: 'push',
      strength: 'medium',
      ambient: 'rain',
      video: false,
    });
    expect(shop!.photo).toEqual(hook!.photo);
    expect(wall!.photo?.motion).toBe('pan-left');
    expect(connector!.photo).toMatchObject({src: 'photos/photo-demo/desk-night.webp', motion: 'drift', strength: 'strong', ambient: 'glow'});
    expect(pileup!.photo).toMatchObject({src: 'photos/photo-demo/server-room.mp4', video: true, ambient: 'lights'});
    expect(usbc).not.toHaveProperty('photo');
  });

  it('draws its cut-out over the photo and what floats between them, moved further than the photo by the same push', () => {
    const at = hook!.from + 200;
    const html = drawAt(props, at);
    // Where each is drawn (React lists the pictures to preload first: past those).
    const drawn = (what: RegExp): number => html.search(what);
    const photo = drawn(/<img[^>]*src="\/static\/photos\/photo-demo\/night-gate\.webp"/);
    const rain = drawn(/data-ambient="rain"/);
    const fg = drawn(/<img[^>]*src="\/static\/photos\/photo-demo\/night-gate-fg\.webp"/);
    expect(photo).toBeGreaterThan(-1);
    expect(rain).toBeGreaterThan(photo);
    expect(fg).toBeGreaterThan(rain);
    // Both are placed with a matrix: the cut-out's scale is the larger.
    const scales = [...html.matchAll(/transform:matrix\(([-\d.]+),/g)].map((m) => Number(m[1]));
    expect(scales.length).toBeGreaterThanOrEqual(2);
    expect(scales[1]!).toBeGreaterThan(scales[0]!);
    expect(drawAt(props, at)).toBe(html);
  });

  it('plays a clip frame for frame from the start of its shot, and holds its last frame once it runs out', () => {
    const clip = {...props, scenes: props.scenes.map((scene) => (scene.photo?.video ? {...scene, photo: {...scene.photo, clipFrames: 90}} : scene))};
    const frameOf = (frame: number): number => Number(/<video[^>]*data-clip-frame="(\d+)"/.exec(drawAt(clip, frame))![1]);
    expect(frameOf(pileup!.from + 5)).toBe(5);
    expect(frameOf(pileup!.from + 89)).toBe(89);
    expect(frameOf(pileup!.from + 150)).toBe(89);
    const html = drawAt(clip, pileup!.from + 40);
    expect(html).toMatch(/<video[^>]*src="\/static\/photos\/photo-demo\/server-room\.mp4"/);
    expect(html).toMatch(/<video[^>]*muted/);
    expect(html).toContain('data-ambient="lights"');
  });

  it('draws the photo under the header, the scenes and the cast, and the scene as cards with lines on halos', () => {
    const html = drawAt(props, wall!.from + 60);
    const photo = html.indexOf('/static/photos/photo-demo/street.webp');
    expect(photo).toBeGreaterThan(-1);
    // Drawn before (under) the header (by now only its mark: its title leaves after the hook, tests/cast/headerExit.test.ts),
    // and before the cast's pictures.
    const header = html.indexOf(`viewBox="0 0 ${HEADER.width} ${HEADER.height}"`);
    expect(header).toBeGreaterThan(-1);
    expect(photo).toBeLessThan(header);
    const cast = html.indexOf('/static/cast/');
    if (cast > -1) expect(photo).toBeLessThan(cast);
    // The photo is cropped to cover the frame and moved by a transform only.
    expect(html).toMatch(/object-fit:cover/);
    // Every box sits on the look's overlay card, lifted by a soft shadow.
    const look = TEMPLATES[brand().template];
    expect(html).toContain('data-overlay-card="true"');
    // And the lines have a halo in the look's colour.
    expect(html).toContain(`stroke="${look.overlay.halo}"`);
  });

  it('draws no photo, card or halo on a scene of the board', () => {
    const html = drawAt(props, usbc!.from + 80);
    expect(html).not.toContain('/static/photos/');
    expect(html).not.toContain('data-overlay-card');
  });

  it('places everything where the board would: the layout and its checks do not change', () => {
    const story = demo();
    const plain = storyboardV2Schema.parse({...story, scenes: story.scenes.map(({photo: _photo, ...scene}) => scene)});
    const config = loadConfig();
    const options = {stage: stageFor(brand(), 'short3'), tempo: tempoOf(TEMPLATES[config.brand.template], 'short3')};
    expect(lintStoryboard(story, options)).toEqual(lintStoryboard(plain, options));
    // The scenes' timing, pictures and everything else are the same; only the photos are added.
    const without = propsOf(plain);
    expect({...props, topicId: 'x', scenes: props.scenes.map(({photo: _photo, ...scene}) => scene)}).toEqual({...without, topicId: 'x'});
  });
});

describe('a video without photos', () => {
  it('is drawn exactly as before: its props have no photo, and a scene that says "photo": false changes nothing', () => {
    const story = read('tests/fixtures/shorts3/handed-over/what-is-mcp.json');
    const props = propsOf(story);
    for (const scene of props.scenes) expect(scene).not.toHaveProperty('photo');
    const off = storyboardV2Schema.parse({...story, scenes: story.scenes.map((scene) => ({...scene, photo: false}))});
    const offProps = propsOf(off);
    expect(offProps).toEqual(props);
    for (const frame of [0, 200, props.scenes[3]!.from + 40, props.scenes[8]!.from + 10]) {
      const html = drawAt(props, frame);
      expect(html).not.toContain('/static/photos/');
      expect(html).not.toContain('data-overlay-card');
      expect(drawAt(offProps, frame)).toBe(html);
    }
  });
});

describe('every template', () => {
  const HEX = /^#[0-9A-Fa-f]{6}$/;
  const RGB = /^\d{1,3}, \d{1,3}, \d{1,3}$/;
  for (const id of TEMPLATE_IDS) {
    it(`${id} says how it draws over a photo`, () => {
      const {photo, overlay} = TEMPLATES[id];
      for (const colour of [photo.scrim, photo.veil, overlay.card, overlay.ink, overlay.halo]) expect(colour).toMatch(HEX);
      expect(overlay.shadowRgb).toMatch(RGB);
      for (const share of [photo.top, photo.bottom, overlay.alpha, overlay.shadow, overlay.haloAlpha]) {
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(1);
      }
      for (const colour of [photo.ambient.rain, photo.ambient.light, photo.ambient.glow, photo.ambient.dust]) expect(colour).toMatch(RGB);
      expect(photo.ambient.strength).toBeGreaterThan(0);
      expect(photo.ambient.strength).toBeLessThanOrEqual(1);
      expect(photo.dim).toBeGreaterThanOrEqual(0);
      expect(photo.dim).toBeLessThanOrEqual(0.6);
      expect(overlay.radius).toBeGreaterThan(0);
      expect(overlay.haloWidth).toBeGreaterThan(0);
    });
  }

  it('reads its overlay while drawing: switching the template switches the halo', () => {
    const props = propsOf(demo());
    const frame = props.scenes[2]!.from + 60;
    const html = drawAt({...props, brand: {...props.brand, template: 'blackboard'}}, frame);
    expect(html).toContain(`stroke="${TEMPLATES.blackboard.overlay.halo}"`);
    applyTemplate(DEFAULT_BRAND.template);
  });
});
