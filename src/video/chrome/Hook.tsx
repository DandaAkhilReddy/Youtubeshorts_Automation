import React from 'react';
import {useCurrentFrame} from 'remotion';
import {clamp01, easeOut, pop, ramp} from '../kit/anim';
import {fitFontSize} from '../kit/text';
import {calloutCentre, hexToRgba, shadowColor, theme, type Rect} from '../theme';

/** How long the opening line stays up. */
export const HOOK_FRAMES = 76;

/**
 * The opening stake line. It is on screen from the very first frame, because the
 * first second of a Short decides whether it gets watched, and leaves as soon as
 * the diagram starts doing the talking.
 */
/**
 * `castBelow`: the channel's cast stands just under the strip (src/video/cast), so nothing of the hook, its shadow
 * included, may reach past the strip's band.
 */
export type HookProps = {text: string; accent: string; stage: Rect; castBelow?: boolean};

export const Hook: React.FC<HookProps> = ({text, accent, stage}) => {
  const frame = useCurrentFrame();
  if (frame >= HOOK_FRAMES) return null;
  const centre = calloutCentre(stage);
  // Already mostly in on frame 0, so the first frame is never a half-drawn banner.
  const enter = 0.7 + 0.3 * pop(frame, -4);
  const exit = easeOut(ramp(frame, HOOK_FRAMES - 10, 10));
  const fontSize = fitFontSize(text, stage.width - 90, 62, 'heavy');
  return (
    <div
      style={{
        position: 'absolute',
        left: centre.x,
        top: centre.y,
        transform: `translate(-50%, calc(-50% + ${(exit * 30).toFixed(1)}px)) scale(${enter.toFixed(3)})`,
        opacity: clamp01(1 - exit),
        padding: '12px 30px',
        borderRadius: 20,
        background: accent,
        color: theme.onColor,
        fontFamily: theme.fontLatin,
        fontWeight: 800,
        fontSize,
        lineHeight: 1.15,
        whiteSpace: 'nowrap',
        boxShadow: `0 14px 44px ${shadowColor(0.55)}, 0 0 44px ${hexToRgba(accent, 0.45 * theme.glow)}`,
      }}
    >
      {text}
    </div>
  );
};
