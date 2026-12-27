/** A server's ID: a certificate with a name, who signed it, ticks as it is checked, a fresh note signed on the spot, and a verdict. */
import type {ScreenDef} from '../core/types';
import {onCanvas, pageOf} from '../ui/board';
import {MONO, SANS} from '../ui/fonts';
import {CheckIcon, CrossIcon} from '../ui/icons';
import {fitSize} from '../ui/text';
import {backOut, bump, easeOut, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

type CertificateData = {
  app: 'certificate';
  name: string;
  title?: string;
  rows: [string, string][];
  note?: string;
  signed?: string;
  verdict?: string;
};
const INK = '#1E2A44';
const lay = (d: CertificateData, W: number, H: number, tall: boolean) => {
  const pad = tall ? 22 : 30;
  const top = tall ? 80 : 18;
  const box: Rect = {x: pad, y: top, w: W - 2 * pad, h: tall ? Math.min(H - top - 60, 900) : H - top - 18};
  const headH = tall ? 170 : 150;
  const noteH = d.note ? (tall ? 190 : 138) : 0;
  const row = Math.min(tall ? 120 : 92, (box.h - headH - noteH - 16) / Math.max(1, d.rows.length));
  return {
    box,
    headH,
    row,
    noteH,
    note: {x: box.x + 24, y: box.y + box.h - noteH - 4, w: box.w - 48, h: noteH - 12} as Rect,
  };
};
const Seal = ({size, turn = 0}: {size: number; turn?: number}) => (
  <svg width={size} height={size} viewBox="-50 -50 100 100" style={{display: 'block', overflow: 'visible'}}>
    <path d="M-18 24-28 62-10 52 0 66V28zM18 24 28 62 10 52 0 66V28z" fill="#2F6FB5" />
    <g transform={`rotate(${turn})`}>
      {Array.from({length: 16}, (_, i) => (
        <circle
          key={i}
          cx={36 * Math.cos((i * Math.PI) / 8)}
          cy={36 * Math.sin((i * Math.PI) / 8)}
          r="9"
          fill="#3E86D3"
        />
      ))}
    </g>
    <circle r="35" fill="#3E86D3" />
    <circle r="27" fill="none" stroke="#DCE9F8" strokeWidth="3" />
    <path
      d="M-12 1-3 10 14-9"
      fill="none"
      stroke="#F4F9FF"
      strokeWidth="8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);
const draw: ScreenDef<CertificateData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, k, tall} = pageOf(w, h);
  const L = lay(data, W, H, tall);
  const show = easeOut(prog(t, acts.when('show'), 0.22));
  const checks = acts.list.filter((a) => a.act === 'check');
  const signAt = acts.has('sign') ? acts.at('sign') : acts.has('note') ? Infinity : -1000;
  const noteAt = acts.has('note') ? acts.at('note') : acts.has('show') || acts.has('check') ? Infinity : -1000;
  const sign = prog(t, signAt, 0.7);
  const end = acts.get('pass') ?? acts.get('fail');
  const bad = end?.act === 'fail';
  const done = end ? prog(t, end.at, 0.12) : 0;
  const shiver = bad && end ? 12 * Math.sin((t - end.at) * 60) * (t > end.at ? Math.exp(-8 * (t - end.at)) : 0) : 0;
  const b = L.box;
  return (
    <div style={{position: 'relative', width: w, height: h, overflow: 'hidden', background: '#101A2E'}}>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          transform: `scale(${k})`,
          transformOrigin: '0 0',
          background: 'radial-gradient(ellipse 90% 100% at 50% 30%, #1B2947 0%, #0E1522 100%)',
          fontFamily: SANS,
          color: INK,
          whiteSpace: 'pre',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: b.x + shiver,
            top: b.y + 60 * (1 - show),
            width: b.w,
            height: b.h,
            opacity: show,
            borderRadius: 18,
            background: 'linear-gradient(170deg, #EEF2F8 0%, #DDE4EF 100%)',
            boxShadow: `0 16px 40px rgba(0,0,0,.5), inset 0 0 0 3px #A9B8D2, inset 0 0 0 11px #E6ECF5, inset 0 0 0 13px #A9B8D2${done > 0 ? `, 0 0 ${60 * done}px ${bad ? 'rgba(217,67,78,.8)' : 'rgba(60,196,149,.7)'}` : ''}`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 36,
              top: 22,
              fontSize: tall ? 34 : 36,
              fontWeight: 700,
              color: '#5B6B8C',
            }}
          >
            {data.title ?? 'CERTIFICATE'}
          </div>
          <div
            style={{
              position: 'absolute',
              left: 36,
              top: tall ? 70 : 66,
              height: 76,
              display: 'flex',
              alignItems: 'center',
              fontSize: fitSize([data.name], b.w - (tall ? 190 : 230), 70, 800),
              fontWeight: 800,
            }}
          >
            {data.name}
          </div>
          <div style={{position: 'absolute', right: tall ? 26 : 40, top: tall ? 30 : 20}}>
            <Seal size={tall ? 104 : 120} turn={6 * Math.sin(t * 0.9)} />
          </div>
          {data.rows.map(([label, value], i) => {
            const y = L.headH + i * L.row;
            const c = checks.find((a) => Number(a.row ?? checks.indexOf(a) + 1) === i + 1);
            const on = c ? prog(t, c.at, 0.1) : 0;
            return (
              <div
                key={i}
                style={{
                  position: 'absolute',
                  left: 24,
                  top: y,
                  width: b.w - 48,
                  height: L.row - 8,
                  borderRadius: 14,
                  background:
                    on > 0
                      ? `rgba(${c?.no ? '217,67,78' : '30,158,106'},${0.14 * on + 0.2 * bump(t, c!.at, 0.4)})`
                      : 'rgba(80,104,150,.10)',
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    left: 16,
                    top: tall ? 6 : 0,
                    height: tall ? 40 : L.row - 8,
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: 34,
                    color: '#5B6B8C',
                    fontWeight: 500,
                  }}
                >
                  {label}
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: tall ? 16 : 236,
                    top: tall ? 44 : 0,
                    height: tall ? L.row - 56 : L.row - 8,
                    display: 'flex',
                    alignItems: 'center',
                    fontSize: fitSize([value], b.w - (tall ? 160 : 390), 46, 700),
                    fontWeight: 700,
                  }}
                >
                  {value}
                </div>
                {on > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      right: 14,
                      top: (L.row - 8 - 58) / 2,
                      width: 58,
                      height: 58,
                      borderRadius: 29,
                      background: c?.no ? C.danger : C.success,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: `scale(${backOut(prog(t, c!.at, 0.25))})`,
                    }}
                  >
                    {c?.no ? <CrossIcon size={42} color={C.paper} /> : <CheckIcon size={42} color={C.paper} />}
                  </div>
                )}
              </div>
            );
          })}
          {data.note && (
            <div
              style={{
                position: 'absolute',
                left: L.note.x - b.x,
                top: L.note.y - b.y,
                width: L.note.w,
                height: L.note.h,
                borderRadius: 12,
                background: '#FBF7E8',
                boxShadow: '0 4px 12px rgba(20,30,60,.35)',
                opacity: easeOut(prog(t, noteAt, 0.15)),
                transform: `translateY(${20 * (1 - easeOut(prog(t, noteAt, 0.2)))}px) rotate(-0.6deg)`,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 18,
                  top: 8,
                  height: 44,
                  display: 'flex',
                  alignItems: 'center',
                  fontFamily: MONO,
                  fontSize: 34,
                  fontWeight: 700,
                }}
              >
                {data.note}
              </div>
              <svg
                width={L.note.w}
                height={L.note.h}
                style={{position: 'absolute', left: 0, top: 0, overflow: 'visible'}}
              >
                {data.signed === undefined && (
                  <path d={`M26 ${L.note.h - 14}h${L.note.w * 0.5}`} stroke="#A79C78" strokeWidth="2" />
                )}
                {data.signed === undefined && (
                  <path
                    d={`M40 ${L.note.h - 24}c20-44 34-44 26-8s18 6 30-14 14 26 26 8 22-30 20-6 26 10 36-8 14 24 30 8 40-20 90-10`}
                    pathLength={100}
                    strokeDasharray="100"
                    strokeDashoffset={100 - 100 * sign}
                    fill="none"
                    stroke="#1D4FA8"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
              {data.signed !== undefined && (
                <div
                  style={{
                    position: 'absolute',
                    left: 30,
                    bottom: 12,
                    fontSize: 42,
                    fontWeight: 800,
                    color: acts.has('fail') ? '#C73641' : '#1D4FA8',
                    opacity: prog(t, signAt, 0.1),
                  }}
                >
                  {data.signed}
                </div>
              )}
            </div>
          )}
          {done > 0 && data.verdict && (
            <div
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: b.w,
                height: b.h,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <span
                style={{
                  padding: '6px 40px',
                  border: `12px solid ${bad ? '#C73641' : '#17865A'}`,
                  borderRadius: 22,
                  background: 'rgba(238,242,248,.92)',
                  color: bad ? '#C73641' : '#17865A',
                  fontSize: Math.min(tall ? 84 : 130, (b.w * 0.8) / (0.6 * data.verdict.length)),
                  fontWeight: 800,
                  letterSpacing: 4,
                  opacity: done,
                  transform: `rotate(-8deg) scale(${lerp(1.8, 1, easeOut(done))})`,
                }}
              >
                {data.verdict}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
export const certificate: ScreenDef<CertificateData> = {
  app: 'certificate',
  does: 'an ID of a server: name, who signed it, checked line by line, a fresh signed note, a verdict',
  fields: {
    'name!': 'whose ID it is ("ai.example")',
    'rows!': 'up to 4 of [label, value], such as ["signed by", "Trusty Root"]',
    title: 'default CERTIFICATE',
    note: 'the words of a fresh note under it ("prove it: 81f3")',
    signed: 'words instead of the drawn signature ("no private key")',
    verdict: 'the stamp of `pass` or `fail`: "REAL", "BUSTED"',
  },
  acts: {
    show: {does: 'the certificate comes up', sound: 'ui_slide@-22', args: {}, frames: 10},
    check: {
      does: 'a row is ticked; without a number the next one',
      sound: 'tag_tick@-20',
      args: {row: 'number of the row', no: 'true: a red cross'},
    },
    note: {does: 'the fresh note is laid on it', sound: 'paper_take@-22', args: {}, frames: 10},
    sign: {does: 'the note is signed', sound: 'paper_tap@-24', args: {}, frames: 24},
    pass: {does: 'the green stamp', sound: 'stamp_thud@-17 + chime_ok@-21', args: {}, frames: 12},
    fail: {does: 'the red stamp', sound: 'stamp_thud@-15 + wrong_buzz@-21', args: {}, frames: 12},
  },
  check: (d) =>
    !Array.isArray(d.rows) || d.rows.length > 4 || d.rows.some((r) => !Array.isArray(r) || r.length !== 2)
      ? ['"rows" is a list of up to 4 pairs [label, value]']
      : d.rows
          .filter((r) => r[1].length > 26 || r[0].length > 12)
          .map((r) => `the row "${r[0]}: ${r[1]}" is too long (12 and 26 letters)`),
  line: () => 'paper',
  parts: ({w, h, data}) => {
    const {W, H, k, tall} = pageOf(w, h);
    const L = lay(data, W, H, tall);
    return {
      paper: onCanvas(L.box, k),
      ...Object.fromEntries(
        data.rows.map((_, i) => [
          `row${i + 1}`,
          onCanvas({x: L.box.x + 24, y: L.box.y + L.headH + i * L.row, w: L.box.w - 48, h: L.row - 8}, k),
        ]),
      ),
      ...(data.note ? {note: onCanvas(L.note, k)} : {}),
      name: onCanvas({x: L.box.x + 20, y: L.box.y + 16, w: L.box.w - 40, h: L.headH - 20}, k),
    };
  },
  draw,
};
