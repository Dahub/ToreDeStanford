// ============================================================================
//  Bruits GLSL du projet en TSL (voie WebGPU), ligne à ligne : snoise (bruit simplex 3D d'Ashima, celui de NOISE dans
//  index.html), hash33, fbm (6 octaves), fbm4 (4 octaves), craters. Ce ne sont pas les bruits de three (mx_noise…) :
//  ceux-là donneraient une autre Voie lactée et une autre planète.
//  Chaque fonction est une vraie fonction du shader (setLayout) : sans cela, fbm recopierait snoise six fois en ligne.
// ============================================================================
import {
  Fn, vec2, vec3, vec4, float, floor, fract, dot, step, min, max, abs, exp, length, Loop, If, Continue,
} from 'three/tsl';

const mod289 = (x) => x.sub(floor(x.mul(1.0 / 289.0)).mul(289.0));
const permute = (x) => mod289(x.mul(34.0).add(1.0).mul(x));
const taylorInvSqrt = (r) => float(1.79284291400159).sub(r.mul(0.85373472095314));

export const snoise = Fn(([v]) => {
  const C = vec2(1.0 / 6.0, 1.0 / 3.0), D = vec4(0.0, 0.5, 1.0, 2.0);
  const i = floor(v.add(dot(v, C.yyy))).toVar();
  const x0 = v.sub(i).add(dot(i, C.xxx)).toVar();
  const g = step(x0.yzx, x0.xyz), l = float(1.0).sub(g);
  const i1 = min(g.xyz, l.zxy).toVar(), i2 = max(g.xyz, l.zxy).toVar();
  const x1 = x0.sub(i1).add(C.xxx), x2 = x0.sub(i2).add(C.yyy), x3 = x0.sub(D.yyy);
  i.assign(mod289(i));
  const p = permute(permute(permute(i.z.add(vec4(0.0, i1.z, i2.z, 1.0))).add(i.y).add(vec4(0.0, i1.y, i2.y, 1.0))).add(i.x).add(vec4(0.0, i1.x, i2.x, 1.0))).toVar();
  const n_ = float(0.142857142857), ns = n_.mul(D.wyz).sub(D.xzx);
  const j = p.sub(floor(p.mul(ns.z).mul(ns.z)).mul(49.0)).toVar();
  const x_ = floor(j.mul(ns.z)).toVar(), y_ = floor(j.sub(x_.mul(7.0)));
  const x = x_.mul(ns.x).add(ns.yyyy).toVar(), y = y_.mul(ns.x).add(ns.yyyy).toVar();
  const h = float(1.0).sub(abs(x)).sub(abs(y)).toVar();
  const b0 = vec4(x.xy, y.xy), b1 = vec4(x.zw, y.zw);
  const s0 = floor(b0).mul(2.0).add(1.0), s1 = floor(b1).mul(2.0).add(1.0), sh = step(h, vec4(0.0)).negate();
  const a0 = b0.xzyw.add(s0.xzyw.mul(sh.xxyy)).toVar(), a1 = b1.xzyw.add(s1.xzyw.mul(sh.zzww)).toVar();
  const p0 = vec3(a0.xy, h.x).toVar(), p1 = vec3(a0.zw, h.y).toVar(), p2 = vec3(a1.xy, h.z).toVar(), p3 = vec3(a1.zw, h.w).toVar();
  const norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3))).toVar();
  p0.mulAssign(norm.x); p1.mulAssign(norm.y); p2.mulAssign(norm.z); p3.mulAssign(norm.w);
  const m = max(float(0.6).sub(vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3))), 0.0).toVar();
  m.assign(m.mul(m));
  return float(42.0).mul(dot(m.mul(m), vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3))));
}).setLayout({ name: 'snoise', type: 'float', inputs: [{ name: 'v', type: 'vec3' }] });

export const hash33 = Fn(([p0]) => {
  const p = fract(p0.mul(vec3(0.1031, 0.1030, 0.0973))).toVar();
  p.addAssign(dot(p, p.yxz.add(33.33)));
  return fract(p.xxy.add(p.yxx).mul(p.zyx));
}).setLayout({ name: 'hash33', type: 'vec3', inputs: [{ name: 'p0', type: 'vec3' }] });

const fbmN = (n, nom) => Fn(([p0]) => {
  const p = vec3(p0).toVar(), s = float(0.0).toVar();
  let a = 0.5;
  for (let i = 0; i < n; i++) {
    s.addAssign(snoise(p).mul(a));
    if (i < n - 1) p.assign(p.mul(2.03).add(vec3(1.7, 9.2, 3.1)));
    a *= 0.5;
  }
  return s;
}).setLayout({ name: nom, type: 'float', inputs: [{ name: 'p0', type: 'vec3' }] });
export const fbm = fbmN(6, 'fbm6');
export const fbm4 = fbmN(4, 'fbm4');

// cratères : bol et rebord, une cellule sur deux, 27 cellules voisines
export const craters = Fn(([p]) => {
  const i = floor(p).toVar(), f = fract(p).toVar(), h = float(0.0).toVar();
  Loop({ start: -1, end: 1, condition: '<=', name: 'cx' }, ({ cx }) => {
    Loop({ start: -1, end: 1, condition: '<=', name: 'cy' }, ({ cy }) => {
      Loop({ start: -1, end: 1, condition: '<=', name: 'cz' }, ({ cz }) => {
        const g = vec3(float(cx), float(cy), float(cz)).toVar();
        const o = hash33(i.add(g)).toVar();
        If(fract(o.x.mul(7.13).add(o.y.mul(3.7)).add(o.z.mul(1.3))).lessThan(0.5), () => { Continue(); });
        const rad = float(0.16).add(o.x.mul(o.x).mul(0.3)).toVar();
        const k = length(g.add(o).sub(f)).div(rad).toVar();
        If(k.greaterThan(1.7), () => { Continue(); });
        const bowl = k.lessThan(1.0).select(k.mul(k).sub(1.0), 0.0);
        const e = k.sub(1.0).mul(3.2);
        const rim = exp(e.mul(e).negate());   // GLSL : pow(x, 2.0), x négatif compris (le compilateur en fait x·x)
        h.addAssign(bowl.mul(0.8).add(rim.mul(0.35)).mul(rad));
      });
    });
  });
  return h;
}).setLayout({ name: 'craters', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] });
