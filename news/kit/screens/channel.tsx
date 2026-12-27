/** The channel's own card: portrait, name, one line, Subscribe. Name and portrait come from the config. The finger is the phone shot's. */
import {Img, staticFile} from 'remotion';
import {LOOK} from '../core/look';
import type {ScreenDef} from '../core/types';
import {CheckIcon} from '../ui/icons';
import {backOut, bump, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';
import {anekWidth} from '../ui/text';
import {block, board, LIGHT, Sheet, Status, up} from './board';

export type ChannelData = {app: 'channel'; line?: string; next?: string; button?: string; pressed?: string};
/** The channel's full name on its card: config "title", else its name. */
const shown = (): string => (LOOK as {title?: string}).title || LOOK.name;
/** The channel's handle, small under its sentence: config "handle" ("@yourchannel"); without one the card is as it was. */
const handle = (): string => (LOOK as {handle?: string}).handle || '';
const USUAL = 'AI, from zero to hero';
const lay = (w: number, h: number) => {
  const b = board(w, h);
  // on a phone the button lies where the photographed finger lands: two thirds down
  const button: Rect = b.tall
    ? {x: 50, y: b.H * 0.665 - 66, w: b.W - 100, h: 132}
    : {x: b.W * 0.52, y: b.H * 0.6, w: b.W * 0.42, h: 140};
  return {...b, button};
};
const draw: ScreenDef<ChannelData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall, button: b} = lay(w, h);
  const at = acts.at('press');
  const down = t >= at;
  const press = bump(t, at - 0.03, 0.22);
  const ripple = prog(t, at, 0.5);
  const grow = backOut(prog(t, acts.at('grow'), 0.3)) * (acts.has('grow') ? 1 : 0);
  const next = data.next ? easeOut(prog(t, acts.when('next'), 0.24)) : 0;
  // Telugu letters are taller and wider: a little smaller, so the name stands free of picture and edge
  const name = (max: number, room: number) =>
    Math.min(
      /[\u0C00-\u0C7F]/.test(shown()) ? max * 0.84 : max,
      (room * 1000) / Math.max(1, anekWidth(shown() || 'Channel', 1000, 800)),
    );
  // the channel's own sentence, when it has one, stands for the usual one
  const line1 = LOOK.motto && (data.line ?? USUAL) === USUAL ? LOOK.motto : (data.line ?? USUAL);
  const small = (max: number, room: number) => Math.min(max, (room * 1000) / Math.max(1, anekWidth(line1, 1000, 500)));
  const line = data.next ? block(data.next, tall ? W - 110 : W * 0.4, 90, 60, 1) : null;
  const face = tall ? 216 : Math.min(300, H * 0.42);
  const portrait = LOOK.portrait ? (
    <Img
      src={staticFile(LOOK.portrait)}
      style={{
        width: face,
        height: face,
        borderRadius: face / 2,
        boxShadow: '0 14px 34px rgba(24,32,46,.28)',
        display: 'block',
        flex: 'none',
      }}
    />
  ) : (
    <div style={{width: face, height: face, borderRadius: face / 2, background: C.model}} />
  );
  return (
    <Sheet w={w} h={h} look={LIGHT}>
      <Status tall={tall} color={C.ink} />
      <div
        style={
          tall
            ? {
                position: 'absolute',
                left: 0,
                top: b.y - 510 - 40 * next,
                width: W,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                transform: `scale(${1 + 0.1 * grow})`,
                transformOrigin: '50% 60%',
              }
            : {
                position: 'absolute',
                left: 70,
                top: H / 2 - face / 2 - 10,
                transform: `scale(${1 + 0.05 * grow})`,
                transformOrigin: '50% 50%',
              }
        }
      >
        {portrait}
        {tall && <div style={{fontSize: name(108, W / 1.1 - 36), fontWeight: 800, lineHeight: '119px'}}>{shown()}</div>}
        {tall && next < 1 && (
          <div style={{fontSize: small(42, W - 90), fontWeight: 500, color: C.sub, opacity: 1 - next}}>{line1}</div>
        )}
        {tall && next < 1 && handle() && (
          <div style={{fontSize: 38, fontWeight: 700, color: C.violet, lineHeight: 1.25, opacity: 1 - next}}>
            {handle()}
          </div>
        )}
      </div>
      {!tall && (
        <div style={{position: 'absolute', left: b.x - 60, top: H * 0.2, width: b.w + 100}}>
          <div style={{fontSize: name(108, b.w + 90), fontWeight: 800, lineHeight: 1.1}}>{shown()}</div>
          <div style={{fontSize: small(50, b.w + 90), fontWeight: 500, color: C.sub, opacity: 1 - next}}>{line1}</div>
          {handle() && (
            <div style={{fontSize: 42, fontWeight: 700, color: C.violet, lineHeight: 1.25, opacity: 1 - next}}>
              {handle()}
            </div>
          )}
        </div>
      )}
      {next > 0 && line && (
        <div
          style={{
            position: 'absolute',
            left: tall ? 30 : b.x - 60,
            top: b.y - 178,
            width: tall ? W - 60 : b.w + 60,
            height: 156,
            boxSizing: 'border-box',
            borderRadius: 28,
            background: C.card,
            border: `3px solid ${C.model}`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: next,
            transform: `translateX(${lerp(260, 0, next)}px)`,
          }}
        >
          <span style={{fontSize: 42, fontWeight: 700, color: C.violet, lineHeight: 1.15}}>Next:</span>
          <span style={{fontSize: line.size, fontWeight: 800, lineHeight: 1.15}}>{line.lines[0]}</span>
        </div>
      )}
      <div
        style={{
          position: 'absolute',
          left: b.x,
          top: b.y,
          width: b.w,
          height: b.h,
          borderRadius: b.h / 2,
          overflow: 'hidden',
          background: down ? '#26304A' : C.violet,
          color: C.paper,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          fontSize: down ? 66 : 76,
          fontWeight: 800,
          transform: `scale(${1 - 0.06 * press})`,
          boxShadow: press > 0.3 ? 'inset 0 8px 18px rgba(0,0,0,.35)' : '0 14px 30px rgba(109,79,224,.35)',
        }}
      >
        {ripple > 0 && ripple < 1 && (
          <span
            style={{
              position: 'absolute',
              left: b.w / 2 - 300,
              top: b.h / 2 - 300,
              width: 600,
              height: 600,
              borderRadius: 300,
              background: C.paper,
              opacity: 0.35 * (1 - ripple),
              transform: `scale(${ripple})`,
            }}
          />
        )}
        {down && <CheckIcon size={60} color="#7BE0B8" />}
        {down ? (data.pressed ?? 'Subscribed') : (data.button ?? 'Subscribe')}
      </div>
    </Sheet>
  );
};
export const channel: ScreenDef<ChannelData> = {
  app: 'channel',
  does: "the channel's card with Subscribe; name and portrait come from the config",
  fields: {
    line: 'under the name ("AI, from zero to hero")',
    next: 'title of the next video, on a card over the button',
    button: 'default "Subscribe"',
    pressed: 'default "Subscribed"',
  },
  acts: {
    press: {
      does: 'the button is pressed (by the finger, where the photograph has one)',
      sound: 'tap@-16 + chime_warm@-22',
      args: {},
      frames: 10,
    },
    next: {does: 'the card of the next video slides in', sound: 'ui_slide@-22', args: {}},
    grow: {does: 'portrait and name grow a little, as the name is said', sound: 'glint@-26', args: {}},
  },
  line: () => 'card',
  parts: ({w, h}) => {
    const {button: b, W, H, k, tall} = lay(w, h);
    return {
      button: up(k, b),
      card: up(k, tall ? {x: 30, y: b.y - 550, w: W - 60, h: 700} : {x: 50, y: H * 0.12, w: W - 100, h: H * 0.76}),
      face: up(k, tall ? {x: 30, y: b.y - 530, w: W - 60, h: 400} : {x: 50, y: H * 0.12, w: W * 0.4, h: H * 0.76}),
    };
  },
  draw,
};
