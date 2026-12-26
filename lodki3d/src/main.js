import * as T from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { TAU, V, clamp, lerp, ss, hash } from './util.js';
import { World } from './world.js'; import { Castle } from './castle.js'; import { Boats } from './boats.js'; import { Stag } from './stag.js'; import { Sound } from './audio.js';
const $ = id => document.getElementById(id), cv = $('film'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, small = Math.min(innerWidth, innerHeight) < 600, SPEED = calm ? .5 : .95, KEY = 'castle-boats-3d', sound = new Sound();
let R, scene, camera, comp, bloom, world, castle, boats, stag, quality = 1, slow = 0, paused = false, started = false, last = 0, idle = 0, nextStag = 48, nextHop = 30, clock = 0;
try { Object.assign(sound.on, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}

// Планы камеры: точка, куда смотрит, и медленный дрейф
const SHOTS = [
  { p: [-1.6, 2.6, 10.4], l: [2, 6.6, -22], d: [1.8, .5, -1.2], s: 26 }, { p: [-2.5, 1.35, -4.3], l: [-.05, .92, -.55], d: [1.9, .15, .1], s: 19, face: 1 },
  { p: [-8.4, .85, 4.6], l: [2, 3.6, -9], d: [1.2, .5, -1.6], s: 22 }, { p: [-26, 17, -120], l: [8, 58, -290], d: [34, 7, -14], s: 40, far: 1 },
  { p: [-6.2, 2.1, -8.2], l: [-3.7, 1.55, -3.4], d: [1.6, .15, .4], s: 18, face: 1 }, { p: [5.2, 6.6, 14.5], l: [2, 7.4, -18], d: [-6, -1.4, -2], s: 25 }, { p: [1.7, 1.25, -2.4], l: [-.1, .9, -.55], d: [-.7, .1, -.5], s: 17, face: 1 },
];
const cam = { i: 0, n: 0, t: 0, k: 1, from: null, pos: V(0, 0, 0), look: V(0, 0, 0) }, drag = { yaw: 0, pit: 0, zoom: 1, on: false, idle: 9, moved: 0 };
const sample = (s, u) => { const e = u * u * (3 - 2 * u) * .5 + u * .5; return [V(s.p[0] + s.d[0] * e, s.p[1] + s.d[1] * e, s.p[2] + s.d[2] * e), V(...s.l)]; };
function goShot(i) { cam.from = [cam.pos.clone(), cam.look.clone()]; cam.far = SHOTS[cam.i].far || SHOTS[i].far; cam.i = i; cam.t = 0; cam.k = 0; cam.turn = null; cam.extra = 0; }
function moveCamera(dt) {
  const s = SHOTS[cam.i]; drag.idle += dt; if (started && !drag.on && drag.idle > 4) cam.t += dt; if (cam.t > s.s + (cam.extra || 0)) { let n = (cam.i + 1) % SHOTS.length; if (SHOTS[n].far && world.fogK > .3) n = (n + 1) % SHOTS.length; goShot(n); }
  const [p, l] = sample(SHOTS[cam.i], clamp(cam.t / s.s)); cam.k = Math.min(1, cam.k + dt / (cam.far ? 22 : 8.5)); const e = cam.k * cam.k * cam.k * (cam.k * (cam.k * 6 - 15) + 10);
  if (e < 1 && cam.from && cam.far) { p.lerpVectors(cam.from[0], p, e); p.y += Math.sin(e * Math.PI) * 5; l.lerpVectors(cam.from[1], l, ss(0, .8, e)); } else if (e < 1 && cam.from) { // облетаем лодки по дуге, а не сквозь них
    const C = V(1.4, 0, -1), [a, b] = cam.from, A = a.clone().sub(C), B = p.clone().sub(C); let t0 = Math.atan2(A.x, A.z), t1 = Math.atan2(B.x, B.z), d = ((t1 - t0 + Math.PI) % TAU + TAU) % TAU - Math.PI; if (cam.turn == null) cam.turn = d; else if (Math.abs(d - cam.turn) > Math.PI) d += Math.sign(cam.turn - d) * TAU; const r = lerp(Math.hypot(A.x, A.z), Math.hypot(B.x, B.z), e) + Math.sin(e * Math.PI) * 3.2, q = t0 + d * e; p.set(C.x + Math.sin(q) * r, lerp(a.y, p.y, e) + Math.sin(e * Math.PI) * 1.3, C.z + Math.cos(q) * r); l.lerpVectors(b, l, e);
  } cam.pos.copy(p); cam.look.copy(l);
  if (!drag.on && drag.idle > 4) { const k = 1 - Math.exp(-dt * .9); drag.yaw -= drag.yaw * k; drag.pit -= drag.pit * k; drag.zoom += (1 - drag.zoom) * k; }
  // вращение вокруг лодок или вокруг замка
  const O = SHOTS[cam.i].far ? l : SHOTS[cam.i].face ? l : V(1.2, 1.2, -2), v = p.clone().sub(O).applyAxisAngle(V(0, 1, 0), drag.yaw), L = l.clone().sub(O).applyAxisAngle(V(0, 1, 0), drag.yaw), ax = V(v.z, 0, -v.x).normalize(); if (Math.abs(drag.pit) > .001) { v.applyAxisAngle(ax, drag.pit); } v.multiplyScalar(drag.zoom); camera.position.copy(O).add(v); camera.position.y = Math.max(.42, camera.position.y); camera.lookAt(L.add(O));
}
function size() { const W = innerWidth, H = innerHeight, a = W / H; R.setPixelRatio(Math.max(.5, Math.min(small ? 1.6 : 2, devicePixelRatio || 1) * quality)); R.setSize(W, H, false); comp.setPixelRatio(R.getPixelRatio()); comp.setSize(W, H); camera.aspect = a; const f = 42; camera.fov = a < 1 ? clamp(2 * Math.atan(Math.tan(23 * Math.PI / 180) / a) * 180 / Math.PI, f, 68) : f; camera.updateProjectionMatrix(); }
function update(dt) {
  clock += dt; world.update(started ? dt : dt * .35, SPEED); if (started) { if ((nextStag -= dt) < 0 && world.fogK < .4 && cam.k === 1 && !SHOTS[cam.i].far) { nextStag = 70 + Math.random() * 40; callStag(); } if ((nextHop -= dt) < 0) { nextHop = 45 + Math.random() * 40; boats.hop ??= 0; } if (!calm && world.fogK < .3 && Math.random() < dt / 40) world.meteor(); }
  const at = stag.update(dt, world, SPEED); boats.update(dt, clock, at ? .8 * ss(0, 3, stag.t) : world.reveal, at); castle.update(dt, clock); castle.group.position.z = -285 + 14 * Math.sin(clock * .012); for (const p of [...Object.values(boats.kids), boats.giant]) p.detail(camera.position, quality < .7 ? .7 : 1); sound.env = { wind: .05 + world.fogK * .12 }; moveCamera(dt);
}
function callStag() { stag.start(); sound.fx('magic'); if (![0, 2, 5].includes(cam.i)) goShot(0); else cam.extra = 24; }

const ray = new T.Raycaster();
function tap(x, y) {
  ray.setFromCamera(new T.Vector2(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera); const near = (o, r, h = 0) => { const p = o.getWorldPosition(V(0, 0, 0)); p.y += h; return ray.ray.distanceToPoint(p) < r; };
  if (near(boats.lampA.group, .26) || near(boats.lampB.group, .36)) { boats.flare = 1.3; boats.giant.wake = 3; sound.fx('lamp'); return 'lamp'; } if (stag.t >= 0 && near(stag.group, 1.6, 1.2)) { stag.puff(stag.group.position.clone().setY(1.3), 60, 2); sound.fx('magic'); return 'stag'; }
  if (near(boats.toad, .13)) { boats.hop ??= 0; sound.fx('frog'); return 'toad'; } let best = null, d = 1e9; for (const [k, p] of [...Object.entries(boats.kids), ['giant', boats.giant]]) { const o = p.group.getWorldPosition(V(0, 0, 0)), h = k === 'giant'; o.y += h ? 1 : .45; const q = ray.ray.distanceToPoint(o), c = o.distanceTo(camera.position); if (q < (h ? .85 : .34) && c < d) { d = c; best = [k, p]; } } if (best) { best[1].wake = 4; sound.fx(best[0] === 'girl' ? 'magic' : 'soft'); return best[0]; }
  const c = castle.group.position.clone(); c.y = 55; const v = c.sub(ray.ray.origin), dir = ray.ray.direction, k = v.z / dir.z, X = ray.ray.origin.x + dir.x * k, Y = ray.ray.origin.y + dir.y * k; if (k > 0 && Math.abs(X - castle.group.position.x) < 80 && Y > 4 && Y < 135 - Math.abs(X - castle.group.position.x) * .7) { castle.flare = 1.4; sound.fx('magic'); return 'castle'; }
  if (dir.y < -.01) { const q = -ray.ray.origin.y / dir.y; if (q < 120) { world.ripple(ray.ray.origin.clone().addScaledVector(dir, q), clamp(q / 9, .8, 4)); sound.fx('drop'); return 'water'; } } world.meteor(); sound.fx('star'); return 'sky';
}
const awake = () => { idle = 0; $('bar').classList.remove('idle'); }, hold = p => { paused = p; $('pause').setAttribute('aria-pressed', p); $('pause').setAttribute('aria-label', p ? 'Продолжить' : 'Пауза'); sound.hold(p); };
function frame(now) { const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; slow = dt > .03 ? slow + 1 : Math.max(0, slow - 2); if (slow > 45 && quality > .4) { quality *= .78; slow = 0; if (quality < .65) { bloom.enabled = false; R.shadowMap.enabled = false; world.sun.castShadow = false; } size(); } if (!paused || drag.on) { update(paused ? 0 : dt); comp.render(); } if (started && !paused && (idle += dt) > 4) $('bar').classList.add('idle'); requestAnimationFrame(frame); }
function controls() {
  const P = new Map(); let gap = 0; cv.addEventListener('pointerdown', e => { awake(); if (!started) return; cv.setPointerCapture?.(e.pointerId); P.set(e.pointerId, [e.clientX, e.clientY]); drag.on = true; drag.moved = P.size > 1 ? 99 : 0; gap = 0; });
  cv.addEventListener('pointermove', e => { const a = P.get(e.pointerId); if (!a) return; const dx = e.clientX - a[0], dy = e.clientY - a[1]; P.set(e.pointerId, [e.clientX, e.clientY]); drag.moved += Math.abs(dx) + Math.abs(dy); if (P.size === 2) { const [q, w] = [...P.values()], n = Math.hypot(q[0] - w[0], q[1] - w[1]); if (gap) drag.zoom = clamp(drag.zoom * gap / n, .55, 1.9); gap = n; return; } if (drag.moved < 8) return; const far = SHOTS[cam.i].far; drag.yaw = far ? clamp(drag.yaw - dx * .0035, -.8, .8) : drag.yaw - dx * .006; drag.pit = clamp(drag.pit + dy * .004, -.25, far ? .2 : .75); drag.idle = 0; });
  const up = e => { if (!P.delete(e.pointerId)) return; if (!P.size) { drag.on = false; if (drag.moved < 8 && e.type === 'pointerup' && !paused) tap(e.clientX, e.clientY); else drag.idle = 0; } }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('wheel', e => { if (!started) return; e.preventDefault(); drag.zoom = clamp(drag.zoom * Math.exp(e.deltaY * .001), .55, 1.9); drag.idle = 0; }, { passive: false });
  addEventListener('pointermove', awake); addEventListener('keydown', e => { awake(); if (!started) return; if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); hold(!paused); } const k = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .07], ArrowDown: [0, -.07] }[e.code]; if (k) { drag.yaw += k[0]; drag.pit = clamp(drag.pit + k[1], -.25, .75); drag.idle = 0; } });
  $('go').onclick = () => { started = true; sound.start(); $('intro').classList.add('gone'); $('bar').hidden = false; cv.focus(); setTimeout(() => { boats.flare = 1; sound.fx('lamp'); }, 1200); }; $('pause').onclick = () => hold(!paused); for (const k of ['music', 'nature']) { const b = $(k); b.setAttribute('aria-pressed', sound.on[k]); b.onclick = () => { sound.set(k, !sound.on[k]); b.setAttribute('aria-pressed', sound.on[k]); try { localStorage.setItem(KEY, JSON.stringify(sound.on)); } catch {} }; }
  if (!document.documentElement.requestFullscreen) $('full').hidden = true; $('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); addEventListener('resize', () => { size(); if (paused) comp.render(); });
}
function boot() {
  try { R = new T.WebGLRenderer({ canvas: cv, antialias: false, powerPreference: 'high-performance' }); } catch { $('go').hidden = true; $('note').textContent = 'Этот браузер не смог включить 3D. Попробуйте другой браузер или включите аппаратное ускорение.'; return; }
  R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.25; R.shadowMap.enabled = !small; R.shadowMap.type = T.PCFShadowMap; scene = new T.Scene(); camera = new T.PerspectiveCamera(42, 1, .25, 2200); castle = new Castle(); castle.group.position.set(10, 0, -285); scene.add(castle.group); world = new World(scene, castle, small); boats = new Boats(scene); stag = new Stag(scene); world.skip.push(...Object.values(boats.kids).map(k => k.hair), boats.giant.hair);
  const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: small ? 2 : 4 }); comp = new EffectComposer(R, rt); comp.addPass(new RenderPass(scene, camera)); bloom = new UnrealBloomPass(new T.Vector2(256, 256), .5, .65, .82); comp.addPass(bloom); comp.addPass(new OutputPass()); size(); controls(); const [p, l] = sample(SHOTS[0], 0); cam.pos.copy(p); cam.look.copy(l); update(0); comp.render(); $('go').disabled = false; $('go').textContent = 'Отплыть'; requestAnimationFrame(frame);
  window.film = { T, R, world, castle, boats, stag, sound, cam, drag, SHOTS, comp, scene, camera, update, tap, goShot, callStag, stop: () => { paused = true; }, begin: () => { started = true; }, q: () => quality, V }; // для проверок
}
setTimeout(boot, 60);
