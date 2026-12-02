// render.js — draws everything: the circuit and its scenery, the cars, skid marks,
// sparks and dust, the HUD (lap, position, speed, minimap) and the title/results screens.
'use strict';

const RaceRender = (function () {
  const W = 1280, H = 720;
  const skids = [];   // {x, y, angle, life}
  const sparks = [];  // {x, y, vx, vy, life}
  const dust = [];    // {x, y, r, life}
  let decorations = null;

  function seededRandom(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Trees, tyre stacks and grandstands, placed once with a fixed seed so every
  // run of the game draws the same circuit.
  function buildDecorations() {
    const rng = seededRandom(20261202);
    const trees = [];
    for (let i = 0; i < 260; i++) {
      const x = 100 + rng() * 2380, y = 100 + rng() * 1500;
      const near = nearestTrackPoint(x, y, 0);
      if (near.dist > 150 && near.dist < 700) trees.push({ x, y, r: 13 + rng() * 10, shade: rng() });
    }
    const tyres = [];
    const pts = CENTRELINE.points;
    for (let i = 0; i < pts.length; i += 4) {
      if (trackCurvatureAt(i) > 0.055 && rng() < 0.75) {
        const p = trackPointAt(CENTRELINE.dist[i]);
        const side = rng() < 0.5 ? 1 : -1;
        const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
        tyres.push({ x: p.x + nx * side * (TRACK_HALF_WIDTH + 52), y: p.y + ny * side * (TRACK_HALF_WIDTH + 52) });
      }
    }
    return { trees, tyres };
  }

  function addSkid(x, y, angle) {
    skids.push({ x, y, angle, life: 1 });
    if (skids.length > 420) skids.shift();
  }
  function addSparks(x, y, angle) {
    for (let i = 0; i < 7; i++) {
      const a = angle + (Math.random() - 0.5) * 2.4;
      const s = 120 + Math.random() * 260;
      sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 });
    }
  }
  function addDust(x, y) {
    dust.push({ x, y, r: 6 + Math.random() * 8, life: 0.8 });
    if (dust.length > 160) dust.shift();
  }
  function updateEffects(dt) {
    for (const s of skids) s.life -= dt * 0.12;
    for (let i = skids.length - 1; i >= 0; i--) if (skids[i].life <= 0) skids.splice(i, 1);
    for (const p of sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    for (let i = sparks.length - 1; i >= 0; i--) if (sparks[i].life <= 0) sparks.splice(i, 1);
    for (const p of dust) { p.r += 26 * dt; p.life -= dt; }
    for (let i = dust.length - 1; i >= 0; i--) if (dust[i].life <= 0) dust.splice(i, 1);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function traceCentreline(ctx) {
    const pts = CENTRELINE.points;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }

  function traceOffset(ctx, offset) {
    const pts = CENTRELINE.points;
    ctx.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const p = trackPointAt(CENTRELINE.dist[i % pts.length]);
      const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
      const x = p.x + nx * offset, y = p.y + ny * offset;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
  }

  function drawTrack(ctx) {
    // Grass with mow stripes.
    ctx.fillStyle = '#3f9142';
    ctx.fillRect(TRACK_BOUNDS.minX - 200, TRACK_BOUNDS.minY - 200, 2560, 1680);
    ctx.fillStyle = '#38853b';
    for (let i = 0; i < 9; i++) {
      if (i % 2 === 0) ctx.fillRect(TRACK_BOUNDS.minX - 200, TRACK_BOUNDS.minY - 200 + i * 187, 2560, 187);
    }
    // Gravel runoff ring, then asphalt.
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    traceCentreline(ctx);
    ctx.strokeStyle = '#c9a86a'; ctx.lineWidth = TRACK_HALF_WIDTH * 2 + 46; ctx.stroke();
    traceCentreline(ctx);
    ctx.strokeStyle = '#43434e'; ctx.lineWidth = TRACK_HALF_WIDTH * 2; ctx.stroke();
    // Asphalt tone patches for texture.
    ctx.save();
    traceCentreline(ctx); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let i = 0; i < 40; i++) {
      const p = trackPointAt((i * 173) % TRACK_LENGTH);
      ctx.fillRect(p.x - 90, p.y - 40, 180, 80);
    }
    ctx.restore();
    // Centre dashes.
    traceCentreline(ctx);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 4;
    ctx.setLineDash([26, 34]); ctx.stroke(); ctx.setLineDash([]);
    // Edge lines.
    traceOffset(ctx, TRACK_HALF_WIDTH - 4);
    ctx.strokeStyle = '#f5f5f5'; ctx.lineWidth = 5; ctx.stroke();
    traceOffset(ctx, -TRACK_HALF_WIDTH + 4);
    ctx.strokeStyle = '#f5f5f5'; ctx.lineWidth = 5; ctx.stroke();
    drawKerb(ctx);
    drawStartLine(ctx);
    drawScenery(ctx);
  }

  // Red/white kerbs on the outside of the sharp corners only.
  function drawKerb(ctx) {
    const pts = CENTRELINE.points;
    for (let i = 0; i < pts.length; i++) {
      const curv = trackCurvatureAt(i);
      if (curv < 0.045) continue;
      const p = trackPointAt(CENTRELINE.dist[i]);
      const turn = kerbTurnSign(i);
      const side = turn > 0 ? 1 : -1;
      const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
      const cx = p.x + nx * side * (TRACK_HALF_WIDTH - 2);
      const cy = p.y + ny * side * (TRACK_HALF_WIDTH - 2);
      ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? '#e33' : '#fff';
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(p.angle);
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    }
  }

  function kerbTurnSign(index) {
    const pts = CENTRELINE.points, n = pts.length;
    const a = pts[(index - 6 + n) % n], b = pts[index], c = pts[(index + 6) % n];
    const ang1 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const ang2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    let d = ang2 - ang1;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }

  // The chequered start/finish line: two rows of squares across the asphalt.
  function drawStartLine(ctx) {
    const p = trackPointAt(0);
    const nx = -Math.sin(p.angle), ny = Math.cos(p.angle);
    const cols = 10, rows = 2, cell = (TRACK_HALF_WIDTH * 2) / cols;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111' : '#fff';
        const along = (r - 0.5) * 12;
        const lat = -TRACK_HALF_WIDTH + c * cell;
        const x = p.x + Math.cos(p.angle) * along + nx * lat;
        const y = p.y + Math.sin(p.angle) * along + ny * lat;
        ctx.save(); ctx.translate(x, y); ctx.rotate(p.angle);
        ctx.fillRect(0, 0, 12, cell + 1);
        ctx.restore();
      }
    }
  }

  function drawScenery(ctx) {
    if (!decorations) decorations = buildDecorations();
    // Grandstands along the start straight.
    const p = trackPointAt(TRACK_LENGTH * 0.06);
    ctx.save();
    ctx.translate(p.x, p.y); ctx.rotate(p.angle);
    ctx.fillStyle = '#5d6d7e'; ctx.fillRect(-190, -TRACK_HALF_WIDTH - 150, 380, 62);
    ctx.fillStyle = '#e67e22'; ctx.fillRect(-190, -TRACK_HALF_WIDTH - 150, 380, 12);
    for (let r = 0; r < 3; r++) {
      ctx.fillStyle = r % 2 ? '#f1c40f' : '#2980b9';
      ctx.fillRect(-184, -TRACK_HALF_WIDTH - 134 + r * 16, 368, 12);
    }
    ctx.restore();
    // Tyre stacks guarding the corners.
    for (const t of decorations.tyres) {
      ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(t.x, t.y, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#555'; ctx.beginPath(); ctx.arc(t.x, t.y, 6, 0, Math.PI * 2); ctx.fill();
    }
    // Trees.
    for (const t of decorations.trees) {
      ctx.fillStyle = t.shade > 0.5 ? '#2c6e31' : '#357a38';
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath(); ctx.arc(t.x + 4, t.y + 5, t.r * 0.7, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawCar(ctx, car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    ctx.rotate(car.angle);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    roundRect(ctx, -CAR_LENGTH / 2 + 3, -CAR_WIDTH / 2 + 4, CAR_LENGTH, CAR_WIDTH, 8); ctx.fill();
    // Body.
    ctx.fillStyle = car.color;
    roundRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 8); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 2;
    roundRect(ctx, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 8); ctx.stroke();
    // Racing stripe (player) / accent nose.
    ctx.fillStyle = car.accent;
    ctx.fillRect(-CAR_LENGTH / 2 + 4, -3, CAR_LENGTH - 8, 6);
    // Cockpit + windshield.
    ctx.fillStyle = '#1b2a3a';
    roundRect(ctx, -4, -8, 16, 16, 4); ctx.fill();
    ctx.fillStyle = 'rgba(180,220,255,0.85)';
    ctx.fillRect(8, -7, 5, 14);
    // Rear wing.
    ctx.fillStyle = '#222';
    ctx.fillRect(-CAR_LENGTH / 2 - 3, -CAR_WIDTH / 2 - 2, 6, CAR_WIDTH + 4);
    // Headlights.
    ctx.fillStyle = '#fff8c0';
    ctx.beginPath(); ctx.arc(CAR_LENGTH / 2 - 2, -7, 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(CAR_LENGTH / 2 - 2, 7, 2.5, 0, Math.PI * 2); ctx.fill();
    // Number roundel.
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(-10, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#111';
    ctx.font = 'bold 11px Verdana, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(car.number), -10, 0.5);
    ctx.restore();
  }

  function drawEffects(ctx) {
    for (const s of skids) {
      ctx.strokeStyle = 'rgba(20,20,20,' + (s.life * 0.55).toFixed(2) + ')';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s.x - Math.cos(s.angle) * 12, s.y - Math.sin(s.angle) * 12);
      ctx.lineTo(s.x + Math.cos(s.angle) * 12, s.y + Math.sin(s.angle) * 12);
      ctx.stroke();
    }
    for (const p of dust) {
      ctx.fillStyle = 'rgba(201,168,106,' + (p.life * 0.5).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    for (const p of sparks) {
      ctx.fillStyle = 'rgba(255,200,60,' + Math.max(0, p.life * 2).toFixed(2) + ')';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();
    }
  }

  function formatTime(seconds) {
    if (!seconds || seconds <= 0) return '--:--.---';
    const m = Math.floor(seconds / 60), s = seconds - m * 60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(3);
  }

  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(10,16,12,0.72)';
    roundRect(ctx, x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1.5;
    roundRect(ctx, x, y, w, h, 10); ctx.stroke();
  }

  function drawHud(ctx, state) {
    const player = state.cars[0];
    ctx.textBaseline = 'alphabetic';
    // Top-left: lap + times.
    panel(ctx, 14, 12, 250, 104);
    ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
    ctx.font = 'bold 40px Verdana, sans-serif';
    ctx.fillText('LAP ' + Math.max(1, Math.min(player.lap + 1, 3)) + '/3', 30, 56);
    ctx.font = 'bold 17px Verdana, sans-serif'; ctx.fillStyle = '#ffe9b0';
    ctx.fillText('TIME  ' + formatTime(state.raceTime), 30, 84);
    ctx.fillStyle = '#bfe8ff';
    ctx.fillText('BEST  ' + formatTime(player.bestLap), 30, 106);
    // Top-right: position.
    panel(ctx, W - 214, 12, 200, 104);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff'; ctx.font = 'bold 40px Verdana, sans-serif';
    ctx.fillText(state.position + ordinal(state.position), W - 114, 56);
    ctx.font = 'bold 17px Verdana, sans-serif'; ctx.fillStyle = '#ffe9b0';
    ctx.fillText('OF 4  ·  ' + state.cars[0].name.toUpperCase(), W - 114, 84);
    ctx.fillStyle = '#bfe8ff';
    ctx.fillText(state.lapFlash || '', W - 114, 106);
    // Bottom-right: speed.
    panel(ctx, W - 244, H - 108, 230, 94);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#fff'; ctx.font = 'bold 56px Verdana, sans-serif';
    ctx.fillText(String(player.speedKmh), W - 96, H - 44);
    ctx.font = 'bold 18px Verdana, sans-serif'; ctx.fillStyle = '#ffe9b0';
    ctx.fillText('km/h', W - 30, H - 44);
    const frac = Math.min(1, player.speedKmh / 240);
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(W - 228, H - 28, 198, 8);
    ctx.fillStyle = frac > 0.85 ? '#ff5a3c' : '#2ecc71';
    ctx.fillRect(W - 228, H - 28, 198 * frac, 8);
    drawMinimap(ctx, state, 14, H - 158, 210, 144);
    // Centre messages.
    ctx.textAlign = 'center';
    if (state.message) {
      ctx.font = 'bold 64px Verdana, sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillText(state.message, W / 2 + 3, 243);
      ctx.fillStyle = state.messageColor || '#fff';
      ctx.fillText(state.message, W / 2, 240);
      if (state.subMessage) {
        ctx.font = 'bold 26px Verdana, sans-serif';
        ctx.fillStyle = '#ffe9b0';
        ctx.fillText(state.subMessage, W / 2, 282);
      }
    }
  }

  function ordinal(n) { return n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'; }

  // The whole circuit, shrunk, with a dot per car: the track's shape at a glance.
  function drawMinimap(ctx, state, x, y, w, h) {
    panel(ctx, x, y, w, h);
    const sx = (w - 24) / (TRACK_BOUNDS.maxX - TRACK_BOUNDS.minX);
    const sy = (h - 24) / (TRACK_BOUNDS.maxY - TRACK_BOUNDS.minY);
    const s = Math.min(sx, sy);
    const ox = x + 12 + ((w - 24) - (TRACK_BOUNDS.maxX - TRACK_BOUNDS.minX) * s) / 2;
    const oy = y + 12 + ((h - 24) - (TRACK_BOUNDS.maxY - TRACK_BOUNDS.minY) * s) / 2;
    const mapX = (wx) => ox + (wx - TRACK_BOUNDS.minX) * s;
    const mapY = (wy) => oy + (wy - TRACK_BOUNDS.minY) * s;
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.strokeStyle = '#e8e8e8'; ctx.lineWidth = 5; ctx.lineJoin = 'round';
    ctx.beginPath();
    CENTRELINE.points.forEach((p, i) => { if (i === 0) ctx.moveTo(mapX(p[0]), mapY(p[1])); else ctx.lineTo(mapX(p[0]), mapY(p[1])); });
    ctx.closePath(); ctx.stroke();
    const start = trackPointAt(0);
    ctx.fillStyle = '#fff'; ctx.fillRect(mapX(start.x) - 4, mapY(start.y) - 4, 8, 8);
    for (const car of state.cars) {
      ctx.fillStyle = car.color;
      ctx.beginPath(); ctx.arc(mapX(car.x), mapY(car.y), car.isPlayer ? 6 : 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Verdana, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('SUNSET APEX', x + 10, y + h - 8);
  }

  function drawTitle(ctx, state) {
    ctx.fillStyle = 'rgba(8,14,10,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd34d';
    ctx.font = 'bold 84px Verdana, sans-serif';
    ctx.fillText('SUNSET APEX GP', W / 2, 190);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 30px Verdana, sans-serif';
    ctx.fillText('3 LAPS  ·  4 DRIVERS  ·  ONE CROWN', W / 2, 240);
    ctx.font = '20px Verdana, sans-serif'; ctx.fillStyle = '#cfe8ff';
    ctx.fillText('Arrows / WASD to drive  ·  SPACE to drift  ·  P to pause  ·  M to mute', W / 2, 292);
    ctx.fillText('Brake early, cut the apex, and keep the field behind you.', W / 2, 324);
    ctx.fillStyle = '#2ecc71';
    roundRect(ctx, W / 2 - 260, 360, 520, 64, 12); ctx.fill();
    ctx.fillStyle = '#062b16'; ctx.font = 'bold 30px Verdana, sans-serif';
    ctx.fillText(state.blink ? 'PRESS ENTER OR CLICK TO RACE' : '', W / 2, 402);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 18px Verdana, sans-serif';
    ctx.fillText('You are car 7, sunset orange. Rivals: teal 12, violet 23, yellow 31.', W / 2, 470);
    drawMinimap(ctx, state, W / 2 - 150, 500, 300, 180);
  }

  function drawResults(ctx, state) {
    ctx.fillStyle = 'rgba(8,14,10,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd34d'; ctx.font = 'bold 56px Verdana, sans-serif';
    ctx.fillText('RACE COMPLETE', W / 2, 110);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 26px Verdana, sans-serif';
    ctx.fillText(state.resultsTitle || '', W / 2, 152);
    const rows = state.standings;
    const y0 = 210, rowH = 52;
    panel(ctx, W / 2 - 330, y0 - 44, 660, rows.length * rowH + 56);
    ctx.font = 'bold 24px Verdana, sans-serif';
    rows.forEach((row, i) => {
      const y = y0 + i * rowH;
      ctx.textAlign = 'left';
      ctx.fillStyle = row.isPlayer ? '#ffd34d' : '#fff';
      ctx.fillText((i + 1) + ordinal(i + 1), W / 2 - 300, y);
      ctx.fillStyle = row.color;
      ctx.beginPath(); ctx.arc(W / 2 - 218, y - 8, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = row.isPlayer ? '#ffd34d' : '#fff';
      ctx.fillText(row.name, W / 2 - 196, y);
      ctx.textAlign = 'right';
      ctx.fillText(formatTime(row.totalTime), W / 2 + 150, y);
      ctx.fillStyle = '#bfe8ff';
      ctx.font = 'bold 19px Verdana, sans-serif';
      ctx.fillText('BEST ' + formatTime(row.bestLap), W / 2 + 300, y);
      ctx.font = 'bold 24px Verdana, sans-serif';
    });
    ctx.textAlign = 'center'; ctx.fillStyle = '#cfe8ff'; ctx.font = '20px Verdana, sans-serif';
    ctx.fillText('Press R or click to race again', W / 2, y0 + rows.length * rowH + 40);
  }

  function drawPaused(ctx) {
    ctx.fillStyle = 'rgba(8,14,10,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.font = 'bold 56px Verdana, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2);
    ctx.font = '20px Verdana, sans-serif'; ctx.fillStyle = '#cfe8ff';
    ctx.fillText('Press P to resume', W / 2, H / 2 + 44);
  }

  // One full frame: world through the chase camera, then HUD and screens.
  function drawFrame(ctx, state) {
    const player = state.cars[0];
    const camX = player.x + Math.cos(player.angle) * 70;
    const camY = player.y + Math.sin(player.angle) * 70;
    ctx.save();
    ctx.translate(W / 2 - camX, H / 2 - camY);
    drawTrack(ctx);
    drawEffects(ctx);
    const ordered = state.cars.slice().sort((a, b) => a.totalProgress - b.totalProgress);
    for (const car of ordered) drawCar(ctx, car);
    ctx.restore();
    if (state.phase === 'title') drawTitle(ctx, state);
    else drawHud(ctx, state);
    if (state.phase === 'results') drawResults(ctx, state);
    if (state.phase === 'paused') drawPaused(ctx);
  }

  return {
    drawFrame, updateEffects, addSkid, addSparks, addDust, formatTime, ordinal,
    W, H,
  };
})();
