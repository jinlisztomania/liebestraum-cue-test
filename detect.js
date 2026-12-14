/* 첼로 신호 감지: YIN 음높이 추정 + 카덴차 끝 신호 단계 추적 */
(function (root) {
  'use strict';
  const NAMES = ['도', '레♭', '레', '미♭', '미', '파', '파♯', '솔', '라♭', '라', '시♭', '시♮'];

  // YIN (de Cheveigné & Kawahara, 2002). buf: Float32Array, sr: sample rate
  function yin(buf, sr, fmin, fmax, thr) {
    const tauMin = Math.max(2, Math.floor(sr / fmax));
    const tauMax = Math.min(Math.floor(sr / fmin), Math.floor(buf.length / 2));
    const W = buf.length - tauMax - 1;
    const d = new Float32Array(tauMax + 1);
    for (let tau = 1; tau <= tauMax; tau++) {
      let s = 0;
      for (let j = 0; j < W; j++) { const x = buf[j] - buf[j + tau]; s += x * x; }
      d[tau] = s;
    }
    let run = 0;
    d[0] = 1;
    for (let tau = 1; tau <= tauMax; tau++) { run += d[tau]; d[tau] = run ? d[tau] * tau / run : 1; }
    let tau = -1;
    for (let t = tauMin; t <= tauMax; t++) {
      if (d[t] < thr) { while (t + 1 <= tauMax && d[t + 1] < d[t]) t++; tau = t; break; }
    }
    if (tau < 0) return null;
    let x = tau;
    if (tau > 1 && tau < tauMax) {
      const a = d[tau - 1], b = d[tau], c = d[tau + 1], den = a + c - 2 * b;
      if (den) x = tau + (a - c) / (2 * den);
    }
    return { f: sr / x, conf: 1 - d[tau] };
  }

  function classify(f) {
    const m = 69 + 12 * Math.log2(f / 440), r = Math.round(m);
    return { f, midi: r, pc: ((r % 12) + 12) % 12, cents: (m - r) * 100 };
  }

  function rms(buf) { let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]; return Math.sqrt(s / buf.length); }

  /* 신호 단계 추적.
     steps: [{pc, maxMidi, minMidi, hold}] 차례로 들려야 하는 음. pc를 비우면 음높이 범위만 본다.
     각 음이 hold초 이상(gap초 이하의 끊김은 허용) 들리면 다음 단계로 간다.
     마지막 단계까지 들리면 {ev:'cue', onset}을 돌려준다. onset은 그 음이 시작된 시각의 추정값. */
  function tracker(steps, o) {
    const opt = Object.assign({ gap: 0.09, lead: 0.04, cents: 45 }, o);
    let idx = 0, first = -1, last = -1, done = false;
    const match = (s, n) => !!n && Math.abs(n.cents) <= opt.cents &&
      (s.pc == null || n.pc === s.pc) && (s.maxMidi == null || n.midi <= s.maxMidi) && (s.minMidi == null || n.midi >= s.minMidi);
    return {
      get stage() { return done ? steps.length : idx; },
      get step() { return done ? null : steps[idx]; },
      reset() { idx = 0; first = last = -1; done = false; },
      push(t, n) {
        if (done) return null;
        const s = steps[idx];
        if (!match(s, n)) return null;
        if (first < 0 || t - last > opt.gap) first = t;
        last = t;
        if (t - first < s.hold) return null;
        const onset = first - opt.lead;
        idx++; first = last = -1;
        if (idx >= steps.length) { done = true; return { ev: 'cue', onset, t }; }
        return { ev: 'step', onset, t, idx };
      }
    };
  }

  const api = { NAMES, yin, classify, rms, tracker };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.Cue = api;
})(this);
