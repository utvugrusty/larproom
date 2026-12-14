// Little sounds made on the spot: a ratchet, a pour, a snip. No files.
let AC = null, on = true;
const ctx = () => (AC = AC || new AudioContext());
const live = () => on && (ctx().state === 'suspended' && ctx().resume(), true);
function tone(f, at, dur, type = 'square', vol = 0.05, f2) {
  const a = ctx(), t = a.currentTime + at, o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, f0, f1, vol, type = 'lowpass', at = 0) {
  const a = ctx(), t = a.currentTime + at, n = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate), d = n.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.min(1, (1 - i / d.length) * 3, i / (d.length * 0.05));
  const s = a.createBufferSource(); s.buffer = n; const f = a.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = a.createGain(); g.gain.value = vol; s.connect(f); f.connect(g); g.connect(a.destination); s.start(t);
}
let pourNode = null;
export const snd = {
  mute(v) { on = !v; if (v) this.pourStop(); }, isOn: () => on,
  click() { if (live()) tone(1500, 0, 0.03, 'square', 0.03); },
  ratchet() { if (live()) { tone(900 + Math.random() * 120, 0, 0.018, 'square', 0.05); noise(0.03, 5000, 2500, 0.05, 'highpass'); } },
  jam() { if (live()) { tone(140, 0, 0.18, 'sawtooth', 0.06, 70); } },
  snip() { if (live()) { noise(0.1, 7000, 2000, 0.16, 'highpass'); tone(1800, 0, 0.05, 'square', 0.03, 800); } },
  slosh() { if (live()) noise(0.5, 400, 1300, 0.13); },
  thud() { if (live()) { tone(130, 0, 0.18, 'sine', 0.2, 50); noise(0.1, 1500, 200, 0.1); } },
  paper() { if (live()) noise(0.18, 3500, 900, 0.07, 'bandpass'); },
  ding() { if (live()) { tone(1319, 0, 0.9, 'sine', 0.1); tone(1760, 0.08, 0.7, 'sine', 0.06); } },
  tick() { if (live()) tone(2200, 0, 0.012, 'square', 0.025); },
  pencil() { if (live()) noise(0.22, 2500, 4500, 0.07, 'bandpass'); },
  whir(on2) { if (!live()) return; if (on2) { if (this._w) return; const a = ctx(), o = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = 70; f.type = 'lowpass'; f.frequency.value = 400; g.gain.value = 0.05; o.connect(f); f.connect(g); g.connect(a.destination); o.start(); this._w = { o, g }; } else if (this._w) { this._w.g.gain.exponentialRampToValueAtTime(0.0001, ctx().currentTime + 0.3); this._w.o.stop(ctx().currentTime + 0.35); this._w = null; } },
  pourStart() { if (!live() || pourNode) return; const a = ctx(), n = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(); s.buffer = n; s.loop = true; const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.8; const g = a.createGain(); g.gain.value = 0.09;
    const lfo = a.createOscillator(), lg = a.createGain(); lfo.frequency.value = 9; lg.gain.value = 300; lfo.connect(lg); lg.connect(f.frequency); lfo.start(); s.connect(f); f.connect(g); g.connect(a.destination); s.start(); pourNode = { s, lfo, g }; },
  pourStop() { if (pourNode) { try { pourNode.s.stop(); pourNode.lfo.stop(); } catch {} pourNode = null; } },
};
