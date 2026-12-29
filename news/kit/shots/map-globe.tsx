/**
 * The Earth itself: satellite sheets on a ball, drawn by a small program of the browser's 3D part (WebGL 2, in software on
 * our machines, so the same picture everywhere). One drawing surface for all; each map copies its picture into its own
 * canvas, so a frame never depends on the one before it. The camera comes from map-eye.tsx: lines and names drawn over it
 * with `project` lie exactly on the ground.
 */
import {useLayoutEffect, useRef} from 'react';
import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';
import {H, W} from '../core/zones';
import {clamp} from '../ui/time';
import type {Eye} from './map-eye';

/** A flat sheet: `box` in the world's square (0..1, Mercator), `px` its size, `z` its zoom level. */
export type Sheet = {
  file: string;
  z: number;
  src: string;
  box: [number, number, number, number];
  px: [number, number];
  /** Only for a view that asks for it by this name (another date). */ name?: string;
  date?: string;
};
export type Mood = 'day' | 'night';
const MOST = 7;

const VERT = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec3 C, R, U, F; uniform vec2 at, lat0; uniform float focal, k, high, across, lon0, night;
uniform sampler2D earth, air; uniform sampler2D s0, s1, s2, s3, s4, s5, s6;
uniform vec4 place[${MOST}]; uniform vec2 fade[${MOST}]; uniform int count;
out vec4 o;
const float PI = 3.14159265359;
float atanhs(float x) { float q = x * x; return abs(x) < .06 ? x * (1. + q * (1./3. + q * (.2 + q / 7.))) : .5 * log((1. + x) / (1. - x)); }
float atans(float y, float x) { float q = y / x; float w = q * q; return x > 0. && abs(q) < .06 ? q * (1. - w * (1./3. - w * (.2 - w / 7.))) : atan(y, x); }
vec3 lin(vec3 c) { return c * c; }
// from the finest sheet to the coarsest: left is what the ones before did not cover, and where nothing is left nobody looks
void layer(inout vec3 g, inout float left, sampler2D s, int i, vec2 dm, vec2 dx, vec2 dy) {
  if (i >= count || left <= .002) return;
  vec4 q = place[i]; vec2 uv = q.xy + dm * q.zw;
  vec2 e = min(uv, 1. - uv);
  float a = smoothstep(0., .13, min(e.x, e.y)) * fade[i].x;
  if (a <= 0.) return;
  g += lin(textureGrad(s, uv, dx * q.zw, dy * q.zw).rgb) * a * left;
  left *= 1. - a;
}
void main() {
  vec2 px = vec2(gl_FragCoord.x, high - gl_FragCoord.y) / k - at;
  vec3 D = normalize(F * focal + R * px.x - U * px.y);
  float b = dot(C, D) + D.z, c = dot(C, C) + 2. * C.z;
  float disc = b * b - c;
  vec3 O = C + vec3(0., 0., 1.);
  vec3 near = O - D * dot(O, D);                       // where the look comes closest to the middle of the ball
  float alt = length(near) - 1.;
  float pix = length(C) / focal / k;                   // one px out there
  float hit = clamp(.5 - alt / pix, 0., 1.);
  float space = smoothstep(1600., 8000., across);
  vec3 sun = normalize(-.62 * R + .5 * U - .62 * F);
  vec3 col = vec3(0.);
  // air beside the ball: a thin blue line, wider where the sun is
  float day = smoothstep(-.28, .45, dot(normalize(near), sun));
  float a = max(alt, 0.);
  vec3 line = vec3(.30, .58, 1.) * (.95 * exp(-a / .0055) + .16 * exp(-a / .024)) * mix(.05, 1., day);
  if (disc > 0. || hit > 0.) {
    float s = c / (-b + sqrt(max(disc, 0.)));
    vec3 p = C + s * D;
    vec3 N = normalize(vec3(p.xy, 1. + p.z));
    float X = lat0.y * (1. + p.z) - lat0.x * p.y;
    float dlon = atans(p.x, X);
    float dz = lat0.x * p.z + lat0.y * p.y;
    float Z = clamp(lat0.x + dz, -.99999, .99999);
    float dy = atanhs(clamp(dz / (1. - (lat0.x + dz) * lat0.x), -.999999, .999999));
    vec2 dm = vec2(dlon, -dy) / (2. * PI);
    vec2 ll = vec2((lon0 + dlon) / (2. * PI) + .5, .5 - asin(Z) / PI);
    vec2 gx = dFdx(dm), gy = dFdy(dm);
    gx.x -= round(gx.x); gy.x -= round(gy.x);   // behind the pole dlon jumps by a whole turn: without this one column of px takes the smallest, grey picture
    vec2 lx = vec2(gx.x, dFdx(ll.y)), ly = vec2(gy.x, dFdy(ll.y));
    vec3 g = vec3(0.); float left = 1.;
    layer(g, left, s0, 0, dm, gx, gy); layer(g, left, s1, 1, dm, gx, gy); layer(g, left, s2, 2, dm, gx, gy); layer(g, left, s3, 3, dm, gx, gy); layer(g, left, s4, 4, dm, gx, gy); layer(g, left, s5, 5, dm, gx, gy); layer(g, left, s6, 6, dm, gx, gy);
    if (left > .002) g += lin(textureGrad(earth, ll, lx, ly).rgb) * left;
    // the film's own light: brighter, clearer, a little warm in the light parts
    g *= 1.62;
    float l = dot(g, vec3(.25, .62, .13));
    g = max(mix(vec3(l), g, 1.1), 0.);
    g = g * (1. + g * .25) / (1. + g * .62);
    g *= mix(vec3(.96, 1., 1.05), vec3(1.05, 1., .93), smoothstep(.02, .4, l));
    vec2 sky = across > 1500. ? textureGrad(air, ll, lx, ly).rg : vec2(0.);
    float cloud = smoothstep(.10, 1., sky.g) * smoothstep(4200., 8800., across);
    float lit = dot(N, sun);
    float light = mix(1., smoothstep(-.12, .75, lit) * 1.12, space);
    vec3 lamps = vec3(1., .72, .36) * pow(sky.r, 1.5) * 1.6;
    // the sea gleams where the sun stands in it
    float sea = smoothstep(.0, .06, g.b - g.r * 1.15);
    vec3 hv = normalize(sun - D);
    g += vec3(1., .93, .8) * pow(max(dot(N, hv), 0.), 46.) * .20 * sea * space;
    g = mix(g, vec3(.93, .95, .98) * (.72 + .28 * smoothstep(.2, .9, lit)), cloud * .93);
    vec3 dark = vec3(l) * vec3(.018, .030, .062) + lamps * (1. - cloud * .8);
    g = mix(g * light + lamps * (1. - smoothstep(-.14, .1, lit)) * space * (1. - cloud * .8), dark, night);
    // air over the ground: at the rim of the ball, and far away when the camera leans
    float rim = pow(1. - clamp(dot(N, -D), 0., 1.), 3.2);
    g = mix(g, vec3(.26, .50, .92) * mix(light, .12, night), rim * .78 * space + .0);
    float away = max(0., s / length(C) - 1.);
    g = mix(g, vec3(.50, .62, .74) * mix(1., .06, night), (1. - exp(-away * 1.15)) * (1. - space) * .62);
    col = g;
  }
  col = mix(line * mix(1., .55, night) * smoothstep(300., 2500., across), col, hit);
  o = vec4(sqrt(clamp(col, 0., 1.)), 1.);
}`;

type Tex = {tex: WebGLTexture; used: number};
let gl: WebGL2RenderingContext | null = null;
let prog: WebGLProgram;
let clock = 0;
const textures = new Map<string, Promise<Tex>>();
const start = (): WebGL2RenderingContext => {
  if (gl) return gl;
  const g = document
    .createElement('canvas')
    .getContext('webgl2', {alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true});
  if (!g) throw new Error('the map needs WebGL 2, and this browser has none (a browser with SwiftShader has it)');
  const make = (type: number, src: string) => {
    const s = g.createShader(type)!;
    g.shaderSource(s, src);
    g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(`map: ${g.getShaderInfoLog(s)}`);
    return s;
  };
  prog = g.createProgram()!;
  g.attachShader(prog, make(g.VERTEX_SHADER, VERT));
  g.attachShader(prog, make(g.FRAGMENT_SHADER, FRAG));
  g.linkProgram(prog);
  g.useProgram(prog);
  g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer());
  g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
  const p = g.getAttribLocation(prog, 'p');
  g.enableVertexAttribArray(p);
  g.vertexAttribPointer(p, 2, g.FLOAT, false, 0, 0);
  return (gl = g);
};
const texture = (file: string): Promise<Tex> => {
  const have = textures.get(file);
  if (have) return have;
  const made = (async () => {
    const r = await fetch(staticFile(file));
    if (!r.ok)
      throw new Error(`the map's sheet ${file} is not there (${r.status}): python kit/maps/fetch.py <data> <film>`);
    const im = await createImageBitmap(await r.blob(), {premultiplyAlpha: 'none', colorSpaceConversion: 'none'});
    const g = start();
    const tex = g.createTexture()!;
    g.activeTexture(g.TEXTURE0);
    g.bindTexture(g.TEXTURE_2D, tex);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGB8, g.RGB, g.UNSIGNED_BYTE, im);
    im.close();
    g.generateMipmap(g.TEXTURE_2D);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, file.startsWith('maps/earth') ? g.REPEAT : g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    return {tex, used: 0};
  })();
  textures.set(file, made);
  return made;
};

export const mercY = (lat: number) => 0.5 - Math.atanh(Math.sin((lat * Math.PI) / 180)) / (2 * Math.PI);
/** The sheets of this height, the finest first, and how much of each is there: a finer one comes in before its px are needed. */
export const sheetsFor = (
  sheets: Sheet[],
  e: Eye,
  names: Record<string, number> = {},
): {sheet: Sheet; part: number}[] => {
  const {lat, lon, across} = e.view;
  const world = 40075 * Math.cos((lat * Math.PI) / 180);
  const [x, y, unit] = [(lon + 180) / 360, mercY(lat), across / world];
  // what the screen can show round the middle, some more where the camera leans; turned maps need the longer side both ways
  const lean = 1 + e.view.tilt / 45;
  const turned = Math.abs(Math.sin((e.view.turn * Math.PI) / 180));
  const [half, up] = [W / e.small, H / e.small].map(
    (v, i, [a, b]) => 0.62 * unit * lean * (v + turned * (i ? a! : b!)),
  ) as [number, number];
  const stage = across / e.small; // km for one stage px
  const off = ({box: [x0, y0, x1, y1]}: Sheet) => Math.hypot((x0 + x1) / 2 - x, (y0 + y1) / 2 - y);
  const all = sheets
    .flatMap((s) => {
      const [x0, y0, x1, y1] = s.box;
      const own = (world * (x1 - x0)) / s.px[0];
      const part =
        clamp((Math.log(5.4) - Math.log(stage / own)) / (Math.log(5.4) - Math.log(3.2))) *
        (s.name ? (names[s.name] ?? 0) : 1);
      return part > 0 && x > x0 - half && x < x1 + half && y > y0 - up && y < y1 + up
        ? [{sheet: s, part: part * part * (3 - 2 * part), own}]
        : [];
    })
    .sort((a, b) =>
      Math.abs(a.own / b.own - 1) < 0.2
        ? (a.sheet.name ? 0 : 1) - (b.sheet.name ? 0 : 1) || off(a.sheet) - off(b.sheet)
        : a.own - b.own,
    );
  // the widest one stays: under it is only the round Earth
  return all.length > MOST ? [...all.slice(0, MOST - 1), all[all.length - 1]!] : all;
};

const draw = (
  g: WebGL2RenderingContext,
  e: Eye,
  mood: number,
  list: {sheet: Sheet; part: number}[],
  tex: Tex[],
  k: number,
) => {
  const [w, h] = [Math.round(W * k), Math.round(H * k)];
  const c = g.canvas as HTMLCanvasElement;
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  g.viewport(0, 0, w, h);
  const u = (n: string) => g.getUniformLocation(prog, n);
  const {lat, lon, across} = e.view;
  g.uniform3fv(u('C'), e.c);
  g.uniform3fv(u('R'), e.r);
  g.uniform3fv(u('U'), e.u);
  g.uniform3fv(u('F'), e.f);
  g.uniform2fv(u('at'), e.at);
  g.uniform1f(u('focal'), e.focal);
  g.uniform1f(u('k'), k);
  g.uniform1f(u('high'), h);
  g.uniform1f(u('across'), across);
  g.uniform2f(u('lat0'), Math.sin((lat * Math.PI) / 180), Math.cos((lat * Math.PI) / 180));
  g.uniform1f(u('lon0'), (lon * Math.PI) / 180);
  g.uniform1f(u('night'), mood);
  tex.forEach((t, i) => {
    t.used = ++clock;
    g.activeTexture(g.TEXTURE0 + i);
    g.bindTexture(g.TEXTURE_2D, t.tex);
  });
  g.uniform1i(u('earth'), 0);
  g.uniform1i(u('air'), 1);
  for (let i = 0; i < MOST; i++)
    g.uniform1i(u(`s${i}`), 2 + Math.min(i, Math.max(0, list.length - 1)) - (list.length ? 0 : 2));
  g.uniform1i(u('count'), list.length);
  const [x, y] = [(lon + 180) / 360, mercY(lat)];
  list.forEach(
    (
      {
        sheet: {
          box: [x0, y0, x1, y1],
        },
        part,
      },
      i,
    ) => {
      g.uniform4f(u(`place[${i}]`), (x - x0) / (x1 - x0), (y - y0) / (y1 - y0), 1 / (x1 - x0), 1 / (y1 - y0));
      g.uniform2f(u(`fade[${i}]`), part, 0);
    },
  );
  g.drawArrays(g.TRIANGLES, 0, 3);
};
/** Sheets that no picture needed for a while give their memory back. */
const clear = async (keep: Set<string>) => {
  const old = [...textures.keys()].filter((f) => !keep.has(f));
  for (const f of old.slice(0, Math.max(0, textures.size - 9))) {
    const t = await textures.get(f)!;
    textures.delete(f);
    gl?.deleteTexture(t.tex);
  }
};

/** In 4K three px of four are enough where the finest sheet has no more to show: half the work, and the same picture. */
const sizeOf = (e: Eye, list: {sheet: Sheet; part: number}[], k: number): number => {
  const best = list.find((x) => x.part > 0.99)?.sheet;
  if (k <= 1.5 || !best) return k;
  const own = (40075 * Math.cos((e.view.lat * Math.PI) / 180) * (best.box[2] - best.box[0])) / best.px[0];
  return own > (1.25 * e.view.across) / e.small / k ? k * 0.75 : k;
};

export const Globe = ({
  eye,
  sheets,
  night = 0,
  names,
}: {
  eye: Eye;
  sheets: Sheet[];
  night?: number;
  names?: Record<string, number>;
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
  useLayoutEffect(() => {
    const handle = delayRender('the map');
    let live = true;
    const done = () => {
      if (live) {
        live = false;
        continueRender(handle);
      }
    };
    const list = sheetsFor(sheets, eye, names);
    const files = ['maps/earth.webp', 'maps/earth-air.webp', ...list.map((x) => x.sheet.file)];
    Promise.all(files.map(texture))
      .then(async (tex) => {
        if (!live || !ref.current) return done();
        const g = start();
        draw(g, eye, night, list, tex, sizeOf(eye, list, k));
        const c = ref.current;
        if (c.width !== g.canvas.width || c.height !== g.canvas.height) {
          c.width = g.canvas.width;
          c.height = g.canvas.height;
        }
        c.getContext('2d')!.drawImage(g.canvas, 0, 0);
        await clear(new Set(files));
        done();
      })
      .catch(cancelRender);
    return done;
  });
  return <canvas ref={ref} style={{position: 'absolute', left: 0, top: 0, width: W, height: H}} />;
};
