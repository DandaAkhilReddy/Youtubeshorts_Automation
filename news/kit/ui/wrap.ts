/** Words on lines: the largest type (to `max`) at which a text fits `room` px in at most `lines` lines. Widths without a browser. */
import {splitGold} from '../core/look';
import {anekWidth} from './text';

const width = (s: string, size: number) =>
  splitGold(s).reduce((w, p, i) => w + anekWidth(p, size, 800) + (i % 2 ? 0.3 * size : 0), 0);
export const wrapWords = (text: string, room: number, max: number, lines: number): {size: number; lines: string[]} => {
  for (let size = max; ; size -= 2) {
    const l = text.split(' ').reduce<string[]>((a, w) => {
      const last = a[a.length - 1];
      if (last !== undefined && width(`${last} ${w}`, size) <= room) a[a.length - 1] = `${last} ${w}`;
      else a.push(w);
      return a;
    }, []);
    if ((l.length <= lines && l.every((x) => width(x, size) <= room)) || size <= 24) return {size, lines: l};
  }
};
