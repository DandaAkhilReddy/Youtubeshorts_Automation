/**
 * What floats over a photo (src/core/ambient.ts): each kind is a few particles placed by a seeded hash of their index
 * and moved by the frame alone, so any frame is drawn the same every time and on its own; rain falls, lights drift
 * slowly, the glow pulses, dust floats; and the design draws it in the look's colours, cheaply.
 */
import fs from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe, expect, it} from 'vitest';
import {AMBIENT_COUNT, ambientAt, hashUnit} from '../../src/core/ambient';
import {HEIGHT, WIDTH} from '../../src/core/constants';
import {PHOTO_AMBIENTS} from '../../src/core/storyboard';
import {SketchAmbient} from '../../src/video/design/sketch/Ambient';
import {applyTemplate, theme} from '../../src/video/theme';

describe('the particles of an ambient', () => {
  it('are a pure function of the frame: the same frame is the same particles, whatever was drawn before', () => {
    for (const kind of PHOTO_AMBIENTS) {
      const later = ambientAt(kind, 517, {x: 0.3, y: 0.4});
      ambientAt(kind, 12);
      expect(ambientAt(kind, 517, {x: 0.3, y: 0.4}), kind).toEqual(later);
    }
    expect(hashUnit(7, 3)).toBe(hashUnit(7, 3));
    expect(hashUnit(7, 3)).not.toBe(hashUnit(8, 3));
  });

  it('use no randomness and no clock', () => {
    for (const file of ['src/core/ambient.ts', 'src/video/design/sketch/Ambient.tsx']) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/Math\.random|Date\b|performance\.now|setTimeout|setInterval|filter:\s*['"`]?blur/);
    }
  });

  it('hash an index to a spread of numbers from 0 to 1', () => {
    const values = Array.from({length: 2000}, (_, i) => hashUnit(i, 5));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it('are few: a frame of any of them is cheap to draw', () => {
    expect(ambientAt('rain', 100).streaks).toHaveLength(AMBIENT_COUNT.rain);
    expect(ambientAt('lights', 100).dots).toHaveLength(AMBIENT_COUNT.lights);
    expect(ambientAt('dust', 100).dots).toHaveLength(AMBIENT_COUNT.dust);
    expect(ambientAt('none', 100)).toMatchObject({streaks: [], dots: [], glow: 0});
    for (const count of Object.values(AMBIENT_COUNT)) expect(count).toBeLessThanOrEqual(100);
  });

  it('rain falls: thin streaks slanting down, each lower from one frame to the next until it comes in again at the top', () => {
    let fell = 0;
    for (let frame = 0; frame < 60; frame++) {
      const now = ambientAt('rain', frame).streaks;
      const next = ambientAt('rain', frame + 1).streaks;
      now.forEach((streak, i) => {
        expect(streak.y2).toBeGreaterThan(streak.y1);
        expect(streak.x2).toBeGreaterThan(streak.x1);
        expect(streak.width).toBeLessThanOrEqual(3);
        expect(streak.alpha).toBeLessThanOrEqual(0.4);
        if (next[i]!.y2 > streak.y2) fell++;
        else expect(next[i]!.y1).toBeLessThan(80);
      });
    }
    expect(fell).toBeGreaterThan(0.85 * 60 * AMBIENT_COUNT.rain);
  });

  it('lights drift slowly, never jumping, and stay soft and faint; dust specks are tiny', () => {
    for (let frame = 0; frame < 300; frame++) {
      const now = ambientAt('lights', frame).dots;
      const next = ambientAt('lights', frame + 1).dots;
      now.forEach((dot, i) => {
        const moved = Math.hypot(next[i]!.x - dot.x, next[i]!.y - dot.y);
        // A light leaving at the top comes in at the bottom; otherwise it moves under 2 px a frame.
        if (moved < HEIGHT / 2) expect(moved).toBeLessThan(2);
        expect(dot.r).toBeGreaterThanOrEqual(40);
        expect(dot.alpha).toBeLessThanOrEqual(0.3);
      });
    }
    for (const dot of ambientAt('dust', 200).dots) {
      expect(dot.r).toBeLessThanOrEqual(4);
      expect(dot.x).toBeGreaterThanOrEqual(0);
      expect(dot.x).toBeLessThan(WIDTH);
      expect(dot.y).toBeGreaterThanOrEqual(0);
      expect(dot.y).toBeLessThan(HEIGHT);
    }
  });

  it('the glow pulses between about half and full, about the photo\'s subject', () => {
    const values = Array.from({length: 200}, (_, frame) => ambientAt('glow', frame, {x: 0.25, y: 0.6}).glow);
    expect(Math.min(...values)).toBeGreaterThan(0.4);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3);
    expect(ambientAt('glow', 10, {x: 0.25, y: 0.6}).glowAt).toEqual({x: 270, y: 1152});
  });
});

describe('the ambient as the sketch design draws it', () => {
  applyTemplate('sketch', 'short3');
  const draw = (kind: (typeof PHOTO_AMBIENTS)[number], frame: number): string =>
    renderToStaticMarkup(React.createElement(SketchAmbient, {kind, frame, focus: {x: 0.5, y: 0.4}, width: WIDTH, height: HEIGHT}));

  it('draws each kind in the look\'s colour, with no blur filter, the same every time; nothing for none', () => {
    expect(draw('none', 5)).toBe('');
    const rgb = theme.photo.ambient;
    expect(draw('rain', 40)).toContain(`rgba(${rgb.rain},`);
    expect(draw('dust', 40)).toContain(`rgba(${rgb.dust},`);
    expect(draw('lights', 40)).toContain('radial-gradient');
    expect(draw('lights', 40)).toContain(`rgba(${rgb.light},`);
    expect(draw('glow', 40)).toContain(`rgba(${rgb.glow},`);
    for (const kind of PHOTO_AMBIENTS) {
      expect(draw(kind, 77)).toBe(draw(kind, 77));
      expect(draw(kind, 77)).not.toMatch(/blur\(/);
    }
    expect(draw('rain', 40)).not.toBe(draw('rain', 41));
  });
});
