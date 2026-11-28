import type {ResolvedDiagram} from '../../../core/resolve';
import type {ColorName} from '../../../core/storyboard';
import {onCircle, type Box, type RouteStyle} from '../../kit/geometry';
import type {Rect} from '../../theme';

export type DiagramLayout = {
  boxes: Record<string, Box>;
  groups: Array<{id: string; label: string; color: ColorName | undefined; box: Box}>;
  /** Size of icons and text relative to a full-size 250x196 card. */
  scale: number;
  routeStyle: RouteStyle;
};

/** Reference card: icon and text sizes are expressed relative to it. */
const CARD_W = 250;
const CARD_H = 196;
const MIN_GAP_X = 44;
const MAX_GAP_X = 130;
/** Vertical room kept between two rows for arrows, labels and travelling messages. */
const ROW_CLEARANCE = 96;

/** Sparse diagrams get bigger boxes so they fill the stage instead of floating in it. */
const sizing = (rowCount: number): {maxWidth: number; maxPitch: number} =>
  rowCount <= 2 ? {maxWidth: 310, maxPitch: 440} : rowCount === 3 ? {maxWidth: 270, maxPitch: 350} : {maxWidth: CARD_W, maxPitch: 300};

type LayoutInput = Pick<ResolvedDiagram, 'layout' | 'rows' | 'groups'>;

export function layoutDiagram(visual: LayoutInput, stage: Rect): DiagramLayout {
  const boxes: Record<string, Box> = {};
  let scale = 1;
  let routeStyle: RouteStyle = 'flow';

  if (visual.layout === 'circle') {
    routeStyle = 'straight';
    const ids = visual.rows.flat();
    const count = ids.length;
    const w = count <= 4 ? 240 : count <= 6 ? 206 : 176;
    const h = Math.round(w * 0.8);
    scale = Math.min(w / CARD_W, h / CARD_H);
    const centre = {x: stage.x + stage.width / 2, y: stage.y + stage.height / 2};
    const radius = Math.min(stage.width, stage.height) / 2 - w / 2 - 8;
    ids.forEach((id, index) => {
      const p = count === 1 ? centre : onCircle(centre, radius, (index * 360) / count);
      boxes[id] = {cx: p.x, cy: p.y, w, h};
    });
  } else {
    const rowCount = visual.rows.length;
    const {maxWidth, maxPitch} = sizing(rowCount);
    const fitWidth = (n: number): number => Math.min(maxWidth, (stage.width - (n - 1) * MIN_GAP_X) / n);
    const narrowest = Math.min(...visual.rows.map((row) => fitWidth(row.length)));
    const pitch = Math.min(maxPitch, stage.height / rowCount);
    const top = stage.y + (stage.height - pitch * rowCount) / 2;
    scale = Math.min(narrowest / CARD_W, (pitch - ROW_CLEARANCE) / CARD_H, 1.24);

    visual.rows.forEach((row, r) => {
      const n = row.length;
      // A row with fewer boxes may use wider ones (a hub above a fan-out), but not so wide that sizes look unrelated.
      const w = Math.min(fitWidth(n), narrowest * 1.35);
      const h = Math.min(w * (CARD_H / CARD_W), pitch - ROW_CLEARANCE);
      const gap = n > 1 ? Math.min(MAX_GAP_X, (stage.width - n * w) / (n - 1)) : 0;
      const rowWidth = n * w + (n - 1) * gap;
      const startX = stage.x + (stage.width - rowWidth) / 2 + w / 2;
      row.forEach((id, c) => {
        boxes[id] = {cx: startX + c * (w + gap), cy: top + pitch * (r + 0.5), w, h};
      });
    });
  }

  const groups = (visual.groups ?? []).flatMap((group) => {
    const members = group.members.map((id) => boxes[id]).filter((box): box is Box => box !== undefined);
    if (members.length === 0) return [];
    const pad = 24;
    const labelRoom = 44;
    const left = Math.min(...members.map((b) => b.cx - b.w / 2)) - pad;
    const right = Math.max(...members.map((b) => b.cx + b.w / 2)) + pad;
    const top = Math.min(...members.map((b) => b.cy - b.h / 2)) - pad - labelRoom;
    const bottom = Math.max(...members.map((b) => b.cy + b.h / 2)) + pad;
    return [
      {
        id: group.id,
        label: group.label,
        color: group.color,
        box: {cx: (left + right) / 2, cy: (top + bottom) / 2, w: right - left, h: bottom - top},
      },
    ];
  });

  return {boxes, groups, scale, routeStyle};
}
