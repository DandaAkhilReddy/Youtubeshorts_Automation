/**
 * Two hands typing on a photograph that has the pieces pose_mid and pose_b (`type_a`). Left and right change pose on different letters, each change passes through a blurred
 * in-between picture for a frame or two, and the wrists drift by a couple of pixels while the fingers work.
 */
import {Img, staticFile} from 'remotion';
import {hash} from '../ui/time';
import {grown, plateOf} from './plates';

const [X, Y, W, H] = [1, 703, 1900, 858];
const F = 1 / 30;
/** Letters on which this hand moves: not every one, and not in step with the other hand. */
const moves = (side: number, i: number): boolean => (i + side) % 2 === 0 || hash(i, 31 + side) > 0.8;
/** 0 the photograph's pose, 1 the other, 0.5 on its way. */
const poseOf = (side: number, times: number[], t: number, both?: number): number => {
  if (both !== undefined) return both;
  let pose = 0;
  let last = -9;
  let k = 0;
  times.forEach((x, i) => {
    // the finger is under way a hair before the letter shows
    const at = x - 0.7 * F - (hash(i, side) > 0.6 ? F : 0);
    if (at <= t + 1e-6 && moves(side, i)) {
      pose = 1 - pose;
      last = at;
      k = i;
    }
  });
  return t - last < (hash(k, 7 + side) > 0.55 ? 2 : 1) * F - 1e-4 ? 0.5 : pose;
};
export const HandsOver = ({
  plate,
  times,
  t,
  dim = 0,
  both,
}: {
  plate: string;
  /** When each letter appears. */ times: number[];
  t: number;
  dim?: number;
  /** Both hands in this pose, whatever is typed: they lift after Enter. */ both?: number;
}) => {
  const p = plateOf(plate);
  const FILE = {0: p.photo, 0.5: p.pieces.pose_mid!.file, 1: p.pieces.pose_b!.file} as Record<number, string>;
  if (!times.length) return null;
  const at = (x: number) => x >= times[0]! - 0.3 && x < times[times.length - 1]! + 0.3;
  return (
    <>
      {[0, 1].map((side) => {
        const pose = poseOf(side, times, t, both);
        const work = at(t) ? 1 : 0.4;
        const dx =
          work *
          (2.4 * Math.sin(2 * Math.PI * (0.9 + 0.23 * side) * t + 2 * side) +
            1.1 * Math.sin(2 * Math.PI * 2.3 * t + side));
        const dy = work * (1.9 * Math.sin(2 * Math.PI * (1.15 - 0.2 * side) * t + 1 + side) + (pose === 0.5 ? 1.6 : 0));
        const mask = `${side ? 'linear-gradient(90deg, transparent 900px, #000 960px)' : 'linear-gradient(90deg, #000 900px, transparent 960px)'}, linear-gradient(180deg, transparent 0, #000 40px)`;
        const whole = pose === 0;
        const g = whole ? grown(FILE[pose]!, [0, 0, 1920, 2000]) : null;
        return (
          <div
            key={side}
            style={{
              position: 'absolute',
              left: X,
              top: Y,
              width: W,
              height: H,
              overflow: 'hidden',
              WebkitMaskImage: mask,
              maskImage: mask,
              WebkitMaskComposite: 'source-in',
              maskComposite: 'intersect',
            }}
          >
            <Img
              src={staticFile(g ? g.file : FILE[pose]!)}
              style={{
                position: 'absolute',
                left: g ? g.box[0] - X : 0,
                top: g ? g.box[1] - Y : 0,
                width: g ? g.box[2] : W,
                height: g ? g.box[3] : H,
                transform: `translate(${dx}px, ${dy}px)`,
                filter: dim ? `brightness(${1 - dim})` : undefined,
              }}
            />
          </div>
        );
      })}
    </>
  );
};
