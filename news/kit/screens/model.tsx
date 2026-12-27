/** The AI model's monitor in the data center, 960 px wide: what goes in as text, what it writes as text. It keeps nothing and runs nothing. */
import type {ReactNode} from 'react';
import {typed, typedEnd} from '../core/acts';
import type {Acts, ScreenDef} from '../core/types';
import {MONO, SANS} from '../ui/fonts';
import {Caret, Dots, withGold} from '../ui/parts';
import {bump, clamp, easeInOut, easeOut, frameOf, hash, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

export type ModelData = {
  app: 'model';
  view?: 'name' | 'text';
  title?: string;
  place?: string;
  in?: string;
  out?: string;
  rows?: ([string, string] | {tool: string; text: string})[];
  tool?: {name: string; when: string; needs?: string};
  from?: string;
  args?: string;
  note?: string;
  round?: string;
};
const [W, HT, PX, HEAD] = [960, 567, 22, 84];
const PW = W - 2 * PX;
const DIM = '#93A1BE';

/** A text broken into lines of at most n letters at its spaces. */
const wrap = (text: string, n: number): string[] =>
  text.split(' ').reduce<string[]>((l, word) => {
    const last = l[l.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= n) l[l.length - 1] = `${last} ${word}`;
    else l.push(word);
    return l;
  }, []);
/** The largest type at which the text fits w x h, in at most three lines. */
const fit = (text: string, w: number, h: number, max: number, caret = 0) => {
  let best = {size: 0, lines: [text]};
  for (let size = max; size >= 30; size -= 2) {
    const lines = wrap(text, Math.floor(w / (0.6 * size)));
    // the cursor stands after the last line
    if (
      lines.length * size * 1.3 <= h &&
      lines.every((l, i) => (l.length * 0.6 + (i === lines.length - 1 ? caret : 0)) * size <= w)
    )
      return {size, lines};
    best = {size, lines};
  }
  return best;
};
const FULL_PANEL: Rect = {x: PX, y: HEAD + 14, w: PW, h: 460};
/** A page of lines the model reads, or one tool, fills the monitor; its answer then takes the page's place. */
const pages = (d: ModelData) =>
  d.rows !== undefined || d.tool !== undefined || d.args !== undefined || d.note !== undefined;
const boxes = (d: ModelData): {in?: Rect; out?: Rect} =>
  pages(d)
    ? {...(d.rows || d.tool ? {in: FULL_PANEL} : {}), ...(d.out !== undefined ? {out: FULL_PANEL} : {})}
    : d.in !== undefined && d.out !== undefined
      ? {in: {x: PX, y: HEAD + 14, w: PW, h: 196}, out: {x: PX, y: 362, w: PW, h: 190}}
      : d.out !== undefined
        ? {out: FULL_PANEL}
        : d.in !== undefined
          ? {in: FULL_PANEL}
          : {};
const textBox = (r: Rect, two: boolean, text: string) => ({
  w: r.w - (two ? 110 : 70),
  h: r.h - (two ? 84 : 78),
  max: two ? 66 : text.length <= 22 ? 150 : text.length <= 40 ? 84 : 58,
});

const Panel = ({
  r,
  label,
  glow,
  right,
  children,
}: {
  r: Rect;
  label: string;
  glow: number;
  right?: string;
  children?: ReactNode;
}) => (
  <div
    style={{
      position: 'absolute',
      left: r.x,
      top: r.y,
      width: r.w,
      height: r.h,
      boxSizing: 'border-box',
      borderRadius: 24,
      background: '#1C2A44',
      border: `2px solid ${glow > 0 ? C.model : '#2C3A57'}`,
      boxShadow: glow > 0 ? `0 0 ${44 * glow}px rgba(155,123,255,.5)` : 'none',
      whiteSpace: 'pre',
    }}
  >
    <div
      style={{
        position: 'absolute',
        left: 28,
        top: 8,
        height: 48,
        lineHeight: '48px',
        fontFamily: MONO,
        fontSize: 36,
        fontWeight: 700,
        color: '#B49CFF',
      }}
    >
      {label}
    </div>
    {right && (
      <div
        style={{
          position: 'absolute',
          right: 28,
          top: 8,
          height: 48,
          lineHeight: '48px',
          fontFamily: MONO,
          fontSize: 32,
          fontWeight: 500,
          color: DIM,
        }}
      >
        {right}
      </div>
    )}
    {children}
  </div>
);
const Text = ({
  t,
  text,
  whole,
  r,
  two,
  caret,
  busy,
}: {
  t: number;
  text: string;
  whole: string;
  r: Rect;
  two: boolean;
  caret: boolean;
  busy: boolean;
}) => {
  const b = textBox(r, two, whole);
  const {size, lines} = fit(whole, b.w, b.h, b.max, 0.6);
  let left = text.length;
  return (
    <>
      {lines.map((l, i) => {
        const n = Math.max(0, Math.min(l.length, left));
        const here = caret && left >= 0 && (left <= l.length || i === lines.length - 1);
        left -= l.length + 1;
        if (n === 0 && !here) return null;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: 36,
              top: (two ? 72 : 66) + i * size * 1.3,
              height: size * 1.35,
              lineHeight: `${size * 1.35}px`,
              fontFamily: MONO,
              fontSize: size,
              fontWeight: 700,
            }}
          >
            {withGold(l.slice(0, n))}
            {here && <Caret t={t} height={size * 0.95} width={size * 0.45} color={C.model} blink={!busy} />}
          </div>
        );
      })}
    </>
  );
};
/** When the answer's page takes over from the lines: with `think`, else with `write`. */
const turnAt = (d: ModelData, acts: Acts): number =>
  d.out === undefined
    ? Infinity
    : !d.rows && !d.tool
      ? -1000
      : acts.has('think')
        ? acts.at('think')
        : acts.when('write');
/** How far the reading bar has come (0..1 over the page), and how strong it is. */
const reading = (t: number, acts: Acts) => {
  const a = acts.get('read');
  if (!a) return {p: 1, on: 0, busy: false};
  const end = a.until ?? a.at + 1.1;
  return {
    p: easeInOut(prog(t, a.at, end - a.at)),
    on: prog(t, a.at, 0.08) * (1 - prog(t, end, 0.2)),
    busy: t >= a.at && t < end,
  };
};
const Bar = ({y, h, a, color = '155,123,255'}: {y: number; h: number; a: number; color?: string}) =>
  a <= 0 ? null : (
    <div
      style={{
        position: 'absolute',
        left: 12,
        top: y,
        width: PW - 28,
        height: h,
        borderRadius: 14,
        background: `rgba(${color},${0.28 * a})`,
        borderBottom: `4px solid rgba(${color},${a})`,
        boxSizing: 'border-box',
        boxShadow: `0 0 ${28 * a}px rgba(${color},.5)`,
      }}
    />
  );
/** The page the model is given: the question, the tools, a result, one line each. */
const Lines = ({t, data, acts}: {t: number; data: ModelData; acts: Acts}) => {
  const rows = data.rows!;
  const step = Math.min(80, 384 / rows.length);
  const label = Math.max(...rows.map((r) => (Array.isArray(r) ? r[0].length : 0))) + 2;
  const size = Math.min(
    46,
    step * 0.7,
    ...rows.map(
      (r) => (PW - 60) / (0.6 * (Array.isArray(r) ? label + r[1].length : r.tool.length + 5 + r.text.length)),
    ),
  );
  const {p, on} = reading(t, acts);
  const lights = acts.list.filter((a) => a.act === 'light' && a.row !== undefined);
  return (
    <>
      {on > 0 && <Bar y={lerp(62, 62 + step * (rows.length - 1), p)} h={step} a={on} />}
      {rows.map((r, i) => {
        const read = clamp(p * rows.length * 1.25 - i);
        const lit = lights.filter((a) => Number(a.row) === i + 1).reduce((v, a) => Math.max(v, prog(t, a.at, 0.1)), 0);
        const tool = !Array.isArray(r);
        return (
          <div key={i}>
            {lit > 0 && (
              <Bar
                y={62 + i * step}
                h={step}
                a={lit * (0.7 + 0.3 * bump(t, lights.find((a) => Number(a.row) === i + 1)!.at, 0.4))}
                color={tool ? '63,208,224' : '155,123,255'}
              />
            )}
            <div
              style={{
                position: 'absolute',
                left: 26,
                top: 62 + i * step,
                height: step,
                display: 'flex',
                alignItems: 'center',
                fontFamily: MONO,
                fontSize: size,
                fontWeight: 500,
                opacity: 0.45 + 0.55 * Math.max(read, lit),
              }}
            >
              {tool ? (
                <>
                  <span style={{color: '#63E0EE', fontWeight: 700}}>{`  ${r.tool}`}</span>
                  <span style={{color: '#C6D1E6'}}>{`   ${r.text}`}</span>
                </>
              ) : (
                <>
                  <span style={{color: DIM}}>{r[0].padEnd(label)}</span>
                  <span>{withGold(r[1])}</span>
                </>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
};
/** One tool as the model reads it: its name, the words that say when to use it, what it needs. */
const Tool = ({t, tool, acts}: {t: number; tool: NonNullable<ModelData['tool']>; acts: Acts}) => {
  const lines = wrap(tool.when, 24);
  const size = Math.min(64, (PW - 80) / (0.6 * Math.max(...lines.map((l) => l.length))));
  const {p, on} = reading(t, acts);
  const flash = t >= acts.at('miss') ? 0.55 + 0.45 * Math.abs(Math.cos(((t - acts.at('miss')) * Math.PI) / 0.32)) : 0;
  // read, or lit on its own
  const words = Math.max(
    acts.has('read') ? p : 1,
    ...acts.list.filter((a) => a.act === 'light' && Number(a.row) === 2).map((a) => prog(t, a.at, 0.1)),
  );
  return (
    <>
      {acts.list
        .filter((a) => a.act === 'light' && a.row !== undefined)
        .map((a, i) => {
          const [y, h] = [
            [60, 104],
            [180, 162],
            [362, 86],
          ][Number(a.row) - 1] ?? [60, 104];
          return <Bar key={i} y={y!} h={h!} a={prog(t, a.at, 0.1) * (0.75 + 0.6 * bump(t, a.at, 0.4))} />;
        })}
      {on > 0 && <Bar y={lerp(60, 190, p)} h={lerp(100, 160, p)} a={on} />}
      <div
        style={{
          position: 'absolute',
          left: 34,
          top: 58,
          height: 112,
          lineHeight: '112px',
          fontFamily: MONO,
          fontSize: Math.min(88, (PW - 80) / (0.6 * tool.name.length)),
          fontWeight: 700,
          color: '#63E0EE',
        }}
      >
        {tool.name}
      </div>
      {lines.slice(0, 2).map((l, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: 34,
            top: 186 + i * 78,
            height: 78,
            lineHeight: '78px',
            fontFamily: MONO,
            fontSize: size,
            fontWeight: 700,
            opacity: 0.45 + 0.55 * words,
          }}
        >
          {l}
        </div>
      ))}
      {tool.needs && (
        <>
          <div
            style={{position: 'absolute', left: 30, top: 358, width: PW - 64, height: 2, background: C.monitorLine}}
          />
          {flash > 0 && (
            <div
              style={{
                position: 'absolute',
                left: 14,
                top: 364,
                width: PW - 32,
                height: 84,
                borderRadius: 16,
                background: `rgba(217,67,78,${0.62 * flash})`,
              }}
            />
          )}
          <div
            style={{
              position: 'absolute',
              left: 34,
              top: 368,
              height: 76,
              display: 'flex',
              alignItems: 'center',
              gap: 24,
              fontFamily: MONO,
              fontSize: 48,
              fontWeight: 700,
            }}
          >
            <span>{tool.needs}</span>
            <span
              style={{
                width: 150,
                height: 56,
                boxSizing: 'border-box',
                borderRadius: 14,
                border: `4px dashed ${flash > 0 ? '#FFFFFF' : DIM}`,
              }}
            />
            <span style={{fontSize: 42, color: flash > 0 ? '#FFFFFF' : DIM}}>required</span>
          </div>
        </>
      )}
    </>
  );
};
/** What it writes on its own page: the call or the sentence, large; its arguments; a note. */
const Answer = ({t, data, acts, busy}: {t: number; data: ModelData; acts: Acts; busy: boolean}) => {
  const write = acts.get('write');
  const args = acts.get('args');
  const waiting = write ? t < write.at : acts.has('think'); // it thinks, and this shot does not show what it writes
  const text = write ? typed(t, data.out!, 'token', write) : data.out!;
  const {size, lines} = fit(data.out!, PW - 80, data.args || data.note ? 200 : 330, 124, data.args ? 0 : 0.5);
  let left = text.length;
  const h = lines.length * size * 1.3;
  const argText =
    data.args === undefined
      ? ''
      : args
        ? typed(t, data.args, 'token', args)
        : write && t < typedEnd(data.out!, 'token', write)
          ? ''
          : data.args;
  const argOn = args ? t >= args.at : true;
  if (waiting)
    return acts.has('think') && t >= acts.at('think') ? (
      <div
        style={{position: 'absolute', left: 42, top: 92, height: 110, display: 'flex', alignItems: 'center', gap: 30}}
      >
        <Dots t={t} size={34} color="#B49CFF" />
        <span style={{fontFamily: MONO, fontSize: 60, color: DIM}}>writing</span>
      </div>
    ) : (
      <div style={{position: 'absolute', left: 42, top: 92}}>
        <Caret t={t} height={96} width={42} color={C.model} />
      </div>
    );
  return (
    <>
      {lines.map((l, i) => {
        const n = Math.max(0, Math.min(l.length, left));
        const here = !argText && left >= 0 && (left <= l.length || i === lines.length - 1);
        left -= l.length + 1;
        if (n === 0 && !here) return null;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: 38,
              top: 78 + i * size * 1.3,
              height: size * 1.3,
              lineHeight: `${size * 1.3}px`,
              fontFamily: MONO,
              fontSize: size,
              fontWeight: 700,
            }}
          >
            {withGold(l.slice(0, n))}
            {here && <Caret t={t} height={size * 0.9} width={size * 0.4} color={C.model} blink={!busy} />}
          </div>
        );
      })}
      {argText && argOn && (
        <div
          style={{
            position: 'absolute',
            left: 40,
            top: 96 + h,
            fontFamily: MONO,
            fontSize: Math.min(60, (PW - 90) / (0.6 * data.args!.length)),
            fontWeight: 700,
            lineHeight: 1.35,
            color: '#C6D1E6',
          }}
        >
          {withGold(argText)}
          {argText.length < data.args!.length && <Caret t={t} height={52} width={24} color={C.model} blink={false} />}
        </div>
      )}
      {data.note && (
        <div
          style={{
            position: 'absolute',
            left: 42,
            top: 384,
            fontFamily: SANS,
            fontSize: Math.min(50, (PW - 90) / (0.5 * data.note.length)),
            fontWeight: 700,
            color: '#B9C5DC',
            opacity: prog(
              t,
              acts.has('note') ? acts.at('note') : acts.has('write') || acts.has('args') ? Infinity : -1000,
              0.14,
            ),
          }}
        >
          {data.note}
        </div>
      )}
    </>
  );
};
export const writing = (d: ModelData, acts: Acts, t: number): boolean => {
  const [a, b] = [acts.get('write'), acts.get('args')];
  return (
    (!!a && t >= a.at && t < typedEnd(d.out ?? '', 'token', a) + 0.08) ||
    (!!b && t >= b.at && t < typedEnd(d.args ?? '', 'token', b) + 0.08) ||
    reading(t, acts).busy ||
    (acts.has('think') && t >= acts.at('think') && t < (a?.at ?? -1))
  );
};

const draw: ScreenDef<ModelData>['draw'] = ({t, w, h, data, acts}) => {
  const out = w / W;
  const H = h / out;
  const k = Math.min(1, H / HT);
  const on = prog(t, acts.when('wake') + 2 / 30, 4 / 30);
  const busy = writing(data, acts, t);
  const write = acts.get('write');
  const breathe = acts.list.find((a) => a.act === 'light' && a.row === undefined);
  const pulse = breathe ? bump(t, breathe.at, 0.5) : 0;
  const turn = turnAt(data, acts);
  const over = easeOut(prog(t, turn, 0.22));
  const b = boxes(data);
  const two = !!(b.in && b.out);
  const paged = pages(data);
  const dock = acts.has('dock') ? easeOut(prog(t, acts.at('dock') - 0.02, 0.14)) : 1;
  const f = frameOf(t);
  const [title, place] = [data.title ?? 'MODEL', data.place ?? 'in a data center'];
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden'}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${out})`,
          transformOrigin: '0 0',
          background: 'radial-gradient(ellipse 80% 90% at 50% 40%, #1B2946 0%, #131E33 100%)',
          fontFamily: SANS,
          color: '#E6EEFB',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: Math.max(0, (H - HT) / 2),
            width: W,
            height: HT,
            transform: `scale(${k})`,
            transformOrigin: '50% 0',
          }}
        >
          {data.view === 'name' ? (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: W,
                height: HT,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                whiteSpace: 'pre',
              }}
            >
              <span
                style={{
                  fontSize: Math.min(220, 1200 / title.length),
                  fontWeight: 800,
                  lineHeight: 1,
                  color: '#B49CFF',
                  letterSpacing: 4,
                }}
              >
                {title}
              </span>
              <span
                style={{
                  fontSize: Math.min(92, 1500 / place.length),
                  fontWeight: 700,
                  lineHeight: 1.25,
                  color: '#C6D1E6',
                }}
              >
                {place}
              </span>
            </div>
          ) : (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: W,
                  height: HEAD,
                  borderBottom: `2px solid ${C.monitorLine}`,
                  boxSizing: 'border-box',
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    left: 30,
                    top: 29,
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    background: C.model,
                    boxShadow: `0 0 ${busy ? 28 : 12}px ${C.model}`,
                  }}
                />
                <div
                  style={{
                    position: 'absolute',
                    left: 76,
                    top: 0,
                    display: 'flex',
                    alignItems: 'baseline',
                    gap: 22,
                    lineHeight: `${HEAD - 2}px`,
                    whiteSpace: 'pre',
                  }}
                >
                  <span style={{fontSize: 56, fontWeight: 800, color: '#B49CFF', letterSpacing: 1}}>{title}</span>
                  <span style={{fontSize: 38, fontWeight: data.round ? 800 : 500, color: data.round ? '#FFC56B' : DIM}}>
                    {data.round ?? place}
                  </span>
                </div>
                <div
                  style={{
                    position: 'absolute',
                    right: 30,
                    top: 19,
                    display: 'flex',
                    alignItems: 'flex-end',
                    gap: 7,
                    height: 46,
                  }}
                >
                  {Array.from({length: 8}, (_, i) => (
                    <span
                      key={i}
                      style={{
                        width: 9,
                        borderRadius: 3,
                        height: busy ? 10 + 36 * hash(i, Math.floor(f / 3)) : 8,
                        background: busy ? C.model : C.monitorLine,
                      }}
                    />
                  ))}
                </div>
              </div>
              {paged && b.in && over < 1 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: W,
                    height: HT,
                    opacity: 1 - over,
                    transform: `translateY(${-70 * over}px)`,
                  }}
                >
                  <Panel
                    r={b.in}
                    label="INPUT"
                    right={data.from ?? 'from your app'}
                    glow={
                      pulse + (reading(t, acts).busy ? 0.5 : 0) + (acts.has('dock') ? bump(t, acts.at('dock'), 0.6) : 0)
                    }
                  >
                    <div style={{opacity: 0.1 + 0.9 * dock, transform: `translateY(${50 * (1 - dock)}px)`}}>
                      {data.rows ? (
                        <Lines t={t} data={data} acts={acts} />
                      ) : (
                        <Tool t={t} tool={data.tool!} acts={acts} />
                      )}
                    </div>
                  </Panel>
                </div>
              )}
              {paged && b.out && over > 0 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: 0,
                    width: W,
                    height: HT,
                    opacity: over,
                    transform: `translateY(${60 * (1 - over)}px)`,
                  }}
                >
                  <Panel r={b.out} label="OUTPUT" glow={(busy ? 1 : 0.35) + pulse}>
                    <Answer t={t} data={data} acts={acts} busy={busy} />
                  </Panel>
                </div>
              )}
              {!paged && b.in && (
                <Panel r={b.in} label={two ? 'TEXT IN' : 'INPUT'} glow={pulse}>
                  <Text
                    t={t}
                    text={t >= acts.when('dock') ? data.in! : ''}
                    whole={data.in!}
                    r={b.in}
                    two={two}
                    caret={false}
                    busy={false}
                  />
                </Panel>
              )}
              {two && !paged && (
                <svg
                  style={{position: 'absolute', left: W / 2 - 30, top: 298}}
                  width="60"
                  height="60"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={C.model}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3v17M5.500 13.500 12 20l6.500-6.500" />
                </svg>
              )}
              {!paged && b.out && (
                <Panel
                  r={b.out}
                  label={two ? 'TEXT OUT' : 'OUTPUT'}
                  glow={(busy ? 0.7 : write && t > write.at ? 0.3 : 0) + pulse}
                >
                  <Text
                    t={t}
                    text={write ? typed(t, data.out!, 'token', write) : acts.has('think') ? '' : data.out!}
                    whole={data.out!}
                    r={b.out}
                    two={two}
                    caret
                    busy={busy}
                  />
                </Panel>
              )}
            </>
          )}
        </div>
        {on < 1 && (
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              width: W,
              height: H,
              background: '#0A0F1A',
              opacity: 0.94 * (1 - on),
            }}
          />
        )}
      </div>
    </div>
  );
};

export const model: ScreenDef<ModelData> = {
  app: 'model',
  does: "the AI model's monitor: text in, text out",
  fields: {
    rows: 'a page it reads instead of "in": up to 6 of ["question", "Where is order 42?"] or {"tool": "find_order", "text": "Use when someone asks"}',
    tool: 'one tool as it reads it: {"name", "when": "Use when someone asks where an order is", "needs": "order_number"}',
    from: 'where the page comes from, default "from your app"',
    args: 'a second, smaller line it writes under "out": {"order_number": "42"}',
    note: 'a line under what it wrote ("just text. Nothing has run.")',
    round: 'in place of `place` in its head: "round 2"',
    view: '"name": only its name, large; else the panels',
    title: 'default MODEL',
    place: 'default "in a data center"',
    in: 'the text it is given',
    out: 'the text it writes',
  },
  acts: {
    wake: {does: 'the monitor comes on', sound: 'power_on@-14.5', args: {}, frames: 8},
    read: {does: 'a bar goes down the page as it reads', sound: 'scan_sweep@-21', args: {}, frames: 24},
    think: {does: 'the page gives way to an empty output with three dots', sound: 'blip_up@-23', args: {}, frames: 10},
    args: {does: 'the second line is written', args: {}, types: (d) => (d.args ? {text: d.args, kind: 'token'} : null)},
    note: {does: 'the note comes', sound: 'pop@-22', args: {}},
    miss: {does: 'the empty field of a tool flashes red', sound: 'wrong_buzz@-20', args: {}, frames: 12},
    dock: {does: 'the text in arrives', sound: 'blip_up@-22', args: {}},
    write: {
      does: 'the text out is written, letter by letter',
      args: {},
      types: (d) => (d.out ? {text: d.out, kind: 'token'} : null),
    },
    light: {
      does: 'the panels breathe once, or a row of the page lights up',
      sound: 'glint@-24',
      args: {row: 'number of the row, from 1; of one tool: 1 its name, 2 when to use it, 3 what it needs'},
    },
  },
  check: (d) => {
    if (pages(d))
      return [
        ...((d.rows?.length ?? 0) > 6 ? [`${d.rows!.length} rows; 6 at most can be read`] : []),
        ...(d.rows ?? [])
          .filter((r) => (Array.isArray(r) ? r[0].length + r[1].length : r.tool.length + r.text.length + 3) > 40)
          .map((r) => `the row "${Array.isArray(r) ? r.join(': ') : r.tool}" is too long (40 letters with its name)`),
        ...(d.tool && wrap(d.tool.when, 24).length > 2
          ? ['"when" of the tool is longer than two lines of 24 letters']
          : []),
        ...(d.args && d.args.length > 40 ? ['"args" is longer than 40 letters'] : []),
        ...(d.out && fit(d.out, PW - 80, d.args || d.note ? 200 : 330, 124).size < 44
          ? [`"out" is too long for its panel: "${d.out}"`]
          : []),
      ];
    const b = boxes(d);
    const two = !!(b.in && b.out);
    return (
      [
        ['in', d.in, b.in],
        ['out', d.out, b.out],
      ] as const
    )
      .filter(([, v]) => v)
      .flatMap(([k, v, r]) => {
        const x = textBox(r!, two, v!);
        return fit(v!, x.w, x.h, x.max, 0.6).size < 40
          ? [`"${k}" is too long for its panel: "${v}" (about ${two ? 40 : 90} letters)`]
          : [];
      });
  },
  line: (d) => (d.out !== undefined ? 'out' : 'in'),
  parts: ({w, h, data}) => {
    const k = w / W;
    const s = Math.min(1, h / k / HT);
    const dy = Math.max(0, (h / k - HT) / 2);
    const up = (r: Rect): Rect => ({
      x: (W / 2 + (r.x - W / 2) * s) * k,
      y: (dy + r.y * s) * k,
      w: r.w * s * k,
      h: r.h * s * k,
    });
    const b = boxes(data);
    return {
      ...(b.in ? {in: up(b.in)} : {}),
      ...(b.out ? {out: up(b.out)} : {}),
      ...(data.rows
        ? Object.fromEntries(
            data.rows.map((_, i) => {
              const step = Math.min(80, 384 / data.rows!.length);
              return [`row${i + 1}`, up({x: PX + 12, y: FULL_PANEL.y + 62 + i * step, w: PW - 28, h: step})];
            }),
          )
        : {}),
      panels: up({x: 30, y: 90, w: 900, h: 460}),
    };
  },
  draw,
};
