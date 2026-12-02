// Sunset Apex GP — drawing the race.
//
// One renderer owns the camera and everything the eye sees: the grass with
// its mow stripes and trees, the sand runoff and the asphalt with its white
// edges and dashed centreline, the chequered start line and the striped
// grandstand beside it, the skid marks, dust and sparks a race leaves
// behind, the four cars, and the interface — lap and times, position,
// speed, and a minimap of the whole circuit. The camera sits over the
// player's car and never turns, so the track scrolls past north-up, the
// way the screenshots show it.

const RENDER_ZOOM = 1.9;
const CAR_LENGTH = 36;
const CAR_WIDTH = 18;

// Round a rectangle path (canvas has no roundRect everywhere the game runs).
function renderRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A dark panel for the interface, drawn in screen space.
function renderPanel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(8, 26, 15, 0.78)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1.5;
  renderRoundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
}

// The ordinal for a finishing place: 1st, 2nd, 3rd, 4th.
function renderPlaceWord(place) {
  if (place === 1) return '1st';
  if (place === 2) return '2nd';
  if (place === 3) return '3rd';
  return place + 'th';
}

// Build the renderer for a canvas: it keeps the camera, the skid marks,
// the dust and the sparks between frames. `seed` drives the small random
// touches in the effects, so a staged scene replays identically.
function createRenderer(canvas, seed) {
  const ctx = canvas.getContext('2d');
  const effectRng = makeRng(seed || 1);
  const W = canvas.width;
  const H = canvas.height;
  const camera = { x: 0, y: 0 };
  const skids = [];
  const dust = [];
  const sparks = [];
  let lastSkid = {};

  // The track's edge lines, precomputed from the centreline samples.
  const edgeLines = (function buildEdges() {
    const samples = trackSamples();
    const left = [];
    const right = [];
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      const nx = -Math.sin(s.angle);
      const ny = Math.cos(s.angle);
      left.push([s.x + nx * (TRACK_HALF_WIDTH - 2), s.y + ny * (TRACK_HALF_WIDTH - 2)]);
      right.push([s.x - nx * (TRACK_HALF_WIDTH - 2), s.y - ny * (TRACK_HALF_WIDTH - 2)]);
    }
    return { left, right };
  }());

  function tracePath(points, close) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
    if (close) ctx.closePath();
  }

  function traceCentreline() {
    const samples = trackSamples();
    ctx.beginPath();
    ctx.moveTo(samples[0].x, samples[0].y);
    for (let i = 1; i < samples.length; i += 1) ctx.lineTo(samples[i].x, samples[i].y);
    ctx.closePath();
  }

  // Feed one physics event into the picture: skid points join into marks,
  // dust hangs in the air, sparks fly and die fast.
  function addEvent(evt, now) {
    if (evt.type === 'skid') {
      const key = evt.car.number;
      const prev = lastSkid[key];
      if (prev && Math.hypot(evt.x - prev.x, evt.y - prev.y) < 34) {
        skids.push({ x1: prev.x, y1: prev.y, x2: evt.x, y2: evt.y, age: 0 });
        if (skids.length > 420) skids.shift();
      }
      lastSkid[key] = { x: evt.x, y: evt.y };
    } else if (evt.type === 'dust') {
      dust.push({ x: evt.x, y: evt.y, r: 7 + effectRng() * 6, age: 0 });
      if (dust.length > 90) dust.shift();
    } else if (evt.type === 'spark') {
      for (let i = 0; i < 7; i += 1) {
        sparks.push({ x: evt.x, y: evt.y, a: effectRng() * Math.PI * 2, age: 0 });
      }
    }
  }

  // The grass: mow stripes across the visible world, then the trees.
  function drawGrass(trees) {
    const vx = camera.x - W / 2 / RENDER_ZOOM - 60;
    const vy = camera.y - H / 2 / RENDER_ZOOM - 60;
    const vw = W / RENDER_ZOOM + 120;
    const vh = H / RENDER_ZOOM + 120;
    ctx.fillStyle = '#3d8b40';
    ctx.fillRect(vx, vy, vw, vh);
    ctx.fillStyle = '#489e46';
    const band = 150;
    const first = Math.floor(vy / band) * band;
    for (let y = first; y < vy + vh; y += band * 2) {
      ctx.fillRect(vx, y, vw, band);
    }
    for (let i = 0; i < trees.length; i += 1) {
      const t = trees[i];
      if (t.x < vx - 40 || t.x > vx + vw + 40 || t.y < vy - 40 || t.y > vy + vh + 40) continue;
      ctx.fillStyle = '#2a6b2e';
      ctx.beginPath();
      ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = t.tone > 0.5 ? '#3a8a3d' : '#33802f';
      ctx.beginPath();
      ctx.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.62, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // The road: sand ring, asphalt, white edges, dashed centre, chequers.
  function drawTrack() {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    traceCentreline();
    ctx.strokeStyle = '#d8bf8a';
    ctx.lineWidth = (TRACK_HALF_WIDTH + TRACK_RUNOFF) * 2;
    ctx.stroke();
    traceCentreline();
    ctx.strokeStyle = '#3c4148';
    ctx.lineWidth = TRACK_HALF_WIDTH * 2;
    ctx.stroke();
    ctx.strokeStyle = '#f5f5f5';
    ctx.lineWidth = 3;
    tracePath(edgeLines.left, true);
    ctx.stroke();
    tracePath(edgeLines.right, true);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([24, 30]);
    traceCentreline();
    ctx.stroke();
    ctx.setLineDash([]);
    drawStartLine();
    drawGrandstand();
  }

  // The chequered line across the asphalt at the start.
  function drawStartLine() {
    const at = trackPointAt(0);
    const cols = 8;
    const rows = 2;
    const cell = (TRACK_HALF_WIDTH * 2) / cols;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(at.angle);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111111' : '#f5f5f5';
        ctx.fillRect(-cell, -TRACK_HALF_WIDTH + c * cell, cell, cell);
      }
    }
    ctx.restore();
  }

  // The striped awning beside the start straight: orange, yellow, blue.
  function drawGrandstand() {
    const stripes = ['#f39c12', '#f7dc6f', '#2e86c1'];
    for (let i = 0; i < stripes.length; i += 1) {
      const a = trackPointAt(80);
      const b = trackPointAt(230);
      const lat = TRACK_HALF_WIDTH + TRACK_RUNOFF + 26 + i * 17;
      const ax = a.x + -Math.sin(a.angle) * lat;
      const ay = a.y + Math.cos(a.angle) * lat;
      const bx = b.x + -Math.sin(b.angle) * lat;
      const by = b.y + Math.cos(b.angle) * lat;
      ctx.strokeStyle = stripes[i];
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
  }

  // One car, top-down: shadow, coloured body, cockpit, number.
  function drawCar(car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
    renderRoundRect(ctx, -CAR_LENGTH / 2 + 3, -CAR_WIDTH / 2 + 4, CAR_LENGTH, CAR_WIDTH, 6);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      renderRoundRect(ctx, -CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 - 2, CAR_LENGTH + 4, CAR_WIDTH + 4, 8);
      ctx.stroke();
    }
    ctx.fillStyle = car.color;
    renderRoundRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 6);
    ctx.fill();
    ctx.strokeStyle = car.dark;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = car.dark;
    ctx.fillRect(CAR_LENGTH / 2 - 9, -CAR_WIDTH / 2 + 2, 7, CAR_WIDTH - 4);
    ctx.fillStyle = '#20262b';
    ctx.beginPath();
    ctx.ellipse(-2, 0, 7, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(1, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#20262b';
    ctx.font = 'bold 11px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), 1, 0.5);
    ctx.restore();
  }

  // The interface, drawn in screen space over the world.
  function drawHud(world) {
    const player = world.cars[world.playerIndex];
    ctx.textBaseline = 'alphabetic';
    // Top left: lap, race time, best lap.
    renderPanel(ctx, 14, 12, 205, 108);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'left';
    // The lap counter stops at the last lap: crossing the line to finish
    // moves the car onto lap 4, but the race is only totalLaps long.
    ctx.fillText('LAP ' + Math.min(player.lap, world.totalLaps) + '/' + world.totalLaps, 30, 58);
    ctx.font = 'bold 17px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#f7dc6f';
    ctx.fillText('TIME  ' + formatRaceTime(world.raceTime), 30, 86);
    ctx.fillStyle = '#9ecfff';
    ctx.fillText('BEST  ' + formatRaceTime(player.bestLap), 30, 110);
    // Top right: position.
    renderPanel(ctx, W - 219, 12, 205, 108);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(renderPlaceWord(world.place), W - 30, 58);
    ctx.font = 'bold 17px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#f7dc6f';
    ctx.fillText('OF ' + world.cars.length + '  ·  YOU', W - 30, 86);
    // Bottom right: speed and its bar (green, amber, then red at the top).
    const kmh = Math.round(Math.abs(player.speed) * SPEED_DISPLAY);
    renderPanel(ctx, W - 219, H - 108, 205, 92);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(String(kmh), W - 92, H - 38);
    ctx.font = 'bold 17px "Trebuchet MS", Verdana, sans-serif';
    ctx.fillStyle = '#f7dc6f';
    ctx.fillText('km/h', W - 30, H - 38);
    const frac = Math.min(1, Math.abs(player.speed) / player.topSpeed);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.fillRect(W - 203, H - 28, 173, 8);
    ctx.fillStyle = kmh > 220 ? '#e74c3c' : kmh > 200 ? '#f39c12' : '#2ecc71';
    ctx.fillRect(W - 203, H - 28, 173 * frac, 8);
    drawMinimap(world);
    // Centre overlays: countdown, finish, pause.
    if (world.phase === 'countdown') {
      const n = Math.ceil(world.countdown);
      ctx.fillStyle = '#e74c3c';
      ctx.font = 'bold 110px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 12;
      ctx.fillText(String(n), W / 2, H / 2 - 10);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#f7dc6f';
      ctx.font = 'bold 34px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('Get ready...', W / 2, H / 2 + 46);
    } else if (world.phase === 'go') {
      ctx.fillStyle = '#2ecc71';
      ctx.font = 'bold 110px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 12;
      ctx.fillText('GO!', W / 2, H / 2 - 10);
      ctx.shadowBlur = 0;
    } else if (world.phase === 'finished') {
      ctx.fillStyle = '#2ecc71';
      ctx.font = 'bold 92px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 14;
      ctx.fillText('FINISH!', W / 2, H / 2 - 40);
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#f7dc6f';
      ctx.font = 'bold 32px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText(renderPlaceWord(world.place) + ' place — Sunset Apex GP', W / 2, H / 2 + 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillText('Press R to race again', W / 2, H / 2 + 52);
    }
    if (world.paused) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 52px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('PAUSED', W / 2, H / 2 - 8);
      ctx.font = 'bold 22px "Trebuchet MS", Verdana, sans-serif';
      ctx.fillStyle = '#f7dc6f';
      ctx.fillText('Press P to resume', W / 2, H / 2 + 32);
    }
    if (world.muted) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.font = 'bold 15px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('MUTED', W / 2, 34);
    }
  }

  // The minimap: the whole circuit as an outline, one dot per car.
  function drawMinimap(world) {
    const px = 14;
    const py = H - 146;
    const pw = 190;
    const ph = 130;
    renderPanel(ctx, px, py, pw, ph);
    const samples = trackSamples();
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < samples.length; i += 1) {
      if (samples[i].x < minX) minX = samples[i].x;
      if (samples[i].y < minY) minY = samples[i].y;
      if (samples[i].x > maxX) maxX = samples[i].x;
      if (samples[i].y > maxY) maxY = samples[i].y;
    }
    const scale = Math.min((pw - 36) / (maxX - minX), (ph - 44) / (maxY - minY));
    const ox = px + 18 - minX * scale;
    const oy = py + 14 - minY * scale;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(samples[0].x * scale + ox, samples[0].y * scale + oy);
    for (let i = 1; i < samples.length; i += 1) {
      ctx.lineTo(samples[i].x * scale + ox, samples[i].y * scale + oy);
    }
    ctx.closePath();
    ctx.stroke();
    for (let i = 0; i < world.cars.length; i += 1) {
      const car = world.cars[i];
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(car.x * scale + ox, car.y * scale + oy, car.isPlayer ? 5 : 4, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SUNSET APEX', px + 12, py + ph - 10);
  }

  // Age the marks, dust and sparks; skid marks linger longest.
  function ageEffects(dt) {
    for (let i = skids.length - 1; i >= 0; i -= 1) {
      skids[i].age += dt;
      if (skids[i].age > 5) skids.splice(i, 1);
    }
    for (let i = dust.length - 1; i >= 0; i -= 1) {
      dust[i].age += dt;
      if (dust[i].age > 0.9) dust.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      sparks[i].age += dt;
      if (sparks[i].age > 0.35) sparks.splice(i, 1);
    }
  }

  // Draw one frame of `world`. `dt` ages the effects; in the staged scenes
  // the caller passes 0 and the frame is exactly what the simulation left.
  function draw(world, dt) {
    const player = world.cars[world.playerIndex];
    const tx = player.x;
    const ty = player.y;
    camera.x += (tx - camera.x) * 0.12;
    camera.y += (ty - camera.y) * 0.12;
    if (world.snapCamera) {
      camera.x = tx;
      camera.y = ty;
    }
    ageEffects(dt);
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.scale(RENDER_ZOOM, RENDER_ZOOM);
    ctx.translate(-camera.x, -camera.y);
    drawGrass(world.trees);
    drawTrack();
    ctx.strokeStyle = 'rgba(15, 15, 15, 0.5)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (let i = 0; i < skids.length; i += 1) {
      const s = skids[i];
      ctx.globalAlpha = 0.55 * (1 - s.age / 5);
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < dust.length; i += 1) {
      const d = dust[i];
      ctx.globalAlpha = 0.35 * (1 - d.age / 0.9);
      ctx.fillStyle = '#cbb98a';
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.r * (1 + d.age), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < world.cars.length; i += 1) drawCar(world.cars[i]);
    for (let i = 0; i < sparks.length; i += 1) {
      const sp = sparks[i];
      ctx.globalAlpha = 1 - sp.age / 0.35;
      ctx.strokeStyle = '#f39c12';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y);
      ctx.lineTo(sp.x + Math.cos(sp.a) * 14, sp.y + Math.sin(sp.a) * 14);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    drawHud(world);
  }

  return { draw, addEvent };
}
