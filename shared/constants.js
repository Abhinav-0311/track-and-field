export const SERVER_TICK_HZ = 20;
export const SNAPSHOT_INTERVAL_MS = 50;

export const MODES = {
  '1v1': { id: '1v1', label: '1v1 Duel', teamSize: 1, maxPlayers: 2 },
  '2v2': { id: '2v2', label: '2v2 Squads', teamSize: 2, maxPlayers: 4 },
};

export const DIFFICULTIES = {
  rookie: {
    id: 'rookie',
    label: 'Rookie (Fair)',
    tapMin: 0.34,
    tapJitter: 0.16,
    reactionChance: 0.0,
    perfMult: 0.78,
    ttTrack: 3.1,
    ttMissChance: 0.48,
    shootDelay: 2.05,
    shootErr: 0.42,
    qteChance: 0.08,
    qteMax: 85,
  },
  pro: {
    id: 'pro',
    label: 'Pro',
    tapMin: 0.185,
    tapJitter: 0.085,
    reactionChance: 0.45,
    perfMult: 0.94,
    ttTrack: 5.8,
    ttMissChance: 0.18,
    shootDelay: 1.25,
    shootErr: 0.22,
    qteChance: 0.65,
    qteMax: 140,
  },
  champion: {
    id: 'champion',
    label: 'Champion',
    tapMin: 0.115,
    tapJitter: 0.055,
    reactionChance: 0.85,
    perfMult: 1.04,
    ttTrack: 7.6,
    ttMissChance: 0.05,
    shootDelay: 0.92,
    shootErr: 0.13,
    qteChance: 1.0,
    qteMax: 185,
  },
};

export const TEAMS = {
  alpha: {
    id: 'alpha',
    name: 'Team Alpha',
    short: 'ALPHA',
    color: '#00C853',
    accent: '#EA580C',
    glow: 'rgba(0, 200, 83, 0.35)',
  },
  bravo: {
    id: 'bravo',
    name: 'Team Bravo',
    short: 'BRAVO',
    color: '#00B0FF',
    accent: '#FFDF00',
    glow: 'rgba(0, 176, 255, 0.35)',
  },
};

export const EVENTS = [
  {
    id: 'sprint',
    name: '100m Sprint',
    short: '100M',
    icon: '⚡',
    category: 'Track',
    subtitle: 'Alternate L/R strides fast • Nitro Surge QTE',
    qteType: 'tap_swipe',
    durationSec: 16,
  },
  {
    id: 'hurdles',
    name: '110m Hurdles',
    short: 'HURDLES',
    icon: '🚧',
    category: 'Track',
    subtitle: 'Sprint rhythm + timed leaps over 5 hurdles',
    qteType: 'timing_bar',
    durationSec: 18,
  },
  {
    id: 'longjump',
    name: 'Long Jump',
    short: 'LONG JMP',
    icon: '🦘',
    category: 'Field',
    subtitle: 'Charge runway speed + takeoff at the board',
    qteType: 'tap_swipe',
    durationSec: 16,
  },
  {
    id: 'javelin',
    name: 'Javelin Throw',
    short: 'JAVELIN',
    icon: '🔱',
    category: 'Throw',
    subtitle: 'Run-up power + 36° launch angle + wind',
    qteType: 'tap_swipe',
    durationSec: 16,
  },
  {
    id: 'shotput',
    name: 'Shot Put',
    short: 'SHOT PUT',
    icon: '☄️',
    category: 'Throw',
    subtitle: 'Spin-tap power + 45° golden arc release',
    qteType: 'tap_swipe',
    durationSec: 16,
  },
  {
    id: 'archery',
    name: 'Archery',
    short: 'ARCHERY',
    icon: '🏹',
    category: 'Range',
    subtitle: 'First-person 3D bow • Compensate wind + sway',
    qteType: 'timing_bar',
    durationSec: 22,
  },
  {
    id: 'skeet',
    name: 'Skeet Shooting',
    short: 'SKEET',
    icon: '🎯',
    category: 'Range',
    subtitle: 'Track & shatter flying clays • Deadeye Frenzy',
    qteType: 'timing_swipe',
    durationSec: 20,
  },
  {
    id: 'tennis',
    name: 'Lawn Tennis',
    short: 'TENNIS',
    icon: '🎾',
    category: 'Court',
    subtitle: 'Rally forehands • Q Smash • E Drop Shot',
    qteType: 'timing_swipe',
    durationSec: 24,
  },
  {
    id: 'basketball',
    name: 'Basketball 3PT',
    short: 'HOOPS',
    icon: '🏀',
    category: 'Court',
    subtitle: 'Hold/flick sweet-spot arc shots • On Fire QTE',
    qteType: 'timing_bar',
    durationSec: 20,
  },
  {
    id: 'swimming',
    name: '100m Swimming',
    short: 'SWIM 100M',
    icon: '🏊',
    category: 'Aquatics',
    subtitle: 'Alternate strokes + 50m wall Flip-Turn QTE',
    qteType: 'tap_swipe',
    durationSec: 19,
  },
];

export const PLAYLISTS = {
  decathlon: {
    id: 'decathlon',
    label: '10-Sport Olympic Run (~3 min)',
    events: [
      'sprint',
      'hurdles',
      'longjump',
      'javelin',
      'shotput',
      'archery',
      'skeet',
      'tennis',
      'basketball',
      'swimming',
    ],
  },
  medley: {
    id: 'medley',
    label: '4-Sport Arena Classics',
    events: ['sprint', 'archery', 'tennis', 'basketball'],
  },
  track: {
    id: 'track',
    label: 'Track & Aquatics Pack',
    events: ['sprint', 'hurdles', 'swimming'],
  },
  courts: {
    id: 'courts',
    label: 'Courts & Range Pack',
    events: ['archery', 'skeet', 'tennis', 'basketball'],
  },
  sprint: { id: 'sprint', label: 'Single: 100m Sprint', events: ['sprint'] },
  hurdles: { id: 'hurdles', label: 'Single: 110m Hurdles', events: ['hurdles'] },
  longjump: { id: 'longjump', label: 'Single: Long Jump', events: ['longjump'] },
  javelin: { id: 'javelin', label: 'Single: Javelin Throw', events: ['javelin'] },
  shotput: { id: 'shotput', label: 'Single: Shot Put', events: ['shotput'] },
  archery: { id: 'archery', label: 'Single: Archery', events: ['archery'] },
  skeet: { id: 'skeet', label: 'Single: Skeet Shooting', events: ['skeet'] },
  tennis: { id: 'tennis', label: 'Single: Lawn Tennis', events: ['tennis'] },
  basketball: { id: 'basketball', label: 'Single: Basketball 3PT', events: ['basketball'] },
  swimming: { id: 'swimming', label: 'Single: 100m Swimming', events: ['swimming'] },
};

export const COUNTRIES = [
  { code: 'BRA', name: 'Brazil', flag: '🇧🇷', jersey: '#009c3b', trim: '#ffdf00', skin: '#d99b66', hair: '#271c15' },
  { code: 'USA', name: 'USA', flag: '🇺🇸', jersey: '#1565c0', trim: '#ef5350', skin: '#f3c6a5', hair: '#4a3525' },
  { code: 'IND', name: 'India', flag: '🇮🇳', jersey: '#ff8f00', trim: '#1e88e5', skin: '#c68642', hair: '#18181b' },
  { code: 'JAM', name: 'Jamaica', flag: '🇯🇲', jersey: '#ffd600', trim: '#00a84f', skin: '#7c4b2b', hair: '#18181b' },
  { code: 'GBR', name: 'Great Britain', flag: '🇬🇧', jersey: '#0d47a1', trim: '#ffffff', skin: '#f5cfa0', hair: '#78350f' },
  { code: 'JPN', name: 'Japan', flag: '🇯🇵', jersey: '#e53935', trim: '#ffffff', skin: '#f2cba4', hair: '#111827' },
  { code: 'FRA', name: 'France', flag: '🇫🇷', jersey: '#1e88e5', trim: '#ef5350', skin: '#e8b996', hair: '#3b281c' },
  { code: 'KEN', name: 'Kenya', flag: '🇰🇪', jersey: '#c62828', trim: '#00c853', skin: '#6b3e26', hair: '#111827' },
];

export const QTE_RATINGS = {
  weak: { id: 'weak', label: 'GOOD', mult: 1.12, color: '#38bdf8' },
  good: { id: 'good', label: 'GREAT', mult: 1.32, color: '#22c55e' },
  great: { id: 'great', label: 'AMAZING!', mult: 1.58, color: '#f59e0b' },
  unstoppable: { id: 'unstoppable', label: 'UNSTOPPABLE!', mult: 1.9, color: '#ea580c' },
};

export const EVENT_TEAM_POINTS = {
  win: 10,
  draw: 6,
  loss: 4,
};

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function rateQteScore(score) {
  if (score >= 165) return QTE_RATINGS.unstoppable;
  if (score >= 120) return QTE_RATINGS.great;
  if (score >= 75) return QTE_RATINGS.good;
  return QTE_RATINGS.weak;
}
