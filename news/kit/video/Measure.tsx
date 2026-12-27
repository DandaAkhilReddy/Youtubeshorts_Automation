/** Check mode only: prints where the browser put every Keep mark, the caption, the photograph, tags, printed labels and the texts on screens and papers. */
import {useLayoutEffect, useState} from 'react';
import {continueRender, delayRender} from 'remotion';
import {H, W} from '../core/zones';
import {uiFontsLoaded} from '../ui/fonts';

export const Measure = ({f}: {f: number}) => {
  const [handle] = useState(() => delayRender('measuring'));
  useLayoutEffect(() => {
    let live = true;
    void uiFontsLoaded
      .then(() => document.fonts.ready)
      .then(() => {
        if (!live) return;
        const px = (r: DOMRect) =>
          [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v)) as [number, number, number, number];
        const box = (e: Element) => px(e.getBoundingClientRect());
        const keeps = [...document.querySelectorAll('[data-keep]')].map((e) => [e.getAttribute('data-keep'), box(e)]);
        const caption = document.querySelector('[data-caption]');
        // does a photograph fill the phone screen? the smallest gap of the best one: [left, top, right, bottom] px left open
        const photos = [...document.querySelectorAll('[data-photo]')].map((e) => {
          const [x0, y0, x1, y1] = box(e);
          // stage px per px of the picture file: how far it is enlarged
          const zoom = (x1 - x0) / ((e as HTMLImageElement).naturalWidth || 1e9);
          return {
            name: e.getAttribute('data-photo'),
            zoom,
            open: [Math.max(0, x0), Math.max(0, y0), Math.max(0, W - x1), Math.max(0, H - y1)],
          };
        });
        const sum = (p: {open: number[]}) => p.open.reduce((a, b) => a + b, 0);
        const photo = photos.sort((a, b) => sum(a) - sum(b))[0] ?? null;
        // a text that runs over the edge of its canvas, or out of a box that hides what does not fit
        const cutTexts: string[] = [];
        for (const canvas of document.querySelectorAll('[data-canvas], [data-paper]')) {
          const walk = document.createTreeWalker(canvas, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const text = n.textContent?.trim();
            if (!text) continue;
            if (n.parentElement?.closest('[data-leaves]')) continue; // it flies off its screen on purpose
            const range = document.createRange();
            range.selectNodeContents(n);
            const [x0, , x1] = px(range.getBoundingClientRect());
            for (let e = n.parentElement; e; e = e.parentElement) {
              if (e === canvas || getComputedStyle(e).overflow === 'hidden') {
                const [a, , b] = box(e);
                if (x1 > b + 3 || x0 < a - 3) cutTexts.push(text);
                if (e === canvas) break;
              }
            }
          }
        }
        // a paper's words: the smallest box round them
        const prints = [...document.querySelectorAll('[data-paper]')].flatMap((e) => {
          const text = e.textContent?.trim();
          if (!text) return [];
          const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
          const all: number[][] = [];
          for (let n = walk.nextNode(); n; n = walk.nextNode())
            if (n.textContent?.trim()) {
              const r = document.createRange();
              r.selectNodeContents(n);
              all.push(px(r.getBoundingClientRect()));
            }
          return [
            [
              text.slice(0, 40),
              [
                Math.min(...all.map((b) => b[0]!)),
                Math.min(...all.map((b) => b[1]!)),
                Math.max(...all.map((b) => b[2]!)),
                Math.max(...all.map((b) => b[3]!)),
              ],
            ],
          ];
        });
        const tags = [...document.querySelectorAll('[data-tag]')].map((e) => [e.getAttribute('data-tag'), box(e)]);
        // prettier-ignore
        const seen = (e: Element | null): number => (e ? Number(getComputedStyle(e).opacity) * seen(e.parentElement) : 1); // +check
        // prettier-ignore
        tags.splice(0, tags.length, ...[...document.querySelectorAll('[data-tag]')].filter((e) => seen(e) > 0.1).map((e) => [e.getAttribute('data-tag'), box(e)])); // +check
        console.log(
          `MEASURE ${JSON.stringify({f, keeps, photo, prints, tags, cutTexts: [...new Set(cutTexts)], caption: caption ? [caption.getAttribute('data-caption'), box(caption)] : null})}`,
        );
        continueRender(handle);
      });
    return () => {
      live = false;
    };
  }, [f, handle]);
  return null;
};
