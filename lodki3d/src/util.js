import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
export const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
export const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const hash = (n, s = 0) => { let h = Math.imul(n | 0, 374761393) + Math.imul(s | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const m = (i, p) => (p ? ((i % p) + p) % p : i);
// Шум; p — период, чтобы текстуры стыковались
export function noise(x, y, s = 0, p = 0) { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const h = (a, b) => hash(m(a, p) + m(b, p) * 7919, s); return lerp(lerp(h(i, j), h(i + 1, j), u), lerp(h(i, j + 1), h(i + 1, j + 1), u), v); }
export function fbm(x, y, o = 4, s = 0, p = 0) { let a = .5, r = 0, n = 0; for (let k = 0; k < o; k++) { r += a * noise(x, y, s + k, p); n += a; x *= 2; y *= 2; p *= 2; a *= .5; } return r / n; }
export const V = (x, y, z) => new T.Vector3(x, y, z);
export const col = h => new T.Color(h);
export function xf(g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) { return g.applyMatrix4(new T.Matrix4().compose(V(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), V(sx, sy, sz))); }
export function merge(list) { return mergeGeometries(list.map(g => { const q = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k); return q; })); }
// Округлая форма вдоль линии с переменной толщиной: рукава, пряди, ветки, ноги
export function loft(pts, rad, seg = 8, rows = 0, flat = 1) {
  const c = new T.CatmullRomCurve3(pts.map(p => p.isVector3 ? p : V(...p))), n = rows || pts.length * 3, P = [], U = [], I = [], R = u => { const k = u * (rad.length - 1), i = Math.min(rad.length - 2, Math.floor(k)); return lerp(rad[i], rad[i + 1], ss(0, 1, k - i)); };
  let N = V(1, 0, 0); const t0 = c.getTangent(0); if (Math.abs(t0.x) > .9) N.set(0, 0, 1); const B = V(0, 0, 0);
  for (let i = 0; i <= n; i++) { const u = i / n, p = c.getPoint(u), t = c.getTangent(u); N.addScaledVector(t, -N.dot(t)).normalize(); B.crossVectors(t, N); const r = R(u); for (let j = 0; j <= seg; j++) { const a = j / seg * TAU, x = Math.cos(a) * r, y = Math.sin(a) * r * flat; P.push(p.x + N.x * x + B.x * y, p.y + N.y * x + B.y * y, p.z + N.z * x + B.z * y); U.push(j / seg, u); } }
  for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; I.push(a, a + 1, b, b, a + 1, b + 1); }
  for (const e of [0, n]) { const q = c.getPoint(e / n), k = P.length / 3; P.push(q.x, q.y, q.z); U.push(.5, e / n); for (let j = 0; j < seg; j++) { const a = e * (seg + 1) + j; e ? I.push(k, a, a + 1) : I.push(k, a + 1, a); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g;
}
// Развёртка по положению в пространстве: камень одного масштаба на всех стенах
export function project(g, s) { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = g.attributes.normal, u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i += 3) { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { x += n.getX(i + k); y += n.getY(i + k); z += n.getZ(i + k); } x = Math.abs(x); y = Math.abs(y); z = Math.abs(z); for (let k = i; k < i + 3; k++) { const a = y > x && y > z ? [p.getX(k), p.getZ(k)] : x > z ? [p.getZ(k), p.getY(k)] : [p.getX(k), p.getY(k)]; u[k * 2] = a[0] / s; u[k * 2 + 1] = a[1] / s; } } g.setAttribute('uv', new T.BufferAttribute(u, 2)); return g; }

// ---------- текстуры ----------
function tex(size, data, srgb) { const t = new T.DataTexture(data, size, size); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; if (srgb) t.colorSpace = T.SRGBColorSpace; t.needsUpdate = true; return t; }
export function relief(size, h, k, paint) {
  const H = new Float32Array(size * size), N = new Uint8Array(size * size * 4), C = paint && new Uint8Array(size * size * 4); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = h(x / size, y / size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = y * size + x, a = H[y * size + (x + 1) % size] - H[y * size + (x + size - 1) % size], b = H[((y + 1) % size) * size + x] - H[((y + size - 1) % size) * size + x], nx = -a * k, ny = -b * k, l = 1 / Math.hypot(nx, ny, 1); N.set([(nx * l * .5 + .5) * 255, (ny * l * .5 + .5) * 255, (l * .5 + .5) * 255, 255], i * 4); if (C) { const c = paint(x / size, y / size, H[i]); C.set([clamp(c[0]) * 255, clamp(c[1]) * 255, clamp(c[2]) * 255, 255], i * 4); } }
  return { normal: tex(size, N), map: C && tex(size, C, true) };
}
const once = {}; const memo = (k, f) => once[k] ||= f();
export const TEX = {
  stone: () => memo('stone', () => { const cell = (u, v) => { const r = Math.floor(v * 14), w = 7, x = u * w + (r % 2) * .5 + hash(r, 3) * .3; return [r, Math.floor(m(x, w)), x - Math.floor(x), v * 14 - r]; }; const id = (r, c) => hash(r * 31 + c, 5); return relief(512, (u, v) => { const [r, c, x, y] = cell(u, v), e = Math.min(x * 1.9, (1 - x) * 1.9, y, 1 - y); return ss(0, .13, e) * (.5 + .22 * id(r, c)) + .3 * fbm(u * 16, v * 16, 4, 9, 16); }, 5, (u, v) => { const [r, c, x, y] = cell(u, v), e = ss(0, .1, Math.min(x * 1.9, (1 - x) * 1.9, y, 1 - y)), q = (.36 + .14 * id(r, c) + .3 * (fbm(u * 6, v * 6, 4, 21, 6) - .5)) * (.6 + .4 * e); return [q * 1.03, q, q * .95]; }); }),
  slate: () => memo('slate', () => relief(256, (u, v) => { const r = Math.floor(v * 16), x = u * 14 + (r % 2) * .5; return (1 - (v * 16 - r)) * .7 + .25 * hash(r * 17 + Math.floor(m(x, 14)), 4) - (Math.abs(x - Math.floor(x) - .5) > .46 ? .35 : 0); }, 3, (u, v) => { const r = Math.floor(v * 16), q = .17 + .12 * hash(r * 17 + Math.floor(m(u * 14 + (r % 2) * .5, 14)), 6); return [q * .82, q * .95, q * 1.15]; })),
  rock: () => memo('rock', () => relief(512, (u, v) => fbm(u * 6, v * 6, 6, 31, 6) + .5 * Math.abs(fbm(u * 5, v * 10, 5, 41, 5) - .5), 14, (u, v) => { const q = .16 + .42 * fbm(u * 7, v * 7, 5, 51, 7) ** 1.5; return [q * .96, q, q * .97]; })),
  wood: () => memo('wood', () => { const g = (u, v) => fbm(u * 4, v * 64, 3, 61, 4) * .5 + .5 * fbm(u * 8, v * 32, 3, 65, 8); return relief(512, (u, v) => { const p = v * 6 % 1; return .55 * ss(0, .09, p) * (1 - .25 * p) + .25 * g(u, v); }, 6, (u, v) => { const p = v * 6 % 1, q = (.28 + .5 * g(u, v) + .12 * (hash(Math.floor(v * 6), 7) - .5)) * (.45 + .55 * ss(0, .06, p)); return [q * .78, q * .52, q * .34]; }); }),
  cloth: () => memo('cloth', () => relief(256, (u, v) => .35 * (Math.sin(u * TAU * 64) * Math.sin(v * TAU * 64)) + .6 * fbm(u * 8, v * 8, 4, 71, 8), 1.6)),
  hair: () => memo('hair', () => relief(256, (u, v) => fbm(u * 32, v * 2, 3, 81, 0), 4)),
  waves: () => memo('waves', () => relief(512, (u, v) => fbm(u * 5, v * 5, 6, 91, 5) + .3 * Math.abs(fbm(u * 9, v * 9, 4, 97, 9) - .5), 9).normal),
  soft: () => memo('soft', () => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), q = g.createRadialGradient(64, 64, 0, 64, 64, 64); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.25, 'rgba(255,255,255,.45)'); q.addColorStop(.6, 'rgba(255,255,255,.1)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); }),
  puff: () => memo('puff', () => { const s = 256, d = new Uint8Array(s * s * 4); for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const u = x / s, v = y / s, r = Math.hypot(u - .5, v - .5) * 2, a = ss(1, .15, r) * ss(.3, .75, fbm(u * 5, v * 3, 5, 111) + .12); d.set([255, 255, 255, a * 255], (y * s + x) * 4); } const t = tex(s, d); t.wrapS = t.wrapT = T.ClampToEdgeWrapping; return t; }),
  ring: () => memo('ring', () => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); for (const [r, a] of [[118, .8], [88, .45], [60, .25]]) { g.strokeStyle = `rgba(255,255,255,${a})`; g.lineWidth = 5; g.filter = 'blur(3px)'; g.beginPath(); g.arc(128, 128, r, 0, TAU); g.stroke(); } return new T.CanvasTexture(c); }),
};
export function glow(color, size, a = 1) { const s = new T.Sprite(new T.SpriteMaterial({ map: TEX.soft(), color, transparent: true, opacity: a, blending: T.AdditiveBlending, depthWrite: false, fog: true })); s.scale.setScalar(size); return s; }
