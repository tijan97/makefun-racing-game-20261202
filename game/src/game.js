// Sunset Apex GP — the race itself.
//
// This file drives the game: it builds the world (the circuit, the four
// cars, the trees), runs the countdown and the race, reads the keyboard
// and the touch buttons, and keeps the lap times and positions the
// renderer shows. It also stages the four screenshot scenes: with
// `?shot=start|play|battle|finish&seed=N` in the address, it plays the
// real rules forward from a fresh race — the player's car steered by the
// autopilot — and draws exactly one frame, so the same seed always gives
// the same picture. With no query, it plays interactively in the browser.

const STEP = 1 / 60;
const RACE_LAPS = 3;
const COUNTDOWN_SECONDS = 3;
const GO_SECONDS = 0.7;

// What the address bar asked for: a staged scene, or a live race.
const SHOT_PARAMS = new URLSearchParams(window.location.search);
const SHOT_NAME = SHOT_PARAMS.get('shot');
const SHOT_SEED = parseInt(SHOT_PARAMS.get('seed') || '1', 10) || 1;

// The keys held down right now, by the name the game checks.
const keysDown = {};

// Build a fresh race: the trees, the player on the last grid slot and the
// three rivals ahead of it, the camera snapped onto the player.
function buildWorld(seed) {
  const rng = makeRng(seed);
  const player = createPlayerCar();
  const rivals = createRivalCars();
  const cars = [rivals[0], rivals[1], rivals[2], player];
  return {
    seed,
    rng,
    trees: trackTrees(seed),
    cars,
    rivals,
    player,
    playerIndex: 3,
    phase: 'countdown',
    countdown: COUNTDOWN_SECONDS,
    goTimer: 0,
    raceTime: 0,
    totalLaps: RACE_LAPS,
    place: 4,
    paused: false,
    muted: false,
    snapCamera: true,
    finishedAt: null,
  };
}

// Rank the cars by total race distance, furthest first.
function computePlaces(world) {
  const order = world.cars.slice().sort(function (a, b) {
    return carTotalProgress(b) - carTotalProgress(a);
  });
  for (let i = 0; i < order.length; i += 1) {
    if (order[i].isPlayer) world.place = i + 1;
  }
}

// The input for the player's car this step: the keys, or the autopilot in
// a staged scene. Nothing moves during the countdown.
function playerInput(world) {
  if (world.phase === 'countdown' || world.paused) {
    return { throttle: 0, brake: 0, steer: 0, drift: false };
  }
  if (SHOT_NAME) {
    return autopilotInput(world.player, STEP, world.rng, world.raceTime);
  }
  const left = keysDown.ArrowLeft || keysDown.KeyA || keysDown.touchLeft;
  const right = keysDown.ArrowRight || keysDown.KeyD || keysDown.touchRight;
  const gas = keysDown.ArrowUp || keysDown.KeyW || keysDown.touchGas;
  const brake = keysDown.ArrowDown || keysDown.KeyS || keysDown.touchBrake;
  // Holding the brake while nearly stopped reverses the car, for backing
  // out of a wall; anywhere else the brake only slows it down.
  const reverse = !!brake && Math.abs(world.player.speed) < 2;
  return {
    throttle: gas ? 1 : 0,
    brake: brake ? 1 : 0,
    steer: (left ? -1 : 0) + (right ? 1 : 0),
    drift: !!keysDown.Space,
    reverse,
  };
}

// One fixed step of the race: the lights, the clock, the cars, the sound.
function stepWorld(world, dt) {
  if (world.phase === 'countdown') {
    world.countdown -= dt;
    if (world.countdown <= 0) {
      world.phase = 'go';
      world.goTimer = GO_SECONDS;
    }
    return;
  }
  if (world.phase === 'go') {
    world.goTimer -= dt;
    if (world.goTimer <= 0) world.phase = 'racing';
  }
  if (world.phase === 'finished') return;
  world.raceTime += dt;
  const events = [];
  const input = playerInput(world);
  stepCar(world.player, input, dt, events, world.raceTime);
  const playerTotal = carTotalProgress(world.player);
  for (let i = 0; i < world.rivals.length; i += 1) {
    stepRival(world.rivals[i], dt, playerTotal, world.rng, events, world.raceTime);
  }
  for (let i = 0; i < events.length; i += 1) {
    if (events[i].type === 'lap' && events[i].car.isPlayer) {
      if (world.player.lap > RACE_LAPS) {
        world.phase = 'finished';
        world.player.finished = true;
        world.player.finishTime = world.raceTime;
        world.finishedAt = world.raceTime;
        computePlaces(world);
        if (!SHOT_NAME) AudioSys.fanfare();
      }
    }
    renderer.addEvent(events[i], world.raceTime);
  }
  computePlaces(world);
  if (!SHOT_NAME) {
    AudioSys.engine(
      Math.min(1, Math.abs(world.player.speed) / world.player.topSpeed),
      world.player.driftHeld,
      world.phase === 'racing' || world.phase === 'go'
    );
  }
}

// Stage one screenshot scene by playing the race forward with the
// autopilot, then leave the world exactly where the picture is taken.
function stageShot(world, name) {
  const laps = { start: 0, play: 30, battle: 11.5, finish: 300 };
  const seconds = laps[name] === undefined ? 0 : laps[name];
  if (name === 'start' || seconds === 0) {
    world.phase = 'countdown';
    world.countdown = 1.0;
    return;
  }
  if (name === 'finish') {
    let t = 0;
    while (world.phase !== 'finished' && t < seconds) {
      stepWorld(world, STEP);
      t += STEP;
    }
    return;
  }
  let t = 0;
  while (t < seconds) {
    stepWorld(world, STEP);
    t += STEP;
  }
  if (world.phase === 'countdown') world.phase = 'racing';
}

// Wire the keyboard and the touch buttons in index.html.
function bindInput(world, renderer) {
  window.addEventListener('keydown', function (evt) {
    if (evt.code === 'ArrowUp' || evt.code === 'ArrowDown'
      || evt.code === 'ArrowLeft' || evt.code === 'ArrowRight'
      || evt.code === 'Space') {
      evt.preventDefault();
    }
    AudioSys.init();
    keysDown[evt.code] = true;
    if (evt.code === 'KeyP' && !evt.repeat) {
      world.paused = !world.paused;
    }
    if (evt.code === 'KeyM' && !evt.repeat) {
      world.muted = AudioSys.setMuted(!AudioSys.muted);
    }
    if (evt.code === 'KeyR' && !evt.repeat && world.phase === 'finished') {
      restartRace(world);
    }
  });
  window.addEventListener('keyup', function (evt) {
    keysDown[evt.code] = false;
  });
  const buttons = { btnLeft: 'touchLeft', btnRight: 'touchRight', btnGas: 'touchGas', btnBrake: 'touchBrake' };
  Object.keys(buttons).forEach(function (id) {
    const el = document.getElementById(id);
    if (!el) return;
    const flag = buttons[id];
    const on = function (evt) { evt.preventDefault(); AudioSys.init(); keysDown[flag] = true; };
    const off = function (evt) { evt.preventDefault(); keysDown[flag] = false; };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointerleave', off);
    el.addEventListener('pointercancel', off);
  });
}

// Start the race over from a fresh seed.
function restartRace(world) {
  const fresh = buildWorld((Date.now() % 100000) + 1);
  world.seed = fresh.seed;
  world.rng = fresh.rng;
  world.trees = fresh.trees;
  world.cars = fresh.cars;
  world.rivals = fresh.rivals;
  world.player = fresh.player;
  world.phase = 'countdown';
  world.countdown = COUNTDOWN_SECONDS;
  world.goTimer = 0;
  world.raceTime = 0;
  world.place = 4;
  world.paused = false;
  world.finishedAt = null;
  world.snapCamera = true;
  AudioSys.countdown();
}

// The game boots here: a staged scene draws one frame and stops; a live
// race runs the loop.
const canvas = document.getElementById('game');
const renderer = createRenderer(canvas, SHOT_SEED);
let world = buildWorld(SHOT_SEED);

if (SHOT_NAME) {
  stageShot(world, SHOT_NAME);
  renderer.draw(world, 0);
  window.__shotDone = true;
} else {
  bindInput(world, renderer);
  AudioSys.countdown();
  let last = performance.now();
  let acc = 0;
  world.snapCamera = true;
  const firstDraw = function () {
    renderer.draw(world, 0);
    world.snapCamera = false;
  };
  firstDraw();
  const frame = function (now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;
    if (!world.paused) {
      acc += dt;
      while (acc >= STEP) {
        stepWorld(world, STEP);
        acc -= STEP;
      }
    }
    renderer.draw(world, world.paused ? 0 : dt);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
