// Sunset Apex GP — the three AI rivals, and the autopilot.
//
// Each rival drives the same car model as the player but with its own
// character: a top speed, an acceleration, a preferred line through the
// corners and a habit of running wide now and then. They steer at a point
// ahead on the centreline, lift for the corners they can see coming, and
// rubber-band gently — a touch quicker when they fall behind the player,
// a touch slower when they pull away — so the field stays close for a
// whole race instead of spreading out. The autopilot below drives the
// player's car the same way, which is how the staged screenshot scenes are
// played out with nobody at the keyboard.

// The field, in grid order: Vex is the quickest and the wildest, Juno the
// steady all-rounder, Moss the careful one who rarely puts a wheel wrong.
const RIVAL_DEFS = [
  { name: 'Vex', number: 23, color: '#8e44ad', dark: '#6c3483', topSpeed: 208, accel: 102, grip: 9.0, line: 18, mistake: 0.10 },
  { name: 'Juno', number: 31, color: '#f1c40f', dark: '#b7950b', topSpeed: 201, accel: 97, grip: 9.0, line: -14, mistake: 0.05 },
  { name: 'Moss', number: 12, color: '#1abc9c', dark: '#117864', topSpeed: 197, accel: 93, grip: 9.0, line: 6, mistake: 0.02 },
];

// The player's car: orange number 7, a touch of extra top speed to make
// catching the field possible, starting from the back of the grid.
const PLAYER_DEF = {
  name: 'You', number: 7, color: '#e67e22', dark: '#a04000',
  topSpeed: 205, accel: 110, grip: 9.0,
};

// Build the three rivals on the front grid slots, in their characters.
function createRivalCars() {
  const cars = [];
  for (let i = 0; i < RIVAL_DEFS.length; i += 1) {
    const def = RIVAL_DEFS[i];
    const slot = trackGridSlot(i);
    cars.push(createCar({
      name: def.name, number: def.number, color: def.color, dark: def.dark,
      topSpeed: def.topSpeed, accel: def.accel, grip: def.grip,
      x: slot.x, y: slot.y, angle: slot.angle,
    }));
    cars[i].def = def;
    cars[i].mistakeTimer = 0;
    cars[i].wideSide = 1;
  }
  return cars;
}

// Build the player's car on the last grid slot.
function createPlayerCar() {
  const slot = trackGridSlot(3);
  return createCar({
    name: PLAYER_DEF.name, number: PLAYER_DEF.number, color: PLAYER_DEF.color,
    dark: PLAYER_DEF.dark, topSpeed: PLAYER_DEF.topSpeed, accel: PLAYER_DEF.accel,
    grip: PLAYER_DEF.grip, x: slot.x, y: slot.y, angle: slot.angle, isPlayer: true,
  });
}

// How sharply the track bends `ahead` units in front of the car, as the
// change in centreline direction there: a big number means lift early.
function cornerAhead(car, ahead) {
  const near = trackPointAt(car.progress + 60);
  const far = trackPointAt(car.progress + ahead);
  return Math.abs(angleDifference(near.angle, far.angle));
}

// One step of one rival. `playerTotal` is the player's total race distance
// for the rubber band; `rng` is the race's seeded generator.
function stepRival(car, dt, playerTotal, rng, events, clock) {
  const def = car.def;
  if (car.mistakeTimer > 0) {
    car.mistakeTimer -= dt;
  } else if (rng() < def.mistake * dt) {
    car.mistakeTimer = 1.2;
    car.wideSide = -car.wideSide;
  }

  // Aim at a point ahead on the racing line, widened while a mistake lasts.
  const look = 95 + Math.abs(car.speed) * 0.85;
  const wobble = Math.sin(clock * 0.7 + car.number) * 6;
  const line = def.line + (car.mistakeTimer > 0 ? car.wideSide * 34 : 0) + wobble;
  const target = trackPointAt(car.progress + look);
  const tx = target.x + -Math.sin(target.angle) * line;
  const ty = target.y + Math.cos(target.angle) * line;
  const want = Math.atan2(ty - car.y, tx - car.x);
  const steer = clampNumber(angleDifference(car.angle, want) * 2.4, -1, 1);

  // Brake for the corner ahead, and rubber-band to the player: quicker
  // when dropped, gentler when clear ahead, so the pack never splits.
  // The brake only bites while the car is actually moving: a car at a
  // standstill in front of a sharp corner must be free to pull away.
  const bend = cornerAhead(car, 230);
  let throttle = bend > 0.9 ? 0.5 : 1;
  let brake = 0;
  if (bend > 1.4 && Math.abs(car.speed) > 55) {
    brake = 0.8;
    throttle = 0;
  }
  const gap = playerTotal - carTotalProgress(car);
  const bandedTop = car.topSpeed * (gap > 300 ? 1.04 : gap < -300 ? 0.97 : 1);
  if (car.speed > bandedTop) throttle = 0;
  const input = { throttle, brake, steer, drift: false };
  stepCar(car, input, dt, events, clock);
}

// The autopilot: drives a car the way a decent rival would, at the
// player's pace, for the staged screenshot scenes.
function autopilotInput(car, dt, rng, clock) {
  const look = 100 + Math.abs(car.speed) * 0.9;
  const target = trackPointAt(car.progress + look);
  const want = Math.atan2(target.y - car.y, target.x - car.x);
  const steer = clampNumber(angleDifference(car.angle, want) * 2.4, -1, 1);
  // Brake for the corner ahead only while moving: at a standstill the car
  // must be free to pull away instead of holding itself stopped.
  const bend = cornerAhead(car, 230);
  let throttle = bend > 0.9 ? 0.5 : 1;
  let brake = 0;
  if (bend > 1.4 && Math.abs(car.speed) > 55) {
    brake = 0.8;
    throttle = 0;
  }
  if (car.speed > 200) throttle = 0;
  return { throttle, brake, steer, drift: false };
}
