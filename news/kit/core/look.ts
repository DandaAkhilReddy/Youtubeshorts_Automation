/** What the film's data says about its look, set once at the start of a film (Film.tsx, node.ts): read it while drawing. */
export const LOOK = {gold: '', clock: 'Tue 22 Dec 10:14', name: '', portrait: '', motto: ''};
export const setLook = (v: Partial<typeof LOOK>): void => void Object.assign(LOOK, v);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A text cut at every gold value (the one thing highlighted in the whole film, e.g. 42): odd entries are gold. */
export const splitGold = (text: string): string[] =>
  LOOK.gold ? text.split(new RegExp(`(?<![A-Za-z0-9])(${esc(LOOK.gold)})(?![A-Za-z0-9])`)) : [text];
/** "Tue 22 Dec 10:14" -> ["Tue 22 Dec", "10:14"]. */
export const clockParts = (): [string, string] => {
  const m = LOOK.clock.match(/^(.*?)\s*(\d{1,2}:\d\d)$/);
  return m ? [m[1]!, m[2]!] : [LOOK.clock, ''];
};
