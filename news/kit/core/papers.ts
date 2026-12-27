/** Words on a paper of a photograph: how much smaller than usual they have to be to fit it. Node only. */
import {tapeSize} from '../ui/Labels';
import {anekWidth} from '../ui/text';
import type {PlateData, Quad4} from './types';

const side = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Below this part of its usual size a label is no longer a label but small print. */
const LEAST = 0.55;
export const printProblems = (plate: PlateData, name: string, lines: string[]): string[] => {
  const q = plate.paper[name] as Quad4;
  const [w, h] = [(side(q[0], q[1]) + side(q[3], q[2])) / 2, (side(q[0], q[3]) + side(q[1], q[2])) / 2];
  const look = ((plate.paperLook ?? {}) as Record<string, {kind?: string}>)[name];
  if (look?.kind === 'tape') {
    const text = lines.join(' ');
    return tapeSize(text, w, h) < LEAST * h * 0.62
      ? [
          `"${text}" is too long for the tape "${name}": ${Math.floor((w * 0.94) / (0.68 * LEAST * h * 0.62))} letters at most`,
        ]
      : [];
  }
  // as Print (video/room.tsx) sets them: 800 px wide, the lines share its height, 0.9 of its width
  const size = Math.min(((h / w) * 800 * 0.82) / Math.max(1, lines.length), 330);
  return lines.flatMap((l) => {
    const own = 720 / anekWidth(l, 1, 800);
    return own < LEAST * Math.min(size, 150)
      ? [
          `"${l}" is too long for the paper "${name}": about ${Math.floor((l.length * own) / (LEAST * Math.min(size, 150)))} letters at most`,
        ]
      : [];
  });
};
