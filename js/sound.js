// Web Audio API musical chime synthesizer (1:1 port of QuizSoundPlayer.kt)
window.QuizSoundPlayer = (() => {
  const SAMPLE_RATE = 44100;
  let audioCtx = null;
  let buffers = null;
  let enabled = true;

  function ensureContext() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function bellTone(freqHz, durationSec, volume) {
    const count = Math.floor(SAMPLE_RATE * durationSec);
    const out = new Float32Array(count);
    const attackSamples = Math.max(1, Math.floor(SAMPLE_RATE * 0.008));
    for (let i = 0; i < count; i++) {
      const t = i / SAMPLE_RATE;
      const attack = i < attackSamples ? i / attackSamples : 1.0;
      const decay = Math.exp(-t * 11.5);
      const wave =
        0.72 * Math.sin(2 * Math.PI * freqHz * t) +
        0.20 * Math.sin(2 * Math.PI * freqHz * 2 * t) +
        0.08 * Math.sin(2 * Math.PI * freqHz * 3 * t);
      out[i] = wave * attack * decay * volume;
    }
    return out;
  }

  function softTone(freqHz, durationSec, volume) {
    const count = Math.floor(SAMPLE_RATE * durationSec);
    const out = new Float32Array(count);
    const attackSamples = Math.max(1, Math.floor(SAMPLE_RATE * 0.01));
    for (let i = 0; i < count; i++) {
      const t = i / SAMPLE_RATE;
      const attack = i < attackSamples ? i / attackSamples : 1.0;
      const decay = Math.exp(-t * 9.0);
      const wave =
        0.85 * Math.sin(2 * Math.PI * freqHz * t) +
        0.15 * Math.sin(2 * Math.PI * freqHz * 1.5 * t);
      out[i] = wave * attack * decay * volume;
    }
    return out;
  }

  function concat(...chunks) {
    const total = chunks.reduce((sum, c) => sum + c.length, 0);
    const result = new Float32Array(total);
    let offset = 0;
    for (const c of chunks) {
      result.set(c, offset);
      offset += c.length;
    }
    return result;
  }

  function buildBuffer(ctx, samples) {
    const buf = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    buf.getChannelData(0).set(samples);
    return buf;
  }

  function getBuffers(ctx) {
    if (buffers) return buffers;
    buffers = {
      correctNormal: buildBuffer(ctx, concat(
        bellTone(523.25, 0.095, 0.42), // C5
        bellTone(659.25, 0.19, 0.48)   // E5
      )),
      correctCombo: buildBuffer(ctx, concat(
        bellTone(587.33, 0.08, 0.40),  // D5
        bellTone(739.99, 0.085, 0.44), // F#5
        bellTone(880.00, 0.22, 0.50)   // A5
      )),
      wrong: buildBuffer(ctx, concat(
        softTone(311.13, 0.11, 0.36),  // Eb4
        softTone(246.94, 0.21, 0.38)   // B3
      )),
      cutEasy: buildBuffer(ctx, concat(
        bellTone(783.99, 0.065, 0.34), // G5
        bellTone(1046.50, 0.15, 0.40)  // C6
      )),
      favorite: buildBuffer(ctx, bellTone(880.00, 0.11, 0.30)), // A5 ping
      complete: buildBuffer(ctx, concat(
        bellTone(523.25, 0.09, 0.38),  // C5
        bellTone(659.25, 0.09, 0.40),  // E5
        bellTone(783.99, 0.09, 0.44),  // G5
        bellTone(1046.50, 0.30, 0.50)  // C6
      ))
    };
    return buffers;
  }

  function playKey(key) {
    if (!enabled) return;
    try {
      const ctx = ensureContext();
      if (!ctx) return;
      const buf = getBuffers(ctx)[key];
      if (!buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } catch (_) {
      // Ignore audio errors on muted/restricted devices
    }
  }

  // Unlock Web Audio on first user interaction for iOS Safari
  const unlock = () => {
    try { ensureContext(); } catch (_) {}
  };
  document.addEventListener('touchstart', unlock, { once: true, passive: true });
  document.addEventListener('pointerdown', unlock, { once: true, passive: true });

  return {
    setEnabled(val) { enabled = !!val; },
    isEnabled() { return enabled; },
    playCorrect(streak = 1) { playKey(streak >= 3 ? 'correctCombo' : 'correctNormal'); },
    playWrong() { playKey('wrong'); },
    playCutEasy() { playKey('cutEasy'); },
    playFavorite() { playKey('favorite'); },
    playComplete() { playKey('complete'); }
  };
})();
