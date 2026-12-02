// audio.js — all sound is synthesized with WebAudio: an engine hum that follows
// speed, a skid hiss, countdown beeps and a finish fanfare. No audio files.
'use strict';

const RaceAudio = (function () {
  let ctx = null, engineOsc = null, engineOsc2 = null, engineGain = null;
  let skidSource = null, skidGain = null, skidFilter = null;
  let muted = false, started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth';
      engineOsc2 = ctx.createOscillator(); engineOsc2.type = 'square';
      engineGain = ctx.createGain(); engineGain.gain.value = 0;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass'; engineFilter.frequency.value = 900;
      engineOsc.connect(engineFilter); engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain); engineGain.connect(ctx.destination);
      engineOsc.start(); engineOsc2.start();
      // Looping white noise for skids, made once from a buffer.
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      skidSource = ctx.createBufferSource(); skidSource.buffer = buf; skidSource.loop = true;
      skidFilter = ctx.createBiquadFilter(); skidFilter.type = 'bandpass'; skidFilter.frequency.value = 1100;
      skidGain = ctx.createGain(); skidGain.gain.value = 0;
      skidSource.connect(skidFilter); skidFilter.connect(skidGain); skidGain.connect(ctx.destination);
      skidSource.start();
      started = true;
      return true;
    } catch (e) { return false; }
  }

  function unlock() {
    if (ensure() && ctx.state === 'suspended') ctx.resume();
  }

  // speedKmh 0..~240, drifting bool, offTrack bool. Called every frame.
  function update(speedKmh, drifting, scraping) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    const rev = 55 + (speedKmh / 240) * 165;
    engineOsc.frequency.setTargetAtTime(rev, t, 0.06);
    engineOsc2.frequency.setTargetAtTime(rev * 1.494, t, 0.06);
    engineGain.gain.setTargetAtTime(started ? 0.05 : 0, t, 0.1);
    const skid = drifting || scraping ? 0.10 : 0;
    skidGain.gain.setTargetAtTime(skid, t, 0.05);
    skidFilter.frequency.setTargetAtTime(drifting ? 1400 : 900, t, 0.08);
  }

  function beep(freq, when, dur, vol) {
    if (!ensure() || muted) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t + dur + 0.05);
  }

  function countdownBeep(final) {
    if (final) { beep(880, 0, 0.5, 0.22); beep(1320, 0, 0.5, 0.1); }
    else beep(440, 0, 0.22, 0.2);
  }

  function finishFanfare() {
    [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.14, 0.34, 0.2));
  }

  function toggleMute() { muted = !muted; if (ctx) engineGain.gain.value = 0; return muted; }

  return { unlock, update, countdownBeep, finishFanfare, toggleMute };
})();
