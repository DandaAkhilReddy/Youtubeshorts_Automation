/**
 * Two machines that talk: yours on the left, the other one on the right. On ONE photograph with two screens, or on TWO
 * photographs side by side ("other") with the dark between them: two places that have nothing in common but the messages.
 * A message leaves one screen as a bubble of light with its words and lands on the other; it lights what it passes.
 */
import type {PlateData, PlannedShot, ScreenData, ShotDef, ShotProps} from '../core/types';
import {ABOVE, H, SUBJECT, W} from '../core/zones';
import {bubbles, HUE, saysAt, sideOf, textOf, type Said, type Side, type TalkData} from '../screens/talk';
import {talk as TALK} from '../screens/talk';
import {SANS} from '../ui/fonts';
import {anekWidth, exactText} from '../ui/text';
import {pointAlong} from '../ui/Travel';
import {bump, clamp, easeInOut, easeOut, lerp, prog, type Pt} from '../ui/time';
import {look, type Cam} from '../video/camera';
import {Flash} from '../video/fx';
import {LAPTOP, MONITOR, Plate} from '../video/Plate';
import {bounds, canvasOf, photoBox, plateOf, quadOf, screenPoint, sizeOf} from '../video/plates';
import {flashOf} from '../video/room';
import {camOf, ScreenShot, software} from '../video/ScreenShot';
import {FULL, Over, Stage} from '../video/Stage';

type Extra = {
  left?: string;
  right?: string;
  talk?: Said[];
  ask?: {left?: string; right?: string};
  button?: string;
  other?: string;
  stack?: boolean;
  asleep?: Side | 'both';
};
const SIDES: Side[] = ['left', 'right'];
/** One above the other: where the two photographs meet, how wide a screen is, and where the lower edges of the screens stand (stage px). */
const STACK = 752;
const STACK_W = 810;
const STACK_Y = [688, 1306];
/** The screens of a photograph from left to right. */
const idsOf = (plate: PlateData): string[] =>
  Object.entries(plate.screens)
    .sort((a, b) => a[1].quad[0][0] - b[1].quad[0][0])
    .map(([id]) => id);
const dataOf = (x: Extra, side: Side, dark: boolean): TalkData => ({
  app: 'talk',
  side,
  names: {left: x.left ?? 'YOUR AI', right: x.right ?? 'THE OTHER AI'},
  talk: x.talk ?? [],
  dark,
  ...(x.ask ? {ask: x.ask} : {}),
  ...(x.button ? {button: x.button} : {}),
  ...(x.asleep === side || x.asleep === 'both' ? {asleep: true} : {}),
});

type Place = {plate: string; id: string; cam: Cam};
/** Lights on the way between the two screens, stage px. */
const Between = ({p, places}: {p: ShotProps; places: Record<Side, Place>}) => {
  const {t, shot, acts} = p;
  const x = shot.extra as Extra;
  const said = x.talk ?? [];
  const at = (s: Side, u: number, v: number): Pt => {
    const {plate, id, cam} = places[s];
    const [w, h] = canvasOf(plate, id);
    return screenPoint(plate, cam, u * w, v * h, id);
  };
  const wide = (s: Side) => at(s, 1, 0.5)[0] - at(s, 0, 0.5)[0];
  const join = acts.at('join');
  const line = prog(t, join, 0.32) * (1 - prog(t, acts.at('apart'), 0.2));
  // from button to button, or from edge to edge
  const [a, b] = x.ask
    ? [at('left', 0.76, 0.82), at('right', 0.24, 0.8)]
    : [at('left', 0.93, 0.6), at('right', 0.07, 0.6)];
  return (
    <Over>
      {line > 0 &&
        (() => {
          const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 44];
          const path = [a, mid, b];
          const d = Array.from({length: 31}, (_, i) => pointAlong(path, i / 30))
            .map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`)
            .join('');
          const land = bump(t, join + 0.28, 0.6);
          return (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: mid[0] - 520,
                  top: mid[1] - 190,
                  width: 1040,
                  height: 520,
                  background: 'radial-gradient(ellipse at 50% 50%, #2FCB8E 0%, transparent 66%)',
                  opacity: (0.2 + 0.5 * land) * line,
                  mixBlendMode: 'screen',
                }}
              />
              <svg width={W} height={H} style={{position: 'absolute', left: 0, top: 0, mixBlendMode: 'screen'}}>
                {[
                  [46, 0.16, '#46DFA0'],
                  [20, 0.42, '#5CE9AF'],
                  [7, 1, '#F2FFF9'],
                ].map(([w, o, c], i) => (
                  <path
                    key={i}
                    d={d}
                    fill="none"
                    stroke={c as string}
                    strokeOpacity={(o as number) * (0.85 + 0.15 * Math.sin(t * 7))}
                    strokeWidth={(w as number) * (1 + 0.8 * land)}
                    strokeLinecap="round"
                    pathLength={1}
                    strokeDasharray="1 2"
                    strokeDashoffset={1 - easeInOut(line)}
                  />
                ))}
                {[0, 1].map((k) => {
                  const q = pointAlong(path, (t * 0.55 + k / 2) % 1);
                  return line >= 1 && <circle key={k} cx={q[0]} cy={q[1]} r={13} fill="#D9FFEE" opacity={0.9} />;
                })}
              </svg>
            </>
          );
        })()}
      {said.map((s, i) => {
        const go = saysAt(acts, i, said.length);
        if (go.at <= -900 || t < go.at || t >= go.lands + 0.4) return null;
        const from = sideOf(s);
        const to: Side = from === 'left' ? 'right' : 'left';
        const hue = HUE[from];
        const q = lerp(go.from, 1, prog(t, go.at, go.lands - go.at));
        const u = q < 0.5 ? 2 * q * q : 1 - (-2 * q + 2) ** 2 / 2; // sets off softly, comes in softly
        // where its bubble stands on both screens
        const spot = (side: Side): Pt => {
          const pl = places[side];
          const [w, h] = canvasOf(pl.plate, pl.id);
          const m = bubbles(
            shot.screens[idOf(shot, side)] as unknown as TalkData,
            w,
            h,
            acts,
            go.lands + 0.3,
          ).list.find((v) => v.i === i);
          return m
            ? screenPoint(pl.plate, pl.cam, ((m.x + m.w / 2) * w) / 1000, ((m.y + m.h / 2) * w) / 1000, pl.id)
            : at(side, 0.5, 0.6);
        };
        const [A, B] = [spot(from), spot(to)];
        if (A[0] < -60 || A[0] > W + 60 || B[0] < -60 || B[0] > W + 60) return null; // close on one of the two: its screen tells it, nothing flies out of the picture
        const path: Pt[] = [A, B];
        const arc = x.other ? 90 : 118; // over the edges of the screens, where the names are not covered
        const [hx, hy] = pointAlong(path, u, arc);
        const text = textOf(s);
        const size = x.stack ? 84 : 54;
        const w = anekWidth(text, size, 700) + 76;
        const fits = Math.min(1, 940 / w);
        const near = Math.sin(Math.PI * clamp(q)); // it swings out towards the viewer half way
        const scale = fits * lerp(0.62, 1.04, near ** 0.7);
        const cx = clamp(hx, 40 + (w * scale) / 2, W - 40 - (w * scale) / 2);
        const flying = 1 - prog(t, go.lands - 0.05, 0.08);
        const land = bump(t, go.lands - 0.04, 0.42);
        const under = at(from, 0.5, 1)[1];
        return (
          <div key={i}>
            {/* it lights the table under it and the machine it comes to */}
            {flying > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: hx - 330,
                  top: under - 20,
                  width: 660,
                  height: 260,
                  background: `radial-gradient(ellipse at 50% 50%, ${hue.full} 0%, transparent 68%)`,
                  opacity: 0.5 * near * flying,
                  mixBlendMode: 'screen',
                }}
              />
            )}
            {land > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: B[0] - 1.1 * wide(to),
                  top: B[1] - 330,
                  width: 2.2 * wide(to),
                  height: 660,
                  background: `radial-gradient(ellipse at 50% 50%, ${hue.full} 0%, transparent 66%)`,
                  opacity: 0.55 * land,
                  mixBlendMode: 'screen',
                }}
              />
            )}
            {flying > 0 && (
              <>
                <svg
                  width={W}
                  height={H}
                  style={{position: 'absolute', left: 0, top: 0, mixBlendMode: 'screen', opacity: flying}}
                >
                  <defs>
                    <radialGradient id={`pair${i}`}>
                      <stop offset="0" stopColor={hue.light} stopOpacity=".8" />
                      <stop offset=".4" stopColor={hue.full} stopOpacity=".34" />
                      <stop offset="1" stopColor={hue.full} stopOpacity="0" />
                    </radialGradient>
                  </defs>
                  {Array.from({length: 22}, (_, k) => {
                    const v = u - (k + 1) * 0.017;
                    if (v <= 0) return null;
                    const [tx, ty] = pointAlong(path, v, arc);
                    return (
                      <circle
                        key={k}
                        cx={tx}
                        cy={ty}
                        r={(24 - k) * (0.5 + 0.5 * near)}
                        fill={hue.light}
                        opacity={0.36 * (1 - k / 22)}
                      />
                    );
                  })}
                  <ellipse cx={cx} cy={hy} rx={(w * scale) / 2 + 110} ry={130 * scale + 20} fill={`url(#pair${i})`} />
                </svg>
                <div
                  data-tag={text}
                  style={{
                    position: 'absolute',
                    left: cx,
                    top: hy,
                    transform: `translate(-50%, -50%) scale(${scale}) rotate(${(from === 'left' ? 1 : -1) * 2.4 * Math.cos(Math.PI * q)}deg)`,
                    opacity: flying,
                    padding: '15px 38px 17px',
                    borderRadius: from === 'left' ? '40px 40px 12px 40px' : '40px 40px 40px 12px',
                    background: `linear-gradient(180deg, ${hue.full}, ${hue.deep})`,
                    border: `3px solid ${hue.light}`,
                    boxShadow: `0 0 44px 6px ${hue.light}AA, 0 18px 40px rgba(0,0,0,.5)`,
                    color: '#FFFFFF',
                    fontFamily: SANS,
                    fontSize: size,
                    lineHeight: 1.15,
                    fontWeight: 700,
                    whiteSpace: 'pre',
                    ...exactText,
                  }}
                >
                  {text}
                </div>
              </>
            )}
          </div>
        );
      })}
    </Over>
  );
};
/** The key of a side's data in shot.screens: the photograph's own screen, or "main" and "other". */
const idOf = (shot: PlannedShot, side: Side): string => {
  const k = Object.entries(shot.screens).find(([, d]) => d.side === side);
  return k![0];
};

/** Dark falls between the two: nothing joins them. */
const Dark = ({x, p, wide}: {x: number; p: number; wide: number}) =>
  p <= 0 ? null : (
    <div
      style={{
        position: 'absolute',
        left: x - wide,
        top: 0,
        width: 2 * wide,
        height: H,
        background:
          'linear-gradient(90deg, rgba(4,5,9,0) 0%, rgba(4,5,9,.9) 34%, rgba(4,5,9,1) 46%, rgba(4,5,9,1) 54%, rgba(4,5,9,.9) 66%, rgba(4,5,9,0) 100%)',
        opacity: p,
      }}
    />
  );

const Pair = (p: ShotProps) => {
  const {t, shot, acts, zone, cut} = p;
  const x = shot.extra as Extra;
  const apart = prog(t, acts.at('apart'), 0.4);
  const flash = flashOf(t, acts);
  if (!x.other) {
    const cam = camOf(p, t);
    const [l, r] = SIDES.map((s) => idOf(shot, s)) as [string, string];
    const at = (id: string, u: number): Pt => {
      const [w, h] = canvasOf(shot.plate, id);
      return screenPoint(shot.plate, cam, u * w, h / 2, id);
    };
    const [a, b] = [at(l, 1), at(r, 0)];
    return (
      <>
        <ScreenShot
          p={{...p, shot: {...shot, extra: {...shot.extra, big: 1}}}}
          look={{...LAPTOP, bloomAlpha: 0.36}}
          spill="#A9B6FF"
          spillAlpha={0.2}
          dim={0.3 * apart}
        />
        <Over>
          <Dark x={(a[0] + b[0]) / 2} p={apart} wide={(b[0] - a[0]) / 2 + 74} />
        </Over>
        <Between p={p} places={{left: {plate: shot.plate, id: l, cam}, right: {plate: shot.plate, id: r, cam}}} />
      </>
    );
  }
  // two photographs: each fills its half from top to bottom, its screen in the middle of the half
  const y = zone[1] === SUBJECT[1] ? 850 : (zone[1] + Math.min(zone[3], ABOVE[3])) / 2;
  const plates: Record<Side, string> = {left: shot.plate, right: x.other};
  const places = Object.fromEntries(
    SIDES.map((s, k) => {
      const plate = plates[s];
      const [qx, qy, qw] = bounds(quadOf(plate));
      if (x.stack) {
        // one above the other: each screen nearly as wide as the picture, the upper photograph ends at the seam
        const [, , , qh] = bounds(quadOf(plate));
        const [high, foot]: [number, number] = k ? [H - STACK + 40, STACK_Y[1]!] : [STACK + 40, STACK_Y[0]!];
        const cover = Math.max((W + 12) / sizeOf(plate)[0], (high + 12) / photoBox(plate)[3]);
        const z = Math.max(cover, (STACK_W / qw) * (1 + 0.012 * Math.min(t, 5)));
        const cam = look(t, 3 + 2 * k, plate, z, [qx + qw / 2, qy], [540, foot], {}, 0.6);
        const [, top, , tall] = photoBox(plate);
        cam.s = z;
        cam.tx = Math.min(-6, Math.max(W + 6 - sizeOf(plate)[0] * z, 540 - (qx + qw / 2) * z));
        cam.ty = Math.min(
          (k ? STACK - 40 : 0) - top * z,
          Math.max((k ? H : STACK + 40) - (top + tall) * z, foot - (qy + qh) * z),
        );
        return [s, {plate, id: 'main', cam}];
      }
      const cover = Math.max(562 / sizeOf(plate)[0], (H + 12) / photoBox(plate)[3]);
      const close =
        (typeof shot.crop === 'string' && shot.crop === 'wide' ? 0.86 : 1) * (446 / qw) * (1 + 0.012 * Math.min(t, 5));
      const cam = look(
        t,
        3 + 2 * k,
        plate,
        Math.max(cover, close),
        [qx + qw / 2, qy],
        [k ? 806 : 274, y - 130],
        {},
        0.6,
      );
      cam.s = Math.max(cover, close); // look() would have it cover the whole stage
      const [, top, , high] = photoBox(plate);
      cam.ty = Math.min(-top * cam.s, Math.max(H - (top + high) * cam.s, y - 130 - qy * cam.s));
      // it has to cover only its own half
      const [x0, x1] = k ? [532, W + 6] : [-6, 548];
      cam.tx = Math.min(x0, Math.max(x1 - sizeOf(plate)[0] * cam.s, (k ? 806 : 274) - (qx + qw / 2) * cam.s));
      return [s, {plate, id: 'main', cam}];
    }),
  ) as Record<Side, Place>;
  const enter = easeOut(prog(t, cut - 2 / 30, 0.4));
  return (
    <Stage>
      <div data-photo={shot.plate} style={{...FULL, visibility: 'hidden'}} />
      {SIDES.map((s, k) => {
        const {plate, cam} = places[s];
        // each half only as wide as itself; the photograph runs on under the dark
        return (
          <div
            key={s}
            style={{
              ...FULL,
              clipPath: x.stack
                ? k
                  ? `inset(${STACK}px 0 0 0)`
                  : `inset(0 0 ${H - STACK}px 0)`
                : k
                  ? 'inset(0 0 0 540px)'
                  : 'inset(0 540px 0 0)',
              transform: enter < 1 ? `scale(${1 + 0.018 * (1 - enter)})` : undefined,
            }}
          >
            <Plate
              name={plate}
              cam={cam}
              t={t}
              screens={{
                main: software(
                  {...shot, plate, extra: {...shot.extra, big: 1}, screens: {main: shot.screens[idOf(shot, s)]!}},
                  acts,
                  t,
                ),
              }}
              look={{...MONITOR, bloom: HUE[s].full, bloomAlpha: 0.5}}
              spill={HUE[s].full}
              spillAlpha={0.24}
              dim={-0.35}
              keep={
                shot.keep === 'none' || (x.stack && !k)
                  ? undefined
                  : 'screen' /* stacked: the upper one stands above the subject area by design */
              }
            />
          </div>
        );
      })}
      {x.stack ? (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: STACK - 130,
            width: W,
            height: 260,
            background:
              'linear-gradient(180deg, rgba(4,5,9,0) 0%, rgba(4,5,9,.55) 26%, rgba(4,5,9,1) 46%, rgba(4,5,9,1) 54%, rgba(4,5,9,.55) 74%, rgba(4,5,9,0) 100%)',
          }}
        />
      ) : (
        <Dark x={540} p={1} wide={124} />
      )}
      <Between p={p} places={places} />
      <Flash alpha={flash.alpha + (shot.enter === 'flash' ? 0.8 * bump(t + 0.1, 0, 0.2) : 0)} color={flash.color} />
    </Stage>
  );
};

export const pair: ShotDef = {
  use: 'pair',
  does: 'two machines that talk: messages fly between them as bubbles of light. Photograph desk2 (two laptops); or two photographs, each with one screen: "plate": "model_bay", "other": "server_cage" (dark between them)',
  fields: {
    left: 'name of the left one, default "YOUR AI"',
    right: 'name of the right one: "FRIEND\'S AI"',
    talk: 'in order, each {"left": text} or {"right": text}: who says it; about 26 letters',
    ask: 'instead of a talk: a question on each, {"left": "Connect with Ravi?", "right": "Connect with Asha?"}, with a Yes button',
    button: 'its word, default "Yes"',
    other: 'the photograph of the right half',
    stack:
      'true, with "other": the two stand one above the other, each screen nearly as wide as the picture (yours above)',
    asleep: '"left", "right" or "both": dark until "wake"',
  },
  acts: {
    ...TALK.acts,
    say: {...TALK.acts.say!, does: 'the next message sets off and lands 14 frames later, or at "until"'},
    join: {does: 'a line of light joins the two', sound: 'data_whirr@-21 + chime_ok@-20', args: {}, frames: 14},
    apart: {does: 'the line goes out and the dark falls between them', sound: 'thud@-16', args: {}, frames: 12},
  },
  crop: 'wide',
  fill: (extra, plate) => {
    const x = extra as Extra;
    const ids = x.other ? ['main', 'other'] : idsOf(plate);
    return Object.fromEntries(
      SIDES.map((s, k) => [ids[k] ?? s, dataOf(x, s, Boolean(x.other) || k === 0) as unknown as ScreenData]),
    );
  },
  check: (shot, plate) => {
    const x = shot.extra as Extra;
    const out: string[] = [];
    const n = Object.keys(plate.screens).length;
    if (x.other ? n !== 1 : n !== 2)
      out.push(
        x.other
          ? `"other" stands beside a photograph with one screen; ${shot.plate} has ${n}`
          : `the photograph ${shot.plate} has ${n} screen${n === 1 ? '' : 's'}; take desk2, or name the photograph of the right half in "other"`,
      );
    if (x.stack && !x.other) out.push('"stack" needs "other": two photographs, one above the other');
    if (x.talk !== undefined && !Array.isArray(x.talk))
      return [...out, '"talk" is a list of {"left": text} or {"right": text}'];
    for (const s of x.talk ?? [])
      if (typeof textOf(s) !== 'string' || textOf(s).length > 34)
        out.push(`"${String(textOf(s))}": a message in the air has 34 letters at most`);
    const says = shot.acts.filter((a) => a.act === 'say').length;
    if (says > (x.talk?.length ?? 0)) out.push(`${says} times "say", but "talk" has ${x.talk?.length ?? 0} messages`);
    for (const a of shot.acts)
      if (a.side !== undefined && !SIDES.includes(a.side as Side)) out.push(`"${a.act}": "side" is left or right`);
    return out;
  },
  draw: (p) => <Pair {...p} />,
};
