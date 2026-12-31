/**
 * What a piece of real/import.py truly is, and what may stand on it: its "kind" in material.json gives the small label in
 * both languages, and a label that says "Real photo" on a chart is refused. No picture is drawn here.
 */
export type Kind = 'clip' | 'photo' | 'post' | 'page' | 'still' | 'chart' | 'drawing' | 'screenshot' | 'illustration';
type Lang = 'en' | 'te';
type PerLang = string | Record<Lang, string>;
/** What import.py writes of a piece, as far as labels go. A piece without `is` was imported before the kinds were kept. */
export type Labelled = {is?: Kind; label?: PerLang; sources?: Record<Lang, string>};
/** One, and several of the same kind. */
const LABELS: Record<Kind, [PerLang, PerLang]> = {
  clip: ['Real video', 'Real videos'],
  photo: ['Real photo', 'Real photos'],
  post: ['Real post', 'Real posts'],
  page: ['Real page', 'Real pages'],
  still: ['Real video, still', 'Real video, stills'],
  chart: ['Company chart', 'Company charts'],
  drawing: [
    {en: 'Our drawing', te: 'మా drawing'},
    {en: 'Our drawings', te: 'మా drawings'},
  ],
  screenshot: ['Screenshot', 'Screenshots'],
  illustration: ['Illustration', 'Illustrations'],
};
const CALLED: Record<Kind, string> = {
  clip: 'a real video',
  photo: 'a real photograph',
  post: 'a post',
  page: 'a page',
  still: 'a picture out of a video',
  chart: 'a chart',
  drawing: 'a drawing',
  screenshot: 'a screenshot',
  illustration: 'our own picture',
};
export const calledOf = (k: Kind): string => CALLED[k] ?? String(k);
const say = (v: PerLang, lang: Lang): string => (typeof v === 'string' ? v : v[lang]);
/** The label these pieces have when the film gives none; undefined: imported before the kinds, or a set of several kinds. */
export const labelFor = (pieces: Labelled[], lang: Lang): string | undefined => {
  const texts = [
    ...new Set(
      pieces.map((p) => (p.label ? say(p.label, lang) : p.is && say(LABELS[p.is][pieces.length > 1 ? 1 : 0], lang))),
    ),
  ];
  return texts.length === 1 ? texts[0] : undefined;
};
/** What a label claims with its first words, and which kinds it is true for. */
const CLAIMS: [RegExp, string, Kind[]][] = [
  [/^(the |a )?(real|నిజమైన|అసలు) (photo|picture|ఫోటో)/i, 'photograph', ['photo']],
  [/^(the |a )?(real|నిజమైన|అసలు) (video|వీడియో)/i, 'video', ['clip', 'still']],
  [/^(the |a )?(real|నిజమైన|అసలు) (page|post|article|report|పోస్ట్)/i, 'page', ['page', 'post', 'screenshot']],
];
/** A label that says something untrue about one of the pieces under it, in plain words. */
export const untrue = (label: string, pieces: Labelled[], own: string | undefined): string[] => {
  // a piece of our own effects may hold a real post or photograph, and its label says which
  if (own && /our effects|మా effects/.test(own)) return [];
  const claim = CLAIMS.find(([say]) => say.test(label));
  const lie = claim && pieces.find((p) => p.is && !claim[2].includes(p.is));
  return lie
    ? [
        `the label "${label}" says this is a real ${claim[1]}, but material.json says it is ${calledOf(lie.is!)} ("kind": "${lie.is}")${own ? `. Leave "label" away ("${own}" comes by itself) or say what it is` : '. Say what it is'}`,
      ]
    : [];
};
