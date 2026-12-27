import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01} from '../../kit/anim';
import {makeCurve, type Point} from '../../kit/geometry';
import {unit} from '../../kit/seed';
import {textWidth} from '../../kit/text';
import {INDEX_LINE_HEIGHT} from '../../scenes/log/layout';
import {mix} from '../../templates/surfaces';
import {theme} from '../../theme';
import type {CommitMarkerProps, LaneNameProps, LogCellProps, LogMissProps, LogTapeProps, ReadPointerProps} from '../types';
import {handAlike, handInRoom, handSetting, type HandSetting} from './faces';
import {boilOf, drawn, handCurve, handDash} from './hand';
import {MarkInk, Words, cornerRadius, insideLoop, loopInset, loopReach, sheet, wordsReach} from './Writing';

/*
 * The log on the whiteboard. A lane's cells sit on a faint band of its colour, ringed with a thin marker; an empty
 * cell is a faint loop; an entry is written in ink on a dab of its colour highlighter and circled in its colour,
 * and a committed one is filled in green and written in white. An entry that is cut off is struck through in red,
 * a refused append and a lost copy are ringed in red, the commit marker is a green marker line with its name on a
 * dab of green, and a reader's pointer an inked caret over a dab of its colour. Everything is drawn inside the box
 * the scene hands it, nothing glows, swells, shakes or casts a shadow, and the strokes boil with the rest of the
 * board.
 */

const HEX = /^#[0-9a-f]{6}$/i;
/** `mix` for six-digit hex colours, as every colour of a look is; anything else is left as it is. */
const tone = (a: string, b: string, t: number): string => (HEX.test(a) && HEX.test(b) ? mix(a, b, t) : a);

type LoopStyle = {width: number; bow: number; jitter: number; overshoot: number; close: number};

/** The loop round an entry, and the thinner ones for an entry that nearly fills its cell. */
const ENTRY_LOOP: LoopStyle = {width: 2.4, bow: 0.6, jitter: 0.45, overshoot: 18, close: 0.4};
const THIN_LOOP: LoopStyle = {width: 1.8, bow: 0.35, jitter: 0.3, overshoot: 14, close: 0.2};
const HAIR_LOOP: LoopStyle = {width: 1.4, bow: 0.2, jitter: 0.2, overshoot: 12, close: 0.1};
/** The faint loop of an empty cell. */
const SLOT_LOOP: LoopStyle = {width: 1.6, bow: 0.5, jitter: 0.35, overshoot: 12, close: 0.3};
/** The red loop round a cell that turned an append away or lost a copy. */
const ALARM_LOOP: LoopStyle = {width: 3, bow: 0.8, jitter: 0.6, overshoot: 40, close: 0.6};
/** The thin loop round a lane's tape. */
const TAPE_LOOP: LoopStyle = {width: 1.6, bow: 0.3, jitter: 0.3, overshoot: 30, close: 0.2};

/** How much of an entry's colour is in its dab, and of a lane's colour in its band (more while the lane is lit). */
export const ENTRY_WASH = 0.2;
const TAPE_WASH = 0.06;
const TAPE_LIT_WASH = 0.16;
/** How strong the red over a cell that turned an append away is. */
const ALARM_WASH = 0.3;

/**
 * The first loop of `styles` whose ink, reaching in from the box's edge, keeps a pixel clear of a text `across` px
 * wide centred in a w x h box, whose ink reaches `reach` px above and below its middle line (`wordsReach`); null
 * when none does.
 */
export function loopAround(w: number, h: number, across: number, reach: number, styles: readonly LoopStyle[]): LoopStyle | null {
  const room = Math.min((w - across) / 2, h / 2 - reach);
  return styles.find((style) => loopReach(style) + 1 <= room) ?? null;
}

/** How the entries of a log are written: alike, at one size, or all as the layout measured them. */
export function entrySetting(text: string, size: number, texts: readonly string[]): HandSetting {
  return handAlike(text, size, 'mono', 700, texts);
}

/** How wide a text is set this way, with the letter spacing a text set as measured keeps. */
const widthOf = (text: string, set: HandSetting, tracking: number): number => textWidth(text, set.size, set.metrics) + (set.hand ? 0 : tracking * Math.max(0, Array.from(text).length - 1));

type Ink = {w: number; h: number; radius: number; seed: number; boil: number};

/** The dab and loop of an entry in its colour, drawn in as far as `drawnShare`. */
const EntryFace: React.FC<Ink & {color: string; loop: LoopStyle | null; corner: number; drawnShare: number; flash: number}> = ({w, h, radius, seed, boil, color, loop, corner, drawnShare, flash}) => {
  const ring = loop ? insideLoop(w, h, {...loop, seed, boil, radius: corner}) : null;
  return (
    <>
      <path d={sheet(w, h, seed, boil, radius)} fill={tone(theme.panel, color, ENTRY_WASH)} />
      {ring && loop ? <path d={ring.d} fill="none" stroke={color} strokeWidth={loop.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.75 + 0.25 * clamp01(flash)} {...drawn(ring, drawnShare)} /> : null}
    </>
  );
};

/** A committed entry: the cell filled in green, over whatever it was. */
const CommittedFace: React.FC<Ink & {share: number}> = ({w, h, radius, seed, boil, share}) =>
  share > 0.004 ? <path d={sheet(w, h, seed + 5, boil, radius)} fill={theme.ok} opacity={share} /> : null;

/**
 * A cell of a lane: a faint loop while it is empty; an entry written in ink on a dab of its colour and circled in
 * it, filled in green once it is committed; an entry that was cut off turning red and struck through as it goes;
 * and a red loop and wash over it when an append is turned away. Its number is written under it: in the
 * handwriting where the layout sets it at `TYPE.small` or more, else as the layout sets it.
 */
export const SketchLogCell: React.FC<LogCellProps> = ({box, radius, cell, type, texts, warn, number, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const {w, h} = box;
  const ink: Ink = {w, h, radius, seed, boil};
  const {entry, ghost} = cell;
  // Every entry of the scene is set alike, and circled alike: by a loop that clears the widest of them.
  const shown = entry ?? ghost;
  const set = shown ? entrySetting(shown.text, type.size, texts) : null;
  const widest = set ? Math.max(...[shown!.text, ...texts].map((text) => widthOf(text, set, type.tracking))) : 0;
  const reach = set ? wordsReach(set, [shown!.text, ...texts]) : 0;
  const loop = set ? loopAround(w, h, widest, reach, [ENTRY_LOOP, THIN_LOOP, HAIR_LOOP]) : null;
  const corner = loop ? cornerRadius(w, h, widest, reach, loop, radius) : radius;
  const tracking = set && !set.hand && type.tracking !== 0 ? type.tracking : undefined;
  const slot = insideLoop(w, h, {...SLOT_LOOP, seed: seed + 3, boil, radius});
  const empty = 1 - Math.max(entry ? clamp01(entry.appear * 1.6) : 0, ghost ? clamp01(1 - ghost.vanish) : 0);
  const alarm = warn > 0.02 ? loopAround(w, h, widest, reach, [ALARM_LOOP, THIN_LOOP, HAIR_LOOP]) : null;
  const words = (text: string, color: string): React.ReactNode => (set ? <Words text={text} cx={w / 2} cy={h / 2} set={set} color={color} tracking={tracking} /> : null);
  const numberSet = handInRoom(String(cell.index), number.size, w, 'mono', number.pointed ? 700 : 500);
  return (
    <>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{position: 'absolute', left: box.cx - w / 2, top: box.cy - h / 2}}>
        {/* The empty cell's faint loop, which gives way to whatever the cell comes to hold. */}
        {cell.appear > 0.002 && empty > 0.002 ? (
          <path d={slot.d} fill="none" stroke={theme.neutral} strokeWidth={SLOT_LOOP.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.45 * empty} {...drawn(slot, clamp01(cell.appear))} />
        ) : null}
        {ghost ? (
          // An entry that was cut off turns red, is struck through and fades away where it is.
          <g opacity={clamp01(1 - ghost.vanish)}>
            <EntryFace {...ink} color={tone(ghost.color, theme.fail, ghost.red)} loop={loop} corner={corner} drawnShare={1} flash={0} />
            <CommittedFace {...ink} share={ghost.committed * (1 - ghost.red)} />
            {words(ghost.text, theme.text)}
            {ghost.committed * (1 - ghost.red) > 0.004 ? <g opacity={ghost.committed * (1 - ghost.red)}>{words(ghost.text, theme.onColor)}</g> : null}
            {ghost.red > 0.01 && set ? <Strike w={w} h={h} across={widthOf(ghost.text, set, type.tracking)} seed={seed} boil={boil} share={ghost.red} /> : null}
          </g>
        ) : null}
        {entry ? (
          <g opacity={clamp01(entry.appear * 1.6)}>
            <EntryFace {...ink} color={entry.color} loop={loop} corner={corner} drawnShare={clamp01(entry.appear * 1.2)} flash={entry.flash} />
            <CommittedFace {...ink} share={entry.committed} />
            {warn > 0.02 ? <path d={sheet(w, h, seed + 9, boil, radius)} fill={theme.fail} opacity={ALARM_WASH * clamp01(warn)} /> : null}
            {words(entry.text, theme.text)}
            {entry.committed > 0.004 ? <g opacity={entry.committed}>{words(entry.text, theme.onColor)}</g> : null}
          </g>
        ) : warn > 0.02 ? (
          <path d={sheet(w, h, seed + 9, boil, radius)} fill={theme.fail} opacity={ALARM_WASH * clamp01(warn)} />
        ) : null}
        {alarm ? <AlarmLoop w={w} h={h} radius={cornerRadius(w, h, widest, reach, alarm, radius)} seed={seed + 11} boil={boil} style={alarm} share={warn} /> : null}
      </svg>
      <div
        style={{
          position: 'absolute',
          left: box.cx - w / 2,
          top: box.cy + h / 2 + number.offset,
          width: w,
          textAlign: 'center',
          fontFamily: numberSet.family,
          fontWeight: numberSet.weight,
          fontSize: numberSet.size,
          lineHeight: `${(number.size * INDEX_LINE_HEIGHT).toFixed(2)}px`,
          color: number.pointed ? number.color : theme.textDim,
          opacity: cell.appear * (number.pointed ? 1 : 0.8),
        }}
      >
        {cell.index}
      </div>
    </>
  );
};

/** How thick the red line through an entry that was cut off is, and how far past its words it runs. */
const STRIKE = 3;
const STRIKE_PAST = 6;

/**
 * A red line struck through the words of an entry `across` px wide, a little slanted, drawn in as far as `share`:
 * the entry stays readable as it goes. Its ink stays inside the cell.
 */
const Strike: React.FC<{w: number; h: number; across: number; seed: number; boil: number; share: number}> = ({w, h, across, seed, boil, share}) => {
  const edge = STRIKE / 2 + 2;
  const tilt = 1.5 + unit(seed, 31) * 1.5;
  const wobble = (index: number): number => (unit(seed + 23 * (boil + 1), index) * 2 - 1) * 0.6;
  const a = {x: Math.max(edge, (w - across) / 2 - STRIKE_PAST), y: h / 2 + tilt + wobble(1)};
  const b = {x: Math.min(w - edge, (w + across) / 2 + STRIKE_PAST), y: h / 2 - tilt + wobble(2)};
  const stroke = {d: handDash(a, b, 1.2), length: Math.hypot(b.x - a.x, b.y - a.y) * 1.02};
  return <path d={stroke.d} fill="none" stroke={theme.fail} strokeWidth={STRIKE} strokeLinecap="round" opacity={0.9} {...drawn(stroke, clamp01(share * 1.4))} />;
};

/** A red loop scribbled round a cell, drawn on quickly. */
const AlarmLoop: React.FC<{w: number; h: number; radius: number; seed: number; boil: number; style: LoopStyle; share: number}> = ({w, h, radius, seed, boil, style, share}) => {
  const ring = insideLoop(w, h, {...style, seed, boil, radius});
  return <path d={ring.d} fill="none" stroke={theme.fail} strokeWidth={style.width} strokeLinecap="round" strokeLinejoin="round" opacity={clamp01(share * 1.5)} {...drawn(ring, clamp01(share * 1.8))} />;
};

/** How large the cross on a cell whose copy was lost is, against the smaller side of the cell. */
const MISS_MARK = 0.62;

/** A cell whose copy was lost: washed and ringed in red, with a circled cross written in its middle. */
export const SketchLogMiss: React.FC<LogMissProps> = ({box, radius, strength, opacity, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const {w, h} = box;
  const shown = clamp01(strength * 1.6);
  const half = (Math.min(w, h) * MISS_MARK) / 2;
  const loop = loopAround(w, h, 2 * half, half, [ALARM_LOOP, THIN_LOOP, HAIR_LOOP]);
  const corner = loop ? cornerRadius(w, h, 2 * half, half, loop, radius) : radius;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{position: 'absolute', left: box.cx - w / 2, top: box.cy - h / 2, opacity: opacity * shown}}>
      <path d={sheet(w, h, seed + 9, boil, radius)} fill={theme.fail} opacity={ALARM_WASH} />
      {loop ? <AlarmLoop w={w} h={h} radius={corner} seed={seed + 11} boil={boil} style={loop} share={strength} /> : null}
      <g transform={`translate(${w / 2 - half}, ${h / 2 - half})`}>
        <MarkInk type="fail" half={half} shown={shown} color={theme.fail} ringWidth={3} arm={0.5} ink={{share: 0.2, least: 3}} seed={seed} boil={boil} />
      </g>
    </svg>
  );
};

/**
 * A lane's tape: a faint band of the lane's colour under its cells, ringed with a thin marker in the room the
 * cells leave at its edge. While the lane is highlighted the band and the ring take the highlight's colour.
 */
export const SketchLogTape: React.FC<LogTapeProps> = ({rect, pad, radius, color, glowColor, lit, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const {width: w, height: h} = rect;
  const on = clamp01(lit);
  const hue = on > 0.01 ? tone(color, glowColor, on) : color;
  // A loop only where its ink keeps out of the cells: along the sides by its reach, and in the corners by turning
  // no wider than the cells' own corners, whose radius is `radius` less `pad` (a corner may come out 1.3 times
  // as round as asked, see `handLoop`).
  const ring = loopReach(TAPE_LOOP) <= pad ? insideLoop(w, h, {...TAPE_LOOP, seed, boil, radius: (radius - loopInset(TAPE_LOOP)) / 1.3}) : null;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{position: 'absolute', left: rect.x, top: rect.y}}>
      <path d={sheet(w, h, seed, boil, radius)} fill={tone(theme.bg, hue, TAPE_WASH + (TAPE_LIT_WASH - TAPE_WASH) * on)} />
      {ring ? <path d={ring.d} fill="none" stroke={hue} strokeWidth={TAPE_LOOP.width} strokeLinecap="round" strokeLinejoin="round" opacity={0.45 + 0.55 * on} /> : null}
    </svg>
  );
};

/** The words on a dab of colour: as they were measured, or handwritten where that fits as measured. */
const Dab: React.FC<{w: number; h: number; text: string; fontSize: number; fill: string; seed: number; boil: number}> = ({w, h, text, fontSize, fill, seed, boil}) => (
  <>
    <path d={sheet(w, h, seed, boil, h / 2)} fill={fill} />
    <Words text={text} cx={w / 2} cy={h / 2} set={handSetting(text, fontSize, 'mono', 700)} color={theme.onColor} />
  </>
);

/** How much of its line's width the commit marker's stroke takes, so that its waver stays inside the line. */
const LINE_WAVER = 0.4;

/**
 * The commit marker: a green marker line drawn down through every lane inside the line the layout gives it, and
 * its name in white on a dab of green just above it. It does not glow or swell as it arrives.
 */
export const SketchCommitMarker: React.FC<CommitMarkerProps> = ({line, chip, text, fontSize, appear, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  const width = Math.max(1, line.width - 2 * LINE_WAVER - 0.4);
  const x = line.width / 2;
  // Its ends a little in from the ends of the line, as the path is written to a tenth of a pixel.
  const a: Point = {x, y: width / 2 + 0.1};
  const b: Point = {x, y: line.height - width / 2 - 0.1};
  const stroke = handCurve(makeCurve(a, {x, y: a.y + (b.y - a.y) / 3}, {x, y: a.y + ((b.y - a.y) * 2) / 3}, b), {seed, boil, bow: LINE_WAVER * 0.6, jitter: LINE_WAVER * 0.4});
  return (
    <div style={{position: 'absolute', inset: 0, opacity: clamp01(appear)}}>
      <svg width={line.width} height={line.height} viewBox={`0 0 ${line.width} ${line.height}`} style={{position: 'absolute', left: line.x, top: line.y}}>
        <path d={stroke.d} fill="none" stroke={theme.ok} strokeWidth={width} strokeLinecap="round" {...drawn(stroke, clamp01(appear * 1.25))} />
      </svg>
      <svg width={chip.width} height={chip.height} viewBox={`0 0 ${chip.width} ${chip.height}`} style={{position: 'absolute', left: chip.x, top: chip.y}}>
        <Dab w={chip.width} h={chip.height} text={text} fontSize={fontSize} fill={theme.ok} seed={seed} boil={boil} />
      </svg>
    </div>
  );
};

/** A reader's pointer: a caret inked in its colour pointing up at the cell, and its name in white on a dab of the same colour. */
export const SketchReadPointer: React.FC<ReadPointerProps> = ({tip, caret, chip, text, fontSize, color, opacity, seed}) => {
  const frame = useCurrentFrame();
  const boil = boilOf(frame);
  // The caret's corners, each a little off, all inside its box (2 x caret wide, caret tall).
  const off = (index: number): number => unit(seed + 41 * (boil + 1), index) * 0.8;
  const corners: Point[] = [
    {x: caret + (off(0) - 0.4), y: 0.6 + off(1)},
    {x: 2 * caret - 0.8 - off(2), y: caret - 0.5 - off(3)},
    {x: 0.8 + off(4), y: caret - 0.5 - off(5)},
  ];
  return (
    <div style={{position: 'absolute', left: 0, top: 0, width: 0, height: 0, opacity}}>
      <svg width={2 * caret} height={caret} viewBox={`0 0 ${2 * caret} ${caret}`} style={{position: 'absolute', left: tip.x - caret, top: tip.y}}>
        <path d={`M ${corners.map((p) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ')} Z`} fill={color} />
      </svg>
      <svg width={chip.w} height={chip.h} viewBox={`0 0 ${chip.w} ${chip.h}`} style={{position: 'absolute', left: chip.cx - chip.w / 2, top: tip.y + caret - 1}}>
        <Dab w={chip.w} h={chip.h} text={text} fontSize={fontSize} fill={color} seed={seed} boil={boil} />
      </svg>
    </div>
  );
};

/** The name on a lane's block without an icon. A lane that is down is already scribbled out by the box itself (the sketch `CardShell`). */
export const SketchLaneName: React.FC<LaneNameProps> = ({children}) => <div style={{position: 'relative'}}>{children}</div>;
