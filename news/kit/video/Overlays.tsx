/** The channel's name on every frame, and (only for a builder's stills) the zones. Stage px. */
import {LOOK} from '../core/look';
import {W} from '../core/zones';
import {
  ABOVE,
  BLOCKED,
  CAPTION,
  CAPTION_PRESENTER,
  CAPTION_SEAM,
  NAME,
  NAME_PRESENTER,
  NAME_SPLIT,
  placeOf,
  SUBJECT,
  WIDE,
  type Style,
  type Zone,
} from '../core/zones';
import {BOTH} from '../ui/fonts';

/** While the presenter is there it stands one line lower and a little stronger (it lies on their tie). */
export const Watermark = ({
  presenter,
  style,
  side,
}: {
  presenter: boolean;
  style?: Style;
  /** Wide: where the presenter stands. */ side?: 'left' | 'right';
}) => {
  if (WIDE) {
    const [x0, y0, , y1] = NAME;
    return (
      <div
        style={{
          position: 'absolute',
          [side === 'left' ? 'right' : 'left']: x0,
          top: (y0 + y1) / 2,
          transform: 'translateY(-50%)',
          fontFamily: BOTH,
          fontSize: 28,
          fontWeight: 600,
          lineHeight: 1,
          letterSpacing: /[\u0C00-\u0C7F]/.test(LOOK.name) ? 0 : 0.3,
          whiteSpace: 'pre',
          color: 'rgba(255,255,255,.5)',
          textShadow: '0 1px 3px rgba(6,8,14,.55), 0 0 10px rgba(6,8,14,.45)',
          pointerEvents: 'none',
        }}
      >
        {LOOK.name}
      </div>
    );
  }
  const [x0, y0, x1, y1] = style === 'split' ? NAME_SPLIT : presenter ? NAME_PRESENTER : NAME;
  return (
    <div
      style={{
        position: 'absolute',
        left: (x0 + x1) / 2,
        top: (y0 + y1) / 2,
        transform: 'translate(-50%, -50%)',
        fontFamily: BOTH,
        fontSize: 34,
        fontWeight: 600,
        lineHeight: 1,
        letterSpacing: /[\u0C00-\u0C7F]/.test(LOOK.name) ? 0 : 0.3,
        whiteSpace: 'pre',
        color: `rgba(255,255,255,${presenter ? 0.7 : 0.38})`,
        textShadow: presenter
          ? '0 1px 4px rgba(6,8,14,.8), 0 0 12px rgba(6,8,14,.55)'
          : '0 1px 2px rgba(6,8,14,.3), 0 0 8px rgba(6,8,14,.34)',
        pointerEvents: 'none',
      }}
    >
      {LOOK.name}
    </div>
  );
};
export const Zones = ({presenter, style}: {presenter: boolean; style?: Style}) => (
  <>
    {(
      [
        [style ? placeOf({moment: 'm', style}) : presenter ? ABOVE : SUBJECT, '#37F09A'],
        [style === 'split' ? CAPTION_SEAM : presenter ? CAPTION_PRESENTER : CAPTION, '#FFD60A'],
        [style === 'split' ? NAME_SPLIT : presenter ? NAME_PRESENTER : NAME, '#6FD6FF'],
        ...BLOCKED.map((b) => [b, '#FF5A6A']),
      ] as [Zone, string][]
    ).map(([[x0, y0, x1, y1], c], i) => (
      <div
        key={i}
        style={{
          position: 'absolute',
          left: x0,
          top: y0,
          width: x1 - x0,
          height: y1 - y0,
          boxSizing: 'border-box',
          border: `3px solid ${c}`,
        }}
      />
    ))}
  </>
);
