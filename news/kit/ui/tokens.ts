/**
 * No pure white or black on a photographed screen; gold is only for the film's gold value
 * (and the active caption word). Greens keep g - max(r, b) <= 55 so the leftover-green scan stays meaningful.
 */
export const C = {
  ground: '#E6EBF3',
  card: '#F6F8FC',
  field: '#FBFCFE',
  ink: '#18202E',
  sub: '#566075',
  faint: '#8A93A6',
  unspoken: '#A3ACBE',
  line: '#D3DAE6',
  yours: '#DCE3F0',
  noButton: '#D5DBE8',
  gold: '#FFD60A',
  model: '#9B7BFF',
  violet: '#6D4FE0',
  server: '#3FD0E0',
  database: '#FFB547',
  danger: '#D9434E',
  success: '#1E9E6A',
  monitor: '#0E1522',
  monitorRaise: '#141D2F',
  monitorLine: '#26324A',
  monitorText: '#D5E0F2',
  monitorDim: '#8391AE',
  monitorOk: '#3CC495',
  off: '#0B0E14',
  paper: '#FAFBFF',
  stroke: '#0B0F17',
} as const;
