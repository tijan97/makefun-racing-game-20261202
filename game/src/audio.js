// Sunset Apex GP — sound, synthesized, no audio files.
//
// Everything the game plays is made with the Web Audio API: an engine hum
// whose pitch follows the speed, a band of noise for skids, a beep for the
// start lights and a little arpeggio for the finish. There are no audio
// files to load, so the game still has sound with no network at all. The
// context is created on the first key or pointer press (browsers demand a
// gesture), and everything is silent in the staged screenshot scenes,
// where nothing is ever pressed. M toggles mute.

// The one sound system for the game; `ctx` stays null until a gesture.
const AudioSys = {
  ctx: null,
  muted: false,
  engineOsc: null,
  engineOsc2: null,
  engineGain: null,
  engineFilter: null,
  skidSource: null,
  skidGain: null,
  skidOn: false,
};

// Create the context and the standing engine and skid voices, once.
AudioSys.init = function initAudio() {
  if (AudioSys.ctx) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  AudioSys.ctx = ctx;

  AudioSys.engineFilter = ctx.createBiquadFilter();
  AudioSys.engineFilter.type = 'lowpass';
  AudioSys.engineFilter.frequency.value = 900;
  AudioSys.engineGain = ctx.createGain();
  AudioSys.engineGain.gain.value = 0;
  AudioSys.engineOsc = ctx.createOscillator();
  AudioSys.engineOsc.type = 'sawtooth';
  AudioSys.engineOsc.frequency.value = 70;
  AudioSys.engineOsc2 = ctx.createOscillator();
  AudioSys.engineOsc2.type = 'square';
  AudioSys.engineOsc2.frequency.value = 105;
  const osc2Gain = ctx.createGain();
  osc2Gain.gain.value = 0.4;
  AudioSys.engineOsc.connect(AudioSys.engineFilter);
  AudioSys.engineOsc2.connect(osc2Gain);
  osc2Gain.connect(AudioSys.engineFilter);
  AudioSys.engineFilter.connect(AudioSys.engineGain);
  AudioSys.engineGain.connect(ctx.destination);
  AudioSys.engineOsc.start();
  AudioSys.engineOsc2.start();

  const length = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  AudioSys.skidSource = ctx.createBufferSource();
  AudioSys.skidSource.buffer = buffer;
  AudioSys.skidSource.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 1100;
  band.Q.value = 0.8;
  AudioSys.skidGain = ctx.createGain();
  AudioSys.skidGain.gain.value = 0;
  AudioSys.skidSource.connect(band);
  band.connect(AudioSys.skidGain);
  AudioSys.skidGain.connect(ctx.destination);
  AudioSys.skidSource.start();
};

// The engine note follows the speed: `speed01` is 0 at a standstill and 1
// at the top end; the note also roughens while the car drifts.
AudioSys.engine = function engineSound(speed01, drifting, racing) {
  if (!AudioSys.ctx || AudioSys.muted) {
    if (AudioSys.engineGain) AudioSys.engineGain.gain.value = 0;
    return;
  }
  if (AudioSys.ctx.state === 'suspended') AudioSys.ctx.resume();
  const base = 62 + speed01 * 235 + (drifting ? 18 : 0);
  AudioSys.engineOsc.frequency.setTargetAtTime(base, AudioSys.ctx.currentTime, 0.05);
  AudioSys.engineOsc2.frequency.setTargetAtTime(base * 1.5, AudioSys.ctx.currentTime, 0.05);
  AudioSys.engineFilter.frequency.setTargetAtTime(700 + speed01 * 1600, AudioSys.ctx.currentTime, 0.08);
  AudioSys.engineGain.gain.setTargetAtTime(racing ? 0.045 + speed01 * 0.03 : 0, AudioSys.ctx.currentTime, 0.09);
  const want = drifting && racing ? 0.05 : 0;
  if (want !== (AudioSys.skidOn ? 0.05 : 0)) {
    AudioSys.skidGain.gain.setTargetAtTime(want, AudioSys.ctx.currentTime, 0.06);
    AudioSys.skidOn = want > 0;
  }
};

// One short beep: `freq` in hertz, `dur` in seconds, `when` a delay.
AudioSys.beep = function beepSound(freq, dur, when) {
  if (!AudioSys.ctx || AudioSys.muted) return;
  const t0 = AudioSys.ctx.currentTime + (when || 0);
  const osc = AudioSys.ctx.createOscillator();
  osc.type = 'square';
  osc.frequency.value = freq;
  const gain = AudioSys.ctx.createGain();
  gain.gain.setValueAtTime(0.09, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain);
  gain.connect(AudioSys.ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
};

// The start lights: three low beeps and one high one for GO.
AudioSys.countdown = function countdownSound() {
  AudioSys.beep(880, 0.16, 0);
  AudioSys.beep(880, 0.16, 1);
  AudioSys.beep(880, 0.16, 2);
  AudioSys.beep(1320, 0.4, 3);
};

// A small fanfare for the finish: four rising notes.
AudioSys.fanfare = function fanfareSound() {
  const notes = [523, 659, 784, 1047];
  for (let i = 0; i < notes.length; i += 1) {
    AudioSys.beep(notes[i], 0.22, i * 0.14);
  }
};

// Mute everything, engine and beeps alike; returns the new state.
AudioSys.setMuted = function setMutedAudio(muted) {
  AudioSys.muted = !!muted;
  if (AudioSys.engineGain) AudioSys.engineGain.gain.value = 0;
  if (AudioSys.skidGain) AudioSys.skidGain.gain.value = 0;
  return AudioSys.muted;
};
