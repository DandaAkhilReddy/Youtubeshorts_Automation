/**
 * A phone: lying on the desk (it buzzes: turns and creeps a hair on the wood), or held, with both thumbs typing. Which
 * of the two follows from the photograph: photos.json gives `float` to the first, the pieces thumb_left/right to the second.
 */
import {Img, staticFile} from 'remotion';
import {letters, PAST} from '../core/acts';
import type {PlannedAct, ShotDef, ShotProps} from '../core/types';
import {messages, type MessagesData} from '../screens/messages';
import {bump, centre, clamp, easeInOut, easeOut, prog, type Pt} from '../ui/time';
import {Cut} from '../video/pieces';
import {Floating, Glow, PHONE, type FloatData} from '../video/Plate';
import {onScreen, plateOf, pointsOf, sizeOf} from '../video/plates';
import {leanOf} from '../video/room';
import {FULL} from '../video/Stage';
import {partsOf, ScreenShot, software} from '../video/ScreenShot';

const F = 1 / 30;
/** The outline of a body with round corners: a hand's shadow falls on it, not on the air beside it. */
const roundOf = ([x, y, w, h]: [number, number, number, number], r = 72): Pt[] =>
  (
    [
      [x + w - r, y + r, -90],
      [x + w - r, y + h - r, 0],
      [x + r, y + h - r, 90],
      [x + r, y + r, 180],
    ] as const
  ).flatMap(([cx, cy, a]) =>
    [0, 18, 36, 54, 72, 90].map(
      (d): Pt => [cx + r * Math.cos(((a + d) * Math.PI) / 180), cy + r * Math.sin(((a + d) * Math.PI) / 180)],
    ),
  );
/** Degrees and plate px. */
const buzz = (t: number, at: number) => {
  const one = (t0: number) =>
    t >= t0 && t < t0 + 0.17 ? Math.sin((t - t0) * 2 * Math.PI * 23) * (1 - (t - t0) / 0.3) : 0;
  const a = one(at) + one(at + 8 * F);
  const settled = 0.45 * (prog(t, at, 0.17) + prog(t, at + 8 * F, 0.17));
  return {rot: 1.1 * a + settled, dx: 7 * a + 3 * settled, dy: -4 * a};
};

/** The photographed finger: it comes in, taps what the screen's actions press (a button, a card, send), rests beside it, and leaves. */
const TAPS: Record<string, (a: PlannedAct) => string[]> = {
  press: (a) => (a.answer === 'no' ? ['no'] : a.answer === 'yes' ? ['yes'] : ['key', 'button']),
  pick: (a) => [`option${a.n}`],
  send: () => ['send'],
};
const Finger = ({p, t}: {p: ShotProps; t: number}) => {
  const {shot, acts} = p;
  const tip = pointsOf<Pt>(shot.plate, 'fingertip');
  if (!tip) return null;
  const parts = partsOf(shot, acts);
  const place = onScreen(shot.plate);
  const taps = acts.list
    .filter((a) => a.at > PAST)
    .flatMap((a) => {
      const part = TAPS[a.act]?.(a)
        .map((k) => parts[k])
        .find(Boolean);
      if (!part) return [];
      const [x, y] = centre(part.rect);
      return [{at: a.at, to: place(x + part.rect.w * 0.06, y + part.rect.h * 0.1)}];
    });
  if (!taps.length) return null;
  const last = taps[taps.length - 1]!;
  // "waits": it is there early and hangs beside the place until the tap
  const way = String(p.shot.extra.finger ?? '');
  const waits = way.includes('waits');
  const come = waits
    ? easeOut(prog(t, Math.min(4 * F, taps[0]!.at - 8 * F), 9 * F))
    : easeOut(prog(t, taps[0]!.at - 6 * F, 7 * F));
  const leave = way.includes('stays') && !plateOf(shot.plate).wide ? 0 : prog(t, last.at + 0.5, 0.33) ** 2.4;
  if (come <= 0 || leave >= 1) return null;
  let [x, y, press] = [taps[0]!.to[0], taps[0]!.to[1], 0];
  taps.forEach((k, i) => {
    const go = i ? easeInOut(prog(t, k.at - 7 * F, 7 * F)) : 1;
    x += (k.to[0] - x) * go;
    y += (k.to[1] - y) * go;
    press = Math.max(press, bump(t, k.at - F, 0.24));
  });
  // off the glass between two taps, so that what it pressed can be seen
  const hang = waits ? 1 - easeInOut(prog(t, taps[0]!.at - 7 * F, 7 * F)) : 0;
  const rest = taps.reduce((s, k, i) => {
    const off = easeInOut(prog(t, k.at + 5 * F, 0.3));
    const n = taps[i + 1];
    return Math.max(s, off * (n ? 1 - easeInOut(prog(t, n.at - 7 * F, 7 * F)) : 1) * (t >= k.at ? 1 : 0));
  }, hang);
  // on a phone that stands, the arm comes up from below the picture instead of across it: the hand turns about its tip, more for a place higher up
  const stand = plateOf(shot.plate).wide?.stand;
  const rot = stand ? clamp(32 + (1330 - y) / 14, 30, 52) : 0;
  const dx = x - tip[0] + 520 * (1 - come) + 78 * rest + 620 * leave;
  const dy = y - tip[1] + 420 * (1 - come) + 128 * rest + 520 * leave - 6 * press;
  const lift = 1 - press;
  return (
    <>
      <Cut
        plate={shot.plate}
        piece="hand_shadow"
        blend="multiply"
        dx={dx + 16 * lift}
        dy={dy + 20 * lift}
        opacity={0.9 - 0.4 * leave}
        {...(stand ? {rot, origin: tip, outline: roundOf(stand)} : {})}
      />
      <div
        style={{
          position: 'absolute',
          left: tip[0] + dx - 60 + 10 * lift,
          top: tip[1] + dy - 44 + 12 * lift,
          width: 150,
          height: 110,
          background:
            'radial-gradient(ellipse at 50% 50%, rgba(12,10,20,.62) 0%, rgba(12,10,20,.3) 42%, transparent 70%)',
          opacity: (0.45 + 0.55 * press) * (1 - Math.min(1, leave + 2 * (1 - come))),
        }}
      />
      <div style={{filter: 'saturate(.8)'}}>
        <Cut plate={shot.plate} piece="hand" dx={dx} dy={dy - 8 * lift} dim={0.1} rot={rot} origin={tip} />
      </div>
    </>
  );
};

const Phone = (p: ShotProps) => {
  const {t, shot, acts} = p;
  const plate = plateOf(shot.plate);
  const [w, h] = sizeOf(shot.plate);
  const float = plate.float as FloatData | undefined;
  const type = acts.get('type');
  const text =
    type && shot.screens.main?.app === 'messages'
      ? messages.acts.type!.types!(shot.screens.main as unknown as MessagesData, type, acts)
      : null;
  // thumbs: down on the frame a letter appears, up between two; the right one sends
  const keys = text ? letters(text.text, text.kind, type!) : [];
  const strikes = [...keys, ...(acts.has('send') ? [acts.at('send')] : [])];
  const next = strikes.findIndex((k) => t < k + 1.6 * F);
  const lastOne = next === strikes.length - 1 && acts.has('send');
  const thumb = next < 0 ? null : lastOne || next % 2 ? 'thumb_right' : 'thumb_left';
  const at = strikes[next] ?? 0;
  const up = thumb !== null && t < at - 0.4 * F && t > at - (lastOne ? 5 : 2.4) * F;
  const nod = strikes.reduce((s, k) => s + bump(t, k - F, 4 * F), 0);
  const b = float ? buzz(t, acts.at('buzz')) : null;
  const glow =
    0.1 + (acts.has('wake') ? 0.12 * bump(t, acts.at('wake'), 0.5) : acts.has('buzz') ? 0.12 * bump(t, 0, 0.5) : 0);
  // a dark app throws no light on the table
  const main = shot.screens.main as {app?: string; dark?: boolean; light?: boolean} | undefined;
  const dark = main?.dark || ['wave', 'listen'].includes(main?.app ?? '') || (main?.app === 'clock' && !main.light);
  const lean = leanOf(t, acts);
  const close = !float
    ? 0
    : lean
      ? easeInOut(prog(t, lean.at, lean.dur))
      : shot.crop === 'chat' || shot.crop === 'line'
        ? 1
        : 0;
  return (
    <>
      <ScreenShot
        p={p}
        look={PHONE}
        spill={float || dark ? undefined : '#C9D6FF'}
        sway={1.45}
        dim={plate.pieces.hand && !float ? 0.1 : 0}
        jolt={{
          x: plate.wide ? buzz(t, acts.at('buzz')).dx : 0,
          y: 2 * nod + (plate.pieces.hand ? 6 * bump(t, acts.at('press') + 0.06, 0.16) : 0),
        }}
        screens={!float}
        over={() =>
          (['thumb_left', 'thumb_right'] as const).map((id) => {
            const piece = plate.pieces[id];
            return piece ? (
              <Img
                key={id}
                src={staticFile(piece.file)}
                style={{
                  position: 'absolute',
                  left: piece.box[0],
                  top: piece.box[1],
                  width: piece.box[2],
                  height: piece.box[3],
                  opacity: up && thumb === id ? 1 : 0,
                }}
              />
            ) : null;
          })
        }
      >
        {(ts) =>
          !float ? (
            plate.pieces.hand ? (
              <Finger p={p} t={ts} />
            ) : null
          ) : (
            b && (
              <>
                <Floating
                  float={float}
                  screen={software(shot, acts, ts)}
                  t={ts}
                  rot={b.rot}
                  dx={b.dx}
                  dy={b.dy}
                  look={PHONE}
                />
                <Glow x={w * 0.52} y={h * 0.47} rx={w * 0.39} ry={h * 0.31} color="#C9D6FF" alpha={glow} />
              </>
            )
          )
        }
      </ScreenShot>
      {/* leaning close, the white glass falls into the shade of the room where the caption and the name stand */}
      {close > 0 && (
        <div
          style={{
            ...FULL,
            background:
              'linear-gradient(180deg, rgba(22,26,38,0) 48%, rgba(22,26,38,.05) 56%, rgba(22,26,38,.18) 64%, rgba(22,26,38,.36) 72%, rgba(22,26,38,.5) 80%, rgba(22,26,38,.55) 100%)',
            opacity: close,
          }}
        />
      )}
    </>
  );
};

export const phone: ShotDef = {
  use: 'phone',
  does: 'a phone with a live screen. Photographs: phone (lies on the desk, can buzz), phone_raw (the same, a finger comes and taps: press, pick, send), customer_type (held, thumbs type), customer (held, still), usbc',
  fields: {
    finger:
      '"stays": the finger does not leave after its last tap; "waits": it comes at the start and hangs beside the button until then; "waits, stays": both',
  },
  acts: {
    buzz: {
      does: 'the phone on the desk buzzes twice',
      sound: 'phone_buzz@-16.5 + message_ding@-18',
      args: {},
      frames: 14,
    },
  },
  check: (s, plate) => [
    ...(s.screens.main ? [] : ['a phone needs a "screen"']),
    ...(s.acts.some((a) => a.act === 'buzz') && !plate.float
      ? [`the photograph ${s.plate} is held in a hand and cannot buzz; use "phone"`]
      : []),
  ],
  draw: (p) => <Phone {...p} />,
};
