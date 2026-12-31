/* sound.js：全部音效都用 Web Audio 即時合成，不需要音檔 */
const Sound = (() => {
  'use strict';
  let ac = null, out = null, noiseBuf = null, muted = false;
  const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093, 2349.32]; // C 大調五聲音階

  /** 必須在點擊事件裡呼叫，iOS Safari 才會放行聲音 */
  function unlock() {
    try {
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        const comp = ac.createDynamicsCompressor();
        out = ac.createGain(); out.gain.value = muted ? 0 : 0.8;
        out.connect(comp); comp.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state !== 'running') ac.resume().catch(() => {});
      const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1, 1, 22050); s.connect(out); s.start();
    } catch (e) { ac = null; }
  }
  // 開啟鏡頭或切換 App 後，iOS 可能會中斷音訊，下一次觸碰時恢復
  addEventListener('pointerdown', () => { if (ac && ac.state !== 'running') ac.resume().catch(() => {}); }, { passive: true });

  const ready = () => ac && ac.state === 'running';
  function env(t, peak, attack, decay) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(out); return g;
  }
  function tone(type, f0, f1, t, peak, decay, attack = 0.004) {
    const o = ac.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + decay * 0.7);
    o.connect(env(t, peak, attack, decay)); o.start(t); o.stop(t + attack + decay + 0.05);
  }
  function hiss(type, freq, q, t, peak, decay, rate = 1) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter();
    s.buffer = noiseBuf; s.playbackRate.value = rate;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    s.connect(f); f.connect(env(t, peak, 0.002, decay)); s.start(t, Math.random() * 0.6, decay + 0.1);
  }
  const mallet = (f, t, v = 0.3, d = 0.55) => { tone('sine', f, f, t, v, d); tone('sine', f * 3.98, f * 3.98, t, v * 0.28, d * 0.25); };

  return {
    unlock,
    get muted() { return muted; },
    toggle() { muted = !muted; if (out) out.gain.setTargetAtTime(muted ? 0 : 0.8, ac.currentTime, 0.02); return muted; },
    tick(n) { if (!ready()) return; const t = ac.currentTime; mallet(n === 1 ? 784 : 587, t, 0.32, 0.4); hiss('bandpass', 1800, 3, t, 0.12, 0.04); },
    go() { if (!ready()) return; const t = ac.currentTime; [659, 988, 1319].forEach((f, i) => mallet(f, t + i * 0.06, 0.24, 0.6)); },
    drop() { if (!ready()) return; const t = ac.currentTime; tone('sine', 900, 420, t, 0.12, 0.2); hiss('highpass', 3000, 0.7, t, 0.06, 0.03); },
    gulp() { if (!ready()) return; tone('sine', 260, 520, ac.currentTime, 0.16, 0.09); },
    /** 咬下葡萄：果皮脆裂、汁水迸出，再加一個逐顆升高的音 */
    bite(n) {
      if (!ready()) return;
      const t = ac.currentTime;
      hiss('highpass', 2600, 0.8, t, 0.5, 0.035, 1.3);
      hiss('bandpass', 3400, 1.4, t + 0.028, 0.42, 0.03);
      hiss('bandpass', 2100, 1.1, t + 0.062, 0.3, 0.045);
      tone('triangle', 520, 130, t, 0.42, 0.09, 0.002);
      hiss('bandpass', 900, 2.5, t + 0.07, 0.26, 0.14, 0.7);
      mallet(SCALE[(n - 1) % 12], t + 0.05, 0.3, 0.7);
      if (n === 12) mallet(SCALE[11] * 1.334, t + 0.16, 0.2, 0.9);
    },
    finale() {
      if (!ready()) return;
      const t = ac.currentTime + 0.05;
      [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => mallet(f, t + i * 0.085, 0.26, 0.9));
      for (const [d, v] of [[0.7, 0.2], [1.5, 0.14]]) for (const [m, a] of [[1, 1], [2.01, 0.5], [2.76, 0.32], [5.4, 0.12]]) tone('sine', 523 * m, 523 * m, t + d, v * a, 2.6 / Math.sqrt(m), 0.006);
      for (let i = 0; i < 3; i++) hiss('highpass', 1800, 0.6, t + 0.1 + i * 0.16, 0.26, 0.1);
    },
  };
})();
