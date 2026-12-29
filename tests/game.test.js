import assert from 'node:assert/strict';
import test from 'node:test';
import { DIFFICULTIES, EVENTS, PLAYLISTS } from '../shared/constants.js';
import {
  checkHurdleCollision,
  computeDraftingFactor,
  resolveAthleteCollisions,
  stepProjectile,
} from '../shared/physics.js';
import { GameRoom } from '../server/GameRoom.js';
import { RoomManager } from '../server/RoomManager.js';
import { createAppServer } from '../server.js';

test('10-Sport Olympic Run playlist includes all 10 distinct sports', () => {
  assert.equal(EVENTS.length, 10);
  assert.equal(PLAYLISTS.decathlon.events.length, 10);
  assert.equal(new Set(PLAYLISTS.decathlon.events).size, 10);
});

test('RoomManager creates 2v2 decathlon rooms, balances teams, and fills AI bots', () => {
  const manager = new RoomManager();
  const room = manager.createRoom({ hostId: 'p1', mode: '2v2', playlist: 'decathlon', isPublic: true });
  assert.equal(room.code.length, 4);

  room.addPlayer({ id: 'p1', name: 'Alice', countryCode: 'BRA' });
  room.addPlayer({ id: 'p2', name: 'Bob', countryCode: 'USA' });
  room.startMatch();

  assert.equal(room.players.size, 4);
  assert.equal(room.eventQueue.length, 10);
  assert.equal(room.phase, 'intro');
  manager.stopCleanup();
});

test('2v2 QTE boost triggers Squad Assist for teammate', () => {
  const room = new GameRoom({ code: 'SQAD', hostId: 'p1', mode: '2v2', playlist: 'sprint' });
  room.addPlayer({ id: 'p1', name: 'Alpha1', countryCode: 'BRA' });
  room.addPlayer({ id: 'p2', name: 'Bravo1', countryCode: 'USA' });
  room.addPlayer({ id: 'p3', name: 'Alpha2', countryCode: 'JAM' });
  room.startMatch();

  for (let i = 0; i < 95; i++) room.tick(0.05);
  assert.equal(room.phase, 'active');
  assert.equal(room.arena.started, true);

  const p1 = room.players.get('p1');
  const p3 = room.players.get('p3');
  p1.adrenaline = 100;
  room.handleMessage('p1', { type: 'qte_start' });

  // Instant non-blocking boost in Sprint triggers immediately with Squad Assist!
  assert.equal(p1.qteResult.rating, 'unstoppable');
  assert.ok(p1.ev.surgeTimer > 2.5);
  assert.ok(p3.squadBoostTimer > 2.0);
  assert.ok(p3.adrenaline >= 25);
});

test('All 10 sports initialize and advance cleanly without errors', () => {
  for (const ev of EVENTS) {
    const room = new GameRoom({ code: 'TST1', hostId: 'p1', mode: '1v1', playlist: ev.id });
    room.addPlayer({ id: 'p1', name: 'Tester', countryCode: 'IND' });
    room.startMatch();

    // Advance past intro (3.0s) into active play
    for (let i = 0; i < 65; i++) room.tick(0.05);
    assert.equal(room.phase, 'active', `Expected active phase for ${ev.id}`);
    assert.equal(room.currentEventId, ev.id);

    // Tick through sport
    for (let i = 0; i < 60; i++) room.tick(0.05);
  }
});

test('110m Hurdles jump clears hurdles, Long Jump records marks, Lawn Tennis (Smash & Drop) & Basketball score', () => {
  const hurdles = new GameRoom({ code: 'HURD', hostId: 'p1', mode: '1v1', playlist: 'hurdles' });
  hurdles.addPlayer({ id: 'p1', name: 'Hurdler', countryCode: 'KEN' });
  hurdles.startMatch();
  for (let i = 0; i < 95; i++) hurdles.tick(0.05);
  hurdles.handleMessage('p1', { type: 'jump_press' });
  assert.ok(hurdles.players.get('p1').ev.jumpTimer > 0.3);

  const lj = new GameRoom({ code: 'LONG', hostId: 'p1', mode: '1v1', playlist: 'longjump' });
  lj.addPlayer({ id: 'p1', name: 'Jumper', countryCode: 'USA' });
  lj.startMatch();
  for (let i = 0; i < 65; i++) lj.tick(0.05);
  for (let i = 0; i < 12; i++) lj.handleMessage('p1', { type: 'sprint_tap', foot: i % 2 === 0 ? 'L' : 'R' });
  lj.players.get('p1').ev.dist = 23.4;
  lj.handleMessage('p1', { type: 'jump_press' });
  assert.ok(lj.players.get('p1').ev.bestMark > 5);
  assert.equal(lj.players.get('p1').ev.takeoffGrade, 'PERFECT BOARD!');
  assert.ok(lj.players.get('p1').ev.landingDist > lj.players.get('p1').ev.takeoffDist);

  const tn = new GameRoom({ code: 'TENN', hostId: 'p1', mode: '1v1', playlist: 'tennis' });
  tn.addPlayer({ id: 'p1', name: 'Ace', countryCode: 'GBR' });
  tn.startMatch();
  for (let i = 0; i < 65; i++) tn.tick(0.05);
  const tp = tn.players.get('p1');
  tp.ev.ballDir = 1;
  tp.ev.ballZ = 0.90;
  tp.ev.ballX = 0.2;
  tn.handleMessage('p1', { type: 'tennis_swing', x: 0.2 });
  assert.ok(tp.ev.score >= 100);

  // Test Q Power Smash special (>= 50% Boost)
  tp.adrenaline = 60;
  tp.ev.ballDir = 1;
  tp.ev.ballZ = 0.88;
  tp.ev.ballX = 0.1;
  tn.handleMessage('p1', { type: 'tennis_special', kind: 'smash', x: 0.1 });
  assert.equal(tp.ev.shotKind, 'smash');
  assert.ok(tp.ev.score >= 340);

  // Test E Drop Shot special (>= 50% Boost)
  tp.adrenaline = 60;
  tp.ev.ballDir = 1;
  tp.ev.ballZ = 0.85;
  tp.ev.ballX = -0.1;
  tn.handleMessage('p1', { type: 'tennis_special', kind: 'drop', x: -0.1 });
  assert.equal(tp.ev.shotKind, 'drop');
  assert.ok(tp.ev.ballVz > -0.5);

  const bb = new GameRoom({ code: 'HOOP', hostId: 'p1', mode: '1v1', playlist: 'basketball' });
  bb.addPlayer({ id: 'p1', name: 'Shooter', countryCode: 'USA' });
  bb.startMatch();
  for (let i = 0; i < 65; i++) bb.tick(0.05);
  const bp = bb.players.get('p1');
  const firstSweet = bp.ev.sweetSpot;
  assert.ok(firstSweet >= 0.36 && firstSweet <= 0.84);
  bb.handleMessage('p1', { type: 'bball_shoot', power: firstSweet, aimX: 0 });
  assert.equal(bp.ev.score, 3);
  assert.ok(bp.ev.sweetSpot >= 0.36 && bp.ev.sweetSpot <= 0.84);

  // 3rd shot is Golden Moneyball (+1 pt -> 4 pts)
  bp.ev.shots = 2;
  bp.ev.inFlight = false;
  bb.handleMessage('p1', { type: 'bball_shoot', power: bp.ev.sweetSpot, aimX: 0 });
  assert.equal(bp.ev.score, 7);

  // Sprint Reaction Start Boost
  const sp = new GameRoom({ code: 'REAC', hostId: 'p1', mode: '1v1', playlist: 'sprint' });
  sp.addPlayer({ id: 'p1', name: 'React', countryCode: 'JAM' });
  sp.startMatch();
  for (let i = 0; i < 88; i++) sp.tick(0.05); // eventElapsed ~1.4s
  sp.handleMessage('p1', { type: 'sprint_tap', foot: 'L' });
  assert.ok(sp.players.get('p1').ev.speed >= 6.2);
  assert.ok(sp.players.get('p1').adrenaline >= 25);
});

test('Realistic physics: hurdle AABB collision, drafting, capsule separation, and projectiles', () => {
  assert.equal(checkHurdleCollision(18.0, 0.2, 18.0), true); // low -> hits crossbar
  assert.equal(checkHurdleCollision(18.0, 1.05, 18.0), false); // high -> clears hurdle

  // Drafting reduces aerodynamic drag when trailing closely
  const lead = { id: 'lead', ev: { dist: 20, lane: 0, speed: 9 } };
  const trail = { id: 'trail', ev: { dist: 18, lane: 1, speed: 9 } };
  assert.ok(computeDraftingFactor(trail, [lead, trail]) < 1.0);
  assert.equal(computeDraftingFactor(lead, [lead, trail]), 1.0);

  // Capsule collision separates overlapping athletes in the same lane
  const a = { id: 'a', ev: { dist: 10.0, lane: 0, speed: 10 } };
  const b = { id: 'b', ev: { dist: 10.2, lane: 0, speed: 6 } };
  const contacts = resolveAthleteCollisions([a, b]);
  assert.equal(contacts.length, 1);
  assert.ok(b.ev.dist > a.ev.dist);

  // Parabolic projectile under gravity & wind
  const proj = { x: 0, y: 1.9, vx: 20, vy: 15, pitch: 0.6 };
  stepProjectile(proj, 0.1, { windX: 2.0 });
  assert.ok(proj.x > 1.8);
  assert.ok(proj.vy < 15);
  assert.equal(typeof proj.pitch, 'number');
});

test('Swimming 50m wall flip-turn triggers QTE and Javelin records throw', () => {
  const swim = new GameRoom({ code: 'SWIM', hostId: 'p1', mode: '1v1', playlist: 'swimming' });
  swim.addPlayer({ id: 'p1', name: 'Swimmer', countryCode: 'GBR' });
  swim.startMatch();
  for (let i = 0; i < 95; i++) swim.tick(0.05);
  const p1 = swim.players.get('p1');
  p1.ev.dist = 50.2;
  swim.tick(0.05);
  assert.equal(p1.ev.flippedTurn, true);
  assert.ok(p1.ev.surgeTimer > 2.0); // Instant flip-turn dolphin kick boost!

  const jav = new GameRoom({ code: 'JAVL', hostId: 'p1', mode: '1v1', playlist: 'javelin' });
  jav.addPlayer({ id: 'p1', name: 'Thrower', countryCode: 'IND' });
  jav.startMatch();
  for (let i = 0; i < 65; i++) jav.tick(0.05);
  for (let i = 0; i < 10; i++) jav.handleMessage('p1', { type: 'sprint_tap', foot: i % 2 === 0 ? 'L' : 'R' });
  jav.handleMessage('p1', { type: 'throw_action' });
  jav.handleMessage('p1', { type: 'throw_action', angle: 36 });
  assert.ok(jav.players.get('p1').ev.bestDistance > 60);
});

test('Active-match reconnect grace restores player slot and Javelin score matches landing physics', () => {
  const room = new GameRoom({ code: 'RECO', hostId: 'p1', mode: '1v1', playlist: 'javelin', difficulty: 'rookie' });
  const p1 = room.addPlayer({ id: 'p1', name: 'Asha', countryCode: 'IND' });
  const token = p1.reconnectToken;
  assert.ok(token);
  room.startMatch();
  for (let i = 0; i < 65; i++) room.tick(0.05);

  // Disconnect mid-match -> temporarily piloted by AI, NOT deleted
  room.markDisconnected('p1');
  assert.equal(p1.connected, false);
  assert.equal(p1.isBot, true);

  // Reconnect with token -> reclaims exact human slot
  const back = room.reconnectPlayer(token, null, 'p1-new');
  assert.equal(back.id, 'p1');
  assert.equal(back.connected, true);
  assert.equal(back.isBot, false);
  assert.equal(back.name, 'Asha');
  assert.equal(room.resolveClientId('p1-new'), 'p1');

  // Javelin distance matches exact simulated projectile landing x
  for (let i = 0; i < 10; i++) room.handleMessage('p1', { type: 'sprint_tap', foot: i % 2 === 0 ? 'L' : 'R' });
  room.handleMessage('p1', { type: 'throw_action' });
  room.handleMessage('p1', { type: 'throw_action', angle: 36 });
  assert.ok(p1.ev.proj);
  const sim = { ...p1.ev.proj };
  for (let s = 0; s < 200 && sim.y > 0.1; s++) {
    stepProjectile(sim, 0.05, { gravity: 9.81, windX: (room.arena.windX || 0) * 0.6, drag: 0.015 });
  }
  assert.ok(Math.abs(p1.ev.currentDistance - sim.x) < 0.05, `Expected ${p1.ev.currentDistance} ≈ ${sim.x}`);
});

test('Difficulty presets and WebSocket autoStart work cleanly', async () => {
  assert.ok(DIFFICULTIES.rookie.tapMin > DIFFICULTIES.pro.tapMin);
  assert.ok(DIFFICULTIES.pro.tapMin > DIFFICULTIES.champion.tapMin);
  assert.ok(DIFFICULTIES.rookie.ttMissChance > DIFFICULTIES.champion.ttMissChance);

  const app = createAppServer();
  await new Promise((resolve) => app.httpServer.listen(0, '127.0.0.1', resolve));
  const addr = app.httpServer.address();
  const wsUrl = `ws://127.0.0.1:${addr.port}`;

  const intro = await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => reject(new Error('WS autoStart timeout')), 3000);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'welcome') {
        ws.send(JSON.stringify({
          type: 'create_room',
          name: 'Solo',
          country: 'IND',
          mode: '1v1',
          playlist: 'archery',
          difficulty: 'rookie',
          autoStart: true,
        }));
      } else if (msg.type === 'state' && msg.phase === 'intro') {
        clearTimeout(timeout);
        ws.close();
        resolve(msg);
      }
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  assert.equal(intro.difficulty, 'rookie');
  assert.equal(intro.eventCount, 1);
  assert.equal(intro.currentEventId, 'archery');
  assert.equal(intro.players.length, 2);
  assert.ok(intro.phaseTimer > 2.5);

  await app.close();
});

test('HTTP server serves Three.js vendor bundle, UI assets, and live WebSocket 10-sport room', async () => {
  const app = createAppServer();
  await new Promise((resolve) => app.httpServer.listen(0, '127.0.0.1', resolve));
  const addr = app.httpServer.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  for (const asset of ['/', '/styles.css', '/js/client.js', '/js/renderer.js', '/js/sportAssets.js', '/js/stadiumAssets.js', '/js/athleteRig.js', '/js/shaders.js', '/js/vfx.js', '/js/qte.js', '/vendor/three.module.min.js', '/shared/constants.js', '/shared/physics.js']) {
    const res = await fetch(`${baseUrl}${asset}`);
    assert.equal(res.status, 200, `Expected 200 for ${asset}`);
  }

  const wsUrl = `ws://127.0.0.1:${addr.port}`;
  const messages = [];
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timeout = setTimeout(() => reject(new Error('WS timeout')), 3000);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      messages.push(msg);
      if (msg.type === 'welcome') {
        ws.send(JSON.stringify({ type: 'create_room', name: 'Tester', country: 'BRA', mode: '2v2', playlist: 'decathlon' }));
      } else if (msg.type === 'state' && msg.phase === 'lobby') {
        ws.send(JSON.stringify({ type: 'start_match' }));
      } else if (msg.type === 'state' && msg.phase === 'intro') {
        clearTimeout(timeout);
        ws.close();
        resolve();
      }
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });

  const intro = messages.find((m) => m.type === 'state' && m.phase === 'intro');
  assert.ok(intro);
  assert.equal(intro.players.length, 4);
  assert.equal(intro.eventCount, 10);

  await app.close();
});

test('Audit regressions: missed beats, hurdle feedback, LJ guard, Shot Put physics, Tennis/BB feedback, Rookie AI & rematch', () => {
  assert.equal(DIFFICULTIES.rookie.reactionChance, 0);
  assert.ok(DIFFICULTIES.rookie.perfMult < 0.85);

  // Sprint missed beat tracking
  const sp = new GameRoom({ code: 'MISS', hostId: 'p1', mode: '1v1', playlist: 'sprint', difficulty: 'rookie' });
  sp.addPlayer({ id: 'p1', name: 'Runner', countryCode: 'BRA' });
  sp.startMatch();
  for (let i = 0; i < 95; i++) sp.tick(0.05);
  sp.handleMessage('p1', { type: 'sprint_tap', foot: 'L' });
  sp.handleMessage('p1', { type: 'sprint_tap', foot: 'R' });
  sp.handleMessage('p1', { type: 'sprint_tap', foot: 'R' });
  assert.ok(sp.players.get('p1').ev.missedBeatAt > 0);
  assert.equal(sp.players.get('p1').ev.missedBeatFoot, 'R');

  // Hurdles distinct clear vs clip feedback
  const hd = new GameRoom({ code: 'HFBK', hostId: 'p1', mode: '1v1', playlist: 'hurdles' });
  hd.addPlayer({ id: 'p1', name: 'Hurdler', countryCode: 'KEN' });
  hd.startMatch();
  for (let i = 0; i < 95; i++) hd.tick(0.05);
  const hp = hd.players.get('p1');
  hp.ev.dist = 18.0;
  hp.ev.y = 0.1;
  hd.tick(0.05);
  assert.equal(hp.ev.lastHurdleResult.ok, false);
  hp.ev.stumbleTimer = 0;
  hp.ev.dist = 36.8;
  hp.ev.nextHurdleIdx = 1;
  hd.tick(0.05);
  assert.equal(hp.ev.lastHurdleResult.ok, true);

  // Long Jump early-jump guard (no wasted 0m attempt!) & phaseTimer sync
  const lj = new GameRoom({ code: 'LJGD', hostId: 'p1', mode: '1v1', playlist: 'longjump' });
  lj.addPlayer({ id: 'p1', name: 'Jumper', countryCode: 'USA' });
  lj.startMatch();
  for (let i = 0; i < 65; i++) lj.tick(0.05);
  const lp = lj.players.get('p1');
  lp.ev.dist = 2.0;
  lj.handleMessage('p1', { type: 'jump_press' });
  assert.equal(lp.ev.stage, 'run');
  assert.ok(lp.ev.tooEarlyAt > 0);
  assert.ok(Math.abs(lj.phaseTimer - lj.arena.attemptTimer) < 0.01);

  // Shot Put physics-matching distance & explicit foul flag
  const sh = new GameRoom({ code: 'SHOT', hostId: 'p1', mode: '1v1', playlist: 'shotput' });
  sh.addPlayer({ id: 'p1', name: 'Putter', countryCode: 'IND' });
  sh.startMatch();
  for (let i = 0; i < 65; i++) sh.tick(0.05);
  const shp = sh.players.get('p1');
  shp.ev.power = 5; // too weak -> foul
  sh.handleMessage('p1', { type: 'shot_release' });
  sh.handleMessage('p1', { type: 'shot_release', angle: 45 });
  assert.equal(shp.ev.fouled, true);
  assert.equal(shp.ev.releaseGrade, 'FOUL');
  assert.equal(shp.ev.currentDistance, 0);

  // Javelin foul flag & releaseGrade
  const jv = new GameRoom({ code: 'JVFL', hostId: 'p1', mode: '1v1', playlist: 'javelin' });
  jv.addPlayer({ id: 'p1', name: 'Thrower', countryCode: 'IND' });
  jv.startMatch();
  for (let i = 0; i < 65; i++) jv.tick(0.05);
  const jvp = jv.players.get('p1');
  jvp.ev.stage = 'angle';
  jvp.ev.dist = 22.4;
  jv.handleMessage('p1', { type: 'throw_action', angle: 36 });
  assert.equal(jvp.ev.fouled, true);
  assert.equal(jvp.ev.releaseGrade, 'FOUL');

  // Lawn Tennis explicit timing feedback + Q surge button works at 50%
  const tn = new GameRoom({ code: 'TNTM', hostId: 'p1', mode: '1v1', playlist: 'tennis' });
  tn.addPlayer({ id: 'p1', name: 'Ace', countryCode: 'GBR' });
  tn.startMatch();
  for (let i = 0; i < 65; i++) tn.tick(0.05);
  const tp = tn.players.get('p1');
  tp.ev.ballDir = 1;
  tp.ev.ballZ = 0.25;
  tn.handleMessage('p1', { type: 'tennis_swing', x: 0 });
  assert.equal(tp.ev.lastHitText, 'EARLY!');
  tp.ev.ballZ = 0.9;
  tp.ev.ballX = 0.9;
  tn.handleMessage('p1', { type: 'tennis_swing', x: -0.9 });
  assert.equal(tp.ev.lastHitText, 'OUT OF REACH!');
  tp.adrenaline = 55;
  tp.ev.ballX = 0.0;
  tn.handleMessage('p1', { type: 'qte_start', x: 0.0 });
  assert.equal(tp.ev.shotKind, 'smash');

  // Basketball explicit swish/rim/airball feedback
  const bb = new GameRoom({ code: 'BBFB', hostId: 'p1', mode: '1v1', playlist: 'basketball' });
  bb.addPlayer({ id: 'p1', name: 'Shooter', countryCode: 'USA' });
  bb.startMatch();
  for (let i = 0; i < 65; i++) bb.tick(0.05);
  const bp = bb.players.get('p1');
  bb.handleMessage('p1', { type: 'bball_shoot', power: bp.ev.sweetSpot, aimX: 0 });
  assert.equal(bp.ev.lastShotResult, 'SWISH');
  bp.ev.inFlight = false;
  bb.handleMessage('p1', { type: 'bball_shoot', power: 0.15, aimX: 0.65 });
  assert.equal(bp.ev.lastShotResult, 'AIRBALL');

  // player_update preserves updated name across reconnect
  const rc = new GameRoom({ code: 'NAME', hostId: 'p1', mode: '1v1', playlist: 'sprint' });
  const rcp = rc.addPlayer({ id: 'p1', name: 'Old', countryCode: 'BRA' });
  rc.handleMessage('p1', { type: 'player_update', name: 'NewHero' });
  rc.startMatch();
  rc.markDisconnected('p1');
  const back = rc.reconnectPlayer(rcp.reconnectToken, null, 'p1-b');
  assert.equal(back.name, 'NewHero');

  // Full 10-sport run reaches podium + clean rematch resets everything
  const full = new GameRoom({ code: 'FULL', hostId: 'p1', mode: '1v1', playlist: 'decathlon' });
  full.addPlayer({ id: 'p1', name: 'Deca1', countryCode: 'BRA' });
  full.addPlayer({ id: 'p2', name: 'Deca2', countryCode: 'USA' });
  full.startMatch();
  let guard = 0;
  while (full.phase !== 'podium' && guard < 12000) {
    full.tick(0.05);
    guard++;
  }
  assert.equal(full.phase, 'podium', 'Expected 10-sport run to reach podium');
  assert.equal(full.eventHistory.length, 10);
  const p1Before = full.players.get('p1').totalMatchPoints;
  assert.ok(p1Before > 0);
  // Rematch
  full.handleMessage('p1', { type: 'start_match' });
  assert.equal(full.phase, 'intro');
  assert.equal(full.eventIndex, 0);
  assert.equal(full.teamScores.alpha, 0);
  assert.equal(full.teamScores.bravo, 0);
  assert.equal(full.eventHistory.length, 0);
  assert.equal(full.boostFeed.length, 0);
  assert.equal(full.players.get('p1').totalMatchPoints, 0);
  assert.equal(full.players.get('p1').adrenaline, 0);
});

test('Same-room rematch & lobby round-trip produce unique matchId, guard double rematch, and label FOUL/DNF + teamDelta', () => {
  const room = new GameRoom({ code: 'RMID', hostId: 'p1', mode: '1v1', playlist: 'sprint', difficulty: 'rookie' });
  room.addPlayer({ id: 'p1', name: 'Runner', countryCode: 'BRA' });
  room.startMatch();
  const id1 = room.matchId;
  assert.equal(id1, 'RMID-1');
  assert.equal(room.buildSnapshot('p1').matchId, 'RMID-1');

  // Double start_match while in intro must NOT start another round or increment matchSeq
  room.handleMessage('p1', { type: 'start_match' });
  assert.equal(room.matchSeq, 1);
  assert.equal(room.matchId, 'RMID-1');

  // Run out the Sprint clock without tapping so p1 records DNF
  let guard = 0;
  while (room.phase !== 'event_summary' && guard < 1000) {
    room.tick(0.05);
    guard++;
  }
  assert.equal(room.phase, 'event_summary');
  const hist1 = room.eventHistory[0];
  assert.equal(hist1.matchId, 'RMID-1');
  assert.ok(hist1.teamDelta && typeof hist1.teamDelta.alpha === 'number' && typeof hist1.teamDelta.bravo === 'number');
  assert.equal(hist1.teamScoresAfter.alpha, room.teamScores.alpha);
  assert.equal(hist1.teamScoresAfter.bravo, room.teamScores.bravo);
  const p1Row = hist1.rows.find((r) => r.playerId === 'p1');
  assert.equal(p1Row.unfinished, true);
  assert.ok(p1Row.stat.startsWith('DNF ('));

  // Advance to podium
  while (room.phase !== 'podium' && guard < 1200) {
    room.tick(0.05);
    guard++;
  }
  assert.equal(room.phase, 'podium');

  // Same-room rematch increments matchId cleanly even when double-sent
  room.handleMessage('p1', { type: 'start_match' });
  room.handleMessage('p1', { type: 'start_match' });
  assert.equal(room.matchSeq, 2);
  assert.equal(room.matchId, 'RMID-2');
  assert.equal(room.eventHistory.length, 0);
  assert.equal(room.teamScores.alpha, 0);
  assert.equal(room.teamScores.bravo, 0);

  // Back to lobby clears matchId, next match increments to -3 (no collision!)
  room.resetToLobby();
  assert.equal(room.matchId, '');
  room.startMatch();
  assert.equal(room.matchId, 'RMID-3');

  // Long Jump foul reports fouled=true and explicit FOUL (0.00m)
  const lj = new GameRoom({ code: 'LJFL', hostId: 'p1', mode: '1v1', playlist: 'longjump' });
  lj.addPlayer({ id: 'p1', name: 'Fouler', countryCode: 'USA' });
  lj.startMatch();
  for (let i = 0; i < 65; i++) lj.tick(0.05);
  const ljp = lj.players.get('p1');
  // Force foul on attempt 1
  ljp.ev.dist = 24.9;
  lj.handleMessage('p1', { type: 'jump_press' });
  assert.equal(ljp.ev.fouled, true);
  // Advance to attempt 2 and force foul again
  let g2 = 0;
  while (lj.arena.attempt < 2 && g2 < 500) {
    lj.tick(0.05);
    g2++;
  }
  ljp.ev.dist = 24.9;
  lj.handleMessage('p1', { type: 'jump_press' });
  while (lj.phase !== 'event_summary' && g2 < 900) {
    lj.tick(0.05);
    g2++;
  }
  assert.equal(lj.phase, 'event_summary');
  const ljRow = lj.eventHistory[0].rows.find((r) => r.playerId === 'p1');
  assert.equal(ljRow.fouled, true);
  assert.equal(ljRow.stat, 'FOUL (0.00m)');
});

test('Release assets, /net-config.js, CORS headers, cleared audio files, and static Pages build', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const os = await import('node:os');
  const { buildPagesDist } = await import('../scripts/build-pages.mjs');

  // Verify every clip referenced in public/js/audio.js exists on disk & no uncleared source remains
  const audioJs = fs.readFileSync('public/js/audio.js', 'utf8');
  assert.ok(!/premierecopilot/i.test(audioJs), 'audio.js must not reference premierecopilot');
  const matches = [...audioJs.matchAll(/:\s*'([^']+\.mp3)'/g)].map((m) => m[1]);
  assert.equal(matches.length, 19);

  const app = createAppServer({ allowedOrigins: 'https://track-and-field.pages.dev' });
  await new Promise((resolve) => app.httpServer.listen(0, '127.0.0.1', resolve));
  const addr = app.httpServer.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const health = await fetch(`${baseUrl}/api/health`, { headers: { Origin: 'https://track-and-field.pages.dev' } });
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('access-control-allow-origin'), 'https://track-and-field.pages.dev');
  const hJson = await health.json();
  assert.equal(hJson.game, 'track-and-field');

  const netCfg = await fetch(`${baseUrl}/net-config.js`);
  assert.equal(netCfg.status, 200);

  for (const fname of matches) {
    const res = await fetch(`${baseUrl}/assets/audio/${encodeURIComponent(fname)}`);
    assert.equal(res.status, 200, `Expected 200 for cleared audio ${fname}`);
  }
  await app.close();

  // Verify static Cloudflare Pages build emits browser bundle ONLY with configured HTTPS/WSS backend
  const tmpDist = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-dist-'));
  try {
    buildPagesDist(tmpDist, 'https://tf-backend.onrender.com');
    assert.ok(fs.existsSync(path.join(tmpDist, 'index.html')));
    assert.ok(fs.existsSync(path.join(tmpDist, 'shared', 'constants.js')));
    assert.ok(!fs.existsSync(path.join(tmpDist, 'server.js')));
    assert.ok(!fs.existsSync(path.join(tmpDist, 'server')));
    const writtenCfg = fs.readFileSync(path.join(tmpDist, 'net-config.js'), 'utf8');
    assert.ok(writtenCfg.includes('https://tf-backend.onrender.com'));
    assert.ok(writtenCfg.includes('wss://tf-backend.onrender.com'));
  } finally {
    fs.rmSync(tmpDist, { recursive: true, force: true });
  }
});
