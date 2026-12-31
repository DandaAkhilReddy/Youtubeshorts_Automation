/**
 * The last picture of a video: where people find the presenter. A card for each account (one to three): its sign, the name of the
 * network, the user name as large as it fits, and a Follow button (YouTube: Subscribe) that is pressed as it is said. A marker runs
 * under the user names as the name is spoken.
 * The signs are the networks' own (paths: simple-icons, CC0), only to say where the account is.
 */
import type {ShotExtras} from '../core/schema';
import type {ShotDef, ShotProps} from '../core/types';
import {BOTH} from '../ui/fonts';
import {CheckIcon} from '../ui/icons';
import {anekWidth, exactText} from '../ui/text';
import {backOut, bump, easeInOut, easeOut, prog} from '../ui/time';
import {FULL, Over} from '../video/Stage';

type Account = {on: string; name: string};
const LINKEDIN =
  'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z';
const INSTAGRAM =
  'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077';
const YOUTUBE =
  'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z';
const Sign = ({on, size}: {on: string; size: number}) =>
  on === 'YouTube' ? (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <rect x="8" y="7" width="9" height="10" fill="#fff" />
      <path d={YOUTUBE} fill="#FF0000" />
    </svg>
  ) : on === 'Instagram' ? (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <defs>
        <radialGradient id="follow-ig" cx="0.3" cy="1.07" r="1.25">
          <stop offset="0" stopColor="#FDF497" />
          <stop offset="0.05" stopColor="#FDF497" />
          <stop offset="0.42" stopColor="#FD5949" />
          <stop offset="0.6" stopColor="#D6249F" />
          <stop offset="0.92" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect width="24" height="24" rx="5.6" fill="url(#follow-ig)" />
      <g transform="translate(4.2 4.2) scale(0.65)">
        <path d={INSTAGRAM} fill="#fff" />
      </g>
    </svg>
  ) : (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <rect x="1.5" y="1.5" width="21" height="21" fill="#fff" />
      <path d={LINKEDIN} fill="#0A66C2" />
    </svg>
  );
/** The networks it has a sign for, and the colour of their buttons. */
const COLOR: Record<string, string> = {YouTube: '#E60000', Instagram: '#0095F6', LinkedIn: '#0A66C2'};
const SAYS = (on: string): [string, string] =>
  on === 'YouTube' ? ['Subscribe', 'Subscribed'] : ['Follow', 'Following'];
const [X, WIDE] = [60, 960];
/** One or two cards. `room`: px for a user name; `name`, `on`, `pen`: the user name, the network and the marker, `Top` from the card's top. */
const TWO = {
  high: 254,
  first: 316,
  step: 286,
  round: 46,
  sign: 166,
  signLeft: 42,
  left: 246,
  room: 676,
  name: 98,
  nameTop: 112,
  nameHigh: 112,
  on: 48,
  onTop: 36,
  onHigh: 60,
  penTop: 118,
  penHigh: 104,
  title: 92,
  titleTop: 184,
  button: 70,
  buttonTop: 32,
  says: 42,
};
/** Three stand closer together and end 70 px above the captions. */
const THREE: typeof TWO = {
  high: 192,
  first: 268,
  step: 208,
  round: 38,
  sign: 124,
  signLeft: 38,
  left: 200,
  room: 722,
  name: 84,
  nameTop: 82,
  nameHigh: 96,
  on: 40,
  onTop: 22,
  onHigh: 50,
  penTop: 88,
  penHigh: 86,
  title: 84,
  titleTop: 146,
  button: 58,
  buttonTop: 20,
  says: 35,
};
const text = {fontFamily: BOTH, whiteSpace: 'pre', ...exactText} as const;

const Follow = ({t, shot, acts}: ShotProps) => {
  const x = shot.extra as unknown as {accounts: Account[]; title?: string; pressed?: boolean};
  const g = x.accounts.length > 2 ? THREE : TWO;
  const size = Math.min(
    g.name,
    ...x.accounts.map((a) => (g.room * g.name) / Math.max(1, anekWidth(a.name, g.name, 800))),
  );
  const title = x.title ? Math.min(g.title, (WIDE * g.title) / Math.max(1, anekWidth(x.title, g.title, 800))) : 0;
  const mark = acts.get('mark');
  const run = mark ? easeInOut(prog(t, mark.at - 1 / 30, 0.42)) : 0;
  return (
    <>
      <div
        style={{
          ...FULL,
          background:
            'radial-gradient(700px 620px at 540px 560px, rgba(74,123,255,.34), rgba(74,123,255,0) 70%), linear-gradient(180deg, #0A1230 0px, #13235A 620px, #0B1434 1100px, #070C20 1920px)',
        }}
      />
      <Over>
        {x.title && (
          <div
            data-tag={x.title}
            style={{
              position: 'absolute',
              left: X,
              top: g.titleTop,
              height: title * 1.2,
              lineHeight: `${title * 1.26}px`,
              fontSize: title,
              fontWeight: 800,
              color: '#fff',
              textShadow: '0 3px 14px rgba(4,8,24,.6)',
              ...text,
            }}
          >
            {x.title}
          </div>
        )}
        {x.accounts.map((a, i) => {
          const tap = acts.list.find((k) => k.act === 'tap' && Number(k.n ?? 1) === i + 1);
          const down = x.pressed === true || (tap ? t >= tap.at : false);
          const press = tap ? bump(t, tap.at - 0.05, 0.24) : 0;
          const wave = tap ? prog(t, tap.at, 0.5) : 0;
          const come = x.pressed === true ? 1 : backOut(prog(t, 0.02 + 0.11 * i - 0.12, 0.42), 1.1);
          const wide = anekWidth(a.name, size, 800);
          const says = SAYS(a.on)[down ? 1 : 0];
          const button =
            g === TWO && a.on !== 'YouTube'
              ? down
                ? 262
                : 214
              : Math.ceil(anekWidth(says, g.says, 800)) + (down ? g.says + 8 : 0) + 52;
          return (
            <div
              key={i}
              style={{
                position: 'absolute',
                left: X,
                top: g.first + g.step * i,
                width: WIDE,
                height: g.high,
                borderRadius: g.round,
                background: '#fff',
                boxShadow: `0 ${20 - 8 * press}px 60px rgba(3,7,22,.5)`,
                opacity: Math.min(1, 1.6 * come),
                transform: `translateY(${150 * (1 - come)}px) scale(${1 - 0.012 * press})`,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: g.signLeft,
                  top: (g.high - g.sign) / 2,
                  width: g.sign,
                  height: g.sign,
                }}
              >
                <Sign on={a.on} size={g.sign} />
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: g.left,
                  top: g.onTop,
                  height: g.onHigh,
                  lineHeight: `${g.onHigh + 4}px`,
                  fontSize: g.on,
                  fontWeight: 700,
                  color: '#5A6579',
                  ...text,
                }}
              >
                {a.on}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: g.left - 10,
                  top: g.penTop,
                  width: (wide + 20) * run,
                  height: g.penHigh,
                  borderRadius: 12,
                  background: '#FFDD3C',
                }}
              />
              <div
                data-tag={a.name}
                style={{
                  position: 'absolute',
                  left: g.left,
                  top: g.nameTop,
                  height: g.nameHigh,
                  lineHeight: `${g.nameHigh + 6}px`,
                  fontSize: size,
                  fontWeight: 800,
                  color: '#0F1420',
                  ...text,
                }}
              >
                {a.name}
              </div>
              <div
                style={{
                  position: 'absolute',
                  left: WIDE - 38 - button,
                  top: g.buttonTop,
                  width: button,
                  height: g.button,
                  borderRadius: g.button / 2,
                  overflow: 'hidden',
                  background: down ? '#1FA35B' : (COLOR[a.on] ?? '#0A66C2'),
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  transform: `scale(${1 - 0.09 * press})`,
                }}
              >
                {wave > 0 && wave < 1 && (
                  <span
                    style={{
                      position: 'absolute',
                      left: button / 2 - 200,
                      top: g.button / 2 - 200,
                      width: 400,
                      height: 400,
                      borderRadius: 200,
                      background: '#fff',
                      opacity: 0.4 * (1 - wave),
                      transform: `scale(${easeOut(wave)})`,
                    }}
                  />
                )}
                {down && <CheckIcon size={g.says} color="#fff" />}
                <span
                  style={{fontSize: g.says, fontWeight: 800, lineHeight: `${g.button + 4}px`, color: '#fff', ...text}}
                >
                  {says}
                </span>
              </div>
            </div>
          );
        })}
      </Over>
    </>
  );
};
export const follow: ShotDef & ShotExtras = {
  use: 'follow',
  longest: 160, // it is there to be read
  does: 'the last picture: a card for each account of the presenter (YouTube, Instagram, LinkedIn) with sign, user name and a Follow or Subscribe button that is pressed',
  fields: {
    'accounts!':
      '[{"on": "YouTube", "name": "yourname"}, {"on": "Instagram", "name": "..."}, {"on": "LinkedIn", "name": "..."}]: one to three; "name" may be one per language',
    title: 'large above them, "FOLLOW + SUBSCRIBE"',
    pressed: 'true: the second time in a film; the cards stand there already and every button is pressed',
  },
  acts: {
    tap: {
      does: 'the Follow (YouTube: Subscribe) button of card n is pressed',
      sound: 'tap@-16 + chime_warm@-22',
      args: {'n!': 'which card, from 1'},
      frames: 10,
    },
    mark: {does: 'a yellow marker runs under the user names', sound: 'glint@-26', args: {}, frames: 12},
  },
  crop: 'mid',
  check: (shot) => {
    const {accounts, pressed} = shot.extra as {accounts?: unknown; pressed?: unknown};
    const list = Array.isArray(accounts) ? (accounts as Partial<Account>[]) : [];
    const out: string[] = [];
    if (
      !list.length ||
      list.length > 3 ||
      list.some((a) => typeof a?.name !== 'string' || !a.name || !COLOR[a.on ?? ''])
    )
      out.push(`"accounts" is one to three of {"on": ${Object.keys(COLOR).join(' | ')}, "name": the user name}`);
    for (const a of shot.acts)
      if (a.act === 'tap' && !(Number(a.n ?? 1) >= 1 && Number(a.n ?? 1) <= list.length))
        out.push(`"tap": there is no card ${String(a.n)}, there are ${list.length}`);
    if (pressed !== undefined && typeof pressed !== 'boolean') out.push('"pressed" is true or false');
    return out;
  },
  draw: (p) => <Follow {...p} />,
};
