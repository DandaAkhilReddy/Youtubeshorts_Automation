/** What the app screens share: how far each is scaled up, and the two apps' colours. */
import {C} from './tokens';
import {lerp} from './time';

/** Type is drawn this much larger where the laptop is small in the picture (the plan's `big`). */
export const BIG = {
  /** `screen`, `desk`: the laptop fills the frame or nearly. */
  normal: 1,
  /** `hands`, `hands_keys`: the screen is 634 px across. */
  hands: 1.35,
  /** `desk2`: two laptops, each under 500 px across. */
  pair: 1.6,
} as const;

export type AppTheme = {
  ground: string;
  card: string;
  field: string;
  ink: string;
  sub: string;
  faint: string;
  line: string;
  accent: string;
  yours: string;
  raised: string;
  ok: string;
  okGround: string;
};
export const SHOP: AppTheme = {
  ground: C.ground,
  card: C.card,
  field: C.field,
  ink: C.ink,
  sub: C.sub,
  faint: C.faint,
  line: C.line,
  accent: C.violet,
  yours: C.yours,
  raised: '#E9EDF5',
  ok: '#136A46',
  okGround: '#D7F0E5',
};
export const CODE: AppTheme = {
  ground: '#1C232B',
  card: '#262F39',
  field: '#181F26',
  ink: '#E9EFF4',
  sub: '#A9B6C2',
  faint: '#7E8B98',
  line: '#3A4652',
  accent: '#4CC3B0',
  yours: '#33504F',
  raised: '#303B47',
  ok: '#6FDDAE',
  okGround: '#1F4437',
};

/** "#rrggbb", or what mix() itself gives: "rgb(r,g,b)". */
const hex = (c: string) =>
  c.startsWith('rgb')
    ? c.match(/\d+/g)!.slice(0, 3).map(Number)
    : [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a: string, b: string, p: number): string => {
  const [x, y] = [hex(a), hex(b)];
  return `rgb(${x.map((v, i) => Math.round(lerp(v, y[i]!, p))).join(',')})`;
};
