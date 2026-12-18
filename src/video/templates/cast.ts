import type {CastLook} from './types';

/**
 * The cast's colours, which every look shares: the characters are the same on every board. A baby Japanese macaque
 * in his winter coat (long, wispy grey-brown fur, darkest in the fringe round his face and on his crown and
 * shoulders, a lighter grey on his chest, belly and inner arms; a bare pink face with a pinker nose and muzzle;
 * warm brown eyes; grey hands and feet), and his big plush orangutan (long shaggy rust-orange fur, a cream face
 * and muzzle, round blue eyes in white rims, pink-tan palms and soles). The stethoscope is the channel's teal. The
 * light is warm and its shade a cool dark, laid over them thinly.
 */
export const CAST_LOOK: CastLook = {
  // A warm dark, as soft ground shade is: never a black pool.
  contact: {rgb: '28, 20, 16', strength: 0.42},
  fur: {fringe: '#211B19', deep: '#4B423D', mid: '#756B63', light: '#988D83', chest: '#AFA79E', tip: '#D4CDC5'},
  skin: {
    face: '#E6BDB3',
    faceEdge: '#D2A79E',
    faceLight: '#F2D8CF',
    socket: '#B98C8C',
    nose: '#D9888A',
    noseLight: '#F2B8B2',
    nostril: '#6E3436',
    muzzle: '#E3A9A2',
    blush: '#E99A90',
    ear: '#DDA096',
    earIn: '#C27F78',
    lip: '#BE7B76',
    mouth: '#57292B',
    tongue: '#D46F78',
    crease: '#B8857E',
  },
  hand: {base: '#655D60', light: '#8F8689', deep: '#463F42', palm: '#7A6C6E', nail: '#B5ABAA', line: '#2F292B'},
  eye: {iris: '#93622F', amber: '#C08A4A', rim: '#3A2617', pupil: '#110C0A', ball: '#231711', lid: '#3E2B27', fold: '#A47F78'},
  plush: {
    root: '#74321A',
    deep: '#934220',
    mid: '#B2582D',
    light: '#C8703B',
    tip: '#DE9258',
    cream: '#EFE3CF',
    creamLight: '#F8F1E5',
    creamDeep: '#D8C6AA',
    creamLine: '#A8906F',
    ear: '#E7D3B6',
    earIn: '#CDB08E',
    eyeWhite: '#F7F5EF',
    eyeRim: '#5A4A3E',
    iris: '#3D73B2',
    irisLight: '#79A9DC',
    irisDeep: '#1F4677',
    pupil: '#0E1318',
    palm: '#D9A58C',
    palmLight: '#EBC2AC',
    palmDeep: '#BA876F',
    stitch: '#8A5641',
    mouth: '#4B2B21',
  },
  scope: {tube: '#0B7A84', tubeDeep: '#075158', tubeLight: '#3FA4AC', steel: '#AEB8C2', steelLight: '#E8EDF2', steelDeep: '#6F7B87'},
  light: {key: '#FFF6EA', shade: '#1E1A26'},
};
