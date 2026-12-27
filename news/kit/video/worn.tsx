/** What makes blank paper and plates of the photographs belong to their room: the room's light on them, a used surface, a shadow, screws. */
import type {Quad} from '../ui/screen';
import {hash} from '../ui/time';
import {Warp} from './Plate';

/** A plate or a label taken down to its room's light: `tone` is multiplied in, darker towards one side, its shadow on what it is fixed to. */
export const Worn = ({
  quad,
  tone,
  w = 400,
  h = 160,
  edge = 0.35,
  shadow = 0.6,
  scuffs = 5,
  screws,
  seed = 1,
}: {
  quad: Quad;
  tone: string;
  w?: number;
  h?: number;
  /** Dark at the foot and the right edge, 0..1. */ edge?: number;
  shadow?: number;
  scuffs?: number;
  /** Radius of the four screws, canvas px. */ screws?: number;
  seed?: number;
}) => (
  <>
    {shadow > 0 && (
      <Warp
        quad={quad}
        w={w}
        h={h}
        style={{
          overflow: 'visible',
          boxShadow: `${w * 0.008}px ${h * 0.05}px ${h * 0.09}px ${h * 0.02}px rgba(4,5,7,${shadow})`,
        }}
      />
    )}
    <Warp quad={quad} w={w} h={h} style={{mixBlendMode: 'multiply', background: tone}}>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `linear-gradient(168deg, rgba(20,20,22,0) 30%, rgba(20,20,22,${edge}) 100%)`,
        }}
      />
      <div style={{position: 'absolute', inset: 0, boxShadow: `inset 0 0 ${h * 0.09}px rgba(15,16,19,.55)`}} />
      {Array.from({length: scuffs}, (_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            left: w * hash(i, seed),
            top: h * hash(i, seed + 7),
            width: w * (0.05 + 0.13 * hash(i, seed + 3)),
            height: 1.5,
            background: 'rgba(30,30,34,.22)',
            transform: `rotate(${-30 + 60 * hash(i, seed + 5)}deg)`,
          }}
        />
      ))}
    </Warp>
    {screws && (
      <Warp quad={quad} w={w} h={h}>
        {[
          [0.035, 0.13],
          [0.965, 0.13],
          [0.035, 0.87],
          [0.965, 0.87],
        ].map(([x, y], i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: w * x! - screws,
              top: h * y! - screws,
              width: 2 * screws,
              height: 2 * screws,
              borderRadius: screws,
              background: 'radial-gradient(circle at 35% 30%, #8B8E94 0%, #4A4D53 60%, #202227 100%)',
              boxShadow: '0 1px 2px rgba(0,0,0,.7)',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: '14%',
                top: '42%',
                width: '72%',
                height: '16%',
                background: '#15171A',
                transform: `rotate(${20 + 70 * i}deg)`,
              }}
            />
          </div>
        ))}
      </Warp>
    )}
  </>
);

/** A paper flag folded round a cable at its right edge: it falls into shade towards the fold and throws a shadow on the panel. */
export const Folded = ({quad, tone = '#D3D2CC'}: {quad: Quad; tone?: string}) => (
  <>
    <Warp quad={quad} w={300} h={170} style={{overflow: 'visible', boxShadow: '10px 20px 22px 2px rgba(3,4,6,.65)'}} />
    <Warp
      quad={quad}
      w={300}
      h={170}
      style={{
        mixBlendMode: 'multiply',
        background: `linear-gradient(90deg, ${tone} 0%, ${tone} 52%, #8E8D89 78%, #4D4D4E 92%, #75756F 96%, #3B3B3D 100%)`,
      }}
    />
  </>
);
