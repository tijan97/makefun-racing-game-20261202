// game.js — the race itself: states (title, countdown, race, results), input,
// lap and position bookkeeping, the countdown lights, and the deterministic
// ?shot= scenes the screenshots are taken from.
'use strict';

const TOTAL_LAPS = 3;
const RACE_CARS = [
  { name: 'You', color: '#ff7a1a', accent: '#ffffff', number: 7, isPlayer: true, topSpeed: 524, accel: 412, cornering: 1.02 },
  { name: 'Mara', color: '#14b8a6', accent: '#0f766e', number: 12, isPlayer: false, topSpeed: 516, accel: 402, cornering: 1.0 },
  { name: 'Vex', color: '#8b5cf6', accent: '#5b21b6', number: 23, isPlayer: false, topSpeed: 522, accel: 396, cornering: 0.97 },
  { name: 'Juno', color: '#f5c518', accent: '#b45309', number: 31, isPlayer: false, topSpeed: 510, accel: 420, cornering: 1.04 },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const state = {
  phase: 'title', // title | countdown | race | paused | results
  cars: [], drivers: [],
  raceTime: 0, countdownT: 0, countdownStep: -1,
  message: '', subMessage: '', messageColor: '#fff', messageUntil: 0,
  lapFlash: '', lapFlashUntil: 0,
  position: 4, standings: [], resultsTitle: '',
  blink: true, blinkT: 0,
  autopilot: false, wrongWayT: 0,
  prevPhase: 'race',
};

const keys = { up: false, down: false, left: false, right: false, space: false };
const touch = { gas: false, brake: false, left: false, right: false };

function showMessage(text, sub, color, seconds) {
  state.message = text; state.subMessage = sub || ''; state.messageColor = color || '#fff';
  state.messageUntil = state.raceTime + seconds;
}

function resetRace() {
  state.cars = RACE_CARS.map(makeCar);
  // Player starts last on the grid: the comeback is the race.
  const gridOrder = [state.cars[1], state.cars[2], state.cars[3], state.cars[0]];
  gridOrder.forEach((car, slot) => placeOnGrid(car, slot));
  state.cars.forEach((car) => { car.prevLap = car.lap; car.lapStart = 0; });
  state.drivers = [1, 2, 3].map((i) => makeRivalDriver(state.cars[i], 1000 + i * 77));
  state.raceTime = 0; state.countdownT = 0; state.countdownStep = -1;
  state.message = ''; state.subMessage = '';
  state.lapFlash = ''; state.position = 4; state.standings = []; state.resultsTitle = '';
  state.wrongWayT = 0;
}

function startCountdown() {
  resetRace();
  state.phase = 'countdown';
  state.countdownT = 0;
  RaceAudio.unlock();
}

function startRace() {
  state.phase = 'race';
  state.raceTime = 0;
  state.cars.forEach((car) => { car.lapStart = 0; });
  showMessage('GO!', 'Race on — 3 laps of Sunset Apex', '#2ecc71', 1.6);
  RaceAudio.countdownBeep(true);
}

function finishRace() {
  state.phase = 'results';
  const finished = state.cars.filter((c) => c.finished).sort((a, b) => a.finishTime - b.finishTime);
  const running = state.cars.filter((c) => !c.finished).sort((a, b) => b.totalProgress - a.totalProgress);
  state.standings = finished.concat(running).map((car) => ({
    name: car.name, color: car.color, isPlayer: car.isPlayer,
    totalTime: car.finished ? car.finishTime : state.raceTime + (TOTAL_LAPS * TRACK_LENGTH - car.totalProgress) / 320,
    bestLap: car.bestLap,
  }));
  const playerPlace = state.standings.findIndex((r) => r.isPlayer) + 1;
  state.resultsTitle = playerPlace === 1
    ? 'You win the Sunset Apex GP!'
    : 'You finish ' + playerPlace + RaceRender.ordinal(playerPlace) + ' — ' + state.standings[0].name + ' takes the crown.';
  RaceAudio.finishFanfare();
}

function playerInput() {
  if (state.autopilot) return autopilotInput(state.cars[0]);
  return {
    throttle: (keys.up || touch.gas) ? 1 : 0,
    brake: (keys.down || touch.brake) ? 1 : 0,
    steer: ((keys.left || touch.left) ? -1 : 0) + ((keys.right || touch.right) ? 1 : 0),
    handbrake: !!keys.space,
  };
}

function updatePositions() {
  const order = state.cars.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  state.position = order.indexOf(state.cars[0]) + 1;
}

function updateLapBookkeeping(car, now) {
  if (car.lap === car.prevLap) return;
  const completed = car.lap; // laps fully completed by this crossing
  if (completed >= 1 && completed <= TOTAL_LAPS) {
    const lapTime = now - car.lapStart;
    car.lapTimes.push(lapTime);
    if (!car.bestLap || lapTime < car.bestLap) car.bestLap = lapTime;
    if (car.isPlayer) {
      if (completed === TOTAL_LAPS) { /* finish handled below */ }
      else if (completed === TOTAL_LAPS - 1) {
        state.lapFlash = 'FINAL LAP';
        state.lapFlashUntil = now + 3;
        showMessage('FINAL LAP', 'One more lap — hold the line', '#ffd34d', 2.2);
      } else {
        state.lapFlash = 'LAP ' + (completed + 1) + '/3';
        state.lapFlashUntil = now + 2;
      }
    }
  }
  car.lapStart = now;
  car.prevLap = car.lap;
  if (car.lap >= TOTAL_LAPS && !car.finished) {
    car.finished = true;
    car.finishTime = now;
  }
}

// Keep the cars from ever occupying the same paint: push overlapping cars
// apart along the line between them so the field reads as four real cars.
function separateCars() {
  const cars = state.cars;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      const min = 46;
      if (d > 0.01 && d < min) {
        const push = (min - d) / 2, ux = dx / d, uy = dy / d;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
      }
    }
  }
}

const effects = {
  sparks(x, y, angle) { RaceRender.addSparks(x, y, angle); },
  dust(x, y) { RaceRender.addDust(x, y); },
};

function updateRace(dt) {
  if (state.phase === 'countdown') {
    state.countdownT += dt;
    const step = Math.floor(state.countdownT / 0.85);
    if (step !== state.countdownStep && step < 3) {
      state.countdownStep = step;
      state.message = String(3 - step);
      state.subMessage = 'Get ready…';
      state.messageColor = '#ff5a3c';
      state.messageUntil = 999;
      RaceAudio.countdownBeep(false);
    }
    if (state.countdownT >= 2.55) startRace();
    return;
  }
  if (state.phase !== 'race') return;
  state.raceTime += dt;
  if (state.messageUntil < state.raceTime) state.message = '';
  if (state.lapFlashUntil < state.raceTime) state.lapFlash = '';

  const player = state.cars[0];
  const input = playerInput();
  stepCar(player, input, dt, effects);
  state.drivers.forEach((driver) => {
    stepCar(driver.car, driver.drive(player.totalProgress, dt), dt, effects);
  });
  separateCars();
  for (const car of state.cars) {
    updateLapBookkeeping(car, state.raceTime);
    if (car.drifting) {
      const backX = car.x - Math.cos(car.angle) * 18, backY = car.y - Math.sin(car.angle) * 18;
      RaceRender.addSkid(backX, backY, car.angle);
    }
  }
  updatePositions();
  // Wrong-way watch: velocity against the direction of travel.
  const tangent = trackPointAt(player.along).angle;
  const alongSpeed = player.vx * Math.cos(tangent) + player.vy * Math.sin(tangent);
  if (alongSpeed < -60 && player.speedKmh > 25) {
    state.wrongWayT += dt;
    if (state.wrongWayT > 0.6) showMessage('WRONG WAY', 'Turn around!', '#ff5a3c', 0.4);
  } else state.wrongWayT = 0;

  RaceRender.updateEffects(dt);
  if (state.cars[0].finished) finishRace();
  else RaceAudio.update(player.speedKmh, player.drifting, player.scraping);
}

let lastTimestamp = 0;
function frame(timestamp) {
  const dt = Math.min(0.05, (timestamp - lastTimestamp) / 1000 || 0.016);
  lastTimestamp = timestamp;
  state.blinkT += dt;
  if (state.blinkT > 0.5) { state.blinkT = 0; state.blink = !state.blink; }
  if (state.phase === 'countdown' || state.phase === 'race') updateRace(dt);
  RaceRender.drawFrame(ctx, state);
  requestAnimationFrame(frame);
}

// --- input: keyboard, mouse and touch ---
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'space',
};
window.addEventListener('keydown', (e) => {
  if (e.code in KEYMAP) { keys[KEYMAP[e.code]] = true; e.preventDefault(); }
  if (e.code === 'Enter') {
    if (state.phase === 'title') startCountdown();
    else if (state.phase === 'results') startCountdown();
  }
  if (e.code === 'KeyR' && (state.phase === 'results' || state.phase === 'race')) startCountdown();
  if (e.code === 'KeyP') {
    if (state.phase === 'race') { state.prevPhase = 'race'; state.phase = 'paused'; }
    else if (state.phase === 'paused') state.phase = state.prevPhase;
  }
  if (e.code === 'KeyM') RaceAudio.toggleMute();
});
window.addEventListener('keyup', (e) => {
  if (e.code in KEYMAP) keys[KEYMAP[e.code]] = false;
});
canvas.addEventListener('click', () => {
  RaceAudio.unlock();
  if (state.phase === 'title' || state.phase === 'results') startCountdown();
});
function bindTouch(id, prop) {
  const el = document.getElementById(id);
  if (!el) return;
  const on = (e) => { e.preventDefault(); touch[prop] = true; RaceAudio.unlock(); };
  const off = (e) => { e.preventDefault(); touch[prop] = false; };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off);
  el.addEventListener('pointerleave', off);
  el.addEventListener('pointercancel', off);
}
bindTouch('btnLeft', 'left');
bindTouch('btnRight', 'right');
bindTouch('btnGas', 'gas');
bindTouch('btnBrake', 'brake');

// --- deterministic screenshot scenes: ?shot=start|play|battle|finish&seed=1 ---
// Each scene fast-forwards the real race from a fixed seed with the autopilot
// driving, then draws one frame and stops: the shot is what real play looks like.
function runShotScene() {
  const params = new URLSearchParams(window.location.search);
  const shot = params.get('shot');
  if (!shot) return false;
  state.autopilot = true;
  resetRace();
  const DT = 1 / 60;
  if (shot === 'start') {
    state.phase = 'countdown';
    state.countdownT = 1.75; // the "1" light: cars on the grid, tension up
    state.countdownStep = 2;
    state.message = '1'; state.subMessage = 'Get ready…'; state.messageColor = '#ff5a3c';
    state.messageUntil = 999;
  } else if (shot === 'play' || shot === 'battle') {
    state.phase = 'countdown';
    const seconds = shot === 'play' ? 22 : 14;
    for (let i = 0; i < seconds / DT; i++) updateRace(DT);
  } else if (shot === 'finish') {
    state.phase = 'countdown';
    let guard = 0;
    while (!state.cars[0].finished && guard < 36000) { updateRace(DT); guard++; }
    if (state.phase === 'results') {
      // Show the crossing itself, not the table: step back to the race frame.
      state.phase = 'race';
      state.standings = [];
    }
    showMessage('FINISH!', state.position + RaceRender.ordinal(state.position) + ' place — Sunset Apex GP', '#2ecc71', 999);
  } else {
    return false;
  }
  RaceRender.updateEffects(0);
  RaceRender.drawFrame(ctx, state);
  window.__shotReady = true;
  return true;
}

resetRace();
if (!runShotScene()) requestAnimationFrame(frame);
window.__game = { state, startCountdown, resetRace };
