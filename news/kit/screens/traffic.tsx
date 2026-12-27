/** Requests and the servers that answer them: a queue grows, copies come, a load balancer shares the work out, a copy fails. */
import type {Acts, ScreenDef} from '../core/types';
import {Card, HEAD, headTop, onCanvas, Page, pageOf} from '../ui/board';
import {MONO} from '../ui/fonts';
import {ServerIcon} from '../ui/icons';
import {backOut, bump, clamp, easeInOut, easeOut, hash, lerp, prog, type Rect} from '../ui/time';
import {C} from '../ui/tokens';

type TrafficData = {
  app: 'traffic';
  copies: string[];
  title?: string;
  balancer?: string;
  from?: string;
  waiting?: number;
  note?: string;
};
const lay = (d: TrafficData, W: number, H: number, tall: boolean) => {
  const top = headTop(tall) + HEAD;
  const n = d.copies.length;
  const gap = 18;
  const cw = Math.min(tall ? 400 : 330, (W - 48 - gap * (n - 1)) / n);
  const ch = tall ? 190 : 156;
  const cy = (tall ? H * 0.82 : H) - ch - 18; // the foot of a phone is under the caption
  const card = (i: number, m = n): Rect => ({
    x: W / 2 - (m * cw + (m - 1) * gap) / 2 + i * (cw + gap),
    y: cy,
    w: cw,
    h: ch,
  });
  const lb: Rect = {
    x: W / 2 - (tall ? 210 : 250),
    y: top + (cy - top) * 0.5 - (tall ? 20 : 12),
    w: tall ? 420 : 500,
    h: 68,
  };
  const queue: Rect = {x: 28, y: top + 14, w: W - 56, h: 88};
  return {top, card, lb, queue, n};
};
const comma = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ',');

const draw: ScreenDef<TrafficData>['draw'] = ({t, w, h, data, acts}) => {
  const {W, H, tall} = pageOf(w, h);
  const L = lay(data, W, H, tall);
  const adds = acts.list.filter((a) => a.act === 'add');
  // the last copies come with `add`, one each; one `add` with "all" brings them together
  const all = adds.find((a) => a.all);
  const cameAt = data.copies.map((_, i) =>
    all
      ? i === 0
        ? -1000
        : all.at + (i - 1) * 0.12
      : adds.length
        ? (adds[i - (L.n - adds.length)]?.at ?? -1000)
        : -1000,
  );
  // the cards that are there make room for the next
  const there = cameAt.map((a) => easeInOut(prog(t, a, 0.25)));
  const count = there.reduce((a, b) => a + b, 0);
  const place = (i: number): Rect => {
    const {w: cw} = L.card(0);
    const x0 = W / 2 - (count * cw + (count - 1) * 18) / 2;
    return {...L.card(i), x: x0 + there.slice(0, i).reduce((a, b) => a + b, 0) * (cw + 18)};
  };
  // with a queue nothing is shared out before `share`; the balancer is there when it is named, or once `balance` brings it
  const share = acts.has('share') ? acts.at('share') : data.waiting !== undefined ? Infinity : -1000;
  const lbAt = acts.has('balance') ? acts.at('balance') : acts.has('share') || data.balancer ? -1000 : Infinity;
  const lbOn = data.balancer === '' ? 0 : easeOut(prog(t, lbAt, 0.2));
  const flowing = t >= share;
  const rush = acts.has('rush')
    ? prog(t, acts.at('rush'), (acts.get('rush')!.until ?? acts.at('rush') + 1) - acts.at('rush'))
    : 1;
  const drained =
    flowing && share > -100
      ? prog(t, share + 0.3, 1.4)
      : share <= -100 && !acts.has('rush') && data.waiting === undefined
        ? 1
        : 0;
  const waiting = (data.waiting ?? 0) * easeOut(rush) * (1 - 0.92 * easeInOut(drained));
  const dead = data.copies.map((_, i) =>
    acts.list
      .filter((a) => a.act === 'fail' && Number(a.copy) === i + 1)
      .reduce((v, a) => Math.max(v, prog(t, a.at, 0.1)), 0),
  );
  const alive = data.copies.map((_, i) => i).filter((i) => there[i]! >= 0.99 && dead[i]! < 0.5);
  const crowd = clamp(waiting / Math.max(1, data.waiting ?? 1));
  const cells = tall ? 9 : 30;
  const lbMid = [L.lb.x + L.lb.w / 2, L.lb.y + L.lb.h] as const;
  const dots = Array.from({length: 18}, (_, k) => {
    // each dot is on the way for 0.8 s and starts again: which copy it goes to depends on how often it has
    const u = (t + 40) / 0.8 + k / 18;
    const turn = Math.floor(u);
    const p = u - turn;
    const born = t - p * 0.8;
    if (!alive.length || (lbOn > 0.5 && !flowing) || (acts.has('share') && t >= share && born < share)) return null;
    const to = place(alive[(turn * 18 + k) % alive.length]!);
    const [x0, y0] = [L.queue.x + L.queue.w * (0.2 + 0.6 * hash(k, turn)), L.queue.y + L.queue.h];
    const [x1, y1] = lbOn > 0.5 ? lbMid : [lerp(x0, to.x + to.w / 2, 0.5), (y0 + to.y) / 2];
    const [x2, y2] = [to.x + to.w * (0.25 + 0.5 * hash(k, turn + 9)), to.y];
    const at =
      p < 0.42
        ? [lerp(x0, x1, p / 0.42), lerp(y0, y1, p / 0.42)]
        : [lerp(x1, x2, (p - 0.42) / 0.58), lerp(y1, y2, (p - 0.42) / 0.58)];
    return (
      <g key={k}>
        <circle cx={at[0]} cy={at[1]} r={15} fill="#7FE6F2" opacity={0.25} />
        <circle cx={at[0]} cy={at[1]} r={7.5} fill="#D8FAFF" />
      </g>
    );
  });
  return (
    <Page w={w} h={h} title={data.title ?? 'YOUR SHOP'} tone={crowd > 0.6 ? 'amber' : 'cyan'} right={data.note}>
      <svg width={W} height={H} style={{position: 'absolute', left: 0, top: 0}}>
        {data.copies.map((_, i) => {
          if (there[i]! < 0.05) return null;
          const c = place(i);
          const live = dead[i]! < 0.5;
          return (
            <path
              key={i}
              d={
                lbOn > 0.5
                  ? `M${lbMid[0]} ${lbMid[1]} C${lbMid[0]} ${lbMid[1] + 50} ${c.x + c.w / 2} ${c.y - 60} ${c.x + c.w / 2} ${c.y}`
                  : `M${W / 2} ${L.queue.y + L.queue.h} L${c.x + c.w / 2} ${c.y}`
              }
              fill="none"
              stroke={live ? '#3E5683' : '#5B2A35'}
              strokeWidth="4"
              strokeDasharray={live ? undefined : '10 12'}
              opacity={there[i]}
            />
          );
        })}
        {lbOn > 0.5 && <path d={`M${W / 2} ${L.queue.y + L.queue.h} V${L.lb.y}`} stroke="#3E5683" strokeWidth="4" />}
        {dots}
      </svg>
      {/* the queue: a cell for every few customers */}
      <Card
        r={L.queue}
        bg="#121C30"
        border={crowd > 0.6 ? C.database : '#2C3A57'}
        glow={0.8 * crowd}
        glowColor="rgba(255,181,71,.45)"
        radius={18}
      >
        <div
          style={{
            position: 'absolute',
            left: 22,
            top: 0,
            height: L.queue.h - 4,
            display: 'flex',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <span
            style={{
              fontFamily: MONO,
              fontSize: tall ? 44 : 54,
              fontWeight: 700,
              color: crowd > 0.6 ? '#FFC56B' : '#E6EEFB',
            }}
          >
            {data.waiting === undefined ? '' : comma(waiting)}
          </span>
          <span style={{fontSize: tall ? 34 : 40, fontWeight: 700, color: '#A3B0CB'}}>
            {data.from ?? (data.waiting === undefined ? 'requests' : 'waiting')}
          </span>
        </div>
        <div style={{position: 'absolute', right: 20, top: 16, display: 'flex', gap: 5}}>
          {Array.from({length: cells}, (_, i) => (
            <span
              key={i}
              style={{
                width: 9,
                height: L.queue.h - 36,
                borderRadius: 3,
                background:
                  i < (data.waiting === undefined ? 6 + 5 * hash(3, Math.floor(t * 5)) : Math.ceil(crowd * cells))
                    ? crowd > 0.6
                      ? C.database
                      : C.server
                    : '#22304E',
              }}
            />
          ))}
        </div>
      </Card>
      {lbOn > 0 && (
        <Card
          r={L.lb}
          bg="#23356032"
          border="#7FE6F2"
          glow={0.4 + bump(t, lbAt, 0.5)}
          radius={34}
          style={{
            background: '#20335C',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: tall ? 38 : 44,
            fontWeight: 800,
            color: '#D8FAFF',
            opacity: lbOn,
            transform: `scale(${lerp(0.8, 1, backOut(prog(t, lbAt, 0.3)))})`,
          }}
        >
          {data.balancer ?? 'load balancer'}
        </Card>
      )}
      {data.copies.map((name, i) => {
        if (there[i]! <= 0) return null;
        const r = place(i);
        const d = dead[i]!;
        // what one copy has to do: everything while it is alone, its share later
        const many =
          !flowing || alive.length < 2
            ? data.waiting === undefined
              ? 0.45
              : 0.25 + 0.75 * crowd
            : 0.4 + 0.12 * Math.sin(i * 2 + t * 3) + (0.4 * crowd) / alive.length;
        const load = d > 0.5 ? 0 : clamp(many + 0.03 * Math.sin(t * 11 + i));
        const color = d > 0.5 ? '#FF6B73' : load > 0.8 ? '#FF6B73' : load > 0.6 ? C.database : '#4FD6A4';
        const pop = cameAt[i]! < -100 ? 1 : backOut(prog(t, cameAt[i]!, 0.3));
        const full = load > 0.8 && d < 0.5;
        return (
          <Card
            key={i}
            r={{...r, x: r.x + (full ? 2 * Math.sin(t * 70) : 0)}}
            border={d > 0.5 || full ? '#D9434E' : '#3E5683'}
            glow={full ? 0.6 : cameAt[i]! < -100 ? 0 : bump(t, cameAt[i]!, 0.6)}
            glowColor={full ? 'rgba(217,67,78,.6)' : undefined}
            bg={d > 0.5 ? '#2B1A26' : '#1C2A44'}
            style={{transform: `scale(${lerp(0.7, 1, pop)})`, opacity: clamp(there[i]! * 2)}}
          >
            <div
              style={{
                position: 'absolute',
                left: 20,
                top: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                color: d > 0.5 ? '#FF9AA0' : '#7FE6F2',
              }}
            >
              <ServerIcon size={48} />
              <span
                style={{fontSize: Math.min(44, (r.w - 100) / (0.56 * name.length)), fontWeight: 800, color: '#E6EEFB'}}
              >
                {name}
              </span>
            </div>
            <div
              style={{
                position: 'absolute',
                left: 20,
                top: 76,
                width: r.w - 44,
                height: 26,
                borderRadius: 13,
                background: '#0E1522',
                overflow: 'hidden',
              }}
            >
              <div style={{width: `${load * 100}%`, height: 26, borderRadius: 13, background: color}} />
            </div>
            <div
              style={{position: 'absolute', left: 20, top: 106, fontFamily: MONO, fontSize: 32, fontWeight: 700, color}}
            >
              {d > 0.5 ? 'down' : full ? 'too busy' : `load ${Math.round(load * 100)}%`}
            </div>
          </Card>
        );
      })}
    </Page>
  );
};

export const traffic: ScreenDef<TrafficData> = {
  app: 'traffic',
  does: 'requests, a queue, a load balancer and up to four copies of a server',
  fields: {
    'copies!': 'names of the servers, 1 to 4 ("copy 1")',
    title: 'default YOUR SHOP',
    waiting: 'how many wait when the rush is on (1000)',
    from: 'the word after that number, default "waiting"',
    balancer: 'its name ("load balancer"): there from the start; without it `balance` brings it, "" for never',
    note: 'small text at the right of the head',
  },
  acts: {
    rush: {
      does: 'the queue fills up to `waiting`, the servers turn red',
      sound: 'riser_soft@-20',
      args: {},
      frames: 20,
    },
    add: {
      does: 'a copy comes; one action for each of the last copies, or "all"',
      sound: 'power_on@-17',
      args: {all: 'true: all but the first come, one after another'},
      frames: 12,
    },
    balance: {does: 'the load balancer appears', sound: 'pop@-18', args: {}, frames: 10},
    share: {
      does: 'the requests spread over the copies, the queue empties',
      sound: 'data_whirr@-19',
      args: {},
      frames: 24,
    },
    fail: {
      does: 'a copy goes down; the others take its requests',
      sound: 'power_down@-17',
      args: {'copy!': 'its number, from 1'},
      frames: 14,
    },
  },
  check: (d) =>
    Array.isArray(d.copies) && d.copies.length >= 1 && d.copies.length <= 4
      ? d.copies.filter((c) => c.length > 11).map((c) => `"${c}" is longer than 11 letters`)
      : ['"copies" is a list of 1 to 4 names'],
  hints: (d, acts) => {
    const adds = acts.list.filter((a) => a.act === 'add');
    return d.copies.length > 1 && d.waiting !== undefined && !adds.length && !acts.has('share')
      ? [
          `all ${d.copies.length} copies stand there from the start, and red; if they are meant to come, add {"act": "add", "all": true}`,
        ]
      : !acts.has('rush') && d.waiting !== undefined && (adds.length > 0 || acts.has('share'))
        ? ['the queue is full from the start; "rush" fills it at a cue']
        : [];
  },
  line: (d) => (d.waiting === undefined ? 'copies' : 'queue'),
  parts: ({w, h, data}) => {
    const {W, H, k, tall} = pageOf(w, h);
    const L = lay(data, W, H, tall);
    const [a, z] = [L.card(0), L.card(L.n - 1)];
    return {
      queue: onCanvas(L.queue, k),
      balancer: onCanvas(L.lb, k),
      copies: onCanvas({...a, w: z.x + z.w - a.x}, k),
      ...Object.fromEntries(data.copies.map((_, i) => [`copy${i + 1}`, onCanvas(L.card(i), k)])),
      title: onCanvas({x: 20, y: headTop(tall), w: W - 40, h: HEAD}, k),
    };
  },
  draw,
};
