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
  face: '#EBB3A5',
  /** The bare face's edge and its middle, lit: a warm peach-pink, not a flush. */
  faceEdge: '#E0A597',
  faceMid: '#F2C3B5',
  /** The cheeks' blush: light, low on the cheek apples. */
  blush: '#EE9E90',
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
  // The pixel shades are dark slate with a lighter rim, not black: on a phone the eyes lead, not the shades.
  shades: '#353A42',
  shadesHi: '#6B737E',
} as const;

/**
 * Fuzz's fabric: a faded, well-loved apricot orange, lighter and softer than a new toy's (its fur at 0.34 to 0.50
 * saturation, the cap a muted teal), so the board's highlights stay the strongest colours on screen.
 */
export const PLUSH = {
  tip: '#F0C29E',
  light: '#E3AC88',
  mid: '#D69C78',
  deep: '#BA8261',
  root: '#A16F54',
  line: '#78503C',
  face: '#B98563',
  faceLight: '#CB9A78',
  faceDeep: '#9E6C4C',
  muzzle: '#E2BE98',
  muzzleDeep: '#CFA47C',
  mitt: '#D8A878',
  mittLight: '#EDC79A',
  mittDeep: '#B9895C',
  stitch: '#6E4531',
  eye: '#2A1A12',
  cap: '#5C9A9E',
  capLight: '#84B9BD',
  capDeep: '#3F7075',
  heart: '#E3988D',
  /** The soft light on its belly. */
  belly: '#EDBD9D',
  // The darn: a scrap of faded violet cloth sewn on with running stitches (never a tan plaster).
  patch: '#8F7FB8',
  patchLight: '#A99BCB',
  patchDeep: '#6E5E98',
  patchThread: '#F3E9D8',
} as const;

/** Outlines: a cool grey round the white coat (the board is white too), heavier on the side away from the light. */
export const LINE = {coat: '#7C8896', coatShadow: '#5E6A78', w: 8, shadow: 4.5} as const;
