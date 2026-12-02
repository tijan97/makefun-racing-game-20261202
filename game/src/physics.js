// Sunset Apex GP — car physics and the race clock.
//
// One arcade car model serves the player and the three rivals: a forward
// speed with engine, brake and drag, a velocity vector whose sideways part
// the tyres scrub away (slowly while drifting, so the tail steps out), and
// steering that bites harder the faster the car goes until the tyres give
// up at the top end. Off the asphalt the car drags through the grass; past
// the sand runoff it meets the wall, which shoves it back, throws sparks
// and costs speed. Laps are counted where the car crosses the start line
// moving forwards, and every crossing reports its lap time.

// A small seeded generator (mulberry32): the same seed always deals the
// same numbers, so a screenshot seed replays the same race.
function makeRng(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Keep a number inside its bounds.
function clampNumber(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// The shortest signed turn from angle `from` to angle `to`, in radians.
function angleDifference(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

// A race time in seconds as "M:SS.mmm"; "--:--.---" before any lap is set.
function formatRaceTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.---';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const millis = Math.floor((rest - whole) * 1000);
  return minutes + ':' + String(whole).padStart(2, '0') + '.' + String(millis).padStart(3, '0');
}

// How fast the speedometer reads: world units into kilometres per hour.
const SPEED_DISPLAY = 1.13;

// A car. `spec` carries its identity and its handling: top speed, how
// hard it accelerates, and how much sideways grip its tyres keep.
function createCar(spec) {
  return {
    name: spec.name,
    number: spec.number,
    color: spec.color,
    dark: spec.dark,
    isPlayer: !!spec.isPlayer,
    topSpeed: spec.topSpeed,
    accel: spec.accel,
    grip: spec.grip,
    x: spec.x,
    y: spec.y,
    angle: spec.angle,
    vx: 0,
    vy: 0,
    speed: 0,
    lap: 1,
    progress: 0,
    hintIndex: 0,
    lateral: 0,
    lapStart: 0,
    lastLap: null,
    bestLap: null,
    finished: false,
    finishTime: null,
    offTrack: false,
    wallCooldown: 0,
    driftHeld: false,
    // The first crossing of the start line is the race start, not a lap:
    // laps only count once the car has been past the line and round to
    // mid-lap, which arms the line for the next crossing.
    armed: false,
    passedStart: false,
  };
}

// The car's total race distance: laps completed times the lap length, plus
// how far along the current lap it is. Positions are ranked on this.
function carTotalProgress(car) {
  return (car.lap - 1) * TRACK_LENGTH + car.progress;
}

// One fixed step of the car. `input` is { throttle 0..1, brake 0..1,
// steer -1..1, drift true/false }; `events` collects what the step did
// that the renderer should show (sparks, dust, skid marks, lap lines);
// `clock` is the race clock in seconds, for lap times.
function stepCar(car, input, dt, events, clock) {
  const near = trackNearest(car.x, car.y, car.hintIndex);
  car.hintIndex = near.index;
  car.lateral = near.lateral;

  // Lap counting: crossing the start line forwards wraps the progress from
  // near the lap length back to near zero; crossing it backwards undoes one.
  // The grid sits behind the line, so the first wrap is the race start:
  // it only counts once the car has been past the line and round to
  // mid-lap, which arms the line for the next crossing.
  const prev = car.progress;
  car.progress = near.dist;
  if (car.progress < TRACK_LENGTH * 0.25) car.passedStart = true;
  if (car.passedStart && car.progress > TRACK_LENGTH * 0.5) car.armed = true;
  if (prev > TRACK_LENGTH * 0.75 && car.progress < TRACK_LENGTH * 0.25 && car.armed) {
    car.armed = false;
    car.passedStart = false;
    const lapTime = clock - car.lapStart;
    car.lastLap = lapTime;
    if (car.bestLap === null || lapTime < car.bestLap) car.bestLap = lapTime;
    car.lap += 1;
    car.lapStart = clock;
    events.push({ type: 'lap', car, time: lapTime });
  } else if (prev < TRACK_LENGTH * 0.25 && car.progress > TRACK_LENGTH * 0.75 && car.lap > 1) {
    car.lap -= 1;
    car.lapStart = clock;
  }

  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  let forward = car.vx * fwdX + car.vy * fwdY;
  const offAsphalt = Math.abs(car.lateral) > TRACK_HALF_WIDTH;
  const pastRunoff = Math.abs(car.lateral) > TRACK_HALF_WIDTH + TRACK_RUNOFF;
  car.offTrack = offAsphalt;

  // Engine, brake and reverse. The brake bites harder than the engine
  // pulls, and it never drives the car backwards on its own: reversing
  // needs an explicit reverse input while the car is nearly stopped, so a
  // driver braking for a corner cannot end up backing into a spin.
  if (input.throttle > 0) forward += car.accel * input.throttle * dt;
  if (input.brake > 0) {
    if (forward > 0.5) {
      forward -= 260 * input.brake * dt;
      if (forward < 0) forward = input.reverse ? forward : 0;
    } else if (input.reverse) {
      forward -= 60 * input.brake * dt;
    } else if (forward < 0) {
      forward += 260 * input.brake * dt;
      if (forward > 0) forward = 0;
    }
  }
  if (forward < -30) forward = -30;
  // Drag: light on the road, heavy in the grass, brutal in the sand.
  let drag = 0.10 + Math.abs(forward) * 0.00045;
  if (offAsphalt) drag += 1.15;
  if (pastRunoff) drag += 2.4;
  forward -= forward * drag * dt;
  if (forward > car.topSpeed) forward = car.topSpeed;

  // Steering: the wheel turns the car, and the faster it goes the more the
  // tyres wash out at the top end. Drifting swings the tail round further.
  // The bite never falls to nothing at a crawl, or a car nosed into a wall
  // could never turn itself away.
  const speedFactor = clampNumber(Math.abs(forward) / 60, 0.25, 1)
    * (1 - (Math.abs(forward) / car.topSpeed) * 0.45);
  const yaw = input.steer * 2.6 * speedFactor * (input.drift ? 1.55 : 1)
    * (forward >= 0 ? 1 : -1);
  car.angle += yaw * dt;
  if (car.angle > Math.PI) car.angle -= 2 * Math.PI;
  if (car.angle < -Math.PI) car.angle += 2 * Math.PI;

  // The velocity follows the nose, but the sideways part survives a while:
  // full grip scrubs it almost at once, drifting lets it slide.
  const nx = Math.cos(car.angle);
  const ny = Math.sin(car.angle);
  const keep = Math.exp(-(input.drift ? 2.0 : 9.0) * dt);
  let latX = car.vx - nx * (car.vx * nx + car.vy * ny);
  let latY = car.vy - ny * (car.vx * nx + car.vy * ny);
  latX *= keep;
  latY *= keep;
  car.vx = nx * forward + latX;
  car.vy = ny * forward + latY;
  car.speed = forward;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.driftHeld = !!input.drift;

  // Drifting at speed leaves rubber and kicks up dust at the rear wheels.
  if (input.drift && Math.abs(forward) > 60) {
    const rx = car.x - nx * 14;
    const ry = car.y - ny * 14;
    events.push({ type: 'skid', x: rx, y: ry, angle: car.angle });
    if (Math.abs(car.lateral) > TRACK_HALF_WIDTH - 6) {
      events.push({ type: 'dust', x: rx, y: ry });
    }
  }
  if (offAsphalt && Math.abs(forward) > 40) {
    events.push({ type: 'dust', x: car.x, y: car.y });
  }

  // The wall: past the sand, shove the car back onto the runoff edge,
  // kill the outward speed, throw sparks and charge a speed penalty.
  if (car.wallCooldown > 0) car.wallCooldown -= dt;
  if (pastRunoff && car.wallCooldown <= 0) {
    const edge = trackPointAt(near.dist);
    const side = car.lateral > 0 ? 1 : -1;
    const limit = TRACK_HALF_WIDTH + TRACK_RUNOFF - 4;
    car.x = edge.x + -Math.sin(edge.angle) * side * limit;
    car.y = edge.y + Math.cos(edge.angle) * side * limit;
    const outX = -Math.sin(edge.angle) * side;
    const outY = Math.cos(edge.angle) * side;
    const outward = car.vx * outX + car.vy * outY;
    if (outward > 0) {
      car.vx -= outX * outward;
      car.vy -= outY * outward;
    }
    car.vx *= 0.82;
    car.vy *= 0.82;
    car.wallCooldown = 0.4;
    events.push({ type: 'spark', x: car.x, y: car.y });
  }
}
