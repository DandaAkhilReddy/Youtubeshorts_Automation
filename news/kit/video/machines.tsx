/** Small things the shots of machines share: labels that a shot moves itself, tags, etched print, busy lights. Plate px. */
import {splitGold} from '../core/look';
import type {PlateData, ShotProps} from '../core/types';
import {MONO, SANS} from '../ui/fonts';
import type {Quad} from '../ui/screen';
import {fitSize} from '../ui/text';
import {clamp, frameOf, hash, type Pt} from '../ui/time';
import {Paper} from './Paper';
import {Glow, Warp} from './Plate';

export const F = 1 / 30;
/** The shot without the print the shot type draws itself. */
export const without = (p: ShotProps, papers: string[]): ShotProps => ({
  ...p,
  shot: {
    ...p.shot,
    /* the framing of a wide film still has to know them */ labels: Object.keys(p.shot.print),
    print: Object.fromEntries(Object.entries(p.shot.print).filter(([k]) => !papers.includes(k))),
  },
});
export const midOf = (q: Quad): Pt => [
  (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4,
  (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4,
];
export const paperNames = (plate: PlateData) => Object.keys(plate.paper);

/** A hanging paper tag: a large number, two words along it. ["1", "CHAT", "ORDERS"], or one or two words alone. */
export const Tag = ({quad, lines}: {quad: Quad; lines: string[]}) => {
  const n = /^\d$/.test(lines[0] ?? '') ? lines[0] : undefined;
  const words = n ? lines.slice(1) : lines;
  const size = Math.min(56, (n ? 200 : 292) / (0.56 * Math.max(1, ...words.map((w) => w.length))));
  return (
    <Paper quad={quad} w={155} h={310}>
      {n && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: -8,
            width: 155,
            textAlign: 'center',
            fontFamily: SANS,
            fontWeight: 800,
            fontSize: 104,
            lineHeight: '104px',
          }}
        >
          {n}
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: n ? 104 : 8,
          width: n ? 206 : 296,
          height: 155,
          transformOrigin: '0 0',
          transform: 'translate(155px, 0) rotate(90deg)',
          fontFamily: MONO,
          fontWeight: 700,
          fontSize: size,
          lineHeight: 1.15,
          letterSpacing: -1,
          whiteSpace: 'pre',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          boxSizing: 'border-box',
        }}
      >
        {words.map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
    </Paper>
  );
};
/** Print lasered into a dark lid: pale, and it glows while the chip works on it. */
export const Etched = ({
  quad,
  lines,
  glow = 0,
  color = '#9FE4FF',
  w = 800,
}: {
  quad: Quad;
  lines: string[];
  glow?: number;
  color?: string;
  w?: number;
}) => {
  const d = (a: number, b: number) => Math.hypot(quad[a]![0] - quad[b]![0], quad[a]![1] - quad[b]![1]);
  const h = Math.round((w * (d(0, 3) + d(1, 2))) / (d(0, 1) + d(3, 2)));
  const size = Math.min(fitSize(lines, w * 0.86, 300, 800), (h * 0.8) / (lines.length * 1.15));
  return (
    <Warp quad={quad} w={w} h={h} style={{overflow: 'visible'}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: w,
          height: h,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: SANS,
          fontWeight: 800,
          fontSize: size,
          lineHeight: 1.15,
          whiteSpace: 'pre',
          color: glow > 0 ? '#F1FBFF' : '#B9BDC4',
          opacity: 0.72 + 0.28 * glow,
          textShadow:
            glow > 0 ? `0 0 ${size * 0.35}px ${color}, 0 0 ${size * 0.9}px ${color}` : '0 2px 2px rgba(0,0,0,.6)',
        }}
      >
        {lines.map((l, i) => (
          <div key={i}>
            {splitGold(l).map((part, j) =>
              j % 2 ? (
                <span key={j} style={{color: '#FFD60A'}}>
                  {part}
                </span>
              ) : (
                part
              ),
            )}
          </div>
        ))}
      </div>
    </Warp>
  );
};
/** Lights of machines that work: each flares for 2 to 3 frames by chance, more of them the harder they work (0..1). */
export const Busy = ({
  t,
  points,
  work,
  r = 16,
  color,
}: {
  t: number;
  points: Pt[];
  work: number;
  r?: number;
  color?: string;
}) => (
  <>
    {points.map(([x, y], i) => {
      const step = 2 + (i % 2);
      const on = hash(i, Math.floor(frameOf(t) / step)) < 0.12 + 0.55 * work;
      return on ? (
        <Glow
          key={i}
          x={x}
          y={y}
          rx={r * (1 + 0.9 * hash(i, 5) + 0.7 * work)}
          color={color ?? (hash(i, 8) > 0.82 ? '#8CFFB4' : '#7FC4FF')}
          alpha={clamp(0.45 + 0.55 * work)}
        />
      ) : null;
    })}
  </>
);
