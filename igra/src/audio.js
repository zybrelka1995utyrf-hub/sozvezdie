// Весь звук синтезируется на лету: своя музыка с колокольчиками, вода и ночь
import { clamp } from "./util.js";
export class Sound {
  constructor() { this.on = { music: true, nature: true }; this.env = {}; }
  start() {
    if (this.c) { this.c.resume(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C) return; const c = this.c = new C(), G = (v, to) => { const q = c.createGain(); q.gain.value = v; q.connect(to); return q; };
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -14; lim.connect(c.destination); this.out = G(0, lim); this.out.gain.setTargetAtTime(.8, c.currentTime, 1.6);
    const len = c.sampleRate * 4, ir = c.createBuffer(2, len, c.sampleRate); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let y = 0; for (let i = 0; i < len; i++) { y += ((Math.random() * 2 - 1) - y) * .35; d[i] = y * (1 - i / len) ** 2.6; } }
    this.verb = c.createConvolver(); this.verb.buffer = ir; this.verb.connect(this.out); this.music = G(+this.on.music, this.out); this.mwet = G(+this.on.music * .9, this.verb); this.nat = G(+this.on.nature, this.out); this.nwet = G(+this.on.nature * .5, this.verb);
    // шум, 6 секунд, концы сведены
    const n = c.sampleRate * 6, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0); let y = 0; for (let i = 0; i < n; i++) { y = (y + (Math.random() * 2 - 1) * .06) * .985; d[i] = y * 2.2; } const f = c.sampleRate / 2; for (let i = 0; i < f; i++) { const k = i / f; d[n - f + i] = d[n - f + i] * (1 - k) + d[i] * k; } this.noise = b;
    this.beds = {}; const bed = (name, type, fr, q, lfo, depth) => { const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = .5; const w = c.createBiquadFilter(); w.type = type; w.frequency.value = fr; w.Q.value = q; const sw = G(1, this.nat), v = G(0, sw); s.connect(w).connect(v); if (lfo) { const o = c.createOscillator(), m = G(depth, sw.gain); o.frequency.value = lfo; o.connect(m); o.start(); } s.start(0, Math.random() * 4); this.beds[name] = v; };
    bed('lake', 'lowpass', 480, .5, .13, .45); bed('lap', 'bandpass', 900, .7, .31, .8); bed('wind', 'bandpass', 380, .8, .06, .5);
    this.beds.lake.gain.value = .55; this.beds.lap.gain.value = .16; this.at = c.currentTime + .6; this.beat = 0; this.drip = this.hoot = c.currentTime + 2; this.timer = setInterval(() => this.plan(), 400); this.plan();
  }
  tone(f, at, { len = 1, v = .1, type = 'sine', att = .01, to, dry = this.music, wet = this.mwet, cut } = {}) {
    const c = this.c, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, at); if (to) o.frequency.exponentialRampToValueAtTime(to, at + len); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + att); g.gain.setTargetAtTime(0, at + att, Math.max(.02, (len - att) / 4)); let n = o; if (cut) { const w = c.createBiquadFilter(); w.type = 'lowpass'; w.frequency.value = cut; o.connect(w); n = w; } n.connect(g); g.connect(dry); if (wet) g.connect(wet); o.start(at); o.stop(at + len * 1.6 + .2);
  }
  bell(f, at, v, to = {}) { this.tone(f, at, { len: 3.2, v, att: .006, ...to }); this.tone(f * 2.76, at, { len: .9, v: v * .16, att: .004, ...to }); this.tone(f * 2, at, { len: 1.7, v: v * .26, att: .004, ...to }); }
  plan() {
    const c = this.c, now = c.currentTime, till = now + 2.6, R = Math.random, F = n => 220 * 2 ** (n / 12); if (this.at < now) this.at = now + .1;
    // четыре аккорда по 12 долей; тему ведут колокольчики, между проведениями — редкие ноты
    const CH = [[-7, 0, 5, 8], [-4, 3, 8, 12], [-9, 0, 3, 7], [-2, 2, 5, 10]], SC = [5, 8, 10, 12, 15, 17, 20, 22], THEME = [12, , , 10, , 8, , , 5, , , , 15, , 12, , , 8, , , 10, , , , 12, , , 15, , 17, , 15, , 12, , , 10, , , , 5, , 2, , , , , ,], st = .46;
    while (this.at < till) {
      const b = this.beat % 48, ch = CH[b / 12 | 0], lap = Math.floor(this.beat / 48) % 3; if (b % 12 === 0) for (const n of ch) for (const d of [-.05, .05]) this.tone(F(n + d), this.at, { len: 8.5, v: .019, att: 2, type: 'triangle', cut: 1000 }); if (b % 12 === 0) this.tone(F(ch[0] - 12), this.at, { len: 5, v: .055, att: .08 }); if (b % 3 === 0 && lap) this.tone(F(ch[(b / 3 | 0) % 4] + 12), this.at, { len: 1.6, v: .016 });
      const n = lap === 1 ? THEME[b] : R() < (b % 3 ? .1 : .4) ? SC[this.deg = clamp((this.deg ?? 3) + Math.round(R() * 4 - 2), 0, 7)] : null; if (n != null) this.bell(F(n + 12), this.at + R() * .02, .034 + R() * .012); this.at += st; this.beat++;
    }
    const nat = { dry: this.nat, wet: this.nwet }; while (this.drip < till) { if (!this.env.indoor) this.tone(430 + R() * 260, this.drip, { len: .14, v: .012 + R() * .016, to: 900 + R() * 500, ...nat }); this.drip += .9 + R() * 3.4; }
    while (this.hoot < till) { if (!this.env.indoor) this.tone(392, this.hoot, { len: .35, v: .022, att: .08, ...nat }); if (!this.env.indoor) this.tone(370, this.hoot + .6, { len: .9, v: .022, att: .1, ...nat }); this.hoot += 19 + R() * 22; } this.beds.wind.gain.setTargetAtTime(this.env.wind ?? .06, now, 1.6); this.beds.lake.gain.setTargetAtTime(this.env.indoor ? .1 : .55, now, 1); this.beds.lap.gain.setTargetAtTime(this.env.indoor ? 0 : .16, now, 1); this.duck?.();
  }
  set(k, on) { this.on[k] = on; if (!this.c) return; const n = this.c.currentTime, [a, b, w] = k === 'music' ? [this.music, this.mwet, .9] : [this.nat, this.nwet, .5]; a.gain.setTargetAtTime(+on, n, .4); b.gain.setTargetAtTime(on * w, n, .4); }
  hold(p) { if (this.c) p ? this.c.suspend() : this.c.resume(); }
  // Короткий кусок шума: хлопки, гул зала, скрип дверей
  hiss(at, len, v, fr, q = 1, att = .005) { const c = this.c, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = fr; f.Q.value = q; g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + att); g.gain.setTargetAtTime(0, at + att, len / 3); s.connect(f).connect(g); g.connect(this.nat); g.connect(this.nwet); s.start(at, Math.random() * 4, len * 2 + .2); }
  cheer(k = 1) { if (!this.c) return; const n = this.c.currentTime; for (let i = 0; i < 170 * k; i++) { const u = Math.random() ** 1.3; this.hiss(n + u * 3.4, .035, (1 - u) * .5 * k + .05, 1100 + Math.random() * 1600, 1.4); } for (const [f, a] of [[480, .5], [720, .42], [1150, .22]]) this.hiss(n, 2.6, a * k, f, 2.2, .35); const F = [523, 659, 784, 1047]; F.forEach((f, i) => this.bell(f, n + .15 + i * .12, .035)); }
  door() { if (!this.c) return; const n = this.c.currentTime; this.hiss(n, .25, 1.2, 130, 1.5); this.tone(66, n, { len: 2.4, v: .16, att: .2, to: 48, type: 'sawtooth', cut: 210, dry: this.nat, wet: this.nwet }); for (let i = 0; i < 9; i++) this.tone(190 + 40 * Math.sin(i * 2), n + .15 + i * .2, { len: .16, v: .018, to: 240 + 30 * Math.sin(i), type: 'sawtooth', cut: 700, dry: this.nat, wet: this.nwet }); }
  // Отклики на касания
  fx(k) {
    if (!this.c) return; const n = this.c.currentTime + .02, q = { dry: this.nat, wet: this.nwet };
    if (k === 'star') this.bell(880 * 2 ** ([0, 3, 5, 7, 10, 12][Math.random() * 6 | 0] / 12), n, .04, q); if (k === 'drop') this.tone(520, n, { len: .16, v: .07, to: 1150, ...q }); if (k === 'soft') this.tone(330, n, { len: .4, v: .05, to: 262, att: .03, ...q });
    if (k === 'magic') [0, 4, 7, 11, 14].forEach((d, i) => this.bell(698 * 2 ** (d / 12), n + i * .09, .022, q)); if (k === 'lamp') { this.tone(196, n, { len: 1.6, v: .06, att: .15, ...q }); this.bell(587, n + .08, .03, q); this.bell(880, n + .2, .024, q); } if (k === 'frog') for (const d of [0, .2]) this.tone(150, n + d, { len: .13, v: .1, to: 98, type: 'sawtooth', cut: 520, ...q }); if (k === 'owl') { this.tone(440, n, { len: .3, v: .04, att: .07, ...q }); this.tone(415, n + .42, { len: .7, v: .04, att: .08, ...q }); }
  }
}
