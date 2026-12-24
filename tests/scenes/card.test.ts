import {describe, expect, it} from 'vitest';
import {BADGE, CARD, badgeBox, cardIconSize, cardMinHeight, cardSwell, fitCardText, sharedLabelSize} from '../../src/video/kit/card';
import {METRIC_CHARS, METRIC_WIDTHS} from '../../src/video/kit/metrics.gen';
import {calloutFontSize, fitFontSize, textWidth} from '../../src/video/kit/text';
import {TYPE} from '../../src/video/theme';

describe('textWidth', () => {
  it('measures with the real width of each character, not an average', () => {
    // Twelve letters each, very different widths.
    expect(textWidth('WWWWWWWWWWWW', 30)).toBeGreaterThan(2.5 * textWidth('iiiiiiiiiiii', 30));
    expect(textWidth('MCP SERVER', 30)).toBeGreaterThan(textWidth('mcp server', 30));
    expect(textWidth('Load Balancer', 42)).toBeCloseTo((6.208 * 42), 0);
  });

  it('gives every character of the technical font the same width', () => {
    expect(textWidth('tools/call', 30, 'mono')).toBeCloseTo(10 * 0.6 * 30, 6);
    expect(textWidth('WWWWW', 26, 'mono')).toBe(textWidth('iiiii', 26, 'mono'));
  });

  it('scales with the font size and adds up over the text', () => {
    expect(textWidth('Cache', 40)).toBeCloseTo(2 * textWidth('Cache', 20), 9);
    expect(textWidth('Cache A', 30)).toBeCloseTo(textWidth('Cache', 30) + textWidth(' A', 30), 9);
    expect(textWidth('', 30)).toBe(0);
  });

  it('assumes a wide character for anything the fonts cannot draw', () => {
    expect(METRIC_CHARS).not.toContain('→');
    expect(textWidth('→', 100)).toBeGreaterThanOrEqual(textWidth('M', 100) * 0.8);
  });

  it('has one width per character in every table', () => {
    const count = Array.from(METRIC_CHARS).length;
    for (const widths of Object.values(METRIC_WIDTHS)) expect(widths).toHaveLength(count);
    expect(count).toBeGreaterThan(190);
  });
});

describe('fitFontSize', () => {
  it('returns the largest size at which the text fits, capped at the maximum', () => {
    expect(fitFontSize('Users', 400, 42)).toBe(42);
    const size = fitFontSize('Authentication', 160, 42);
    expect(size).toBeLessThan(42);
    expect(textWidth('Authentication', size)).toBeCloseTo(160, 6);
  });

  it('sizes a callout by how wide its letters really are', () => {
    expect(calloutFontSize('Round robin', 856)).toBe(TYPE.callout);
    expect(calloutFontSize('WARM CACHE MISSES OVERWHELM DATABASE', 856)).toBeLessThan(TYPE.callout);
    expect(calloutFontSize('W'.repeat(36), 856)).toBe(34);
  });
});

describe('fitCardText', () => {
  it('keeps a short label on one line at full size', () => {
    const text = fitCardText('Users', 250);
    expect(text.label).toEqual({lines: ['Users'], fontSize: CARD.labelMax});
    expect(text.fits).toBe(true);
    expect(text.subSize).toBe(0);
  });

  it('breaks a two-word label when that keeps it clearly larger', () => {
    // On one line "Load Balancer" would have to shrink by more than a tenth in a card that leaves it 224 px.
    const text = fitCardText('Load Balancer', CARD.inset + 224);
    expect(text.label.lines).toEqual(['Load', 'Balancer']);
    expect(text.label.fontSize).toBe(CARD.labelMax);
    // In a wider card the gain is too small to be worth a second line.
    expect(fitCardText('Load Balancer', CARD.inset + 254).label.lines).toEqual(['Load Balancer']);
  });

  it('breaks a label too wide for one line even at the smallest size, where the cards drawn with it have set it', () => {
    // A neighbour's label has set every card's label at the smallest size, and at that size this one is a little wider
    // than its card leaves it: on two lines it fits, as the log layout that sized the card counts on.
    const width = CARD.inset + textWidth('Search index', CARD.labelMin) - 0.1;
    for (const height of [undefined, 135]) {
      const text = fitCardText('Search index', width, undefined, {labelMax: CARD.labelMin, height});
      expect(text.label).toEqual({lines: ['Search', 'index'], fontSize: CARD.labelMin});
      expect(text.fits).toBe(true);
    }
    // Too wide for its card either way, it takes the way that overflows less, and says it does not fit.
    const narrow = fitCardText('Search index', CARD.inset + 60, undefined, {labelMax: CARD.labelMin});
    expect(narrow.label.lines).toEqual(['Search', 'index']);
    expect(narrow.fits).toBe(false);
    // A label with nowhere to break stays whole.
    expect(fitCardText('audit-log-eu-1', width, undefined, {labelMax: CARD.labelMin}).label.lines).toEqual(['audit-log-eu-1']);
  });

  it('never leaves a lone character on a line of its own', () => {
    for (const label of ['Follower 2', 'Server 12', 'Cache A', 'A Service']) {
      expect(fitCardText(label, 190).label.lines).toEqual([label]);
    }
  });

  it('does not break a label when the card is too short for two lines and an icon', () => {
    expect(fitCardText('Load Balancer', 250, undefined, {height: 196}).label.lines).toHaveLength(2);
    expect(fitCardText('Load Balancer', 250, undefined, {height: 110}).label.lines).toHaveLength(1);
  });

  it('reports a label or second line that cannot fit even at the smallest size', () => {
    const long = fitCardText('Authentication', 187);
    expect(long.label.fontSize).toBe(CARD.labelMin);
    expect(long.fits).toBe(false);
    expect(fitCardText('Auth', 187, 'us-east-1 primary').fits).toBe(false);
    expect(fitCardText('Auth', 187, 'us-east-1').fits).toBe(true);
  });

  it('never sets text below the smallest readable size', () => {
    for (const label of ['A', 'Orchestrator', 'WorkerNode-A', 'Authentication', 'WWWWWWWWWWWWWW']) {
      for (const width of [176, 187, 206, 250, 310]) {
        const text = fitCardText(label, width, 'sub line here');
        expect(text.label.fontSize).toBeGreaterThanOrEqual(TYPE.small);
        expect(text.label.fontSize).toBeLessThanOrEqual(CARD.labelMax);
        expect(text.subSize).toBeGreaterThanOrEqual(TYPE.small);
      }
    }
  });
});

describe('sharedLabelSize', () => {
  const cards = (labels: string[], width: number, height?: number) => labels.map((label) => ({label, width, height}));

  it('is the size of the label with the least room', () => {
    const labels = ['Orchestrator', 'Auth Service', 'Rate Limiter', 'Notification'];
    const size = sharedLabelSize(cards(labels, 206));
    expect(size).toBeLessThan(CARD.labelMax);
    for (const label of labels) {
      const text = fitCardText(label, 206, undefined, {labelMax: size});
      expect(text.label.fontSize).toBe(size);
      expect(text.fits).toBe(true);
      // Every one of them fits on a single line at that size, so none is broken.
      expect(text.label.lines).toEqual([label]);
    }
  });

  it('breaks the long labels of a set together, or none of them', () => {
    const labels = ['Users', 'Load Balancer', 'Rate Limiter'];
    const size = sharedLabelSize(cards(labels, 250, 196));
    expect(size).toBe(CARD.labelMax);
    const lines = labels.map((label) => fitCardText(label, 250, undefined, {labelMax: size, height: 196}).label.lines.length);
    expect(lines).toEqual([1, 2, 2]);
    // The same labels in cards too short for two lines all stay whole, at one smaller size.
    const short = sharedLabelSize(cards(labels, 250, 110));
    expect(short).toBeLessThan(CARD.labelMax);
    for (const label of labels) expect(fitCardText(label, 250, undefined, {labelMax: short, height: 110}).label.lines).toEqual([label]);
  });

  it('is the full size for an empty set and never above it', () => {
    expect(sharedLabelSize([])).toBe(CARD.labelMax);
    expect(sharedLabelSize(cards(['A'], 400))).toBe(CARD.labelMax);
  });
});

describe('card heights and icons', () => {
  it('asks for enough height for the text and an icon', () => {
    const height = cardMinHeight('Load Balancer', 250, 1);
    const text = fitCardText('Load Balancer', 250);
    expect(height).toBeGreaterThanOrEqual(text.height + CARD.icon + CARD.chrome);
    expect(cardIconSize(height, text.height, 1)).toBe(CARD.icon);
  });

  it('shrinks the icon to make room for the text and leaves it out when none is left', () => {
    const text = fitCardText('Server', 250).height;
    expect(cardIconSize(text + CARD.chrome + 60, text, 1)).toBe(60);
    expect(cardIconSize(text + CARD.chrome + CARD.iconMin, text, 1)).toBe(CARD.iconMin);
    expect(cardIconSize(text + CARD.chrome + CARD.iconMin - 1, text, 1)).toBe(0);
    expect(cardIconSize(400, text, 0.5)).toBe(Math.round(CARD.icon * 0.5));
  });
});

describe('cardSwell', () => {
  it('lets a card swell for a moment when it is pinged or its value changes', () => {
    expect(cardSwell({})).toBe(1);
    expect(cardSwell({pulse: 1})).toBeCloseTo(1.05);
    expect(cardSwell({changed: 1})).toBeCloseTo(1.06);
    expect(cardSwell({pulse: 0.5})).toBeGreaterThan(1);
    expect(cardSwell({pulse: 0.5})).toBeLessThan(cardSwell({pulse: 1}));
  });

  it('keeps a highlighted card at the size of its box', () => {
    // A highlight often outlasts its scene. A card that is larger in one of two scenes that share
    // a picture shows twice, a few pixels apart, while one dissolves into the other.
    for (const glow of [0.2, 0.5, 1]) expect(cardSwell({glow})).toBe(1);
    expect(cardSwell({glow: 1, pulse: 0.5, changed: 0.5})).toBe(cardSwell({pulse: 0.5, changed: 0.5}));
  });
});

describe('badgeBox', () => {
  const card = {cx: 500, cy: 400, w: 240, h: 180};

  it('hangs off the top right corner of its card', () => {
    const badge = badgeBox('new', card);
    expect(badge.cx + badge.w / 2).toBeCloseTo(card.cx + card.w / 2 + BADGE.overhangX);
    expect(badge.cy - badge.h / 2).toBeCloseTo(card.cy - card.h / 2 - BADGE.overhangY);
    expect(badge.h).toBeCloseTo(BADGE.fontSize * BADGE.lineHeight + 2 * BADGE.padY);
  });

  it('grows to the left by one character width per character', () => {
    const short = badgeBox('ok', card);
    const long = badgeBox('untrusted', card);
    expect(long.cx + long.w / 2).toBeCloseTo(short.cx + short.w / 2);
    expect(long.w - short.w).toBeCloseTo(7 * textWidth('x', BADGE.fontSize, 'mono'));
    // Nine characters reach past the middle of a card this wide; six do not.
    expect(long.cx - long.w / 2).toBeLessThan(card.cx);
    expect(badgeBox('remote', card).cx - badgeBox('remote', card).w / 2).toBeGreaterThan(card.cx);
  });
});
