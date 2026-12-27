/** A laptop in a room, or two (desk2: "screens" with silver and black). Hands type or steer the pointer where the photograph has them. THE pattern for a new shot type. */
import {actsOf, letters, PAST} from '../core/acts';
import type {ShotDef, ShotProps} from '../core/types';
import {SCREENS} from '../screens';
import {bump, easeInOut, lerp, prog, type Pt} from '../ui/time';
import {Cut, RightHand} from '../video/pieces';
import {Glow, LAPTOP} from '../video/Plate';
import {onScreen, plateOf, pointsOf, quadOf} from '../video/plates';
import {Over} from '../video/Stage';
import {toFrame} from '../video/camera';
import {camOf, partsOf, ScreenShot} from '../video/ScreenShot';
import {Packet} from '../ui/Travel';
import {HandsOver} from '../video/typehands';

const F = 1 / 30;
/** The light a screen throws on its own keys when something breaks: red from then on. */
const RED_LIGHT = '#FF4A5A';
const RED = ['notice', 'break', 'alarm'];
const Laptop = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const data = shot.screens.main;
  // every letter that any of the screen's `type` actions brings
  const types = data && SCREENS[data.app]?.acts.type?.types;
  const keys = types
    ? acts.list
        .filter((a) => a.act === 'type')
        .flatMap((a) => {
          const x = types(data, a, acts);
          return x ? letters(x.text, x.kind, a) : [];
        })
    : [];
  const typing = plate.pieces.pose_b ? (keys.length ? keys : [-9]) : null;
  const onKeys = !plate.pieces.pose_b && plate.pieces.keys && keys.length ? keys : null; // hands: both hands lie on the keys
  const point = acts.get('point');
  const touch = acts.get('touch');
  const clicks = ['press', 'focus', 'add', 'pick', 'toggle'].map((a) => acts.at(a)).filter((t) => t > -900);
  const led = pointsOf<Pt>(shot.plate, 'printerLed');
  const right = plate.pieces.hand_right;
  const reds = Object.keys(shot.screens)
    .map((id) => {
      const own = actsOf(acts.list.filter((a) => a.on === undefined || a.on === id));
      const notice = shot.screens[id]!.notice as {tone?: string} | undefined;
      const from = Math.min(
        ...RED.filter((a) => a !== 'notice' || (notice?.tone ?? 'danger') === 'danger').map((a) => own.at(a)),
        notice && !own.has('notice') && (notice.tone ?? 'danger') === 'danger' ? -1000 : Infinity,
      );
      // an address typed anew puts the light out
      const fixed =
        own.has('break') && data && types
          ? (own.list
              .filter((a) => a.act === 'type' && a.at >= from)
              .map((a) => {
                const x = types(data, a, own);
                return x ? letters(x.text, x.kind, a).pop()! : a.at;
              })
              .pop() ?? Infinity)
          : Infinity;
      return {id, from, fixed};
    })
    .filter((r) => r.from < Infinity);
  // light answers what happens: green on the keys when it goes well (Yes, a result, the green card), red when it does not
  const good = (at: number, stays = 1) =>
    at > PAST ? prog(t, at, 0.1) * (1 - (1 - stays) * prog(t, at + 0.5, 0.6)) : 0;
  const alone = Object.keys(plate.screens).length === 1 ? (Object.keys(shot.screens)[0] ?? null) : null;
  const green = data
    ? Math.max(
        data.app === 'chat' && data.ask && acts.get('press')?.answer !== 'no' ? good(acts.at('press')) : 0,
        good(acts.at('card')) * (data.app === 'chat' ? 1 : 0),
        good(acts.at('done')),
        0.7 * good(acts.at('result'), 0.35),
      )
    : 0;
  const red = alone ? reds.reduce((v, r) => Math.max(v, prog(t, r.from, 0.13) * (1 - prog(t, r.fixed, 0.3))), 0) : 0;
  const mood = red > 0.01 ? {color: RED_LIGHT, on: red} : {color: '#5BDDA6', on: green};
  // the request leaves for the router beside the laptop, where the photograph has one
  const dots = pointsOf<Pt[]>(shot.plate, 'routerLedDots');
  const leaves = dots && data && !shot.cross ? acts.at('leave') : Infinity; // in a crossing it flies to the other machine itself
  const router: Pt = dots
    ? [dots.reduce((v, d) => v + d[0], 0) / dots.length, dots.reduce((v, d) => v + d[1], 0) / dots.length]
    : [0, 0];
  const start = (): Pt => {
    const r = partsOf(shot, acts);
    const c =
      Object.entries(r)
        .filter(([k]) => /^(call|rows|row1|all|panels)/.test(k))
        .pop()?.[1] ?? Object.values(r)[0]!;
    return onScreen(shot.plate, c.screen)(c.rect.x + c.rect.w * 0.75, c.rect.y + c.rect.h / 2);
  };
  const far = 9 * F;
  return (
    <>
      <ScreenShot
        p={p}
        look={alone && mood.on > 0.4 ? {...LAPTOP, bloom: mood.color, bloomAlpha: 0.3 + 0.12 * mood.on} : LAPTOP}
        spill={mood.on > 0.4 && alone ? mood.color : '#C9D6FF'}
        spillAlpha={0.14 + (alone ? 0.24 * mood.on : 0)}
        dim={0.2 * red}
        over={(t) => {
          if (typing) return <HandsOver plate={shot.plate} times={typing} t={t} both={keys.length ? undefined : 0} />;
          if (onKeys && !(touch && t >= touch.at - 8 * F)) {
            // a finger goes down on the frame its letter appears; the wrists reach a hair further for every other key
            const n = onKeys.filter((k) => k <= t + 1e-6).length;
            const down = n > 0 && t - onKeys[n - 1]! < 2 * F - 1e-6 ? 1 : 0;
            const [rot, dx, dy] = [
              [0, 0, 0],
              [-0.25, -3, 2],
              [0.2, 4, -2],
              [-0.1, 2, 3],
              [0.3, -2, -1],
            ][Math.floor(n / 2) % 5]! as [number, number, number];
            return (
              <Cut
                plate={shot.plate}
                piece="keys"
                rot={rot + 0.3 * down * (n % 2 ? 1 : -1)}
                dx={dx}
                dy={dy + 6 * down}
                origin={[1000, 2300]}
              />
            );
          }
          if (right && touch) {
            // from the keys to the trackpad, and down on it when the action comes
            const go = touch.at - 8 * F;
            const e = easeInOut(prog(t, go, 5 * F));
            return t < go && plate.pieces.keys ? (
              <Cut plate={shot.plate} piece="keys" />
            ) : (
              <RightHand
                plate={shot.plate}
                dx={lerp(-20, 0, e)}
                dy={lerp(-150, 0, e)}
                lift={lerp(14, 0, prog(t, touch.at - 2 * F, 2 * F))}
              />
            );
          }
          if (right && point) {
            const e = easeInOut(prog(t, point.at, point.until !== undefined ? point.until - point.at : 0.35));
            return (
              <RightHand
                plate={shot.plate}
                dx={lerp(26, -14, e)}
                dy={lerp(-34, 12, e)}
                lift={lerp(
                  5,
                  0,
                  clicks.reduce((s, c) => Math.max(s, bump(t, c - 2 * F, 5 * F)), 0),
                )}
              />
            );
          }
          return null;
        }}
      >
        {(t) => {
          const a = led ? bump(t, acts.at('printer'), 0.2) + bump(t, acts.at('printer') + 8 * F, 0.2) : 0;
          return (
            <>
              {a > 0 && led && (
                <>
                  <Glow x={led[0]} y={led[1]} rx={60} color="#FFC76E" alpha={a} />
                  <Glow x={led[0]} y={led[1]} rx={14} color="#FFF2D6" alpha={a} />
                </>
              )}
              {alone &&
                mood.on > 0 &&
                (() => {
                  const q = quadOf(shot.plate, alone);
                  const w = q[2][0] - q[3][0];
                  return (
                    <Glow
                      x={(q[2][0] + q[3][0]) / 2}
                      y={(q[2][1] + q[3][1]) / 2 + 0.21 * w}
                      rx={0.64 * w}
                      ry={0.26 * w}
                      color={red > 0.01 ? RED_LIGHT : '#3CC495'}
                      alpha={0.52 * mood.on * (red > 0.01 ? 0.86 + 0.14 * Math.sin(t * 16) : 1)}
                    />
                  );
                })()}
              {dots &&
                t >= leaves &&
                (() => {
                  const near = prog(t, leaves + far - 3 * F, 3 * F);
                  return (
                    <>
                      {dots.map(([x, y], i) => (
                        <Glow key={`d${i}`} x={x} y={y} rx={24} color="#8FF3FF" alpha={near > i / 5 ? 1 : 0} />
                      ))}
                      <Glow x={router[0]} y={router[1]} rx={200} ry={120} color="#3FD0E0" alpha={0.75 * near} />
                    </>
                  );
                })()}
              {reds.map(({id, from, fixed}) => {
                const q = quadOf(shot.plate, id);
                const w = q[2][0] - q[3][0];
                if (alone) return null;
                return (
                  <Glow
                    key={id}
                    x={(q[2][0] + q[3][0]) / 2}
                    y={(q[2][1] + q[3][1]) / 2 + w * 0.22}
                    rx={w * 0.62}
                    ry={w * 0.25}
                    color="#FF4A55"
                    alpha={(0.42 * prog(t, from, 0.13) + 0.2 * bump(t, from, 0.4)) * (1 - prog(t, fixed, 0.3))}
                  />
                );
              })}
            </>
          );
        }}
      </ScreenShot>
      {dots &&
        t >= leaves &&
        t < leaves + far &&
        (() => {
          const cam = camOf(p, t);
          return (
            <Over>
              <Packet
                id="send"
                path={[toFrame(cam, start()), toFrame(cam, router)]}
                arc={-50}
                progress={easeInOut(prog(t, leaves, far))}
                tone="cyan"
                scale={1.7}
              />
            </Over>
          );
        })()}
    </>
  );
};

export const laptop: ShotDef = {
  use: 'laptop',
  does: 'a laptop with live software. Photographs: desk (whole desk, printer), screen (only the screen), hands (a hand on the trackpad), type_a (two hands typing, close; the lines low on the screen; hands types too, from further away), desk2 (two laptops: "screens": {"silver", "black"})',
  fields: {big: 'type this much larger, 1 to 1.6; the photograph has its own'},
  acts: {
    printer: {does: "the label printer's lamp blinks twice (desk)", sound: 'printer_chirp@-23', args: {}},
    touch: {
      does: 'the right hand goes from the keys to the trackpad and presses it (hands); it lands at the cue. Put the screen\'s "wake" at the same cue',
      sound: 'trackpad_press@-20',
      args: {},
      frames: 10,
    },
  },
  check: (s, plate) => [
    ...(Object.keys(s.screens).length ? [] : ['a laptop needs a "screen"']),
    ...(s.acts.some((a) => a.act === 'type') &&
    !plate.pieces.pose_b &&
    !plate.pieces.keys &&
    s.screens.main?.app !== 'terminal'
      ? [
          `on the photograph ${s.plate} nobody types; use type_a (close) or hands for the typing and cut to ${s.plate} when it is done`,
        ]
      : []),
    ...(s.acts.some((a) => a.act === 'touch') && !plate.pieces.hand_right
      ? [`the photograph ${s.plate} has no hand that can move; use "hands" for "touch"`]
      : []),
  ],
  draw: (p) => <Laptop {...p} />,
};
