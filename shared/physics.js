export const GRAVITY = 9.81;
export const JUMP_GRAVITY = 18.5;
export const ATHLETE_RADIUS = 0.48;
export const HURDLE_HEIGHT = 0.98;
export const HURDLE_HALF_DEPTH = 0.22;

/**
 * Step a parabolic projectile under gravity, wind, and optional drag.
 */
export function stepProjectile(body, dt, { gravity = GRAVITY, windX = 0, drag = 0.02 } = {}) {
  const ax = windX - drag * body.vx;
  const ay = -gravity - drag * body.vy;
  body.vx += ax * dt;
  body.vy += ay * dt;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  if (typeof body.pitch === 'number') {
    body.pitch = Math.atan2(body.vy, Math.max(0.01, body.vx));
  }
}

/**
 * Check 1D+height clearance against an Olympic hurdle.
 * Returns true if the athlete collides with the hurdle crossbar.
 */
export function checkHurdleCollision(athleteX, athleteY, hurdleX, hurdleHeight = HURDLE_HEIGHT) {
  const dx = Math.abs(athleteX - hurdleX);
  if (dx > ATHLETE_RADIUS + HURDLE_HALF_DEPTH) return false;
  // Needs knees/feet high enough to clear the crossbar
  return athleteY < hurdleHeight - 0.14;
}

/**
 * Resolve horizontal/lateral capsule collisions between athletes in adjacent lanes.
 * Returns array of collision pairs [{ a, b, x, z }] for VFX/bump feedback.
 */
export function resolveAthleteCollisions(players, minDist = ATHLETE_RADIUS * 2.1, laneWidth = 1.65) {
  const contacts = [];
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      if (!a.ev || !b.ev || a.ev.finished || b.ev.finished) continue;
      const dx = (b.ev.dist || 0) - (a.ev.dist || 0);
      const dz = (b.ev.laneOffset || 0) + (b.ev.lane - a.ev.lane) * laneWidth - (a.ev.laneOffset || 0);
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < minDist) {
        const overlap = (minDist - d) * 0.5;
        const nx = dx / d;
        a.ev.dist = Math.max(0, (a.ev.dist || 0) - nx * overlap * 0.35);
        b.ev.dist = Math.max(0, (b.ev.dist || 0) + nx * overlap * 0.35);
        // Minor momentum transfer on shoulder bump
        const avg = ((a.ev.speed || 0) + (b.ev.speed || 0)) * 0.5;
        a.ev.speed = (a.ev.speed || 0) * 0.8 + avg * 0.2;
        b.ev.speed = (b.ev.speed || 0) * 0.8 + avg * 0.2;
        contacts.push({ a: a.id, b: b.id, x: ((a.ev.dist || 0) + (b.ev.dist || 0)) * 0.5 });
      }
    }
  }
  return contacts;
}

/**
 * Compute drafting slipstream multiplier (0.14 = 14% less drag) when trailing a rival closely.
 */
export function computeDraftingFactor(player, allPlayers) {
  const myDist = player.ev?.dist || 0;
  for (const other of allPlayers) {
    if (other.id === player.id || !other.ev) continue;
    const gap = (other.ev.dist || 0) - myDist;
    if (gap > 0.9 && gap < 3.8 && Math.abs((other.ev.lane || 0) - (player.ev.lane || 0)) <= 1) {
      return 0.82; // 18% less aerodynamic drag
    }
  }
  return 1.0;
}
