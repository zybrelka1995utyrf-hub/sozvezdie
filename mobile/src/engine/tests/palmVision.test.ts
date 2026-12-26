// Распознавание линий по фото: на тестовых снимках ладони должны находиться ладонь, сторона
// большого пальца, основные линии и правильная разметка.
import jpeg from 'jpeg-js';
import { answersFromTrace, detectPalm, compareHands, toTrace, LINE_NAMES } from '../palmVision';
import { buildPalmReading, isCompletePalm, type PalmAnswers } from '../palm';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('fs') as { readFileSync(p: string): Uint8Array; existsSync(p: string): boolean };
const dir = 'src/engine/tests/fixtures/';
let fails = 0;
const check = (ok: boolean, msg: string) => {
  if (!ok) {
    fails++;
    console.error('FAIL:', msg);
  }
};
const load = (name: string) => {
  const img = jpeg.decode(fs.readFileSync(dir + name), { useTArray: true, formatAsRGBA: true });
  return { width: img.width, height: img.height, data: img.data };
};

const expect: Record<string, { side: 'left' | 'right'; a: Partial<PalmAnswers>; lines: string[] }> = {
  'palm-full.jpg': { side: 'right', a: { life: 'long', head: 'straight', fate: 'clear', start: 'joined' }, lines: ['heart', 'head', 'life', 'fate'] },
  'palm-nofate.jpg': { side: 'right', a: { life: 'short', head: 'straight', fate: 'none' }, lines: ['heart', 'head', 'life'] },
  'palm-curved.jpg': { side: 'right', a: { life: 'broken', head: 'curved', fate: 'clear' }, lines: ['heart', 'head', 'life', 'fate'] },
  'palm-left.jpg': { side: 'left', a: { life: 'long', head: 'straight', fate: 'clear' }, lines: ['heart', 'head', 'life', 'fate'] },
  'palm-noisy.jpg': { side: 'right', a: { life: 'long', head: 'curved', fate: 'clear' }, lines: ['heart', 'head', 'life', 'fate'] },
};

const results: Record<string, ReturnType<typeof detectPalm>> = {};
for (const [name, exp] of Object.entries(expect)) {
  const t = Date.now();
  const d = detectPalm(load(name), { hand: exp.side });
  results[name] = d;
  check(Date.now() - t < 3000, `${name}: слишком долго (${Date.now() - t} мс)`);
  check(d.ok, `${name}: не распознано (${d.reason})`);
  check(d.thumbSide === exp.side, `${name}: большой палец ${d.thumbSide}, ожидали ${exp.side}`);
  for (const k of exp.lines) check(d.lines.some((l) => l.key === k), `${name}: не найдена ${LINE_NAMES[k as keyof typeof LINE_NAMES]}`);
  for (const [k, v] of Object.entries(exp.a)) check(d.answers[k as keyof PalmAnswers] === v, `${name}: ${k}=${d.answers[k as keyof PalmAnswers]}, ожидали ${v}`);
  check(isCompletePalm(d.answers), `${name}: разметка неполная`);
  for (const l of d.lines) for (const s of l.segments) for (const [x, y] of s) check(x >= 0 && x <= 1 && y >= 0 && y <= 1, `${name}: точка вне фото`);
  // Ладонь — в пределах фото и разумного размера
  check(d.palm.x1 - d.palm.x0 > 0.2 && d.palm.y1 - d.palm.y0 > 0.15, `${name}: ладонь слишком маленькая`);
  // Расшифровка строится сразу
  const rd = buildPalmReading(d.answers as PalmAnswers);
  check(rd.sections.length >= 6 && rd.summary.length > 50, `${name}: расшифровка не собралась`);
}

// Настоящее фото ладони (светлый стол почти цвета кожи, бледные линии). Личные снимки в репозиторий
// не кладём: проверка идёт, только если путь к фото задан в PALM_REAL_PHOTO.
const realPath = process.env.PALM_REAL_PHOTO;
if (realPath && fs.existsSync(realPath)) {
  const img = jpeg.decode(fs.readFileSync(realPath), { useTArray: true, formatAsRGBA: true });
  const d = detectPalm({ width: img.width, height: img.height, data: img.data });
  check(d.ok, 'real-1: не распознано');
  check(d.thumbSide === 'right', `real-1: большой палец ${d.thumbSide}`);
  // Рамка ладони — ниже основания пальцев, а не на пальцах
  check(d.palm.y0 > 0.3 && d.palm.y0 < 0.5, `real-1: верх ладони ${d.palm.y0.toFixed(2)}`);
  check(d.lines.some((l) => l.key === 'heart') && d.lines.some((l) => l.key === 'head'), 'real-1: нет сердца или ума');
  check(d.answers.heart !== 'short', `real-1: сердце ${d.answers.heart}`);
  // Ни одна линия не лежит в промежутках между пальцами
  for (const l of d.lines) for (const sg of l.segments) for (const [, y] of sg) check(y > d.palm.y0 - 0.04, `real-1: ${l.key} выше ладони`);
  // Сердце выше ума
  const avgY = (k: string) => {
    const pts = d.lines.find((l) => l.key === k)!.segments.flat();
    return pts.reduce((a, p) => a + p[1], 0) / pts.length;
  };
  check(avgY('heart') < avgY('head'), 'real-1: сердце ниже ума');
  // Обвели линию жизни пальцем — разметка пересчитывается
  const tr = toTrace(d, img.width, img.height);
  const life: [number, number][] = [0.5, 0.56, 0.62, 0.7, 0.78, 0.86, 0.94].map((y, i) => [0.5 - i * 0.015, y]);
  const tr2 = { ...tr, lines: [...tr.lines, { key: 'life' as const, strength: 2, segments: [life] }] };
  const a2 = answersFromTrace(tr2, d.answers);
  check(a2.life === 'long', `обведённая линия жизни: ${a2.life}`);
  check(a2.heart === d.answers.heart && a2.shape === d.answers.shape, 'остальная разметка сохраняется');
  const tr3 = { ...tr, lines: [...tr.lines, { key: 'life' as const, strength: 2, segments: [life.slice(0, 3), life.slice(4)] }] };
  check(answersFromTrace(tr3, d.answers).life === 'broken', 'два куска линии жизни — с разрывом');
}

// Пустое фото / фон без руки — понятная ошибка, а не падение
const blank = { width: 200, height: 300, data: new Uint8Array(200 * 300 * 4).fill(60) };
const db = detectPalm(blank);
check(!db.ok && !!db.reason, 'пустое фото должно давать понятную причину');
// Шум
const noise = new Uint8Array(200 * 300 * 4);
for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) % 255;
const dn = detectPalm({ width: 200, height: 300, data: noise });
check(typeof dn.ok === 'boolean', 'шум не роняет распознавание');

// Сравнение рук
const cmp = compareHands(results['palm-full.jpg'], results['palm-nofate.jpg']);
check(cmp === 'weaker' || cmp === 'different', `сравнение рук: ${cmp}`);
check(compareHands(results['palm-full.jpg'], results['palm-left.jpg']) === 'same', 'одинаковые руки — same');

if (fails) {
  console.error(`palmVision: ${fails} fail(s)`);
  process.exit(1);
}
console.log('palmVision: all passed');
