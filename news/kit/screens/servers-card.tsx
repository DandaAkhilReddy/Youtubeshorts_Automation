/** The Servers card: one design in every app, because that sameness is the point. An app only ever shows a server's address. */
import {MONO, SANS} from '../ui/fonts';
import {CODE, type AppTheme} from '../ui/look';
import {Caret} from '../ui/parts';
import {monoWidth} from '../ui/text';
import {bump, clamp, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

export type ServersData = {
  title?: string;
  tag?: string;
  add?: string;
  rows?: {name: string; address: string; state?: string}[];
};
const [PAD, TITLE, ADD, ROW] = [30, 84, 156, 104];
export const serversHeight = (d: ServersData): number =>
  TITLE + (d.add !== undefined ? ADD : 0) + (d.rows?.length ?? 0) * ROW + 22;
export const serversRow = (d: ServersData, i: number, w: number): Rect => ({
  x: 16,
  y: TITLE + (d.add !== undefined ? ADD : 0) + i * ROW,
  w: w - 32,
  h: ROW - 8,
});
/** Seconds on the shot's clock: the card opens, the address is pasted, Add is pressed, the last row connects. */
export type ServersTimes = {open: number; paste: number; add: number; connect: number};

export const ServersCard = ({
  t,
  w,
  theme,
  d,
  at,
}: {
  t: number;
  w: number;
  theme: AppTheme;
  d: ServersData;
  at: ServersTimes;
}) => {
  const p = easeOut(prog(t, at.open, 0.16));
  if (p <= 0) return null;
  const address = d.add ?? '';
  const pasted = t >= at.paste && address !== '';
  const fresh = pasted ? 1 - prog(t, at.paste, 0.4) : 0;
  const fieldW = w - 2 * PAD;
  // on a narrow card the address breaks after https:// rather than shrink out of reading
  const two = monoWidth(address, 30) > fieldW - 40 && address.startsWith('https://');
  const rest = two ? address.slice(8) : address;
  const size = two
    ? Math.min(34, (fieldW - 44) / (0.6 * rest.length))
    : Math.min(42, (fieldW - 48) / (0.6 * Math.max(1, address.length)));
  const pressed = bump(t, at.add - 0.1, 0.2);
  const rows = d.rows ?? [];
  return (
    <div
      style={{
        position: 'relative',
        width: w,
        height: serversHeight(d),
        boxSizing: 'border-box',
        background: theme.card,
        borderRadius: 30,
        boxShadow: `0 24px 60px rgba(8,12,20,.32), inset 0 0 0 2px ${theme.line}`,
        color: theme.ink,
        fontFamily: SANS,
        opacity: p,
        transform: `translateY(${(1 - p) * 40}px)`,
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: PAD,
          top: 0,
          height: TITLE,
          display: 'flex',
          alignItems: 'center',
          gap: 20,
          fontSize: 54,
          fontWeight: 800,
        }}
      >
        {d.title ?? 'Servers'}
        {d.tag && (
          <span
            style={{
              fontSize: 34,
              fontWeight: 700,
              color: theme.accent,
              border: `3px solid ${theme.accent}`,
              borderRadius: 12,
              padding: '0 14px',
              lineHeight: '44px',
            }}
          >
            {d.tag}
          </span>
        )}
      </div>
      {d.add !== undefined && (
        <>
          <div
            style={{
              position: 'absolute',
              left: PAD,
              top: TITLE - 6,
              height: 56,
              display: 'flex',
              alignItems: 'center',
              fontSize: 38,
              fontWeight: 500,
              color: theme.sub,
            }}
          >
            Add a server
          </div>
          <div
            style={{
              position: 'absolute',
              right: PAD,
              top: TITLE - 12,
              width: 128,
              height: 56,
              borderRadius: 28,
              background: pasted ? theme.accent : theme.raised,
              color: pasted ? (theme.accent === CODE.accent ? '#10201D' : C.paper) : theme.faint,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 38,
              fontWeight: 700,
              transform: `scale(${1 - 0.1 * pressed})`,
            }}
          >
            Add
          </div>
          <div
            style={{
              position: 'absolute',
              left: PAD,
              top: TITLE + 54,
              width: fieldW,
              height: 84,
              boxSizing: 'border-box',
              borderRadius: 20,
              background: theme.field,
              border: `4px solid ${theme.accent}`,
              padding: '0 18px',
              display: 'flex',
              alignItems: 'center',
              fontFamily: MONO,
              fontWeight: 700,
              fontSize: size,
              lineHeight: 1.08,
              whiteSpace: 'pre',
            }}
          >
            {pasted ? (
              <span style={{background: fresh > 0 ? `rgba(63,208,224,${0.45 * fresh})` : undefined, borderRadius: 6}}>
                {two ? `https://\n${rest}` : address}
              </span>
            ) : null}
            <Caret t={t} height={46} color={theme.accent} />
          </div>
        </>
      )}
      {rows.map((row, i) => {
        const r = serversRow(d, i, w);
        const when = i === rows.length - 1 ? at.connect : -1000;
        const come = clamp(prog(t, when, 0.14));
        const flash = 1 - prog(t, when, 0.6);
        return (
          <div
            key={row.name}
            style={{
              opacity: d.add !== undefined ? come : 1,
              position: 'absolute',
              left: r.x,
              top: r.y,
              width: r.w,
              height: r.h,
              borderRadius: 22,
              background: theme.raised,
              boxShadow: flash > 0 && come > 0 ? `inset 0 0 0 ${5 * flash}px ${C.success}` : undefined,
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 24,
                top: 2,
                height: 56,
                display: 'flex',
                alignItems: 'center',
                fontFamily: MONO,
                fontSize: 48,
                fontWeight: 700,
              }}
            >
              {row.name}
            </div>
            <div
              style={{
                position: 'absolute',
                left: 24,
                top: 56,
                height: 34,
                display: 'flex',
                alignItems: 'center',
                fontFamily: MONO,
                fontSize: Math.min(30, (r.w - 48) / (0.6 * row.address.length)),
                fontWeight: 500,
                color: theme.sub,
                whiteSpace: 'pre',
              }}
            >
              {row.address}
            </div>
            <div
              style={{
                position: 'absolute',
                right: 22,
                top: 4,
                height: 56,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                fontSize: 40,
                fontWeight: 700,
                color: theme.ok,
                whiteSpace: 'pre',
                opacity: lerp(0, 1, come),
              }}
            >
              <span
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 12,
                  background: C.success,
                  boxShadow: `0 0 ${10 + 16 * flash}px ${C.success}`,
                }}
              />
              {row.state ?? 'connected'}
            </div>
          </div>
        );
      })}
    </div>
  );
};
