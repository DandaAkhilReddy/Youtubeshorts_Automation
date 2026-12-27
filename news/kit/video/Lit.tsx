/**
 * The presenter's picture with the light of the room, made while the film is drawn: the same light as render/fit.py (a warm edge on
 * the lamp's side, cooler on the other, darker low down), without a second file for every picture. A film that is "split" from
 * its first to its last second has thousands of them. Numbers only: the same picture in, the same picture out, in any order.
 */
import {useLayoutEffect, useRef} from 'react';
import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';
import {clamp} from '../ui/time';

const N = 4096;
const table = (f: (v: number) => number) => Float32Array.from({length: N + 1}, (_, i) => f(i / N));
const LINEAR = table((v) => v ** 2.2);
const SEEN = table((v) => v ** (2 / 2.2)); // of the root, so that dark cloth keeps its steps
const LIFT = table((v) => 0.012 + 0.95 * v ** 1.24);
/** Three running means along the rows and the columns: a soft blur whose time does not grow with its width. */
const blur = (a: Float32Array, w: number, h: number, sigma: number): Float32Array => {
  const wide = Math.sqrt(4 * sigma * sigma + 1);
  const low = Math.floor((wide - 1) / 2) * 2 + 1;
  const m = Math.round((12 * sigma * sigma - 3 * low * low - 12 * low - 9) / (-4 * low - 4));
  let [from, to]: [Float32Array, Float32Array] = [a, new Float32Array(a.length)];
  const run = (r: number, n: number, lines: number, step: number, next: number) => {
    const k = 1 / (2 * r + 1);
    for (let l = 0; l < lines; l++) {
      const at = l * next;
      const [first, last] = [from[at]!, from[at + (n - 1) * step]!];
      let sum = first * (r + 1);
      for (let i = 0; i < r; i++) sum += from[at + Math.min(i, n - 1) * step]!;
      for (let i = 0; i < n; i++) {
        sum +=
          (i + r < n ? from[at + (i + r) * step]! : last) - (i - r - 1 >= 0 ? from[at + (i - r - 1) * step]! : first);
        to[at + i * step] = sum * k;
      }
    }
    [from, to] = [to, from === a ? new Float32Array(a.length) : from];
  };
  for (let i = 0; i < 3; i++) {
    const r = ((i < m ? low : low + 2) - 1) / 2;
    if (r > 0) {
      run(r, w, h, 1, w);
      run(r, h, w, w, 1);
    }
  }
  return from;
};
/** `full`: height of the whole canvas in px of the picture (its lower part may be cut away). */
export const light = (d: Uint8ClampedArray, w: number, h: number, full: number, lamp: 'left' | 'right'): void => {
  const n = w * h;
  const [a, y0] = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const v = d[p + 3]! / 255;
    a[i] = v;
    y0[i] = ((0.3 * d[p]! + 0.59 * d[p + 1]! + 0.11 * d[p + 2]!) / 255) * v;
  }
  const s = w / 1000;
  const away = lamp === 'right' ? 1 : -1;
  // covered here, but not a little further towards the lamp
  const moved = (by: number) => {
    const [dx, dy] = [Math.round(by) * -away, Math.round(by * 0.55)];
    const m = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      const row = clamp(y - dy, 0, h - 1) * w;
      for (let x = 0; x < w; x++) m[y * w + x] = a[row + clamp(x - dx, 0, w - 1)]!;
    }
    return blur(m, w, h, by * 0.45);
  };
  const [near, far] = [moved(15 * s), moved(46 * s)];
  const [ya, aa] = [blur(y0, w, h, w / 900), blur(a, w, h, w / 900)];
  // the light's own pattern: brighter than what is round it
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) lum[i] = a[i]! > 0.004 ? LINEAR[Math.round(clamp(y0[i]! / a[i]!) * N)]! * a[i]! : 0;
  const round = blur(lum, w, h, 5 * s);
  for (let y = 0; y < h; y++) {
    const v = y / (full - 1);
    const low = 1 - 0.42 * clamp((v - 0.42) / 0.58);
    const rimY = clamp(1.1 - 0.5 * v);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const c = a[i]!;
      if (c < 0.004) {
        d[p + 3] = 0;
        continue;
      }
      const u = (away < 0 ? x : w - 1 - x) / (w - 1);
      const q = clamp((u - 0.12) / 0.66);
      const side = q * q * (3 - 2 * q);
      const crisp = c > 0.8 ? 0.35 * (y0[i]! / c - ya[i]! / Math.max(aa[i]!, 1e-3)) * Math.min(1, (c - 0.8) * 5) : 0;
      let r = LINEAR[Math.round(clamp(d[p]! / 255 + crisp) * N)]! * (1.12 * (1 - side) + 0.88 * side) * low;
      let g = LINEAR[Math.round(clamp(d[p + 1]! / 255 + crisp) * N)]! * (1 - side + 0.93 * side) * low;
      let b = LINEAR[Math.round(clamp(d[p + 2]! / 255 + crisp) * N)]! * (0.84 * (1 - side) + 0.98 * side) * low;
      const [m, f] = [Math.max(0, 1 - near[i]!), Math.max(0, 1 - far[i]!)];
      if (m > 0.004 || f > 0.004) {
        const luma = 0.3 * r + 0.59 * g + 0.11 * b;
        const grain = clamp(luma / Math.max(round[i]! * low, 4e-3), 0.4, 1.8);
        const rim =
          c *
          (m ** 1.4 + 0.35 * f ** 1.5) *
          clamp(1.25 - 0.9 * u) *
          rimY *
          grain *
          LIFT[Math.round(Math.sqrt(clamp(luma)) * N)]! *
          0.72;
        r += rim;
        g += 0.52 * rim;
        b += 0.2 * rim;
      }
      d[p] = SEEN[Math.round(Math.sqrt(clamp(r)) * N)]! * 255;
      d[p + 1] = SEEN[Math.round(Math.sqrt(clamp(g)) * N)]! * 255;
      d[p + 2] = SEEN[Math.round(Math.sqrt(clamp(b)) * N)]! * 255;
    }
  }
};
export const Lit = ({
  src,
  lamp,
  box,
  share,
}: {
  src: string;
  lamp: 'left' | 'right';
  box: {left: number; top: number; width: number; height: number};
  /** How much of the canvas' height the picture has. */ share: number;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const handle = delayRender(`the presenter's light: ${src}`);
    let live = true;
    const im = new Image();
    im.onload = () => {
      const c = ref.current;
      if (live && c) {
        try {
          const [w, h] = [im.naturalWidth, im.naturalHeight];
          [c.width, c.height] = [w, h];
          const g = c.getContext('2d', {willReadFrequently: true})!;
          g.drawImage(im, 0, 0);
          const d = g.getImageData(0, 0, w, h);
          light(d.data, w, h, h / share, lamp);
          g.putImageData(d, 0, 0);
        } catch (e) {
          cancelRender(e);
        }
      }
      continueRender(handle);
    };
    im.onerror = () => cancelRender(new Error(`the presenter's picture ${src} cannot be read`));
    im.src = staticFile(src);
    return () => {
      live = false;
    };
  }, [src, lamp, share]);
  return <canvas ref={ref} style={{position: 'absolute', ...box}} />;
};
