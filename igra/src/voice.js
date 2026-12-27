// Голос устройства: у каждого героя своя высота и темп
const V = { giant: [.35, .95], specs: [1.35, 1.05], red: [1.2, 1.1], girl: [1.6, 1.12], round: [1.45, .98], mcg: [1, .95], hat: [.55, .88], dumb: [.6, .88] };
export class Voice {
  constructor(on) { this.on = on; this.s = window.speechSynthesis; this.pick(); this.s?.addEventListener?.('voiceschanged', () => this.pick()); }
  pick() { const L = (this.s?.getVoices() || []).filter(v => /^ru/i.test(v.lang)); const m = L.find(v => /male|муж|dmitr|дмитр|pavel|павел|yuri|юрий|maxim|максим/i.test(v.name) && !/female/i.test(v.name)), f = L.find(v => /female|жен|milena|милена|irina|ирина|svetlana|светлана|katya|катя|google/i.test(v.name)); this.f = f || L[0]; this.m = m || L[0]; }
  get ready() { return !!(this.on && this.s && this.f); }
  say(who, text, done) { this.stop(); if (!this.ready) return; const u = this.u = new SpeechSynthesisUtterance(text), [p, r] = V[who] || [1, 1]; u.lang = 'ru-RU'; u.voice = ['giant', 'hat', 'dumb'].includes(who) ? this.m : this.f; u.pitch = p; u.rate = r; let began = 0; u.onstart = () => { began = performance.now(); }; u.onend = () => { if (this.u === u && began && performance.now() - began > 250) done(); }; this.s.speak(u); }
  stop() { this.u = null; this.s?.cancel(); }
}
