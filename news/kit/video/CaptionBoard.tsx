/** kit.mjs captions: a card alone on a plain ground, and what the browser made of it: the ink of every word, its width, its pill. */
import {useLayoutEffect, useState} from 'react';
import {continueRender, delayRender} from 'remotion';
import {PAD} from '../core/captions-pad';
import type {Card} from '../core/types';
import {CAPTION, CAPTION_PRESENTER} from '../core/zones';
import {SANS, TELUGU, uiFontsLoaded} from '../ui/fonts';
import {Captions} from './Captions';
import {FULL} from './Stage';

export const CaptionBoard = ({f, cards, presenter}: {f: number; cards: Card[]; presenter: boolean}) => {
  const [handle] = useState(() => delayRender('measuring the caption'));
  useLayoutEffect(() => {
    void uiFontsLoaded
      .then(() => document.fonts.ready)
      .then(() => {
        const card = cards.find((c) => f >= c.from && f < c.to);
        const ctx = document.createElement('canvas').getContext('2d')!;
        const problems: string[] = [];
        const band = presenter ? CAPTION_PRESENTER : CAPTION;
        // Remotion may hold the page far off the screen while it is measured
        const off = document.querySelector('[data-board]')!.getBoundingClientRect().top;
        const words = [...document.querySelectorAll<HTMLElement>('[data-word]')].map((e, i) => {
          const token = card!.tokens[i]!;
          const size = Number.parseFloat(getComputedStyle(e).fontSize);
          const now = e.getBoundingClientRect(); // with the pop
          const k = now.width / e.offsetWidth;
          const probe = document.createElement('span');
          Object.assign(probe.style, {display: 'inline-block', width: '0', height: '0'});
          e.appendChild(probe);
          const base = probe.getBoundingClientRect().bottom;
          probe.remove();
          ctx.font = `800 ${size}px ${SANS}, ${TELUGU}`;
          ctx.fontKerning = /^[\x20-\x7e]*$/.test(token.text) ? 'none' : 'auto';
          const m = ctx.measureText(token.text);
          const ink = {up: m.actualBoundingBoxAscent / size, down: m.actualBoundingBoxDescent / size};
          const drawn = e.offsetWidth - 2 * PAD * size;
          const [y0, y1] = [base - off - ink.up * size * k, base - off + ink.down * size * k];
          const x = [now.left + PAD * size * k, now.right - PAD * size * k] as const;
          if (drawn > token.width * 1.03 + 1)
            problems.push(`"${token.text}" is ${drawn.toFixed(0)} px wide, planned ${token.width}`);
          if (y0 < band[1] - 1 || y1 > band[3] + 1 || x[0] < band[0] - 1 || x[1] > band[2] + 1)
            problems.push(
              `"${token.text}" leaves the band: x ${x.map(Math.round)} y ${Math.round(y0)} to ${Math.round(y1)}`,
            );
          const box = e.querySelector('[data-pill]')?.getBoundingClientRect();
          const pill = box && {top: box.top - off, bottom: box.bottom - off};
          if (pill && (y0 < pill.top + 1 || y1 > pill.bottom - 1))
            problems.push(
              `"${token.text}" reaches out of its pill: ink ${Math.round(y0)} to ${Math.round(y1)}, pill ${Math.round(pill.top)} to ${Math.round(pill.bottom)}`,
            );
          return {
            text: token.text,
            size,
            planned: token.width,
            drawn: Math.round(drawn * 10) / 10,
            up: Math.round(ink.up * 1000) / 1000,
            down: Math.round(ink.down * 1000) / 1000,
            y: [Math.round(y0), Math.round(y1)],
          };
        });
        console.log(`CAPTION ${JSON.stringify({f, text: card?.text, words, problems})}`);
        continueRender(handle);
      });
  }, [f, handle, cards, presenter]);
  return (
    <div data-board style={{...FULL, background: 'linear-gradient(100deg, #20242C 0%, #4A4B50 45%, #B7AFA2 100%)'}}>
      <Captions f={f} cards={cards} presenter={presenter} />
    </div>
  );
};
