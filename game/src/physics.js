// physics.js — arcade car physics: throttle, braking, speed-sensitive steering,
// off-track grip loss, wall scrapes and drift. One step per car per frame.
'use strict';

const CAR_LENGTH = 46, CAR_WIDTH = 24;
const TOP_SPEED = 520;          // world units per second at full throttle
const KMH_SCALE = 0.46;         // display scale: top speed reads about 239 km/h
const ENGINE_ACCEL = 400;
const BRAKE_DECEL = 780;
const REVERSE_MAX = 130;

function makeCar(spec) {
  return {
    name: spec.name, color: spec.color, accent: spec.accent, number: spec.number,
    isPlayer: !!spec.isPlayer, topSpeed: spec.topSpeed || TOP_SPEED,
    accel: spec.accel || ENGINE_ACCEL, cornering: spec.cornering || 1,
    x: 0, y: 0, angle: 0, vx: 0, vy: 0,
    trackIndex: 0, along: 0, lap: 0, totalProgress: 0, lastAlong: 0,
    offTrack: false, drifting: false, scraping: false, finished: false,
    finishTime: 0, lapStart: 0, lapTimes: [], bestLap: 0,
    speedKmh: 0, sparkTimer: 0, dustTimer: 0,
  };
}

function carSpeed(car) { return Math.hypot(car.vx, car.vy); }

// Place a car on the grid behind the start line, staggered two abreast.
function placeOnGrid(car, slot) {
  const p = trackPointAt(0);
  const row = Math.floor(slot / 2), side = slot % 2 === 0 ? -1 : 1;
  const back = 46 + row * 62, lat = side * 36;
  const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
  car.x = p.x - Math.cos(p.angle) * back + nx * lat;
  car.y = p.y - Math.sin(p.angle) * back + ny * lat;
  car.angle = p.angle;
  car.vx = 0; car.vy = 0;
  car.trackIndex = 0; car.along = 0; car.lap = 0; car.totalProgress = 0; car.lastAlong = 0;
  car.finished = false; car.finishTime = 0; car.lapTimes = []; car.bestLap = 0; car.lapStart = 0;
}

// One physics step. input: {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}.
function stepCar(car, input, dt, effects) {
  const speed = carSpeed(car);
  const forwardX = Math.cos(car.angle), forwardY = Math.sin(car.angle);
  const forwardSpeed = car.vx * forwardX + car.vy * forwardY;

  // --- longitudinal forces ---
  let accel = 0;
  if (input.throttle > 0) accel += car.accel * input.throttle * (1 - Math.max(0, forwardSpeed) / car.topSpeed);
  if (input.brake > 0) {
    if (forwardSpeed > 12) accel -= BRAKE_DECEL * input.brake;
    else accel -= car.accel * 0.55 * input.brake; // reverse
  }
  // Rolling drag, stronger off-track.
  const drag = car.offTrack ? 0.55 : 0.12;
  accel -= forwardSpeed * drag * 0.12;
  let newForward = forwardSpeed + accel * dt;
  if (newForward > car.topSpeed) newForward = car.topSpeed;
  if (newForward < -REVERSE_MAX) newForward = -REVERSE_MAX;

  // --- steering: turn rate falls as speed rises, rises with the car's cornering ---
  // A slow car can still turn its wheels: keep a floor on authority so a car
  // that has spun or stopped against a wall can always steer itself back out.
  const speedFactor = Math.min(1, Math.max(0.25, Math.abs(newForward) / 240));
  const steerAuthority = (1.15 + 1.75 * (1 - speedFactor)) * car.cornering;
  const direction = newForward >= 0 ? 1 : -1;
  car.angle += input.steer * steerAuthority * speedFactor * direction * dt;

  // --- drift: hard steering at speed breaks rear grip, the car slides sideways ---
  const wantDrift = (input.handbrake || Math.abs(input.steer) > 0.85) && speed > 300 && !car.offTrack;
  car.drifting = wantDrift;
  if (wantDrift) car.angle += input.steer * 0.55 * dt; // extra rotation while sliding

  // --- rebuild velocity: forward along the new heading, lateral decays by grip ---
  const newForwardX = Math.cos(car.angle), newForwardY = Math.sin(car.angle);
  let lateral = -car.vx * newForwardY + car.vy * newForwardX;
  const grip = car.offTrack ? 3.2 : wantDrift ? 2.1 : 9.0;
  lateral *= Math.exp(-grip * dt);
  car.vx = newForwardX * newForward + -newForwardY * lateral;
  car.vy = newForwardY * newForward + newForwardX * lateral;
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // --- track position: nearest centreline sample, wall and runoff ---
  const near = nearestTrackPoint(car.x, car.y, car.trackIndex);
  car.trackIndex = near.index;
  car.along = near.along;
  car.offTrack = near.dist > TRACK_HALF_WIDTH;
  const lat = lateralOffset(car.x, car.y, near.index);
  const wallDist = TRACK_HALF_WIDTH + 30;
  car.scraping = false;
  if (Math.abs(lat) > wallDist) {
    // Push back inside the wall, kill only the velocity driving into it, and
    // keep the speed along the wall: a scrape slows you, it never parks you.
    const p = trackPointAt(near.along);
    const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
    const over = Math.abs(lat) - wallDist;
    const sign = lat > 0 ? 1 : -1;
    car.x -= nx * sign * over;
    car.y -= ny * sign * over;
    const intoWall = (car.vx * nx + car.vy * ny) * sign;
    if (intoWall > 0) {
      car.vx -= nx * sign * intoWall * 1.25;
      car.vy -= ny * sign * intoWall * 1.25;
    }
    car.vx *= Math.exp(-0.4 * dt); car.vy *= Math.exp(-0.4 * dt); // scrape friction
    car.scraping = true;
    if (effects && car.sparkTimer <= 0) {
      effects.sparks(car.x + nx * sign * 20, car.y + ny * sign * 20, car.angle);
      car.sparkTimer = 0.12;
    }
  }
  if (car.offTrack && effects && car.dustTimer <= 0 && speed > 120) {
    effects.dust(car.x, car.y);
    car.dustTimer = 0.09;
  }
  car.sparkTimer -= dt; car.dustTimer -= dt;
  if (car.offTrack && speed > 190) { // grass and gravel eat speed
    car.vx *= Math.exp(-0.9 * dt); car.vy *= Math.exp(-0.9 * dt);
  }

  // --- lap progress: wrap detection across the start line ---
  if (car.lastAlong > TRACK_LENGTH * 0.75 && car.along < TRACK_LENGTH * 0.25) car.lap += 1;
  else if (car.lastAlong < TRACK_LENGTH * 0.25 && car.along > TRACK_LENGTH * 0.75) car.lap -= 1;
  car.lastAlong = car.along;
  car.totalProgress = car.lap * TRACK_LENGTH + car.along;
  car.speedKmh = Math.round(carSpeed(car) * KMH_SCALE);
}
