/** A chapter opens: a photograph with a quiet side, on it a large number and the title. No voice; 2 to 3 seconds. */
import type {ShotDef, ShotProps} from '../core/types';
import {H, W} from '../core/zones';
import {indicWidth, scriptOf} from '../../../src/video/kit/scripts';
import {SANS, TELUGU} from '../ui/fonts';
import {anekWidth} from '../ui/text';
import {easeOut, prog} from '../ui/time';
import {C} from '../ui/tokens';
import {subjectOf} from '../video/framing';
import {sizeOf} from '../video/plates';
import {Over} from '../video/Stage';
import {world} from './world';

/** English and Telugu words in one title; Telugu signs reach further up and down, so its rows stand further apart. */
const wide = (l: string, size: number) =>
  l
    .split(' ')
    .reduce(
      (w, x) => w + (scriptOf(x) ? indicWidth(x, size, scriptOf(x)!, ['heavy']) * 1.03 : anekWidth(x, size, 800)),
      anekWidth(' ', size, 800) * (l.split(' ').length - 1),
    );
/** At most two rows of 860 px, as even as they go. */
const rowsOf = (title: string): {size: number; lines: string[]; tall: boolean} => {
  const all = title.split(' ');
  const tall = !!scriptOf(title);
  for (let size = 124; ; size -= 2) {
    const ways = [
      [title],
      ...all.slice(1).map((_, i) => [all.slice(0, i + 1).join(' '), all.slice(i + 1).join(' ')]),
    ].filter((l) => l.every((x) => wide(x, size) <= 860));
    if (ways.length || size <= 40)
      return {
        size,
        tall,
        lines: ways.find((l) => l.length === 1) ??
          ways.sort(
            (a, b) => Math.max(...a.map((x) => wide(x, size))) - Math.max(...b.map((x) => wide(x, size))),
          )[0] ?? [title],
      };
  }
};

const Chapter = (p: ShotProps) => {
  const {t, shot} = p;
  const {n, title, line} = shot.extra as {n: number; title: string; line?: string};
  const [x, , w] = subjectOf(shot);
  const right = x + w / 2 > sizeOf(shot.plate)[0] / 2; // the thing stands right: the words left
  const {lines, size, tall} = rowsOf(title);
  const row = tall ? 1.28 : 1.06;
  const come = (i: number) => easeOut(prog(t, 0.12 + 0.09 * i, 0.4));
  const left = right ? 132 : W - 132 - Math.max(...lines.map((l) => wide(l, size)));
  const small = line ? Math.min(58, Math.floor((58 * 860) / wide(line, 58))) : 0;
  const block = 250 + lines.length * size * row + (line ? 90 : 0);
  return (
    <>
      {world.draw(p)}
      <Over>
        <div
          style={{
            position: 'absolute',
            left,
            top: (H - block) / 2 - 20,
            fontFamily: `${SANS}, ${TELUGU}`,
            fontWeight: 800,
            color: C.paper,
            whiteSpace: 'pre',
            textShadow: '0 4px 30px rgba(5,7,11,.75), 0 2px 6px rgba(5,7,11,.5)',
          }}
        >
          <div
            style={{
              fontSize: 250,
              lineHeight: '220px',
              color: C.gold,
              marginLeft: -10,
              opacity: come(0),
              transform: `translateY(${40 * (1 - come(0))}px)`,
            }}
          >
            {n}
          </div>
          {lines.map((l, i) => (
            <div
              key={i}
              style={{
                fontSize: size,
                lineHeight: row,
                marginTop: i ? 0 : tall ? 34 : 26,
                opacity: come(i + 1),
                transform: `translateY(${34 * (1 - come(i + 1))}px)`,
              }}
            >
              {l}
            </div>
          ))}
          {line && (
            <div
              style={{
                fontSize: small,
                lineHeight: 1.4,
                marginTop: tall ? 10 : 22,
                fontWeight: 700,
                color: '#E9DFC9',
                opacity: come(lines.length + 2),
              }}
            >
              {line}
            </div>
          )}
        </div>
      </Over>
    </>
  );
};
export const chapter: ShotDef = {
  use: 'chapter',
  does: 'a chapter of a full video opens: photograph, number, title',
  fields: {'n!': 'number', 'title!': 'the title', line: 'a small line under it'},
  acts: world.acts,
  crop: 'mid',
  draw: (p) => <Chapter {...p} />,
};
