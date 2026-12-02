// track.js — the Sunset Apex circuit: control points, a smooth closed loop,
// and every query the cars and the renderer need (nearest point, progress, curvature).
'use strict';

// Control points of the circuit, in world units. The shape is the point: a long
// start straight, a hairpin, a fast S-curve, a sweeping downhill bowl and a tight
// final chicane back onto the straight.
const TRACK_POINTS = [
  [340, 560], [760, 300], [1240, 250], [1720, 300], [2120, 430],
  [2340, 700], [2260, 1040], [2020, 1330], [1620, 1470], [1220, 1390],
  [1030, 1140], [760, 1260], [470, 1160], [260, 860],
];
const TRACK_HALF_WIDTH = 72;
const TRACK_SAMPLES = 720;

function catmullRomPoint(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

// Sample the closed Catmull-Rom spline into a dense centreline with cumulative distance.
function buildCentreline() {
  const pts = [];
  const n = TRACK_POINTS.length;
  for (let i = 0; i < n; i++) {
    const p0 = TRACK_POINTS[(i - 1 + n) % n];
    const p1 = TRACK_POINTS[i];
    const p2 = TRACK_POINTS[(i + 1) % n];
    const p3 = TRACK_POINTS[(i + 2) % n];
    const steps = Math.ceil(TRACK_SAMPLES / n);
    for (let s = 0; s < steps; s++) pts.push(catmullRomPoint(p0, p1, p2, p3, s / steps));
  }
  const dist = [0];
  for (let i = 1; i <= pts.length; i++) {
    const a = pts[i - 1], b = pts[i % pts.length];
    dist.push(dist[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  return { points: pts, dist, length: dist[pts.length] };
}

const CENTRELINE = buildCentreline();
const TRACK_LENGTH = CENTRELINE.length;
const TRACK_BOUNDS = { minX: 120, minY: 120, maxX: 2480, maxY: 1600 };

function trackPointAt(distance) {
  const d = ((distance % TRACK_LENGTH) + TRACK_LENGTH) % TRACK_LENGTH;
  const dist = CENTRELINE.dist, pts = CENTRELINE.points;
  let lo = 0, hi = dist.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (dist[mid] <= d) lo = mid; else hi = mid;
  }
  const segLen = dist[lo + 1] - dist[lo] || 1;
  const t = (d - dist[lo]) / segLen;
  const a = pts[lo], b = pts[(lo + 1) % pts.length];
  const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
  return { x, y, angle: Math.atan2(b[1] - a[1], b[0] - a[0]), index: lo };
}

// Nearest centreline sample to (x, y), searching a window around a hint index so
// the query stays cheap and never jumps across the loop. Returns {index, dist, along}.
function nearestTrackPoint(x, y, hintIndex) {
  const pts = CENTRELINE.points, dist = CENTRELINE.dist;
  const W = 26;
  let best = -1, bestD2 = Infinity;
  for (let k = -W; k <= W; k++) {
    const i = (((hintIndex + k) % pts.length) + pts.length) % pts.length;
    const dx = pts[i][0] - x, dy = pts[i][1] - y, d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  // If the hint was stale (teleport / first frame), fall back to a full scan.
  if (bestD2 > 220 * 220) {
    for (let i = 0; i < pts.length; i++) {
      const dx = pts[i][0] - x, dy = pts[i][1] - y, d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
  }
  return { index: best, dist: Math.sqrt(bestD2), along: dist[best] };
}

// How sharply the track bends at a sample (radians per unit): the AI brakes for it.
function trackCurvatureAt(index) {
  const pts = CENTRELINE.points, n = pts.length;
  const a = pts[(index - 6 + n) % n], b = pts[index], c = pts[(index + 6) % n];
  const ang1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const ang2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
  let d = ang2 - ang1;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return Math.abs(d) / 6;
}

// Signed lateral offset from the centreline at a sample: positive is left of travel.
function lateralOffset(x, y, index) {
  const p = trackPointAt(CENTRELINE.dist[index]);
  const dx = x - p.x, dy = y - p.y;
  return -Math.sin(p.angle) * dx + Math.cos(p.angle) * dy;
}
