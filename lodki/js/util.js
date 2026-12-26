const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), lerp = (a, b, t) => a + (b - a) * t;
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (n, s = 0) => { let h = Math.imul(n | 0, 374761393) + Math.imul(s | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const noise = (x, s = 0) => { const i = Math.floor(x), f = x - i; return lerp(hash(i, s), hash(i + 1, s), f * f * (3 - 2 * f)); };
const wrap = (x, n) => ((x % n) + n) % n;
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (a, b, t) => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t), css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const ell = (g, x, y, a, b, c, r = 0) => { if (c) g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, r, 0, TAU); g.fill(); };
const box = (g, x, y, w, h, r, c) => { if (c) g.fillStyle = c; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
const arc = (g, x, y, r, a, b, c, w = 1.4) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, r, a, b); g.stroke(); };
const poly = (g, p, c) => { if (c) g.fillStyle = c; g.beginPath(); p.forEach(([x, y]) => g.lineTo(x, y)); g.closePath(); g.fill(); };
// Мягкое пятно света или тумана; цвета округляются, чтобы заготовок было немного
let GLOW = {}, glows = 0;
function glow(g, x, y, r, c, a = 1, op = 'lighter', flat = 1) {
  c = c.map(q => Math.round(q / 10) * 10); const k = c.join(); let s = GLOW[k];
  if (!s) { if (++glows > 80) { GLOW = {}; glows = 1; } s = GLOW[k] = document.createElement('canvas'); s.width = s.height = 128; const q = s.getContext('2d'), z = q.createRadialGradient(64, 64, 0, 64, 64, 64); z.addColorStop(0, css(c)); z.addColorStop(.35, css(c, .42)); z.addColorStop(.7, css(c, .09)); z.addColorStop(1, css(c, 0)); q.fillStyle = z; q.fillRect(0, 0, 128, 128); }
  if (a <= .003) return; const o = g.globalAlpha; g.globalAlpha = o * Math.min(1, a); g.globalCompositeOperation = op; g.drawImage(s, x - r, y - r * flat, r * 2, r * 2 * flat); g.globalCompositeOperation = 'source-over'; g.globalAlpha = o;
}
