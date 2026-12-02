// Sunset Apex GP — the Sunset Apex circuit.
//
// The track is a closed loop built from fourteen control points joined by a
// Catmull-Rom spline, sampled densely so the game can ask, for any car, how
// far along the lap it is and how far it has strayed from the centreline.
// The loop holds the four corners the README promises: a fast S-curve
// across the top, a sweeping bowl down the right side, a tight hairpin on
// the left that folds the track back on itself, and a final chicane before
// the start straight. The start/finish line sits on the bottom straight,
// and the four grid slots wait just behind it.
//
// Coordinates are world units. The asphalt is TRACK_HALF_WIDTH either side
// of the centreline; a sand runoff ring (TRACK_RUNOFF) borders it, and
// beyond that is grass with trees scattered by a seeded shuffle, so the
// same seed always grows the same trees.

const TRACK_HALF_WIDTH = 55;
const TRACK_RUNOFF = 26;

// The loop's control points, in driving order, start line first. The line
// sits mid-way along the bottom straight, so the grid waits on a straight
// and the final chicane feeds into it instead of sitting on top of it.
const TRACK_CONTROL = [
  [960, 830], [1290, 690], [1440, 420], [1350, 190], [1050, 110],
  [750, 180], [480, 100], [230, 210], [300, 390], [540, 420],
  [420, 600], [270, 690], [260, 860], [600, 790],
];

// How finely each spline span is sampled (samples per span).
const TRACK_SUBDIVISIONS = 48;

// One Catmull-Rom point on the span from p1 to p2, with p0 before it and
// p3 after it; t runs 0 at p1 to 1 at p2. The loop wraps, so every span has
// neighbours.
function trackSplinePoint(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t
    + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
    + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t
    + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
    + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

// The sampled centreline: one entry per sample, each with its position, the
// direction of travel there, and the distance along the lap to reach it.
const TRACK_SAMPLES = (function buildTrackSamples() {
  const points = [];
  const n = TRACK_CONTROL.length;
  for (let i = 0; i < n; i += 1) {
    const p0 = TRACK_CONTROL[(i - 1 + n) % n];
    const p1 = TRACK_CONTROL[i];
    const p2 = TRACK_CONTROL[(i + 1) % n];
    const p3 = TRACK_CONTROL[(i + 2) % n];
    for (let s = 0; s < TRACK_SUBDIVISIONS; s += 1) {
      points.push(trackSplinePoint(p0, p1, p2, p3, s / TRACK_SUBDIVISIONS));
    }
  }
  const samples = [];
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const next = points[(i + 1) % points.length];
    const dx = next[0] - points[i][0];
    const dy = next[1] - points[i][1];
    samples.push({ x: points[i][0], y: points[i][1], angle: Math.atan2(dy, dx), dist: total });
    total += Math.hypot(dx, dy);
  }
  // The last sample's angle should point at the first one, closing the loop.
  const last = samples[samples.length - 1];
  const first = samples[0];
  last.angle = Math.atan2(first.y - last.y, first.x - last.x);
  return samples;
}());

// The lap length: the distance along the centreline back to the start.
const TRACK_LENGTH = (function trackTotalLength() {
  const last = TRACK_SAMPLES[TRACK_SAMPLES.length - 1];
  const first = TRACK_SAMPLES[0];
  return last.dist + Math.hypot(first.x - last.x, first.y - last.y);
}());

// The centreline point `dist` units past the start line, wrapping laps.
function trackPointAt(dist) {
  let d = dist % TRACK_LENGTH;
  if (d < 0) d += TRACK_LENGTH;
  let lo = 0;
  let hi = TRACK_SAMPLES.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (TRACK_SAMPLES[mid].dist <= d) lo = mid;
    else hi = mid - 1;
  }
  const a = TRACK_SAMPLES[lo];
  const b = TRACK_SAMPLES[(lo + 1) % TRACK_SAMPLES.length];
  const span = (b.dist - a.dist + TRACK_LENGTH) % TRACK_LENGTH || 1;
  const f = ((d - a.dist + TRACK_LENGTH) % TRACK_LENGTH) / span;
  const x = a.x + (b.x - a.x) * f;
  const y = a.y + (b.y - a.y) * f;
  let angle = a.angle + (b.angle - a.angle) * f;
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  return { x, y, angle };
}

// The sample nearest (x, y), searching a window around `hint` first and
// the whole loop when the car has strayed far: returns the sample index,
// the distance along the lap, and the signed sideways offset (positive is
// the driver's left of the centreline).
function trackNearest(x, y, hint) {
  const count = TRACK_SAMPLES.length;
  let best = -1;
  let bestD2 = Infinity;
  const start = ((hint % count) + count) % count;
  const window = 60;
  for (let k = -window; k <= window; k += 1) {
    const i = (start + k + count) % count;
    const dx = TRACK_SAMPLES[i].x - x;
    const dy = TRACK_SAMPLES[i].y - y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  // Far from the hint — the car may have been reset or teleported — so scan all.
  if (bestD2 > 220 * 220) {
    for (let i = 0; i < count; i += 1) {
      const dx = TRACK_SAMPLES[i].x - x;
      const dy = TRACK_SAMPLES[i].y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
  }
  const s = TRACK_SAMPLES[best];
  const nx = x - s.x;
  const ny = y - s.y;
  const lateral = -Math.sin(s.angle) * nx + Math.cos(s.angle) * ny;
  return { index: best, dist: s.dist, lateral, angle: s.angle };
}

// The sampled centreline, for the minimap and the track outline.
function trackSamples() {
  return TRACK_SAMPLES;
}

// The grid: four slots in two staggered rows behind the start line, slot 0
// on pole. Each slot sits half a car off the centreline so the cars do not
// overlap.
function trackGridSlot(slot) {
  const row = slot < 2 ? -46 : -98;
  const side = slot % 2 === 0 ? -30 : 30;
  const at = trackPointAt(row);
  const x = at.x + -Math.sin(at.angle) * side;
  const y = at.y + Math.cos(at.angle) * side;
  return { x, y, angle: at.angle };
}

// Trees: seeded scatter over the world, kept clear of the asphalt and the
// runoff so none grows on the road. The same seed always grows the same
// trees, so a screenshot seed replays the same circuit.
function trackTrees(seed) {
  const rand = makeRng(seed);
  const trees = [];
  let guard = 0;
  while (trees.length < 90 && guard < 3000) {
    guard += 1;
    const x = 60 + rand() * 1560;
    const y = 40 + rand() * 900;
    const near = trackNearest(x, y, 0);
    if (Math.abs(near.lateral) < TRACK_HALF_WIDTH + TRACK_RUNOFF + 34) continue;
    trees.push({ x, y, r: 11 + rand() * 11, tone: rand() });
  }
  return trees;
}
