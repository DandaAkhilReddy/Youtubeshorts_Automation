/**
 * The storybook design's own colours: the characters' fur, skin, eyes, coat and the plush's fabric. They belong to the
 * characters and do not change with the template. The toy links carry the channel's four colours. Nothing here is
 * gold: the necklace is plastic toy links, the pendant a teal enamel heart.
 */
export const FUR = {
  tip: '#CDB497',
  light: '#B89A7E',
  mid: '#9A7B62',
  deep: '#7C604B',
  root: '#6B5242',
  line: '#4A372B',
  cream: '#DCC7AD',
  creamDeep: '#C2A988',
} as const;

export const SKIN = {
  face: '#EBB0A2',
  light: '#F5C9BC',
  pink: '#D98F84',
  deep: '#C47A6F',
  ear: '#E6A496',
  earIn: '#CF8679',
  palm: '#A8857D',
  palmLight: '#D1ADA3',
  palmDeep: '#93706A',
  line: '#74504A',
  nail: '#CDB0A8',
  lip: '#C67D73',
  mouth: '#4A2124',
  tongue: '#D46F78',
} as const;

export const EYE = {iris: '#4A2A17', rim: '#8C5A2E', amber: '#B97A3C', pupil: '#14100E', ball: '#24150F', lid: '#5A3129'} as const;

export const COAT = {white: '#FFFFFF', light: '#F7F9FB', shade: '#DCE3EB', deep: '#C3CDD8', line: '#8D99A6', lining: '#E6EBF0', fold: '#B9C4CF'} as const;

export const ACC = {
  teal: '#0B7A84',
  tealLight: '#3FA4AC',
  tealDeep: '#075158',
  steel: '#AEB8C2',
  steelLight: '#E8EDF2',
  steelDeep: '#6F7B87',
  cyan: '#0B7A84',
  violet: '#6A3BC2',
  amber: '#BD5208',
  green: '#1D7A33',
  shades: '#151515',
  shadesHi: '#3A3A3A',
} as const;

export const PLUSH = {
  tip: '#E38E52',
  light: '#D3763C',
  mid: '#C4602C',
  deep: '#A6501F',
  root: '#8E421F',
  line: '#6E3218',
  face: '#B98563',
  faceLight: '#CB9A78',
  faceDeep: '#9E6C4C',
  muzzle: '#E2BE98',
  muzzleDeep: '#CFA47C',
  mitt: '#D8A878',
  mittLight: '#EDC79A',
  mittDeep: '#B9895C',
  stitch: '#7A3A1A',
  eye: '#2A1A12',
  cap: '#2E8C93',
  capLight: '#58B0B5',
  capDeep: '#1D6268',
  heart: '#E8826F',
  // The darn: a scrap of faded violet cloth sewn on with running stitches (never a tan plaster).
  patch: '#8F7FB8',
  patchLight: '#A99BCB',
  patchDeep: '#6E5E98',
  patchThread: '#F3E9D8',
} as const;

/** Outlines: a cool grey round the white coat (the board is white too), heavier on the side away from the light. */
export const LINE = {coat: '#7C8896', coatShadow: '#5E6A78', w: 8, shadow: 4.5} as const;
