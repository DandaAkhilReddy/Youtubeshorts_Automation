import React from 'react';
import {useCurrentFrame} from 'remotion';
import {useOnPhoto} from '../../kit/surface';
import {clamp01} from '../../kit/anim';
import type {Box} from '../../kit/geometry';
import {canDraw, fitFontSize} from '../../kit/text';
import {GROUP_TITLE_SPACING, groupTitleBox} from '../../scenes/diagram/layout';
import {TYPE, hexToRgba, theme, dimTo} from '../../theme';
import type {GroupFrameProps} from '../types';
import {HAND_LEAST} from './faces';
import {boilOf, handLoop, revealPattern} from './hand';
import {tone} from './marker';

/** Largest size of the handwritten title. */
const TITLE_MAX = 30;

/** How a group's title is set: in the handwriting, or as the layout measured it. */
export type GroupTitleSetting = {fontFamily: string; fontWeight: number; fontSize: number; letterSpacing: number; textTransform: 'none' | 'uppercase'};

/**
 * The title of a group, in the room the layout gives it (`groupTitleBox`, measured as capitals of the technical
 * font). It is handwritten when the handwriting fits that room at `TYPE.small` or more. A title in capitals, such
 * as "AWS", is wider in the handwriting than in the technical font and would come out smaller than anything else
 * on the board; it is written as the layout measured it instead: technical capitals at `TYPE.small`, spaced as
 * measured, which fill the room exactly.
 */
export function sketchGroupTitle(frame: Box, label: string, pad = 0): GroupTitleSetting {
  const room = groupTitleBox(frame, label).w - 2 * pad;
  const face = theme.display;
  const size = face && canDraw(label, face.metrics) ? fitFontSize(label, room, TITLE_MAX, face.metrics) : 0;
  if (face && size >= HAND_LEAST) return {fontFamily: face.family, fontWeight: face.weight, fontSize: size, letterSpacing: 0, textTransform: 'none'};
  return {fontFamily: theme.fontMono, fontWeight: 700, fontSize: TYPE.small, letterSpacing: GROUP_TITLE_SPACING, textTransform: 'uppercase'};
}

/**
 * How far inside the ends of its tab a group's title is written, as a share of the title's height, in a look that
 * fills its pictures: room the handwriting leaves when it is written a little smaller, never below `HAND_LEAST`.
 */
export const TAB_PAD = 0.35;

/** Where a group's title tab is drawn and how its title is set in it: exactly the room the layout gives the title. */
export function groupTab(frame: Box, label: string): {box: Box; setting: GroupTitleSetting; padded: boolean} {
  const box = groupTitleBox(frame, label);
  const padded = sketchGroupTitle(frame, label, TAB_PAD * box.h);
  // Handwriting that keeps clear of the ends of the tab; else the title as the layout measured it, filling the tab.
  const fits = padded.textTransform === 'none';
  return {box, setting: fits ? padded : sketchGroupTitle(frame, label), padded: fits};
}

/**
 * A group on the whiteboard: a loose dashed loop drawn round its boxes with a marker of the group's colour, and
 * its name written in the top left corner (see `sketchGroupTitle`). The name takes no more room than the layout
 * measured for it, so no arrow or box it was checked against can meet it. The loop draws itself in like every
 * other stroke.
 *
 * In a look that fills its pictures (`Look.fills`) the loop is dashed in dark ink and the title is written in white
 * on a black tab: a pill that is exactly the room the layout gives the title (`groupTitleBox`), so that the lint,
 * which checks that room, sees everything the tab covers. The loop runs where it always does.
 */
export const SketchGroupFrame: React.FC<GroupFrameProps> = ({box, label, color, glow, dim, appear, seed}) => {
  const frame = useCurrentFrame();
  const onPhoto = useOnPhoto();
  const boil = boilOf(frame);
  const shown = clamp01(appear);
  // The room the layout gives the title, which is where the layout checks look for it.
  const fills = theme.fills;
  const tabbed = fills ? groupTab(box, label) : null;
  const title = tabbed ? tabbed.box : groupTitleBox(box, label);
  const setting = tabbed ? tabbed.setting : sketchGroupTitle(box, label);
  const left = box.cx - box.w / 2;
  const top = box.cy - box.h / 2;
  const loop = handLoop(box.w, box.h, {inset: 0, radius: 34, seed, boil, start: 0.02, overshoot: 40, drift: 5, bow: 4.5, jitter: 1.3});
  const pattern = revealPattern(loop.length * shown, loop.length, 17, 13);
  const lit = clamp01(glow);
  const stroke = fills ? tone(fills.group.frame, color, lit) : hexToRgba(color, 0.72 + 0.28 * lit);
  const pad = 12;
  const tab = tabbed ? {x: title.cx - title.w / 2 - left, y: title.cy - title.h / 2 - top, w: title.w, h: title.h} : null;
  const words = clamp01((shown - 0.25) / 0.5);
  return (
    <div style={{position: 'absolute', left, top, width: box.w, height: box.h, opacity: dimTo(clamp01(dim), 0.62)}}>
      <svg width={box.w + 2 * pad} height={box.h + 2 * pad} viewBox={`${-pad} ${-pad} ${box.w + 2 * pad} ${box.h + 2 * pad}`} style={{position: 'absolute', left: -pad, top: -pad, overflow: 'visible'}}>
        {/* Over a photo the dashes are drawn on a halo of their own. */}
        {onPhoto && shown > 0.002 ? (
          <path d={loop.d} fill="none" stroke={theme.overlay.halo} strokeWidth={3 + 1.2 * lit + theme.overlay.haloWidth} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={pattern} opacity={theme.overlay.haloAlpha} />
        ) : null}
        {shown > 0.002 ? (
          <path d={loop.d} fill="none" stroke={stroke} strokeWidth={3 + 1.2 * lit} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={pattern} />
        ) : null}
        {tab && fills ? <rect x={tab.x.toFixed(1)} y={tab.y.toFixed(1)} width={tab.w.toFixed(1)} height={tab.h.toFixed(1)} rx={(tab.h * (tabbed?.padded ? 0.5 : 0.28)).toFixed(1)} fill={fills.group.fill} opacity={words} /> : null}
      </svg>
      <div
        style={{
          position: 'absolute',
          left: title.cx - title.w / 2 - left,
          top: title.cy - title.h / 2 - top,
          height: title.h,
          display: 'flex',
          alignItems: 'center',
          // On a tab the words are centred in it, clear of its ends; else they start where the layout measured them.
          ...(tab ? {width: title.w, justifyContent: 'center'} : {}),
          ...setting,
          lineHeight: 1,
          color: fills ? fills.group.ink : color,
          // A title written straight over a photo (no tab) is set on the look's overlay card.
          ...(onPhoto && !tab ? {backgroundColor: hexToRgba(theme.overlay.card, theme.overlay.alpha), borderRadius: title.h / 2} : {}),
          whiteSpace: 'nowrap',
          opacity: words,
        }}
      >
        {label}
      </div>
    </div>
  );
};
