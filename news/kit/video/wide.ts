/**
 * The framing of a wide film (1920 x 1080), computed from the upright shot's own data; no shot is framed by hand.
 *
 * 1. THING: what the upright framing shows in the place of the subject: the part or box it names, the whole screen, or
 *    the piece of the photograph that stood in the upright subject area (cut to the photograph's `subject`).
 * 2. HEART: the part that has to be read (`keep`, a "line" part, the line the screen names as the one that matters).
 * 3. SCALE: the thing fills the free place (beside the presenter when they are there), between the scale at which the
 *    photograph covers the frame and the one at which it gets soft (1.7; 2.3 when the thing is a live screen or our print).
 * 4. PLACE: of a few scales and centres the view that shows most of the heart and the thing, clear of the presenter and the
 *    caption, with no line cut by an edge and no print under the caption. What is still taller than the frame is shown by
 *    a slow tilt, or stands on its heart.
 * 5. SIDE: the presenter stands left or right for a whole moment, where they cover less in all its shots.
 * 6. CLOSER: the camera goes on to the closer view, 1.16 times at most; it stays when all was read well already.
 *
 * settleWide(plan) does all of it once, in Node, and writes it into the plan (`side`, `view`, `viewFrom`): the browser only
 * reads, and the day file's `fix` can put any of it right by hand.
 */
import {actsOf} from '../core/acts';
import {setLook} from '../core/look';
import type {Crop, Photos, Plan, PlannedShot, WideView} from '../core/types';
import {PAD} from '../core/captions-pad';
import {CROSSING, type CrossFix} from '../core/crossing';
import {
  BESIDE,
  CAPTION,
  covers,
  END,
  FULL_W,
  H,
  LINE_BESIDE,
  paneStage,
  paneZone,
  setStage,
  type Side,
  STAND,
  SUBJECT,
  TALL,
  W,
  WIDE,
  type Zone,
} from '../core/zones';
import {clamp, easeInOut} from '../ui/time';
import {framing, partBox, subjectOf, type Framing, type Parts} from './framing';
import {bounds, paperOf, photoBox, plateOf, screenRect, setPhotos, sizeOf} from './plates';
import {lineOf, partsOf} from './ScreenShot';
import {SCREENS} from '../screens';

type Box = [number, number, number, number];
const cut = (a: Box, b: Box): Box | null => {
  const [x0, y0] = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const [x1, y1] = [Math.min(a[0] + a[2], b[0] + b[2]), Math.min(a[1] + a[3], b[1] + b[3])];
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
};
const area = (b: Box | null) => (b ? b[2] * b[3] : 0);
/** The piece of the photograph that stands in the subject's place of the upright film. */
const upright = (shot: PlannedShot, crop: Crop, parts: Parts, line?: string): Box => {
  const [w, h] = sizeOf(shot.plate);
  const [, top, , tall] = photoBox(shot.plate);
  const z = TALL.SUBJECT;
  const f = framing({...shot, moment: null}, crop, z, parts, line);
  const s = Math.max(TALL.W / w, TALL.H / tall, f.s);
  const tx = clamp(f.at[0] - f.focus[0] * s, TALL.W - w * s, 0);
  const ty = clamp(f.at[1] - f.focus[1] * s, TALL.H - (top + tall) * s, -top * s);
  return cut([(z[0] - tx) / s, (z[1] - ty) / s, (z[2] - z[0]) / s, (z[3] - z[1]) / s], [0, 0, w, h]) ?? [0, 0, w, h];
};
const join = (a: Box, b: Box): Box => {
  const [x, y] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  return [x, y, Math.max(a[0] + a[2], b[0] + b[2]) - x, Math.max(a[1] + a[3], b[1] + b[3]) - y];
};
/** How much of the free place a whole screen fills: a laptop with its keys under it, a monitor or paper with air round it. */
const [LAPTOP, MONITOR] = [0.92, 0.88];
/** Photographs of a whole city, a tower, a hall: seen from as far as they allow. */
const FAR = /tower|city|building|highway|aisle|crowd|queue/;
/** Where on the photograph a light or a message starts and lands. */
const ends = (shot: PlannedShot): [number, number][] =>
  shot.acts
    .filter((a) => a.act === 'signal' || a.act === 'send')
    .flatMap((a) => [a.from, a.to])
    .map((v) => (typeof v === 'string' ? plateOf(shot.plate).points[v] : v))
    .filter((p): p is [number, number] => Array.isArray(p) && typeof p[0] === 'number');
/** What the shot shows, what of it has to be read, whether it is drawn live (it stays sharp), and how much air it wants. */
const about = (
  shot: PlannedShot,
  crop: Crop,
  parts: Parts,
  line?: string,
): {thing: Box; heart: Box | null; live: boolean; fill: number; two?: boolean} => {
  if (typeof crop === 'object' && crop.above) return about(shot, crop.above, parts, line);
  // a parcel is about its printed label: all of it, whatever piece of the box the upright picture showed
  const sticker =
    shot.use === 'parcel' || shot.use === 'next'
      ? ['label', 'parcelLabel'].find((k) => plateOf(shot.plate).paper[k])
      : undefined;
  if (sticker) return {thing: bounds(paperOf(shot.plate, sticker)), heart: null, live: false, fill: 0.94};
  const kept = Array.isArray(shot.keep)
    ? shot.keep
    : typeof shot.keep === 'string' && shot.keep !== 'none' && shot.keep !== 'screen'
      ? partBox(shot, parts, shot.keep)
      : null;
  const bare = plateOf(shot.plate).core as Box | null | undefined;
  // a picture of people, a tower, a street: its heart is what the photograph's entry says (face and phone, the tower's head)
  const people = bare && !Object.keys(shot.screens).length ? bare : null;
  const least = Math.max(W / sizeOf(shot.plate)[0], H / photoBox(shot.plate)[3]);
  const fits = (b: Box | null): b is Box => !!b && b[3] * least <= 905;
  /** Too tall for the frame: its lower end, where the words hang. */
  const whole = (b: Box): Box => {
    const h = Math.min(b[3], 850 / least);
    return [b[0], b[1] + b[3] - h, b[2], h];
  };
  // what is kept of a person is never shown without the face; what a signal or a message starts from belongs to it too
  let heart =
    kept && people && fits(join(kept, people))
      ? join(kept, people)
      : (kept ??
        (people && (shot.keep === undefined || shot.keep === 'none') && (typeof crop === 'string' || crop.focus)
          ? people
          : null));
  if (people)
    for (const p of ends(shot)) {
      const more = join(heart ?? people, [p[0] - 30, p[1] - 30, 60, 60]);
      if (fits(more)) heart = more;
    }
  // the last message of a talk is read with the ones before it
  if (shot.keep === 'last' && parts.talk && fits(partBox(shot, parts, 'talk'))) heart = partBox(shot, parts, 'talk');
  const matters = heart ?? (line ? partBox(shot, parts, line) : null);
  if (typeof crop === 'object' && crop.part)
    return {thing: partBox(shot, parts, crop.part) ?? subjectOf(shot), heart: kept, live: true, fill: 0.94};
  if (typeof crop === 'object' && crop.box) return {thing: crop.box, heart: null, live: false, fill: 0.94};
  const lying = shot.use === 'laptop' ? LAPTOP : MONITOR;
  if (crop === 'line' && line && partBox(shot, parts, line))
    return {thing: partBox(shot, parts, line)!, heart: null, live: true, fill: 0.9};
  const seen = upright(shot, crop, parts, line);
  const lit = Object.keys(shot.screens).length > 0;
  const lone = lit ? Object.values(plateOf(shot.plate).screens) : [];
  const screen = lone.length === 1 ? bounds(lone[0]!.quad) : null;
  // the picture under the screen (the boxes in the rack, the keys): then the screen's lines do not count
  const off =
    screen !== null &&
    (!shot.keep || shot.keep === 'none') &&
    !(matters && area(cut(seen, matters)) > 0.5 * area(matters)) &&
    (cut(seen, screen)?.[3] ?? 0) < 0.4 * screen[3];
  const line2 = off ? null : matters;
  const subject = off
    ? plateOf(shot.plate).subject && area(cut(seen, plateOf(shot.plate).subject!)) > 0.5 * area(seen)
      ? plateOf(shot.plate).subject!
      : seen
    : lone.length === 1
      ? bounds(lone[0]!.quad)
      : (() => {
          // two laptops: the ones that the upright picture showed
          const shown = lone.map((x) => bounds(x.quad)).filter((b) => area(cut(b, seen)) > 0.6 * area(b));
          return shown.length ? shown.reduce(join) : subjectOf(shot);
        })();
  // paper that is printed on is as sharp as a screen
  const printed = (shot.labels ?? Object.keys(shot.print))
    .filter((k) => plateOf(shot.plate).paper[k])
    .map((k) => bounds(paperOf(shot.plate, k)));
  const own = !off && (lit || plateOf(shot.plate).subject) ? cut(seen, subject) : null;
  let thing = own && area(own) > 0.3 * area(subject) ? (area(own) > 0.8 * area(subject) ? subject : own) : seen;
  // a label that the upright picture showed in part is shown whole, and the line that matters always belongs to the thing
  for (const b of printed) if (area(cut(b, seen)) > 0.25 * area(b)) thing = join(thing, b);
  if (lit && line2) thing = join(thing, line2);
  // a landscape screen has room in a landscape frame: its lines are never cut at the sides, and most of it is all of it
  if (lit && !off && own && subject[2] > subject[3]) {
    if (own[3] > 0.55 * subject[3]) thing = subject;
    else if (own[2] > 0.5 * subject[2]) thing = [subject[0], thing[1], subject[2], thing[3]];
  }
  const read = printed
    .filter((b) => area(cut(b, seen)) > 0.25 * area(b))
    .reduce<Box | null>((a, b) => (a ? join(a, b) : b), null);
  // two labels, such as a lock and its tag: both are read, never one of them under the caption
  const two = printed.length === 2;
  const fill =
    crop === 'wide'
      ? 0.62
      : crop === 'mid'
        ? 0.8
        : own && lit && subject[2] > subject[3]
          ? lying
          : own || printed.length
            ? MONITOR
            : 0.8;
  return {
    thing,
    heart: line2 && read && !lit ? whole(join(line2, read)) : (line2 ?? (read && two && !lit ? whole(read) : read)),
    two: two && !lit,
    live: lit,
    fill,
  };
};
/** Print or a person that covers most of the thing itself (letters over a whole padlock) says nothing about the place: it belongs to the thing, so a face or a phone in a raised hand is never left out. */
const settled = <T extends {thing: Box; heart: Box | null; live: boolean; two?: boolean}>(a: T): T =>
  a.heart && !a.live && !a.two && area(a.heart) > 0.4 * area(a.thing)
    ? {...a, thing: join(a.thing, a.heart), heart: null}
    : a;
/** Share of a box (plate px) that is seen under a camera, clear of the caption and of the presenter. */
const seenOf = (b: Box, s: number, tx: number, ty: number, blocked: Zone[]): number => {
  const [x0, y0, x1, y1] = [b[0] * s + tx, b[1] * s + ty, (b[0] + b[2]) * s + tx, (b[1] + b[3]) * s + ty];
  const all = (x1 - x0) * (y1 - y0);
  let free =
    Math.max(0, Math.min(W - 24, x1) - Math.max(24, x0)) * Math.max(0, Math.min(CAPTION[1] - 6, y1) - Math.max(20, y0));
  // lines begin at the left: covering their beginning is worse
  for (const z of blocked)
    free -=
      (z[0] < W / 4 ? 2 : 1) *
      Math.max(0, Math.min(z[2], x1) - Math.max(z[0], x0)) *
      Math.max(0, Math.min(z[3], CAPTION[1], y1) - Math.max(z[1], y0));
  return free / all;
};
/** Lines somebody reads: one-line parts of the screens and print on paper, plate px. */
const textsOf = (shot: PlannedShot, parts: Parts): Box[] => textsWith(shot, parts).map(([, b]) => b);
const textsWith = (shot: PlannedShot, parts: Parts): [string, Box][] => {
  const least = Math.max(W / sizeOf(shot.plate)[0], H / photoBox(shot.plate)[3]);
  const lines = Object.entries(parts)
    .filter(([name, p]) => {
      const data = shot.screens[p.screen];
      return (
        data &&
        SCREENS[data.app] &&
        !/(^|\.)(all|rows|panels|signal|talk|board|servers|bottom|header|bar|top)$/.test(name) &&
        p.rect.w > 0 &&
        p.rect.h > 0
      );
    })
    .map(([name]): [string, Box] => [name, partBox(shot, parts, name)!])
    .filter(([, b]) => b[3] * least < 400); // a whole card or page: its edge may lie outside
  // what stands over the first of them (an app's bar, a page's title) is text as well
  const tops = Object.entries(plateOf(shot.plate).screens)
    .filter(([id]) => shot.screens[id])
    .flatMap(([id, sc]) => {
      const [cw, ch] = sc.canvas;
      const first = Math.min(
        ...Object.entries(parts)
          .filter(
            ([n, p]) => p.screen === id && !/(^|\.)(all|signal|board|talk|panels|header|top)$/.test(n) && p.rect.h > 0,
          )
          .map(([, p]) => p.rect.y),
        ch,
      );
      const skip = ((plateOf(shot.plate).cut ?? 0) * cw) / 1200;
      if (first === ch) return [];
      // an upright phone: clock and signs, then the app's head; a lying screen: one bar. Then a title right above the first part
      const bars =
        ch > 1.2 * cw
          ? [
              [0.03, 0.08],
              [0.13, 0.15],
            ].map(([y, h]) => [y! * cw, h! * cw])
          : [[0.013 * ch, 0.123 * ch]];
      const low = bars[bars.length - 1]![0]! + bars[bars.length - 1]![1]!;
      const row = 0.12 * Math.min(ch, cw);
      const all = Object.entries(parts).find(([n, p]) => p.screen === id && /(^|\.)all$/.test(n))?.[1].rect;
      const last = Math.max(
        ...Object.entries(parts)
          .filter(([n, p]) => p.screen === id && !/(^|\.)(all|signal|board|panels)$/.test(n))
          .map(([, p]) => p.rect.y + p.rect.h),
      );
      const foot = all && all.y + all.h - last > 0.05 * ch ? [{y: last, h: all.y + all.h - last}] : [];
      return [
        ...bars.filter(([y, h]) => first > y! + 0.8 * h!).map(([y, h]) => ({y: skip + y!, h: h!})),
        ...(first > low + 0.75 * row && first < low + 2.2 * row
          ? [{y: Math.max(low + 0.02 * ch, first - row), h: 0.9 * row}]
          : []),
        // what stands under the last part of a whole drawing: its note
        ...foot,
        // the small time under the last message of a phone's talk
        ...(shot.screens[id]!.app === 'messages' &&
        !(shot.screens[id] as {keyboard?: boolean}).keyboard &&
        parts.last?.screen === id &&
        parts.last.rect.h > 0
          ? [{y: parts.last.rect.y + parts.last.rect.h + 0.017 * cw, h: 0.066 * cw}]
          : []),
      ].map(({y, h}, i): [string, Box] => [
        i < bars.length ? 'bar' : 'more',
        bounds(screenRect(shot.plate, {x: 0.05 * cw, y, w: 0.6 * cw, h}, id)),
      ]);
    });
  const prints = [
    ...(shot.extra.lines ? Object.keys(plateOf(shot.plate).paper) : []),
    ...(shot.use === 'terminal' ? [] : (shot.labels ?? Object.keys(shot.print))),
  ]
    .filter((k) => plateOf(shot.plate).paper[k])
    .map((k) => {
      const [x, y, w, h] = bounds(paperOf(shot.plate, k));
      const e = shot.extra.lines ? 0.02 : 0.12;
      return [k, [x + e * w, y + e * h, (1 - 2 * e) * w, (1 - e - 0.02) * h]] as [string, Box];
    });
  // tags that fall hang elsewhere afterwards: both places count
  const fallen = shot.acts.some((a) => a.act === 'snap')
    ? prints
        .filter(([k]) => plateOf(shot.plate).paper[`${k}Out`])
        .map(([k]) => [`${k}Out`, bounds(paperOf(shot.plate, `${k}Out`))] as [string, Box])
    : [];
  return [...lines, ...tops, ...prints, ...fallen];
};
/** What is wrong with the lines in a view: cut by the upper edge or a side, under the caption, behind the presenter. */
const faultsOf = (
  texts: Box[],
  s: number,
  tx: number,
  ty: number,
  blocked: Zone[],
): {cut: boolean; under: boolean; behind: boolean} => {
  const out = {cut: false, under: false, behind: false};
  for (const b of texts) {
    const [x0, y0, x1, y1] = [b[0] * s + tx, b[1] * s + ty, (b[0] + b[2]) * s + tx, (b[1] + b[3]) * s + ty];
    if (y1 < 5 || y0 > H - 12 || x1 < 12 || x0 > W - 12) continue;
    if (y0 < -4 && y1 > 5) out.cut = true;
    if ((x0 < -4 && x1 > 60) || (x1 > W + 4 && x0 < W - 20)) out.cut = true;
    const mid = W / 2;
    if (
      Math.min(y1, CAPTION[3] - 6) - Math.max(y0, CAPTION[1] - 4) > 6 &&
      Math.min(x1, mid + 460) - Math.max(x0, mid - 460) > 30
    )
      out.under = true;
    for (const z of blocked)
      if (
        Math.max(0, Math.min(z[2], x1) - Math.max(z[0], x0)) * Math.max(0, Math.min(z[3], y1) - Math.max(z[1], y0)) >
        0.1 * (x1 - x0) * (y1 - y0)
      )
        out.behind = true;
  }
  return out;
};
/** The same at the shot's beginning and where its slow move has taken it. */
const faults = (shot: PlannedShot, texts: Box[], s: number, tx: number, ty: number, zone: Zone, blocked: Zone[]) => {
  const a = faultsOf(texts, s, tx, ty, blocked);
  const k =
    shot.move === 'in'
      ? shot.moment
        ? 1.02
        : 1 + 0.018 * Math.min(2.5, (shot.to - shot.zero) / 30)
      : shot.move === 'out'
        ? 1.045
        : 1;
  if (k === 1) return a;
  const [x, y] = [(zone[0] + zone[2]) / 2, (zone[1] + zone[3]) / 2];
  const b = faultsOf(texts, s * k, x - (x - tx) * k, y - (y - ty) * k, blocked);
  return {cut: a.cut || b.cut, under: a.under || b.under, behind: a.behind || b.behind};
};
export type View = WideView & {
  score: number;
  /** Shares that are seen, for the plan's report. */ heart: number | null;
  thing: number;
  cut: boolean;
  under: boolean;
  behind: boolean;
  /** A line had to be left out above the frame. */ out?: boolean;
};
/** `s`: exactly this scale (as far as the photograph covers the frame), for the camera that goes on from another view. */
export function wideView(
  shot: PlannedShot,
  crop: Crop,
  zone: Zone,
  parts: Parts,
  line: string | undefined,
  fixed?: number,
): View {
  const [w] = sizeOf(shot.plate);
  const [, top, , tall] = photoBox(shot.plate);
  const stand = plateOf(shot.plate).wide?.stand;
  if (stand) {
    const [x, y, sw, sh] = stand;
    const last = zone === END;
    return {
      s: (last ? 860 : 896) / sh,
      focus: [x + sw / 2, y + sh],
      at: [
        last ? STAND.end : shot.moment ? STAND.presenter : Number(shot.extra.stand ?? STAND.alone),
        last ? 928 : 940,
      ],
      score: 4,
      heart: 1,
      thing: 1,
      cut: false,
      under: false,
      behind: false,
    };
  }
  const {thing, heart, live, fill} = settled(about(shot, crop, parts, line));
  const end = zone === END;
  const side: Side | null = zone === BESIDE.left || end ? 'left' : zone === BESIDE.right ? 'right' : null;
  const blocked = side ? covers(side) : [];
  const texts = textsOf(shot, parts);
  const label = shot.use === 'parcel' || shot.use === 'next';
  const [zw, zh] = [zone[2] - zone[0], zone[3] - zone[1]];
  const min = Math.max(W / w, H / tall) * 1.002;
  const far = !live && !side && crop !== 'line' && typeof crop === 'string' && FAR.test(shot.plate);
  const max = Math.max(min, live ? 2.3 : 1.7);
  // one line that counts is large enough to be read from a sofa, as long as it keeps its width in the frame
  const lone = live && heart && heart[2] > 4 * heart[3] ? Math.min(56 / heart[3], (0.9 * zw) / heart[2]) : 0;
  const base = clamp(Math.max(lone, fill * Math.min(zw / thing[2], zh / thing[3])), min, max);
  const start = end || far ? min : base;
  const screen =
    live && Object.keys(plateOf(shot.plate).screens).length === 1
      ? bounds(Object.values(plateOf(shot.plate).screens)[0]!.quad)
      : null;
  let best = null as View | null;
  const scales = fixed
    ? [Math.max(min, fixed)]
    : (end || far
        ? [1]
        : [...(side ? [1, 1.08, 1.16, 1.26, 1.36, 1.5] : [1, 1.1, 1.2]), 0.92, 0.84, 0.76, 0.68, 0.6]
      ).map((g) => Math.max(min, Math.min(start * g, max)));
  // `out`: a second look when a line is still cut everywhere: that line wholly above the frame
  for (const out of [false, true])
    for (const s of out && !best!.cut ? [] : [...new Set(scales)]) {
      const grow = s / start;
      const place = (cx: number, cy: number) => {
        const tx = clamp((zone[0] + zone[2]) / 2 - cx * s, W - w * s, 0);
        const ty = clamp((zone[1] + zone[3]) / 2 - cy * s, H - (top + tall) * s, -top * s);
        return {tx, ty};
      };
      const mid = [thing[0] + thing[2] / 2, thing[1] + thing[3] / 2] as const;
      const spots: (readonly [number, number])[] = [mid];
      if (heart) spots.push([heart[0] + heart[2] / 2, heart[1] + heart[3] / 2], [mid[0], heart[1] + heart[3] / 2]);
      // taller than its place: its beginning first
      if (thing[3] * s > zh)
        spots.push(
          [mid[0], thing[1] + zh / 2 / s],
          ...(heart ? [[mid[0], Math.max(thing[1] + zh / 2 / s, heart[1] + heart[3] + 24 - zh / 2 / s)] as const] : []),
        );
      const first = thing[1] + zh / 2 / s;
      // a little higher or lower, where a line would be cut or lie under the caption: just under or over that line
      const rows = texts.flatMap((b) => [
        b[1] - 26 / s + zh / 2 / s,
        b[1] + b[3] + 30 / s + zh / 2 / s,
        ...(out ? [b[1] + b[3] + 48 / s + zh / 2 / s] : []),
        b[1] + b[3] + 10 / s - zh / 2 / s,
      ]);
      const centre = (heart ?? thing)[1] + (heart ?? thing)[3] / 2;
      spots.push(...rows.filter((y) => Math.abs(y - centre) * s < 640).map((y) => [mid[0], y] as const));
      // two screens: a little to the side, so that the lines of both are whole
      if (texts.length > 1) {
        const all = texts.reduce(join);
        if (all[2] * s < W - 80) spots.push([all[0] + all[2] / 2, mid[1]]);
      }
      for (const [cx, cy] of spots) {
        const {tx, ty} = place(cx, cy);
        const [a, b] = [heart ? seenOf(heart, s, tx, ty, blocked) : null, seenOf(thing, s, tx, ty, blocked)];
        const f = faults(shot, texts, s, tx, ty, zone, blocked);
        // the glass ends above the caption, so that the caption lies on the keys
        const glass = screen && screen[3] * s < 900 && (screen[1] + screen[3]) * s + ty > 926 ? 0.12 : 0;
        // the picture under a screen is not what counts, and what counts stands near the middle
        const glassLow =
          screen && cut(thing, screen) && screen[1] * s + ty < -20
            ? Math.max(0, 0.66 * H - ((screen[1] + screen[3]) * s + ty)) / H
            : 0;
        const box = (live && heart) || thing;
        const off = Math.max(0, Math.abs((box[1] + box[3] / 2) * s + ty - (zone[1] + zone[3]) / 2) / H - 0.12);
        const score =
          3 * (a ?? 0) +
          b -
          (grow > 1 ? 0.35 * (grow - 1) : 0.6 * (1 - grow)) +
          (!live && cy === first ? 0.15 : 0) -
          0.3 * (Number(f.cut) + Number(f.under) + Number(f.behind)) -
          glass -
          1.5 * glassLow -
          0.5 * off;
        if (!best || score > best.score + 0.01)
          best = {
            s,
            focus: [cx, cy],
            at: [cx * s + tx, cy * s + ty],
            score,
            heart: a,
            thing: b,
            ...f,
            ...(out ? {out} : {}),
          };
      }
    }
  const v = best!;
  if (label) {
    // the whole label stands over the caption
    const ty = clamp(918 - (thing[1] + thing[3]) * v.s, H - (top + tall) * v.s, -top * v.s);
    v.at = [v.at[0], v.focus[1] * v.s + ty];
  } else if (shot.use === 'chapter' && thing[3] * v.s > zh) {
    // too tall: its upper end is whole
    const ty = clamp(48 - thing[1] * v.s, H - (top + tall) * v.s, -top * v.s);
    v.at = [v.at[0], v.focus[1] * v.s + ty];
  }
  // still taller than its place, and nothing special to stand on: a slow tilt over it
  const over = thing[3] * v.s - zh;
  // no tilt while the presenter is there (they and the picture would move against each other), nor under a title
  if (!heart && !live && over > 60 && !side && !label && shot.use !== 'chapter') v.tilt = Math.min(over, 170);
  return v;
}
/** Px the picture stands lower than its middle at time t of a tilt: 90 px a second at most. */
export const tiltOf = (v: {tilt?: number}, t: number): number =>
  v.tilt ? v.tilt / 2 - v.tilt * easeInOut(clamp((t - 0.15) / Math.max(1.6, v.tilt / 90))) : 0;
/** The view the plan has for this framing, if it was made for it. */
export const readyView = (shot: PlannedShot, crop: Crop): WideView | undefined =>
  shot.view && (shot.view.crop === undefined || JSON.stringify(shot.view.crop) === JSON.stringify(crop))
    ? shot.view
    : undefined;

/** The moment of the last picture, where YouTube lays its end screen on the right. */
export const isEnd = (plan: Plan, id: string): boolean =>
  plan.moments.some((m) => m.id === id && (m as {end?: boolean}).end);
/** Where a shot's thing may stand: the whole subject area, beside the presenter, or the end's. */
export const wideZone = (plan: Plan, moment: string | null): Zone =>
  moment === null ? SUBJECT : isEnd(plan, moment) ? END : BESIDE[sideOf(plan, moment)];
/** A shot's framing in the wide film as the rule makes it, with what it shows and what is wrong with it. */
export const viewOf = (plan: Plan, x: PlannedShot, zone = wideZone(plan, x.moment), fixed?: number): View => {
  const acts = actsOf(x.acts);
  return {...wideView(x, x.crop, zone, partsOf(x, acts), lineOf(x, acts), fixed), crop: x.crop};
};
/** Where the presenter stands in a moment. settleWide writes it down; a plan without it: the right side. */
export const sideOf = (plan: Plan, id: string): Side =>
  isEnd(plan, id) ? 'left' : (plan.moments.find((x) => x.id === id)?.side ?? 'right');
/** The side on which they cover less of what the moment's shots are about; the right one when it is nearly the same. */
const freeSide = (plan: Plan, id: string): Side => {
  const shots = plan.shots.filter((x) => x.moment === id);
  // a person in the photograph is not stood in front of: the presenter goes to the photograph's free side
  // the photographed hand comes from the right: beside the presenter it would grow out of their shoulder
  const hand = (x: PlannedShot, side: Side) =>
    side === 'right' &&
    x.use === 'phone' &&
    !!plateOf(x.plate).pieces.hand &&
    x.acts.some((a) => ['press', 'pick', 'send'].includes(a.act))
      ? 1
      : 0;
  const over = (x: PlannedShot, side: Side) => {
    const c = Object.keys(x.screens).length ? null : (plateOf(x.plate).core as Box | null | undefined);
    return c && (side === 'right') === c[0] + c[2] / 2 > 0.5 * sizeOf(x.plate)[0] && plateOf(x.plate).points.face
      ? 0.5
      : 0;
  };
  const sum = (side: Side) =>
    shots.reduce(
      (n, x) => n + (x.to - x.from) * (viewOf(plan, x, BESIDE[side]).score - over(x, side) - hand(x, side)),
      0,
    );
  return sum('left') > sum('right') + 0.08 * shots.reduce((n, x) => n + x.to - x.from, 0) ? 'left' : 'right';
};

const sameThing = (a: PlannedShot | undefined, b: PlannedShot) => a?.plate === b.plate;
/** Another photograph for a shot and the closer shots that go on from it. */
const change = (shots: PlannedShot[], i: number, plate: string) => {
  const crop = (c: Crop): Crop => (c && typeof c === 'object' && !c.part ? 'screen' : c);
  const was = shots[i]!.plate;
  for (let j = i; shots[j] && shots[j]!.plate === was && (j === i || shots[j]!.enter === 'closer'); j++)
    Object.assign(shots[j]!, {
      plate,
      crop: crop(shots[j]!.crop),
      ...(shots[j]!.before ? {before: crop(shots[j]!.before!)} : {}),
    });
};
/** Points of the photograph the shot's actions name. */
const named = (x: PlannedShot) =>
  x.acts.flatMap((a) => [a.from, a.to, a.spot, a.path]).filter((v): v is string => typeof v === 'string');

/** Too much for the photograph that the screen fills: something is cut, or a whole page is not seen whole. */
const tight = (v: View, crop: Crop) =>
  (v.heart ?? 1) <= 0.95 ||
  v.cut ||
  v.under ||
  !!v.out ||
  ((crop === 'screen' || crop === 'line') && v.thing < 0.85) ||
  (typeof crop === 'object' && !!crop.part && v.thing < 0.95);
export type Fix = Record<
  string,
  Partial<Pick<PlannedShot, 'use' | 'plate' | 'screens' | 'print' | 'crop' | 'move' | 'keep' | 'enter' | 'extra'>> & {
    view?: WideView;
    side?: Side;
    /** false: the camera does not lean to another framing in it. */ lean?: false;
    /** Other arguments for its actions, by name and in order: {"tag": [{"side": "left"}]}. */ acts?: Record<
      string,
      Record<string, unknown>[]
    >;
    /** false: no crossing begins here; or its edge, parts, words and tone (core/crossing.ts). */ cross?: CrossFix;
  }
>;
/**
 * Makes a merged plan of a wide film ready to be drawn; call it once, last, when shots, moments and frames are final.
 * `fix`: by shot id what a person chose instead (plate, crop, view, ...), or by moment id {"side": "left"}. `cross` is read before, by crossDay.
 */
export function settleWide(plan: Plan, photos: Photos, fix: Fix = {}): Plan {
  setStage('wide');
  setPhotos(photos);
  setLook({gold: plan.gold, ...(plan.clock ? {clock: plan.clock} : {})}); // texts are measured with their gold value
  const {shots} = plan;
  const has = (name: string) => !!photos.plates[name];
  for (const [id, f] of Object.entries(fix)) {
    const x = shots.find((y) => y.id === id);
    const m = plan.moments.find((y) => y.id === id);
    if (!x && !m) plan.problems.push(`fix: there is no shot or moment "${id}"`);
    if (m && f.side) m.side = f.side;
    if (x) {
      const {view: _v, side: _s, cross: _c, lean, acts, ...rest} = f;
      Object.assign(x, rest);
      for (const [name, list] of Object.entries(acts ?? {}))
        x.acts.filter((a) => a.act === name).forEach((a, i) => Object.assign(a, list[i] ?? {}));
      if (lean === false) x.acts = x.acts.filter((a) => a.act !== 'lean');
    }
  }
  shots.forEach((x, i) => {
    if (x.enter === 'closer') return;
    const near = [shots[i - 1]?.plate, shots[i + 1]?.plate];
    // small photographs (1024 px) have a larger sister with the same places in it
    const sister = x.plate.replace(/_2$/, '');
    if (
      sister !== x.plate &&
      has(sister) &&
      !Object.keys(x.screens).length &&
      !near.includes(sister) &&
      named(x).every((n) => photos.plates[sister]!.points[n]) &&
      !fix[x.id]?.plate
    )
      change(shots, i, sister);
    // a laptop that fills its photograph leaves the presenter no room, and a full page is cut: the same laptop from further away
    // the same laptop again within six seconds: from further away (hands and desk in turn)
    if (
      x.plate === 'hands' &&
      !x.moment &&
      x.crop === 'screen' &&
      shots[i + 1]?.enter !== 'closer' &&
      !fix[x.id] &&
      !near.includes('desk') &&
      !shots[i + 1]?.moment &&
      has('desk') &&
      shots.slice(0, i).some((y) => y.plate === 'hands' && x.from - y.to < 180)
    )
      x.plate = 'desk';
    if (x.plate === 'screen' && !fix[x.id]?.plate && (x.moment || tight(viewOf(plan, x), x.crop)))
      change(shots, i, ['hands', 'desk'].find((n) => !near.includes(n)) ?? 'hands');
  });
  lastPicture(plan, has);
  // a phone is seen whole in a room the first time in a scene, three seconds at most, not again for 15: its two rooms in turn
  const seen = new Set<string>();
  let rooms = 0;
  let last = -Infinity;
  shots.forEach((x, i) => {
    if (x.cross && x.cross.other.use === 'phone') seen.add(x.scene);
    const room = [`${x.plate}@room`, `${x.plate}@street`][rooms % 2]!;
    if (!has(room) || x.enter === 'closer') return;
    // whole in a room its letters are small: only for one large thing (a clock, a guess, the channel) or one single message
    const main = x.screens.main as {app: string; talk?: unknown[]} | undefined;
    const large =
      !!main &&
      (['clock', 'channel', 'guess', 'wave'].includes(main.app) ||
        (main.app === 'messages' && (main.talk?.length ?? 0) <= 1));
    if (large && !seen.has(x.scene) && !x.moment && x.from - last >= 450 && x.to - x.from <= 90 && !fix[x.id]?.plate) {
      const next = shots[i + 1];
      x.plate = room;
      rooms++;
      last = x.to;
      if (next?.enter === 'closer') {
        next.enter = 'cut';
        delete next.before;
      }
    }
    seen.add(x.scene);
  });
  for (const m of plan.moments) m.side = isEnd(plan, m.id) ? 'left' : (m.side ?? freeSide(plan, m.id));
  shots.forEach((x, i) => {
    const prev = shots[i - 1];
    const given = fix[x.id]?.view;
    delete x.viewFrom;
    const v = viewOf(plan, x);
    const on = x.enter === 'closer' && sameThing(prev, x) && prev!.moment === x.moment ? prev!.view : undefined;
    let view: WideView = given ?? v;
    if (on && !given) {
      const now = seenIn(plan, x, on);
      const closer = v.s > on.s * 1.16 ? viewOf(plan, x, undefined, on.s * 1.16) : v;
      // all of it was there, and it gets no larger or would lose a line: the camera stays
      const well =
        now.share >= 0.97 && !now.fault && (closer.s <= on.s * 1.04 || closer.cut || closer.under || closer.behind);
      view = well ? on : closer;
    }
    if (on) x.viewFrom = on;
    const {s, focus, at, tilt} = view;
    x.view = {s, focus, at, ...(tilt ? {tilt} : {}), crop: x.crop};
    if (x.cross) {
      const [left, right] = [x.cross.edge - CROSSING.gap / 2, FULL_W - x.cross.edge - CROSSING.gap / 2];
      x.cross.view = paneView({...x, crop: 'screen', keep: 'none'}, left);
      x.cross.other.view = paneView(x.cross.other, right);
    }
  });
  // a caption never lies on the presenter: as far to the free side as it needs
  for (const c of plan.cards) {
    const m = plan.moments.find((y) => Math.min(c.to, y.to) - Math.max(c.from, y.from) > 2);
    if (!m) continue;
    const half = c.tokens.reduce((n, t) => n + t.width + 2 * PAD * c.size, 0) / 2;
    const [a, b] = LINE_BESIDE[sideOf(plan, m.id)];
    const mid = Math.round(clamp(FULL_W / 2, Math.min(a + half, (a + b) / 2), Math.max(b - half, (a + b) / 2)));
    if (mid !== FULL_W / 2) c.mid = mid;
  }
  return plan;
}
/** A whole machine in a pane of width w. */
const paneView = (x: PlannedShot, w: number): WideView => {
  paneStage(w);
  const {s, focus, at} = wideView(x, 'screen', paneZone(w), partsOf(x, actsOf(x.acts)), undefined);
  paneStage(null);
  return {s, focus, at, crop: 'screen', pane: true};
};
/** The last picture: the phone whole in a calm room; the finger comes once and is gone (shots/phone.tsx). */
const lastPicture = (plan: Plan, has: (name: string) => boolean) => {
  for (const x of plan.shots)
    if (x.moment && isEnd(plan, x.moment) && has(`${x.plate}@end`)) {
      Object.assign(x, {plate: `${x.plate}@end`, crop: 'screen', move: 'in'});
      delete x.before;
    }
};
/** How much of what a shot is about is seen in a view, and whether one of its lines is cut or covered there. */
export const seenIn = (
  plan: Plan,
  x: PlannedShot,
  v: WideView,
): {
  share: number;
  thing: number;
  heart: number | null;
  cut: boolean;
  under: boolean;
  behind: boolean;
  fault: boolean;
} => {
  const acts = actsOf(x.acts);
  const parts = partsOf(x, acts);
  const side = x.moment ? sideOf(plan, x.moment) : null;
  const blocked = side ? covers(side) : [];
  const [tx, ty] = [v.at[0] - v.focus[0] * v.s, v.at[1] - v.focus[1] * v.s];
  if (plateOf(x.plate).wide?.stand)
    return {share: 1, thing: 1, heart: 1, cut: false, under: false, behind: false, fault: false};
  const {thing, heart} = settled(about(x, x.crop, parts, lineOf(x, acts)));
  const [a, b] = [heart ? seenOf(heart, v.s, tx, ty, blocked) : null, seenOf(thing, v.s, tx, ty, blocked)];
  const f = faults(x, textsOf(x, parts), v.s, tx, ty, wideZone(plan, x.moment), blocked);
  return {share: a ?? b, thing: b, heart: a, ...f, fault: f.cut || f.under || f.behind};
};
/** The lines of a shot and where they stand on the stage, for `why`. */
export const textsIn = (plan: Plan, x: PlannedShot): [string, number[]][] => {
  const v = x.view ?? viewOf(plan, x);
  return textsWith(x, partsOf(x, actsOf(x.acts))).map(([n, b]) => [
    n,
    [
      (b[0] - v.focus[0]) * v.s + v.at[0],
      (b[1] - v.focus[1]) * v.s + v.at[1],
      (b[0] + b[2] - v.focus[0]) * v.s + v.at[0],
      (b[1] + b[3] - v.focus[1]) * v.s + v.at[1],
    ],
  ]);
};
/** The shots a person has to look at, in plain words: of a plan that is settled. */
export function doubtsOf(plan: Plan): {id: string; plate: string; why: string[]}[] {
  if (!WIDE) throw new Error('doubtsOf: settleWide first');
  return plan.shots.flatMap((x) => {
    if (x.use === 'dive' || x.use === 'chapter' || !x.view) return [];
    const {heart, thing, cut: sliced, under, behind} = seenIn(plan, x, x.view);
    const live = Object.keys(x.screens).length > 0;
    const why = [
      ...(x.view.s > 1.75 && !live && x.to - x.from > 45
        ? [`soft: enlarged ${x.view.s.toFixed(2)} times for ${((x.to - x.from) / 30).toFixed(1)} s`]
        : []),
      ...(heart !== null && heart < 0.95 ? [`only ${Math.round(100 * heart)}% of what matters is seen`] : []),
      ...(heart === null && thing < 0.6 && !x.view.tilt
        ? [`only ${Math.round(100 * thing)}% of the thing is seen`]
        : []),
      ...(sliced ? ['a line is cut by the edge'] : []),
      ...(under ? ['print or text under the caption'] : []),
      ...(behind ? ['text behind the presenter'] : []),
    ];
    return why.length ? [{id: x.id, plate: x.plate, why}] : [];
  });
}
