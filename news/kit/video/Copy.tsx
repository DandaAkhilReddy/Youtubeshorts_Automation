/**
 * The ground of a "reel" film's whole screen: a picture once more, large, soft and dark behind itself. Of a video every frame,
 * so it moves with it. No CSS blur (four times slower): it is made very small, softened there with numbers, and enlarged by
 * the browser. The same picture in, the same picture out, in any order.
 */
import {useLayoutEffect, useRef} from 'react';
import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';
import {FULL} from './Stage';

/** Its size while it is softened, and how far (px of that size; one px is 12 stage px). */
const [W, H, R] = [90, 160, 2];
/** The mean light it has at least, 0 to 255, before it is darkened. */
const LIGHT = 112;
/** Three running means along the rows and the columns, each colour by itself. */
export const soften = (d: Uint8ClampedArray, w = W, h = H, r = R): void => {
  let [from, to] = [Float32Array.from(d), new Float32Array(d.length)];
  const run = (n: number, lines: number, step: number, next: number) => {
    for (let l = 0; l < lines; l++)
      for (let c = 0; c < 3; c++)
        for (let i = 0; i < n; i++) {
          let sum = 0;
          for (let k = -r; k <= r; k++) sum += from[(l * next + Math.min(n - 1, Math.max(0, i + k)) * step) * 4 + c]!;
          to[(l * next + i * step) * 4 + c] = sum / (2 * r + 1);
        }
    [from, to] = [to, from];
  };
  for (let i = 0; i < 3; i++) {
    run(w, h, 1, w);
    run(h, w, w, 1);
  }
  // a dark picture's copy is lifted, so that nothing stands on an empty dark ground
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += 0.3 * from[i]! + 0.59 * from[i + 1]! + 0.11 * from[i + 2]!;
  const gain = Math.min(2, Math.max(1, LIGHT / Math.max(1, sum / (d.length / 4))));
  for (let i = 0; i < d.length; i++) d[i] = i % 4 === 3 ? 255 : from[i]! * gain;
};
/** `t`: it comes nearer very slowly, so that a photograph's moves too. `name`: for kit.mjs check, it covers the screen. */
export const Copy = ({src, t, name}: {src: string; t: number; name: string}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const handle = delayRender(`the soft ground: ${src}`);
    let live = true;
    const im = new Image();
    im.onload = () => {
      const c = ref.current;
      if (live && c) {
        try {
          const g = c.getContext('2d', {willReadFrequently: true})!;
          const k = 1.12 * Math.max(W / im.naturalWidth, H / im.naturalHeight);
          const [w, h] = [im.naturalWidth * k, im.naturalHeight * k];
          g.imageSmoothingQuality = 'high';
          g.drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
          const d = g.getImageData(0, 0, W, H);
          soften(d.data);
          g.putImageData(d, 0, 0);
        } catch (e) {
          cancelRender(e);
        }
      }
      continueRender(handle);
    };
    im.onerror = () => cancelRender(new Error(`the picture ${src} cannot be read`));
    im.src = staticFile(src);
    return () => {
      live = false;
    };
  }, [src]);
  return (
    <>
      <canvas
        ref={ref}
        width={W}
        height={H}
        style={{...FULL, transform: `scale(${1.05 + 0.02 * Math.min(8, Math.max(0, t))})`}}
      />
      <div
        data-photo={name}
        style={{
          ...FULL,
          background:
            'linear-gradient(180deg, rgba(4,6,12,.6) 0, rgba(4,6,12,.4) 340px, rgba(4,6,12,.3) 900px, rgba(4,6,12,.36) 100%)',
        }}
      />
    </>
  );
};
