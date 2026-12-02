// rivals.js — the AI field: each rival chases a point up the road, brakes for
// corners it can see coming, and carries its own top speed, acceleration and
// cornering so the cars play differently; light rubber-banding keeps the race close.
'use strict';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Racing line: hug the inside of a corner. Offset from the centreline by curvature.
function racingLineOffset(car, aheadDistance) {
  const idx = car.trackIndex;
  const ahead = trackPointAt(CENTRELINE.dist[idx] + aheadDistance);
  const pts = CENTRELINE.points, n = pts.length;
  const i = ahead.index;
  const a = pts[(i - 4 + n) % n], b = pts[i], c = pts[(i + 4) % n];
  const ang1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const ang2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = ang2 - ang1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  // Turning left (d > 0) means the inside is to the left: offset left is negative here.
  return Math.max(-34, Math.min(34, -d * 260));
}

function makeRivalDriver(car, seed) {
  const rng = mulberry32(seed);
  return {
    car,
    jitter: rng() * 0.5 + 0.75,          // small permanent pace wobble per driver
    aggression: 0.9 + rng() * 0.25,
    drive(playerProgress, dt) {
      const c = car;
      const speed = carSpeed(c);
      const lookahead = 70 + speed * 0.42;
      const target = trackPointAt(CENTRELINE.dist[c.trackIndex] + lookahead);
      const off = racingLineOffset(c, lookahead);
      const nx = -Math.sin(target.angle), ny = Math.cos(target.angle);
      const tx = target.x + nx * off, ty = target.y + ny * off;
      const desired = Math.atan2(ty - c.y, tx - c.x);
      let diff = desired - c.angle;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      const steer = Math.max(-1, Math.min(1, diff * 2.4));

      // Brake for the bend ahead: the sharper it is, the earlier the lift.
      let cornerSpeed = c.topSpeed;
      for (let d = 60; d <= 420; d += 60) {
        const ahead = trackPointAt(CENTRELINE.dist[c.trackIndex] + d);
        const curv = trackCurvatureAt(ahead.index);
        cornerSpeed = Math.min(cornerSpeed, 540 - curv * 2600);
      }
      cornerSpeed = Math.max(150, cornerSpeed);

      // Rubber-band: a rival far ahead eases off, one far behind finds a little extra.
      const gap = playerProgress - c.totalProgress;
      let band = 1;
      if (gap > 500) band = 1.045;
      else if (gap < -500) band = 0.965;
      const targetSpeed = cornerSpeed * band * this.jitter;

      const throttle = speed < targetSpeed * this.aggression ? 1 : 0;
      const brake = speed > targetSpeed + 25 ? 1 : 0;
      return { throttle, brake, steer, handbrake: false };
    },
  };
}

// The player's autopilot: same racing-line brain, used for screenshots and demos.
function autopilotInput(car) {
  const speed = carSpeed(car);
  const lookahead = 70 + speed * 0.42;
  const target = trackPointAt(CENTRELINE.dist[car.trackIndex] + lookahead);
  const off = racingLineOffset(car, lookahead);
  const nx = -Math.sin(target.angle), ny = Math.cos(target.angle);
  const tx = target.x + nx * off, ty = target.y + ny * off;
  const desired = Math.atan2(ty - car.y, tx - car.x);
  let diff = desired - car.angle;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, diff * 2.4));
  let cornerSpeed = car.topSpeed;
  for (let d = 60; d <= 420; d += 60) {
    const ahead = trackPointAt(CENTRELINE.dist[car.trackIndex] + d);
    cornerSpeed = Math.min(cornerSpeed, 540 - trackCurvatureAt(ahead.index) * 2600);
  }
  cornerSpeed = Math.max(150, cornerSpeed);
  return {
    throttle: speed < cornerSpeed ? 1 : 0,
    brake: speed > cornerSpeed + 25 ? 1 : 0,
    steer, handbrake: false,
  };
}
