// Распознавание линий ладони по фото прямо на телефоне, без сервера.
// Классическая обработка изображения: маска кожи → область ладони → выделение тёмных складок
// (морфологический «чёрный цилиндр») → утоньшение до скелета → разбор линий по положению.
// Результат — координаты линий для отрисовки поверх фото и разметка для расшифровки.
// Это приближение: точность зависит от света и чёткости, поэтому результат всегда можно поправить.
import type { PalmAnswers } from './palm';

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 байта на пиксель */
  data: Uint8Array | Uint8ClampedArray;
}

export type LineKey = 'life' | 'head' | 'heart' | 'fate' | 'sun' | 'mercury';

export const LINE_NAMES: Record<LineKey, string> = {
  life: 'Линия жизни',
  head: 'Линия ума',
  heart: 'Линия сердца',
  fate: 'Линия судьбы',
  sun: 'Линия Солнца',
  mercury: 'Линия Меркурия',
};

export const LINE_COLORS: Record<LineKey, string> = {
  life: '#FF6B6B',
  head: '#4FC3F7',
  heart: '#FF8AD8',
  fate: '#FFD54F',
  sun: '#FFA726',
  mercury: '#81C784',
};

export interface DetectedLine {
  key: LineKey;
  /** Отрезки линии в долях ширины и высоты фото (0…1) */
  segments: [number, number][][];
  /** Насколько линия выражена: 1 — на пороге, больше — чётче */
  strength: number;
}

/** Что сохраняем в разборе вместо фото: только линии и контур ладони */
export interface PalmTrace {
  /** Ширина / высота фото */
  aspect: number;
  palm: PalmDetection['palm'];
  thumbSide: 'left' | 'right';
  lines: DetectedLine[];
}

export function toTrace(d: PalmDetection, width: number, height: number): PalmTrace {
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    aspect: r(width / height),
    palm: { x0: r(d.palm.x0), y0: r(d.palm.y0), x1: r(d.palm.x1), y1: r(d.palm.y1) },
    thumbSide: d.thumbSide,
    lines: d.lines.map((l) => ({ key: l.key, strength: r(l.strength), segments: l.segments.map((s) => s.map(([x, y]) => [r(x), r(y)] as [number, number])) })),
  };
}

export interface PalmDetection {
  ok: boolean;
  /** Почему не получилось — для человека */
  reason?: string;
  thumbSide: 'left' | 'right';
  /** Прямоугольник ладони в долях фото */
  palm: { x0: number; y0: number; x1: number; y1: number };
  lines: DetectedLine[];
  answers: Partial<PalmAnswers>;
  /** Сколько «линейности» на ладони — для сравнения двух рук */
  density: number;
  /** Пальцы удалось выделить — форма руки определена надёжнее */
  fingersFound: boolean;
  /** Для отладки: все найденные отрезки */
  debugMaps?: { w: number; h: number; bin: number[]; skel: number[]; hand: number[]; bh: number[] };
  debug?: { img: [number, number][]; t: [number, number]; v: [number, number]; len: number; strength: number }[];
}

const MAX_SIDE = 480;

// ---------- Базовые операции над картинкой ----------

function downsample(px: Pixels, max = MAX_SIDE): { w: number; h: number; r: Float32Array; g: Float32Array; b: Float32Array } {
  const k = Math.max(1, Math.max(px.width, px.height) / max);
  const w = Math.max(1, Math.round(px.width / k));
  const h = Math.max(1, Math.round(px.height / k));
  const r = new Float32Array(w * h);
  const g = new Float32Array(w * h);
  const b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor(y * k);
    const sy1 = Math.min(px.height, Math.max(sy0 + 1, Math.floor((y + 1) * k)));
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x * k);
      const sx1 = Math.min(px.width, Math.max(sx0 + 1, Math.floor((x + 1) * k)));
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let n = 0;
      for (let yy = sy0; yy < sy1; yy++) {
        let i = (yy * px.width + sx0) * 4;
        for (let xx = sx0; xx < sx1; xx++, i += 4) {
          sr += px.data[i];
          sg += px.data[i + 1];
          sb += px.data[i + 2];
          n++;
        }
      }
      const o = y * w + x;
      r[o] = sr / n;
      g[o] = sg / n;
      b[o] = sb / n;
    }
  }
  return { w, h, r, g, b };
}

/** Размытие Гаусса (раздельное по строкам и столбцам) */
function gaussBlur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.5));
  const k: number[] = [];
  let ks = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    k.push(v);
    ks += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += src[y * w + Math.min(w - 1, Math.max(0, x + j))] * k[j + r];
      tmp[y * w + x] = s;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += tmp[Math.min(h - 1, Math.max(0, y + j)) * w + x] * k[j + r];
      out[y * w + x] = s;
    }
  return out;
}

/** Сумма в квадрате 2r+1 по бинарной маске (для морфологии) */
function boxCount(mask: Uint8Array, w: number, h: number, r: number): Int32Array {
  const ii = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += mask[y * w + x];
      ii[(y + 1) * (w + 1) + x + 1] = ii[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Int32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      out[y * w + x] = ii[y1 * (w + 1) + x1] - ii[y0 * (w + 1) + x1] - ii[y1 * (w + 1) + x0] + ii[y0 * (w + 1) + x0];
    }
  }
  return out;
}

function dilate(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const c = boxCount(m, w, h, r);
  const o = new Uint8Array(w * h);
  for (let i = 0; i < o.length; i++) o[i] = c[i] > 0 ? 1 : 0;
  return o;
}

function erode(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const c = boxCount(m, w, h, r);
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ny = Math.min(h, y + r + 1) - Math.max(0, y - r);
    for (let x = 0; x < w; x++) {
      const nx = Math.min(w, x + r + 1) - Math.max(0, x - r);
      o[y * w + x] = c[y * w + x] === nx * ny ? 1 : 0;
    }
  }
  return o;
}

/** Компоненты связности (8 соседей): метки и размеры */
function components(m: Uint8Array, w: number, h: number): { labels: Int32Array; sizes: number[] } {
  const labels = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || labels[i] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    labels[i] = id;
    stack.push(i);
    while (stack.length) {
      const p = stack.pop()!;
      n++;
      const px = p % w;
      const py = (p - px) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = py + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = px + dx;
          if (xx < 0 || xx >= w || (!dx && !dy)) continue;
          const q = yy * w + xx;
          if (m[q] && labels[q] < 0) {
            labels[q] = id;
            stack.push(q);
          }
        }
      }
    }
    sizes.push(n);
  }
  return { labels, sizes };
}

/** Утоньшение Чжана — Суня: линия толщиной в один пиксель */
function skeletonize(src: Uint8Array, w: number, h: number): Uint8Array {
  const m = src.slice();
  const del: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!m[i]) continue;
          const p2 = m[i - w];
          const p3 = m[i - w + 1];
          const p4 = m[i + 1];
          const p5 = m[i + w + 1];
          const p6 = m[i + w];
          const p7 = m[i + w - 1];
          const p8 = m[i - 1];
          const p9 = m[i - w - 1];
          const bn = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (bn < 2 || bn > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let a = 0;
          for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) a++;
          if (a !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          del.push(i);
        }
      }
      if (del.length) changed = true;
      for (const i of del) m[i] = 0;
    }
  }
  return m;
}

/** Самые длинные пути в скелете: основной путь компоненты, затем ответвления */
function tracePaths(skel: Uint8Array, w: number, h: number, minLen: number): number[][] {
  const left = skel.slice();
  const paths: number[][] = [];
  const nb = (p: number) => {
    const out: number[] = [];
    const x = p % w;
    const y = (p - x) / w;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && left[yy * w + xx]) out.push(yy * w + xx);
      }
    return out;
  };
  const bfs = (start: number) => {
    const dist = new Map<number, number>([[start, 0]]);
    const parent = new Map<number, number>();
    const q = [start];
    let far = start;
    for (let qi = 0; qi < q.length; qi++) {
      const p = q[qi];
      for (const n of nb(p)) {
        if (dist.has(n)) continue;
        dist.set(n, dist.get(p)! + 1);
        parent.set(n, p);
        q.push(n);
        if (dist.get(n)! > dist.get(far)!) far = n;
      }
    }
    return { far, parent, all: q };
  };
  for (let guard = 0; guard < 400; guard++) {
    let seed = -1;
    for (let i = 0; i < left.length; i++)
      if (left[i]) {
        seed = i;
        break;
      }
    if (seed < 0) break;
    const a = bfs(seed);
    const b = bfs(a.far);
    const path: number[] = [];
    for (let p: number | undefined = b.far; p !== undefined; p = b.parent.get(p)) path.push(p);
    if (path.length >= minLen) {
      paths.push(path);
      for (const p of path) left[p] = 0;
      // Пиксели вплотную к пути тоже убираем, чтобы не получить «двойников»
      for (const p of path) for (const n of nb(p)) if (nb(n).length <= 1) left[n] = 0;
    } else {
      for (const p of b.all) left[p] = 0;
    }
  }
  return paths;
}

// ---------- Признаки отрезка в системе координат ладони ----------

interface Seg {
  /** Точки в системе ладони: t — от стороны большого пальца (0) к мизинцу (1), v — от пальцев (0) к запястью (1) */
  tv: [number, number][];
  img: [number, number][];
  len: number;
  tMin: number;
  tMax: number;
  vMin: number;
  vMax: number;
  ct: number;
  cv: number;
  horiz: boolean;
  vert: boolean;
  strength: number;
}

function makeSeg(tv: [number, number][], img: [number, number][], strength: number): Seg {
  let len = 0;
  for (let i = 1; i < tv.length; i++) len += Math.hypot(tv[i][0] - tv[i - 1][0], tv[i][1] - tv[i - 1][1]);
  const ts = tv.map((p) => p[0]);
  const vs = tv.map((p) => p[1]);
  const tMin = Math.min(...ts);
  const tMax = Math.max(...ts);
  const vMin = Math.min(...vs);
  const vMax = Math.max(...vs);
  const dt = tMax - tMin;
  const dv = vMax - vMin;
  return {
    tv,
    img,
    len,
    tMin,
    tMax,
    vMin,
    vMax,
    ct: ts.reduce((a, b) => a + b, 0) / ts.length,
    cv: vs.reduce((a, b) => a + b, 0) / vs.length,
    horiz: dt > dv * 1.15,
    vert: dv > dt * 1.4,
    strength,
  };
}

/** Точка отрезка с наименьшим t (у большого пальца) и с наибольшим */
const endAtThumb = (s: Seg) => s.tv.reduce((a, b) => (b[0] < a[0] ? b : a));
const endAtEdge = (s: Seg) => s.tv.reduce((a, b) => (b[0] > a[0] ? b : a));
const topPoint = (s: Seg) => s.tv.reduce((a, b) => (b[1] < a[1] ? b : a));

function score(key: LineKey, s: Seg): number {
  const L = s.len;
  switch (key) {
    case 'heart':
      if (!s.horiz || s.cv > 0.42 || s.tMax < 0.55) return 0;
      return L * (1.2 - Math.abs(s.cv - 0.15) * 2);
    case 'head':
      if (s.vert || s.cv < 0.18 || s.cv > 0.68 || s.tMin > 0.5) return 0;
      return L * (1.1 - Math.abs(s.cv - 0.4) * 2);
    case 'life':
      if (s.tMin > 0.45 || s.ct > 0.55 || s.vMax < 0.45 || s.horiz) return 0;
      return L * (1.2 - s.ct);
    case 'fate':
      if (!s.vert || s.ct < 0.3 || s.ct > 0.68 || s.vMax - s.vMin < 0.18) return 0;
      return L * (1 - Math.abs(s.ct - 0.48));
    case 'sun':
      if (!s.vert || s.ct < 0.58 || s.ct > 0.9 || s.vMin > 0.55) return 0;
      return L * 0.8;
    case 'mercury': {
      if (s.horiz || s.vert) return 0;
      const top = topPoint(s);
      if (top[0] < 0.62 || s.vMax < 0.45 || s.tMin > 0.75) return 0;
      return L * 0.7;
    }
  }
}

// ---------- Главная функция ----------

export function detectPalm(px: Pixels, opts: { hand?: 'left' | 'right'; debug?: boolean } = {}): PalmDetection {
  const fail = (reason: string): PalmDetection => ({
    ok: false,
    reason,
    thumbSide: opts.hand === 'left' ? 'left' : 'right',
    palm: { x0: 0, y0: 0, x1: 1, y1: 1 },
    lines: [],
    answers: {},
    density: 0,
    fingersFound: false,
  });
  const { w, h, r, g, b } = downsample(px);
  const N = w * h;
  const Y = new Float32Array(N);
  const Cr = new Float32Array(N);
  const Cb = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const y = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];
    Y[i] = y;
    Cr[i] = (r[i] - y) * 0.713 + 128;
    Cb[i] = (b[i] - y) * 0.564 + 128;
  }

  // 1. Кожа: цвет в центре кадра (ладонь в центре) — с запасом; иначе общий диапазон кожи
  const cx0 = Math.floor(w * 0.35);
  const cx1 = Math.ceil(w * 0.65);
  const cy0 = Math.floor(h * 0.4);
  const cy1 = Math.ceil(h * 0.75);
  const crs: number[] = [];
  const cbs: number[] = [];
  for (let y = cy0; y < cy1; y++)
    for (let x = cx0; x < cx1; x++) {
      crs.push(Cr[y * w + x]);
      cbs.push(Cb[y * w + x]);
    }
  crs.sort((a, c) => a - c);
  cbs.sort((a, c) => a - c);
  const mCr = crs[crs.length >> 1];
  const mCb = cbs[cbs.length >> 1];
  const centerIsSkin = mCr > 128 && mCr < 185 && mCb > 70 && mCb < 140;
  // Пробуем несколько порогов похожести на цвет кожи и берём первый, где рука чётко отделилась от фона
  const D = new Float32Array(N);
  for (let i = 0; i < N; i++) D[i] = Math.hypot(Cr[i] - mCr, Cb[i] - mCb);
  const otsu = (() => {
    const hist = new Array(64).fill(0);
    for (let i = 0; i < N; i++) hist[Math.min(63, Math.floor(D[i]))]++;
    let best = 16;
    let bestVar = -1;
    let w0 = 0;
    let s0 = 0;
    let total = 0;
    for (let t = 0; t < 64; t++) total += t * hist[t];
    for (let t = 0; t < 63; t++) {
      w0 += hist[t];
      s0 += t * hist[t];
      const w1 = N - w0;
      if (!w0 || !w1) continue;
      const m0 = s0 / w0;
      const m1 = (total - s0) / w1;
      const v = w0 * w1 * (m0 - m1) * (m0 - m1);
      if (v > bestVar) {
        bestVar = v;
        best = t + 1;
      }
    }
    return best;
  })();
  const segment = (test: (i: number) => boolean) => {
    let m: Uint8Array = new Uint8Array(N);
    for (let i = 0; i < N; i++) m[i] = test(i) ? 1 : 0;
    m = erode(dilate(m, w, h, 1), w, h, 1);
    m = dilate(erode(m, w, h, 1), w, h, 1);
    const comp = components(m, w, h);
    if (!comp.sizes.length) return null;
    // Берём компоненту, которой больше всего в центре кадра
    const votes = new Map<number, number>();
    for (let y = cy0; y < cy1; y++)
      for (let x = cx0; x < cx1; x++) {
        const l = comp.labels[y * w + x];
        if (l >= 0) votes.set(l, (votes.get(l) ?? 0) + 1);
      }
    let pick = -1;
    let pv = 0;
    for (const [l, v] of votes)
      if (v > pv) {
        pv = v;
        pick = l;
      }
    if (pick < 0) pick = comp.sizes.indexOf(Math.max(...comp.sizes));
    const hm = new Uint8Array(N);
    for (let i = 0; i < N; i++) hm[i] = comp.labels[i] === pick ? 1 : 0;
    // Заполняем дыры: всё, что не достижимо от края кадра по фону, — рука
    const bg = new Uint8Array(N);
    const st: number[] = [];
    for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
    for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
    while (st.length) {
      const p = st.pop()!;
      if (bg[p] || hm[p]) continue;
      bg[p] = 1;
      const x = p % w;
      const y = (p - x) / w;
      if (x > 0) st.push(p - 1);
      if (x < w - 1) st.push(p + 1);
      if (y > 0) st.push(p - w);
      if (y < h - 1) st.push(p + w);
    }
    let ar = 0;
    for (let i = 0; i < N; i++) {
      if (!bg[i]) hm[i] = 1;
      ar += hm[i];
    }
    return { hm, ar };
  };
  const tries: ((i: number) => boolean)[] = centerIsSkin
    ? [16, 12, 9, 7].map((t) => (i: number) => Math.abs(Cr[i] - mCr) < t && Math.abs(Cb[i] - mCb) < t && Y[i] > 30)
    : [];
  tries.push((i) => D[i] < otsu && Y[i] > 30);
  tries.push((i) => Cr[i] > 133 && Cr[i] < 180 && Cb[i] > 77 && Cb[i] < 135 && Y[i] > 40);
  // Каждый вариант маски оцениваем: ладонь — крупный «круг» внутри руки, а фон (стол, стена)
  // обычно касается верхнего и боковых краёв кадра. Берём вариант с лучшей оценкой.
  const dist = (m: Uint8Array) => {
    const dd = new Float32Array(N);
    const INF = 1e9;
    for (let i = 0; i < N; i++) dd[i] = m[i] ? INF : 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!dd[i]) continue;
        let v = dd[i];
        v = Math.min(v, x > 0 ? dd[i - 1] + 1 : 1, y > 0 ? dd[i - w] + 1 : 1, x > 0 && y > 0 ? dd[i - w - 1] + 1.414 : 1.414, x < w - 1 && y > 0 ? dd[i - w + 1] + 1.414 : 1.414);
        dd[i] = v;
      }
    for (let y = h - 1; y >= 0; y--)
      for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!dd[i]) continue;
        let v = dd[i];
        v = Math.min(v, x < w - 1 ? dd[i + 1] + 1 : 1, y < h - 1 ? dd[i + w] + 1 : 1, x < w - 1 && y < h - 1 ? dd[i + w + 1] + 1.414 : 1.414, x > 0 && y < h - 1 ? dd[i + w - 1] + 1.414 : 1.414);
        dd[i] = v;
      }
    let best = 0;
    let bi = 0;
    for (let i = 0; i < N; i++)
      if (dd[i] > best) {
        best = dd[i];
        bi = i;
      }
    return { r: best, cx: bi % w, cy: Math.floor(bi / w) };
  };
  let hand: Uint8Array = new Uint8Array(N);
  let area = 0;
  let circle = { r: 0, cx: w >> 1, cy: h >> 1 };
  let bestScore = -Infinity;
  for (const t of tries) {
    const r0 = segment(t);
    if (!r0) continue;
    const A = r0.ar / N;
    if (A < 0.05 || A > 0.85) {
      if (bestScore === -Infinity && r0.ar > area) {
        hand = r0.hm;
        area = r0.ar;
      }
      continue;
    }
    let edge = 0;
    for (let x = 0; x < w; x++) edge += r0.hm[x];
    for (let y = 0; y < h; y++) edge += r0.hm[y * w] + r0.hm[y * w + w - 1];
    const B = edge / (w + 2 * h);
    const c = dist(r0.hm);
    const score = c.r / Math.min(w, h) - 0.45 * B;
    if (score > bestScore) {
      bestScore = score;
      hand = r0.hm;
      area = r0.ar;
      circle = c;
    }
  }
  if (area < N * 0.05) return fail('Ладонь на фото слишком маленькая или сливается с фоном. Поднесите камеру ближе (25–30 см) и снимите на однотонном фоне.');
  if (bestScore === -Infinity || area > N * 0.9) return fail('Не удалось отделить ладонь от фона. Снимите на однотонном фоне, который отличается от цвета кожи.');

  // 2. Профиль по строкам: участки руки в каждой строке
  let hy0 = h;
  let hy1 = -1;
  const runs: [number, number][][] = [];
  for (let y = 0; y < h; y++) {
    const rr: [number, number][] = [];
    let s = -1;
    for (let x = 0; x <= w; x++) {
      const on = x < w && hand[y * w + x];
      if (on && s < 0) s = x;
      if (!on && s >= 0) {
        if (x - s >= 2) rr.push([s, x - 1]);
        s = -1;
      }
    }
    runs.push(rr);
    if (rr.length) {
      hy0 = Math.min(hy0, y);
      hy1 = Math.max(hy1, y);
    }
  }
  const handH = hy1 - hy0 + 1;
  if (handH < h * 0.3) return fail('Ладонь на фото видна не целиком. Снимите от запястья до кончиков пальцев.');
  // Пальцы: последняя строка в верхних 65 % руки, где видно 3+ отдельных участка
  let fingerRow = -1;
  for (let y = hy0; y < hy0 + handH * 0.65; y++) if (runs[y].filter(([a, c]) => c - a >= 3).length >= 3) fingerRow = y;
  const fingersFound = fingerRow > hy0 + handH * 0.15;
  const widest = (y: number) => runs[y].reduce((a, c) => (c[1] - c[0] > a[1] - a[0] ? c : a), [0, -1] as [number, number]);
  const wOf = (y: number) => {
    const [a2, c2] = widest(y);
    return c2 - a2 + 1;
  };
  // Запястье: ниже середины руки ширина основного участка заметно падает (дальше — предплечье)
  const mid: number[] = [];
  for (let y = Math.round(hy0 + handH * 0.4); y < hy0 + handH * 0.75; y++) mid.push(wOf(y));
  mid.sort((x, y) => x - y);
  const medW = mid[mid.length >> 1] || 1;
  let wrist = hy1;
  for (let y = Math.round(hy0 + handH * 0.55); y <= hy1; y++) {
    if (wOf(y) < medW * 0.75) {
      wrist = y;
      break;
    }
  }
  // Ладонь — по вписанному кругу: он касается краёв ладони, пальцы и запястье в него не попадают
  const cr = circle.r || medW / 2;
  let palmTop = Math.max(hy0, Math.round(circle.cy - cr * 1.05));
  wrist = Math.min(hy1, Math.round(circle.cy + cr * 1.2));
  if (!circle.r) {
    palmTop = fingersFound ? fingerRow + Math.round(handH * 0.02) : Math.round(hy0 + (wrist - hy0) * 0.43);
    if (wrist - palmTop < medW * 0.6) palmTop = Math.max(hy0, wrist - Math.round(medW * 0.95));
  }
  // Края ладони: участок руки в строке через центр круга, не шире 2,3 радиуса
  const runAt = (y: number) => runs[y].find(([a2, c2]) => a2 <= circle.cx && c2 >= circle.cx) ?? widest(y);
  const [ra, rb] = runAt(Math.max(0, Math.min(h - 1, Math.round(circle.cy - cr * 0.4))));
  const pl0 = circle.r ? Math.max(ra, Math.round(circle.cx - cr * 1.15)) : ra;
  const pr0 = circle.r ? Math.min(rb, Math.round(circle.cx + cr * 1.15)) : rb;
  const palmW = Math.max(8, pr0 - pl0 + 1);
  const palmH = Math.max(8, wrist - palmTop);

  // 3. Сторона большого пальца: отдельный участок или выпуклость сбоку в нижней половине ладони
  let leftVotes = 0;
  let rightVotes = 0;
  for (let y = palmTop + Math.round(palmH * 0.35); y < wrist; y++) {
    const rr = runs[y];
    if (!rr.length) continue;
    const main = widest(y);
    for (const run of rr) {
      if (run === main) continue;
      if (run[1] < main[0]) leftVotes += 2;
      else if (run[0] > main[1]) rightVotes += 2;
    }
    if (main[0] < pl0 - palmW * 0.04) leftVotes++;
    if (main[1] > pr0 + palmW * 0.04) rightVotes++;
  }
  const thumbSide: 'left' | 'right' =
    leftVotes === rightVotes ? (opts.hand === 'left' ? 'left' : 'right') : leftVotes > rightVotes ? 'left' : 'right';

  const toT = (x: number) => (thumbSide === 'left' ? (x - pl0) / palmW : (pr0 - x) / palmW);
  const toV = (y: number) => (y - palmTop) / palmH;

  // 4. Складки — «долины» яркости: по вторым производным (матрица Гессе) на двух масштабах.
  // Отклик сильный вдоль тонкой тёмной линии и слабый на плавных тенях и пятнах.
  const scale = palmW / 200; // размеры складок — относительно ширины ладони
  const bhs = new Float32Array(N);
  // Складки лучше видны в зелёном и синем каналах: красный свет рассеивается в коже и «размывает» их
  const Lc = new Float32Array(N);
  // Направление складки в каждой точке (вдоль линии)
  const dirX = new Float32Array(N);
  const dirY = new Float32Array(N);
  for (let i = 0; i < N; i++) Lc[i] = 0.25 * r[i] + 0.55 * g[i] + 0.2 * b[i];
  for (const sg of [0.9 * Math.max(0.8, scale), 1.5 * Math.max(0.8, scale), 2.4 * Math.max(0.8, scale)]) {
    const G = gaussBlur(Lc, w, h, sg);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const ixx = G[i - 1] - 2 * G[i] + G[i + 1];
        const iyy = G[i - w] - 2 * G[i] + G[i + w];
        const ixy = (G[i - w - 1] + G[i + w + 1] - G[i - w + 1] - G[i + w - 1]) / 4;
        const m = (ixx + iyy) / 2;
        const d = Math.sqrt(((ixx - iyy) / 2) ** 2 + ixy * ixy);
        const l1 = m + d; // поперёк долины
        const l2 = m - d; // вдоль
        if (l1 <= 0) continue;
        // Линия: l1 большой, l2 около нуля; пятно (ямка): оба большие — гасим
        const v = l1 * Math.exp(-((l2 / l1) ** 2) * 2) * sg * sg;
        // Относительно яркости: на тёмных участках складки тоже видны
        const r = (v / Math.max(25, G[i])) * 100;
        if (r > bhs[i]) {
          bhs[i] = r;
          // Собственный вектор для l2 — направление вдоль долины
          let ex = ixy;
          let ey = l2 - ixx;
          if (Math.abs(ex) + Math.abs(ey) < 1e-9) {
            ex = l2 - iyy;
            ey = ixy;
          }
          const el = Math.hypot(ex, ey) || 1;
          dirX[i] = ex / el;
          dirY[i] = ey / el;
        }
      }
  }
  // Область поиска: внутри ладони (без самого большого пальца и промежутков между пальцами)
  const inner = erode(hand, w, h, Math.max(2, Math.round(palmW * 0.035)));
  const region = new Uint8Array(N);
  const yTop = Math.max(0, palmTop - Math.round(palmH * 0.05));
  const xa = Math.max(0, Math.round(pl0 - palmW * 0.02));
  const xb = Math.min(w - 1, Math.round(pr0 + palmW * 0.02));
  const vals: number[] = [];
  for (let y = yTop; y <= wrist; y++)
    for (let x = xa; x <= xb; x++) {
      const i = y * w + x;
      if (!inner[i]) continue;
      region[i] = 1;
      vals.push(bhs[i]);
    }
  if (vals.length < 200) return fail('Ладонь получилась слишком мелкой. Поднесите камеру ближе.');
  vals.sort((p1, p2) => p1 - p2);
  const pct = (q: number) => vals[Math.min(vals.length - 1, Math.floor(vals.length * q))];
  // Двойной порог: «сильные» точки — затравки, к ним присоединяются связанные «слабые»
  const thr = Math.max(0.5, pct(0.955));
  const low = Math.max(0.3, pct(0.88));
  let bin: Uint8Array = new Uint8Array(N);
  {
    const st: number[] = [];
    for (let i = 0; i < N; i++)
      if (region[i] && bhs[i] >= thr) {
        bin[i] = 1;
        st.push(i);
      }
    while (st.length) {
      const p0 = st.pop()!;
      const x0 = p0 % w;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const q = p0 + dy * w + dx;
          if (q < 0 || q >= N || Math.abs((q % w) - x0) > 1) continue;
          if (!bin[q] && region[q] && bhs[q] >= low) {
            bin[q] = 1;
            st.push(q);
          }
        }
    }
  }
  // Убираем мелкий кожный узор: короткие и «круглые» пятна
  const cc = components(bin, w, h);
  const minPix = Math.max(6, Math.round(palmW * 0.1));
  const ext = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < N; i++) {
    const l = cc.labels[i];
    if (l < 0 || !bin[i]) continue;
    const x = i % w;
    const y = (i - x) / w;
    const e = ext.get(l) ?? [x, y, x, y];
    ext.set(l, [Math.min(e[0], x), Math.min(e[1], y), Math.max(e[2], x), Math.max(e[3], y)]);
  }
  bin = bin.map((v, i) => {
    if (!v) return 0;
    const l = cc.labels[i];
    const e = ext.get(l)!;
    const span = Math.max(e[2] - e[0], e[3] - e[1]);
    return cc.sizes[l] >= minPix && span >= palmW * 0.1 ? 1 : 0;
  });
  const skel = skeletonize(bin, w, h);
  let skelCount = 0;
  for (let i = 0; i < N; i++) skelCount += skel[i];
  // Разрезаем скелет в узлах (пересечения линий), чтобы разные линии не слились в одну
  const cut = skel.slice();
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (!skel[i]) continue;
      // Число ветвей — переходы 0→1 по кругу из 8 соседей (ступеньки линии не считаются узлом)
      const ring = [i - w, i - w + 1, i + 1, i + w + 1, i + w, i + w - 1, i - 1, i - w - 1];
      let n = 0;
      for (let q = 0; q < 8; q++) if (!skel[ring[q]] && skel[ring[(q + 1) % 8]]) n++;
      if (n >= 3) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) cut[i + dy * w + dx] = 0;
    }
  const rawPaths = tracePaths(cut, w, h, Math.max(4, Math.round(palmW * 0.05)));
  // Разрезаем на резких поворотах
  const k = Math.max(3, Math.round(palmW * 0.04));
  const paths: number[][] = [];
  for (const p of rawPaths) {
    let start = 0;
    for (let i = k; i < p.length - k; i++) {
      const ax = (p[i] % w) - (p[i - k] % w);
      const ay = Math.floor(p[i] / w) - Math.floor(p[i - k] / w);
      const bx = (p[i + k] % w) - (p[i] % w);
      const by = Math.floor(p[i + k] / w) - Math.floor(p[i] / w);
      const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
      if (cos < 0.55 && i - start > k) {
        paths.push(p.slice(start, i));
        start = i + 1;
        i += k;
      }
    }
    paths.push(p.slice(start));
  }

  // 5. Отрезки в системе ладони; затем склеиваем продолжения через небольшие разрывы
  type Chain = { px: number[] };
  let chains: Chain[] = paths.filter((p) => p.length >= 3).map((px) => ({ px }));
  const pt = (q: number): [number, number] => [q % w, Math.floor(q / w)];
  const tangent = (c: number[], atEnd: boolean): [number, number] => {
    const n = Math.min(c.length - 1, k * 2);
    const [x0, y0] = pt(atEnd ? c[c.length - 1 - n] : c[n]);
    const [x1, y1] = pt(atEnd ? c[c.length - 1] : c[0]);
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    return [(x1 - x0) / l, (y1 - y0) / l];
  };
  const gapMax = palmW * 0.16;
  for (let merged = true; merged; ) {
    merged = false;
    outer: for (let i = 0; i < chains.length; i++)
      for (let j = 0; j < chains.length; j++) {
        if (i === j) continue;
        for (const ea of [true, false])
          for (const eb of [false, true]) {
            const A = chains[i].px;
            const B = chains[j].px;
            const [ax, ay] = pt(ea ? A[A.length - 1] : A[0]);
            const [bx, by] = pt(eb ? B[B.length - 1] : B[0]);
            const d = Math.hypot(bx - ax, by - ay);
            if (d > gapMax) continue;
            const ta = tangent(A, ea); // направление «наружу» из конца A
            const tb = tangent(B, eb); // направление «наружу» из конца B
            if (ta[0] * -tb[0] + ta[1] * -tb[1] < 0.75) continue; // концы должны смотреть друг на друга
            if (d > 2 && ((bx - ax) * ta[0] + (by - ay) * ta[1]) / d < 0.6) continue;
            const a2 = ea ? A : [...A].reverse();
            const b2 = eb ? [...B].reverse() : B;
            chains[i] = { px: [...a2, ...b2] };
            chains.splice(j, 1);
            merged = true;
            break outer;
          }
      }
  }
  chains = chains.filter((c) => c.px.length >= Math.max(6, palmW * 0.1));
  const segs: Seg[] = chains.map(({ px: p }) => {
    const step = Math.max(1, Math.round(p.length / 40));
    const pts = p.filter((_, i) => i % step === 0 || i === p.length - 1);
    let st2 = 0;
    for (const q of p) st2 += bhs[q];
    return makeSeg(
      pts.map((q) => {
        const x = q % w;
        return [toT(x), toV((q - x) / w)];
      }),
      pts.map((q) => {
        const x = q % w;
        return [x / w, (q - x) / w / h];
      }),
      st2 / p.length / thr,
    );
  });

  // Подбор линии по форме: перебираем дуги (кривые Безье) в допустимой зоне и сравниваем,
  // насколько сильна складка вдоль каждой. Возвращает отрезок только для уверенной находки.
  const fromTV = (t: number, v: number): [number, number] => [thumbSide === 'left' ? pl0 + t * palmW : pr0 - t * palmW, palmTop + v * palmH];
  const ridgeAt = (x: number, y: number, tx = 0, ty = 0) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    let m = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = xi + dx;
        const yy = yi + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const q = yy * w + xx;
        if (!region[q] || taken[q]) continue;
        // Учитываем только складки, идущие вдоль проверяемой дуги
        const al = tx || ty ? (dirX[q] * tx + dirY[q] * ty) ** 2 : 1;
        const v = bhs[q] * (al > 0.5 ? al : al * al);
        if (v > m) m = v;
      }
    return m;
  };
  // Пиксели уже найденных линий — чтобы подбираемая дуга не «садилась» на чужую линию
  const taken = new Uint8Array(N);
  const markTaken = () => {
    taken.fill(0);
    for (const [k, list] of assigned) {
      if (k === 'life') continue;
      for (const sg of list)
        for (let i = 1; i < sg.img.length; i++) {
          const [x0, y0] = sg.img[i - 1];
          const [x1, y1] = sg.img[i];
          const steps = Math.max(1, Math.ceil(Math.hypot((x1 - x0) * w, (y1 - y0) * h)));
          for (let k2 = 0; k2 <= steps; k2++) {
            const xx = Math.round((x0 + ((x1 - x0) * k2) / steps) * w);
            const yy = Math.round((y0 + ((y1 - y0) * k2) / steps) * h);
            for (let dy = -2; dy <= 2; dy++)
              for (let dx = -2; dx <= 2; dx++) {
                const X = xx + dx;
                const Yy = yy + dy;
                if (X >= 0 && Yy >= 0 && X < w && Yy < h) taken[Yy * w + X] = 1;
              }
          }
        }
    }
  };
  const fitArc = (key: 'life'): Seg | null => {
    void key;
    markTaken();
    const n = 36;
    const headS = assigned.get('head')?.[0];
    const hs = headS ? endAtThumb(headS) : null;
    const starts: [number, number][] = [];
    for (let t0 = 0.0; t0 <= 0.4; t0 += 0.08) for (let v0 = 0.1; v0 <= 0.42; v0 += 0.08) starts.push([t0, v0]);
    // Линия жизни обычно выходит из линии ума или рядом с её началом
    if (hs) starts.push(hs);
    if (headS) for (const q of headS.tv) if (q[0] < 0.5 && q[1] > 0.05) starts.push([q[0], q[1] + 0.01]);
    let best: { sc: number; pts: [number, number][]; vals: number[] } | null = null;
    const all: number[] = [];
    for (const [t0, v0] of starts)
      for (let t2 = 0.15; t2 <= 0.66; t2 += 0.085)
        for (let v2 = 0.65; v2 <= 1.01; v2 += 0.12)
          for (let b = -0.04; b <= 0.3; b += 0.085) {
            if (t2 < t0 - 0.05) continue;
            // Контрольная точка: середина хорды, смещённая к мизинцу (дуга огибает большой палец)
            const mt = (t0 + t2) / 2;
            const mv = (v0 + v2) / 2;
            const dx = v2 - v0;
            const dy = -(t2 - t0);
            const L = Math.hypot(dx, dy) || 1;
            const ct = mt + (dx / L) * b;
            const cv = mv + (dy / L) * b;
            const pts: [number, number][] = [];
            const vals: number[] = [];
            let sum = 0;
            let hit = 0;
            let run = 0;
            let bestRun = 0;
            for (let k = 0; k <= n; k++) {
              const u = k / n;
              const t = (1 - u) * (1 - u) * t0 + 2 * (1 - u) * u * ct + u * u * t2;
              const v = (1 - u) * (1 - u) * v0 + 2 * (1 - u) * u * cv + u * u * v2;
              pts.push([t, v]);
              const [x, y] = fromTV(t, v);
              // Касательная к кривой (в пикселях)
              const dtu = 2 * (1 - u) * (ct - t0) + 2 * u * (t2 - ct);
              const dvu = 2 * (1 - u) * (cv - v0) + 2 * u * (v2 - cv);
              const txp = (thumbSide === 'left' ? 1 : -1) * dtu * palmW;
              const typ = dvu * palmH;
              const tl = Math.hypot(txp, typ) || 1;
              const r = ridgeAt(x, y, txp / tl, typ / tl);
              vals.push(r);
              sum += Math.min(r, thr * 2);
              if (r >= low) {
                hit++;
                run++;
                if (run > bestRun) bestRun = run;
              } else if (r < low * 0.6) run = 0;
            }
            // Важна непрерывность: настоящая линия идёт подряд, а случайная дуга лишь пересекает морщинки
            const sc = (sum / (n + 1) / thr) * Math.sqrt(hit / (n + 1)) * (0.4 + bestRun / (n + 1));
            all.push(sc);
            if (!best || sc > best.sc) best = { sc, pts, vals };
          }
    if (!best || !all.length) return null;
    all.sort((p1, p2) => p1 - p2);
    const med = all[all.length >> 1];
    const hitFrac = best.vals.filter((r) => r >= low).length / best.vals.length;
    if (best.sc < med * 1.8 || hitFrac < 0.45) return null;
    // Обрезаем хвост, где складки уже нет (окно из 7 точек, меньше половины попаданий)
    let last = best.vals.length - 1;
    while (last > 8) {
      let c = 0;
      for (let k = last - 6; k <= last; k++) if (best.vals[k] >= low) c++;
      if (c >= 4) break;
      last--;
    }
    let first = 0;
    while (first < last - 8 && best.vals[first] < low) first++;
    const tv = best.pts.slice(first, last + 1);
    if (tv[tv.length - 1][1] - tv[0][1] < 0.3) return null;
    const img = tv.map(([t, v]) => {
      const [x, y] = fromTV(t, v);
      return [x / w, y / h] as [number, number];
    });
    return makeSeg(tv, img, best.sc);
  };

  // 6. Разбор: жадно берём лучшую пару «отрезок — линия»
  const keys: LineKey[] = ['heart', 'head', 'life', 'fate', 'sun', 'mercury'];
  const assigned = new Map<LineKey, Seg[]>();
  const used = new Set<Seg>();
  // Морщинки на бугре большого пальца (короткие поперечные чёрточки) — не главные линии
  for (const sg of segs) if (sg.tMax < 0.38 && sg.vMin > 0.3 && !sg.vert && sg.len < 0.35) used.add(sg);
  // Сердце и ум — по взаимному положению: сердце выше и начинается у края ладони под мизинцем,
  // ум ниже и начинается у большого пальца
  {
    const hz = segs.filter((sg) => !used.has(sg) && !sg.vert && sg.len >= 0.22 && sg.tMax - sg.tMin >= 0.2 && sg.cv < 0.7 && sg.cv > -0.06 && sg.vMax > 0.03);
    const isHeart = (sg: Seg) => sg.tMax >= 0.75 && sg.cv < 0.4;
    const isHead = (sg: Seg) => sg.tMin <= 0.35 && sg.cv > 0.08 && sg.cv < 0.7;
    // Вес по высоте: сердце обычно на 8–35 % высоты ладони (складки у самых пальцев — не оно)
    const wHeart = (sg: Seg) => sg.len * (sg.cv < 0.08 ? Math.max(0, 1 - (0.08 - sg.cv) * 8) : sg.cv > 0.35 ? Math.max(0, 1 - (sg.cv - 0.35) * 4) : 1);
    const wHead = (sg: Seg) => sg.len * (sg.cv < 0.2 ? Math.max(0, 1 - (0.2 - sg.cv) * 4) : sg.cv > 0.55 ? Math.max(0, 1 - (sg.cv - 0.55) * 4) : 1);
    // Ум ниже сердца там, где они идут рядом (сравниваем в общей части по ширине ладони)
    const vAt = (sg: Seg, t: number) => sg.tv.reduce((a, q) => (Math.abs(q[0] - t) < Math.abs(a[0] - t) ? q : a))[1];
    const below = (lo: Seg, hi: Seg) => {
      const a0 = Math.max(lo.tMin, hi.tMin);
      const a1 = Math.min(lo.tMax, hi.tMax);
      if (a1 - a0 < 0.05) return lo.cv > hi.cv;
      let ok = 0;
      let n = 0;
      for (let t = a0; t <= a1; t += (a1 - a0) / 6) {
        n++;
        if (vAt(lo, t) > vAt(hi, t) + 0.03) ok++;
      }
      return ok >= n * 0.7;
    };
    let heart: Seg | undefined;
    let head: Seg | undefined;
    let bestPair = 0;
    // Перебираем пары (сердце, ум) и одиночные варианты, берём лучшую согласованную комбинацию
    const hearts = [undefined, ...hz.filter(isHeart)];
    const heads = [undefined, ...hz.filter(isHead)];
    for (const hs2 of hearts)
      for (const hd of heads) {
        if (hs2 && hd && (hs2 === hd || !below(hd, hs2))) continue;
        const sc = (hs2 ? wHeart(hs2) : 0) + (hd ? wHead(hd) : 0);
        if (sc > bestPair) {
          bestPair = sc;
          heart = hs2;
          head = hd;
        }
      }
    if (heart) {
      assigned.set('heart', [heart]);
      used.add(heart);
    }
    if (head) {
      assigned.set('head', [head]);
      used.add(head);
    }
  }
  for (;;) {
    let best: { k: LineKey; s: Seg; v: number } | null = null;
    for (const k of keys) {
      if (assigned.has(k)) continue;
      for (const s of segs) {
        if (used.has(s)) continue;
        const v = score(k, s);
        if (v > 0.12 && (!best || v > best.v)) best = { k, s, v };
      }
    }
    if (!best) break;
    assigned.set(best.k, [best.s]);
    used.add(best.s);
  }
  // Продолжения линий (разрывы): отрезки с той же ролью, не перекрывающие главный по основной оси
  for (const [k, list] of assigned) {
    const main = list[0];
    for (const s of segs) {
      if (used.has(s) || s.len < 0.08) continue;
      // Кусок продолжения может не проходить строгую проверку целой линии — нужна лишь похожая роль
      const loose = k === 'life' ? s.tMin < 0.45 && !s.horiz : k === 'head' || k === 'heart' ? !s.vert : s.vert;
      if (!loose) continue;
      const vertical = k === 'life' || k === 'fate' || k === 'sun';
      const overlap = vertical ? Math.min(s.vMax, main.vMax) - Math.max(s.vMin, main.vMin) : Math.min(s.tMax, main.tMax) - Math.max(s.tMin, main.tMin);
      const lateral = vertical ? Math.abs(s.ct - main.ct) : Math.abs(s.cv - main.cv);
      // Разрыв между ближайшими концами — небольшой, и кусок продолжает линию, а не идёт рядом
      let gap = Infinity;
      for (const e1 of [s.tv[0], s.tv[s.tv.length - 1]])
        for (const m of list) for (const e2 of [m.tv[0], m.tv[m.tv.length - 1]]) gap = Math.min(gap, Math.hypot(e1[0] - e2[0], e1[1] - e2[1]));
      if (overlap < 0.03 && lateral < 0.15 && gap < 0.18) {
        list.push(s);
        used.add(s);
      }
    }
  }

  // Бледная линия жизни часто рвётся на куски. Если её не нашли целиком — подбираем дугу вокруг
  // бугра большого пальца, вдоль которой отклик складки сильнее всего.
  {
    const cur = assigned.get('life');
    const curSpan = cur ? Math.max(...cur.map((sg) => sg.vMax)) - Math.min(...cur.map((sg) => sg.vMin)) : 0;
    if (curSpan < 0.45) {
      const fit = fitArc('life');
      if (fit) {
        if (cur) for (const sg of cur) used.delete(sg);
        assigned.set('life', [fit]);
      }
    }
  }
  // 7. Разметка
  const a: Partial<PalmAnswers> = {};
  const life = assigned.get('life');
  const head = assigned.get('head');
  const sun = assigned.get('sun');

  const ratio = palmH / palmW;
  const fingerLen = fingersFound ? palmTop - hy0 : palmH * 0.85;
  const elongated = ratio > 1.12;
  const longFingers = fingerLen / palmH > 0.82;
  a.shape = elongated ? (longFingers ? 'water' : 'fire') : longFingers ? 'air' : 'earth';

  const parallel = !!life && segs.some((s) => !used.has(s) && score('life', s) > score('life', life[0]) * 0.4 && Math.abs(s.ct - life[0].ct) > 0.03 && Math.abs(s.ct - life[0].ct) < 0.14 && Math.min(s.vMax, life[0].vMax) - Math.max(s.vMin, life[0].vMin) > 0.15);
  const fork =
    !!head &&
    segs.some((s) => {
      const s1 = endAtEdge(head[0]);
      return !used.has(s) && s.len > 0.08 && Math.hypot(endAtThumb(s)[0] - s1[0], endAtThumb(s)[1] - s1[1]) < 0.08;
    });
  const sunExtra = sun ? segs.filter((s) => !used.has(s) && s.vert && Math.abs(s.ct - sun[0].ct) < 0.12 && s.vMin < 0.5).length : 0;
  Object.assign(a, lineAnswers(assigned, { parallel, fork, sunExtra }));

  const lines: DetectedLine[] = [];
  for (const [k, list] of assigned) lines.push({ key: k, segments: list.map((s) => s.img), strength: Math.max(...list.map((s) => s.strength)) });
  lines.sort((x, y) => keys.indexOf(x.key) - keys.indexOf(y.key));

  return {
    ok: true,
    thumbSide,
    palm: { x0: pl0 / w, y0: palmTop / h, x1: (pr0 + 1) / w, y1: wrist / h },
    lines,
    answers: a,
    density: skelCount / Math.max(1, palmW * palmH),
    fingersFound,
    ...(opts.debug ? { debugMaps: { w, h, bin: Array.from(bin), skel: Array.from(skel), hand: Array.from(hand), bh: Array.from(bhs, (v) => Math.round(v * 10) / 10) } } : {}),
    ...(opts.debug ? { debug: segs.map((s) => ({ img: s.img, t: [s.tMin, s.tMax] as [number, number], v: [s.vMin, s.vMax] as [number, number], len: s.len, strength: s.strength })) } : {}),
  };
}

/** Разметка линий по их положению в ладони (общая для распознавания и для линий, обведённых пальцем) */
function lineAnswers(assigned: Map<LineKey, Seg[]>, x: { parallel: boolean; fork: boolean; sunExtra: number }): Partial<PalmAnswers> {
  const a: Partial<PalmAnswers> = {};
  const life = assigned.get('life');
  const head = assigned.get('head');
  const heart = assigned.get('heart');
  const fate = assigned.get('fate');
  const sun = assigned.get('sun');
  const merc = assigned.get('mercury');
  const span = (l: Seg[], ax: 't' | 'v') => (ax === 't' ? Math.max(...l.map((s) => s.tMax)) - Math.min(...l.map((s) => s.tMin)) : Math.max(...l.map((s) => s.vMax)) - Math.min(...l.map((s) => s.vMin)));
  if (!life) a.life = 'short';
  else {
    const vMax = Math.max(...life.map((s) => s.vMax));
    a.life = life.length > 1 ? 'broken' : x.parallel ? 'double' : vMax >= 0.62 ? 'long' : 'short';
  }
  if (!head) a.head = 'short';
  else {
    const m = head.reduce((p, q) => (q.len > p.len ? q : p));
    const s0 = endAtThumb(m);
    const s1 = endAtEdge(m);
    // Изгиб: насколько середина линии отходит от прямой между концами
    const cl = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) || 1;
    let sag = 0;
    for (const q of m.tv) sag = Math.max(sag, Math.abs((s1[0] - s0[0]) * (s0[1] - q[1]) - (s0[0] - q[0]) * (s1[1] - s0[1])) / cl);
    a.head = span(head, 't') < 0.45 ? 'short' : x.fork ? 'forked' : sag / cl > 0.07 || s1[1] - s0[1] > 0.3 ? 'curved' : 'straight';
  }
  if (!heart) a.heart = 'short';
  else {
    const all = heart.flatMap((sg) => sg.tv);
    const end = all.reduce((p, q) => (q[0] < p[0] ? q : p));
    const start = all.reduce((p, q) => (q[0] > p[0] ? q : p));
    const sp = span(heart, 't');
    a.heart = sp < 0.32 ? 'short' : end[0] < 0.3 && end[1] < start[1] - 0.04 ? 'index' : end[0] >= 0.3 && end[0] < 0.55 ? 'middle' : 'straight';
  }
  if (!fate) a.fate = 'none';
  else a.fate = fate.length > 1 ? 'broken' : span(fate, 'v') >= 0.42 && fate[0].strength >= 1.15 ? 'clear' : 'faint';
  if (!sun) a.sun = 'none';
  else a.sun = x.sunExtra >= 1 || sun.length > 1 ? 'several' : span(sun, 'v') >= 0.35 ? 'clear' : 'faint';
  if (!merc) a.mercury = 'none';
  else a.mercury = merc.length > 1 ? 'broken' : merc[0].strength >= 1.15 && merc[0].len >= 0.4 ? 'clear' : 'faint';
  if (life && head) {
    const lt = life.flatMap((sg) => sg.tv).reduce((p, q) => (q[1] < p[1] ? q : p));
    const hs = head.flatMap((sg) => sg.tv).reduce((p, q) => (q[0] < p[0] ? q : p));
    const d = Math.hypot(lt[0] - hs[0], lt[1] - hs[1]);
    a.start = d < 0.06 ? 'joined' : d < 0.12 ? 'touch' : 'separate';
  } else a.start = 'unsure';
  return a;
}

/** Линии, обведённые пальцем (или поправленные): пересчитываем разметку по всем линиям схемы */
export function answersFromTrace(trace: PalmTrace, prev: Partial<PalmAnswers>): Partial<PalmAnswers> {
  const p = trace.palm;
  const pw = Math.max(1e-6, p.x1 - p.x0);
  const ph = Math.max(1e-6, p.y1 - p.y0);
  const toTV = ([x, y]: [number, number]): [number, number] => [trace.thumbSide === 'left' ? (x - p.x0) / pw : (p.x1 - x) / pw, (y - p.y0) / ph];
  const assigned = new Map<LineKey, Seg[]>();
  for (const l of trace.lines) {
    const segsTV = l.segments.filter((sg) => sg.length >= 2).map((sg) => makeSeg(sg.map(toTV), sg, Math.max(l.strength, 1.2)));
    if (segsTV.length) assigned.set(l.key, segsTV);
  }
  const a = lineAnswers(assigned, { parallel: prev.life === 'double', fork: prev.head === 'forked', sunExtra: prev.sun === 'several' ? 1 : 0 });
  return { ...prev, ...a, ...(prev.shape ? { shape: prev.shape } : {}), ...(prev.mount ? { mount: prev.mount } : {}), ...(prev.other ? { other: prev.other } : {}) };
}

/** Сравнение двух рук по количеству линий: что показывает неведущая рука */
export function compareHands(dominant: PalmDetection, other: PalmDetection): PalmAnswers['other'] | undefined {
  if (!dominant.ok || !other.ok) return undefined;
  const dk = new Set(dominant.lines.map((l) => l.key));
  const ok2 = new Set(other.lines.map((l) => l.key));
  const missing = [...dk].filter((k) => !ok2.has(k)).length;
  const extra = [...ok2].filter((k) => !dk.has(k)).length;
  const r = dominant.density > 0 ? other.density / dominant.density : 1;
  // Ответы по главным линиям: отличаются ли варианты
  const keys: (keyof PalmAnswers)[] = ['life', 'head', 'heart', 'fate'];
  const diff = keys.filter((k) => dominant.answers[k] && other.answers[k] && dominant.answers[k] !== other.answers[k]).length;
  if (missing && extra) return 'different';
  if (missing || r < 0.72) return 'weaker';
  if (extra || r > 1.35) return 'stronger';
  if (diff >= 2) return 'different';
  return 'same';
}
