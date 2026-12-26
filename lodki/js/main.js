(() => {
  const $ = id => document.getElementById(id), cv = $('film'), g = cv.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches, SPEED = calm ? 20 : 36, KEY = 'castle-boats';
  const lake = new Lake(), crew = new Crew(), director = new Director(), sound = new Sound(), w = { lake, crew, v: {} };
  let v = {}, pal, paused = false, started = false, last = 0, idle = 0, quality = 1, slow = 0, stars = [], ripples = [], shoot = null, R = {};
  const cam = { e: 0, from: 0, to: 0, k: 1, z: 2, wait: 44, wide: true, who: 'kids', n: 0 }, FLEET = [[.1, -62, .42], [.5, -78, .33], [.84, -50, .5], [.27, -88, .27], [.68, -94, .23], [.97, -84, .3]];
  try { Object.assign(sound.on, JSON.parse(localStorage.getItem(KEY)) || {}); } catch {}
  function size() {
    const W = innerWidth, H = innerHeight, D = Math.max(.75, Math.min(2, devicePixelRatio || 1) * quality); cv.width = W * D; cv.height = H * D; const S = Math.min(H / 620, Math.max(W / 1200, .62)), VW = W / S, VH = H / S, TY = VH * (W < H ? .77 : .775), slim = VW < 800, CS = Math.min((TY - HZ) * .93 / 312, VW * .97 / 520);
    w.v = v = { W, H, D, S, VW, VH, TY, down: VH - TY, CS, CX: VW * (slim ? .54 : .69), KX: slim ? VW * .27 : VW * .33 }; v.GX = v.KX + (slim ? 272 : 350); v.moon = { x: VW * (slim ? .17 : .2), y: (TY - HZ) * (slim ? .5 : .3), r: slim ? 30 : 34 }; lake.castle.build(D * S * CS * 1.5);
  }
  const focus = () => cam.who === 'castle' ? { x: v.CX - 10 * v.CS, y: -HZ - 150 * v.CS } : cam.who === 'giant' ? { x: v.GX, y: -88 } : { x: v.KX + 8, y: -48 };
  function set(p) { const k = cam.who === 'castle' ? 1 - .15 * Math.min(p, 1.2) : p <= 1 ? .22 + .78 * p : 1.1, e = cam.e, f = focus(), z = 1 + (cam.z - 1) * k * e, fy = v.TY + f.y, ox = f.x * (1 - z) + (v.VW / 2 - f.x) * k * e, oy = fy * (1 - z) + (v.VH * .53 - fy) * k * e, q = v.D * v.S; R = { l: -ox / z - 2, r: (v.VW - ox) / z + 2, z, ox, oy: oy + v.TY * z }; g.setTransform(q * z, 0, 0, q * z, q * ox, q * R.oy); return R; }
  const base = () => g.setTransform(v.D * v.S, 0, 0, v.D * v.S, 0, 0);
  function shot(dt) { cam.k = Math.min(1, cam.k + dt / 7); const u = cam.k; cam.e = lerp(cam.from, cam.to, u * u * u * (u * (u * 6 - 15) + 10)); if ((cam.wait -= dt) > 0 || (cam.wide && lake.fog > .5)) return; cam.wide = !cam.wide; cam.from = cam.e; cam.to = cam.wide ? 0 : 1; cam.k = 0; cam.wait = cam.wide ? 40 + Math.random() * 18 : 21; if (!cam.wide) { cam.who = ['kids', 'castle', 'giant'][cam.n++ % 3]; cam.z = cam.who === 'castle' ? 1.45 : v.VW < 800 ? 1.95 : 2.3; } }
  function update(dt) {
    lake.update(started || lake.t < 4 ? dt : dt * .4, SPEED); pal = palette(lake.t); crew.update(dt, lake.reveal); if (started) { shot(dt); const e = director.update(dt, lake.fog); if (e) sound.fx({ owl: 'owl', toad: 'frog', stag: 'magic', candles: 'magic', squid: 'drop', sparks: 'star' }[e.name]); }
    const seen = director.list.find(e => e.at), t = lake.t; let L = { x: .7, y: -.6 }; if (seen) { const a = Math.atan2(seen.at.y + 70, seen.at.x - v.KX); L = { x: Math.cos(a), y: Math.sin(a) }; } else if (noise(t / 5, 8) > .72) L = { x: -.7, y: .1 }; for (const k of ['x', 'y']) crew.look[k] += (L[k] - crew.look[k]) * Math.min(1, dt * 3);
    for (const s of stars) s.a += dt; stars = stars.filter(s => s.a < 70); for (const r of ripples) { r.a += dt; r.x -= SPEED * dt; } ripples = ripples.filter(r => r.a < 3.2); if (shoot && (shoot.a += dt) > 1.6) shoot = null; if (!calm && !shoot && lake.fog < .3 && Math.random() < dt / 34) shoot = { a: 0, x: .1 + Math.random() * .6, y: .06 + Math.random() * .16 }; sound.env = { wind: .05 + lake.fog * .14 };
  }
  function draw() {
    const W = v.VW; base(); lake.sky(g, v, pal);
    for (const q of stars) { const a = ss(0, .6, q.a) * (1 - ss(55, 70, q.a)); for (const o of stars) if (o !== q && o.a < q.a && Math.hypot(o.x - q.x, o.y - q.y) * W < 190) { g.strokeStyle = `rgba(255,246,226,${.3 * a * ss(0, 1.5, o.a)})`; g.lineWidth = 1; g.beginPath(); g.moveTo(q.x * W, q.y * W); g.lineTo(o.x * W, o.y * W); g.stroke(); } glow(g, q.x * W, q.y * W, 16 + Math.sin(q.a * 2) * 2, [255, 240, 205], a); ell(g, q.x * W, q.y * W, 2 * a, 2 * a, '#fffaf0'); }
    if (shoot) { const k = shoot.a / 1.6, x = shoot.x * W + k * 260, y = shoot.y * v.VH + k * 90, z = g.createLinearGradient(x, y, x - 110, y - 38); z.addColorStop(0, `rgba(255,250,235,${Math.sin(k * Math.PI) * .9})`); z.addColorStop(1, 'rgba(255,250,235,0)'); g.strokeStyle = z; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 110, y - 38); g.stroke(); }
    director.draw(g, 'sky', w); let r = set(0); lake.hills(g, r, pal); lake.viaduct(g, r, v, pal); director.draw(g, 'back', w); lake.castle.draw(g, v.CX, v.CS, lake.t); lake.mist(g, r, -HZ - 6, .05, pal, .3);
    lake.water(g, set, v, pal); r = set(0); lake.veil(g, r, v, pal); if (lake.fog > .1) for (let i = 0; i < 26; i++) { const q = lake.castle.wins[i * 5 % lake.castle.wins.length]; glow(g, v.CX + q.x * v.CS, -HZ + q.y * v.CS, 13, [255, 206, 140], .3 * lake.fog * (.6 + .4 * Math.sin(lake.t + i))); }
    r = set(.3); lake.isles(g, r, pal); set(.45); director.draw(g, 'mid', w);
    FLEET.map((q, i) => [...q, i]).sort((a, b) => a[1] - b[1]).forEach(([x, y, s, i]) => { set(clamp((y + HZ) / HZ)); g.save(); g.translate(x * W + Math.sin(lake.t * .04 + i * 2) * 22, y); g.scale(s, s); crew.far(g, i, pal); g.restore(); });
    r = set(.7); lake.mist(g, r, -34, .7, pal, .12 + .3 * lake.fog); r = set(1); director.draw(g, 'over', w);
    g.save(); g.translate(v.GX, -12); crew.giantBoat(g); g.restore(); director.draw(g, 'near', w); g.save(); g.translate(v.KX, 12); crew.kidsBoat(g); g.restore();
    for (const q of ripples) { for (let k = 0; k < 3; k++) { const a = q.a - k * .35; if (a < 0) continue; g.strokeStyle = `rgba(222,234,255,${.55 * (1 - a / 3.2)})`; g.lineWidth = 1.5; g.beginPath(); g.ellipse(q.x, q.y, 6 + a * 30, 2 + a * 8, 0, 0, TAU); g.stroke(); } for (let k = 0; k < 9; k++) { const b = k / 9 * TAU, d = q.a * 20; glow(g, q.x + Math.cos(b) * d, q.y + Math.sin(b) * d * .4 - Math.sin(Math.min(1, q.a / 1.6) * Math.PI) * 22, 7, [170, 215, 255], 1 - ss(.8, 2, q.a)); } }
    for (const e of director.list) if (e.name === 'toad') e.draw(g, e, w);
    lake.front(g, set, v, pal); r = set(1.2); lake.mist(g, r, 70, 1.2, pal, .1 + .22 * lake.fog); base(); const z = g.createRadialGradient(W / 2, v.VH * .52, Math.min(W, v.VH) * .42, W / 2, v.VH * .52, Math.hypot(W, v.VH) * .56); z.addColorStop(0, 'rgba(6,9,26,0)'); z.addColorStop(1, 'rgba(6,9,26,.28)'); g.fillStyle = z; g.fillRect(0, 0, W, v.VH);
  }
  function tap(e) {
    const sx = e.clientX / v.S, sy = e.clientY / v.S; let r = set(1), x = (sx - r.ox) / r.z, y = (sy - r.oy) / r.z; const near = (a, b, d) => Math.hypot(x - a, y - b) < d;
    if (near(v.KX + 137, -62, 26) || near(v.GX + 76, -174, 30)) { crew.flare = 1; crew.giant.wake = 3; sound.fx('lamp'); return; }
    if (Math.abs(x - v.KX) < 122 && y > -80 && y < 22) { const i = clamp(Math.floor((x - v.KX + 108) / 49), 0, 3); crew.kids[i].wake = 4; if (!i && crew.toad == null) { crew.toad = 0; sound.fx('frog'); } else sound.fx(i === 1 ? 'magic' : 'soft'); return; }
    if (Math.abs(x - v.GX) < 100 && y > -172 && y < 0) { crew.giant.wake = 4; sound.fx('soft'); return; }
    r = set(0); const cx = ((sx - r.ox) / r.z - v.CX) / v.CS, cy = ((sy - r.oy) / r.z + HZ) / v.CS; if (Math.abs(cx) < 235 && cy < 2 && cy > -(lake.castle.wins.length ? 300 - Math.abs(cx) * .75 : 0)) { lake.castle.flare = 1.3; sound.fx('magic'); return; }
    if (cy > 0) { r = set(1); ripples.push({ x, y, a: 0 }); sound.fx('drop'); return; } stars.push({ x: sx / v.VW, y: sy / v.VW, a: 0 }); if (stars.length > 14) stars.shift(); sound.fx('star');
  }
  const awake = () => { idle = 0; $('bar').classList.remove('idle'); }, hold = p => { paused = p; $('pause').setAttribute('aria-pressed', p); $('pause').setAttribute('aria-label', p ? 'Продолжить' : 'Пауза'); sound.hold(p); };
  function frame(now) {
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; // слабому устройству — чуть меньше чёткости
    slow = dt > .026 ? slow + 1 : Math.max(0, slow - 2); if (slow > 70 && quality > .5) { quality *= .8; slow = 0; size(); } if (!paused) { update(dt); draw(); if (started && (idle += dt) > 4) $('bar').classList.add('idle'); } requestAnimationFrame(frame);
  }
  cv.addEventListener('pointerdown', e => { if (started && !paused) tap(e); awake(); }); addEventListener('pointermove', awake); addEventListener('keydown', e => { awake(); if (e.code === 'Space' && started && e.target.tagName !== 'BUTTON') { e.preventDefault(); hold(!paused); } });
  $('go').onclick = () => { started = true; sound.start(); $('intro').classList.add('gone'); $('bar').hidden = false; setTimeout(() => { crew.flare = 1; sound.fx('lamp'); }, 1200); }; $('pause').onclick = () => hold(!paused);
  for (const k of ['music', 'nature']) { const b = $(k); b.setAttribute('aria-pressed', sound.on[k]); b.onclick = () => { sound.set(k, !sound.on[k]); b.setAttribute('aria-pressed', sound.on[k]); try { localStorage.setItem(KEY, JSON.stringify(sound.on)); } catch {} }; }
  if (!document.documentElement.requestFullscreen) $('full').hidden = true; $('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
  addEventListener('resize', () => { size(); if (paused) draw(); }); size(); update(0); requestAnimationFrame(frame);
  window.film = { lake, crew, director, sound, cam, v: () => v, update, draw }; // для проверок
})();
