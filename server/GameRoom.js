import {
  COUNTRIES,
  DIFFICULTIES,
  EVENTS,
  EVENT_TEAM_POINTS,
  MODES,
  PLAYLISTS,
  SERVER_TICK_HZ,
  TEAMS,
  clamp,
  rateQteScore,
} from '../shared/constants.js';
import {
  GRAVITY,
  JUMP_GRAVITY,
  checkHurdleCollision,
  computeDraftingFactor,
  resolveAthleteCollisions,
  stepProjectile,
} from '../shared/physics.js';

const BOT_NAMES = ['Lucas', 'Sofia', 'Mateo', 'Chloe', 'Ravi', 'Kofi', 'Yuki', 'Elena'];
const HURDLE_POSITIONS = [18, 36, 54, 72, 90];

export class GameRoom {
  constructor({ code, hostId, mode = '1v1', playlist = 'decathlon', isPublic = false, difficulty = 'rookie' }) {
    this.code = code;
    this.hostId = hostId;
    this.mode = MODES[mode] ? mode : '1v1';
    this.playlistId = PLAYLISTS[playlist] ? playlist : 'decathlon';
    this.difficulty = DIFFICULTIES[difficulty] ? difficulty : 'rookie';
    this.isPublic = Boolean(isPublic);
    this.fillBots = true;

    this.players = new Map();
    this.clients = new Map();
    this.phase = 'lobby'; // lobby | intro | active | event_summary | podium
    this.eventQueue = [...PLAYLISTS[this.playlistId].events];
    this.eventIndex = 0;
    this.currentEventId = this.eventQueue[0];

    this.phaseTimer = 0;
    this.eventElapsed = 0;
    this.teamScores = { alpha: 0, bravo: 0 };
    this.eventHistory = [];
    this.boostFeed = []; // recent boost / squad-assist banners
    this.matchSeq = 0;
    this.matchId = '';
    this.createdAt = Date.now();
    this.lastActivityAt = Date.now();

    this.arena = {};
    this._tickInterval = null;
    this._botSeq = 0;
    this._clientAliases = new Map();
    this._disconnectTimers = new Map();
  }

  get botCfg() {
    return DIFFICULTIES[this.difficulty] || DIFFICULTIES.rookie;
  }

  get maxPlayers() {
    return MODES[this.mode].maxPlayers;
  }

  get teamSize() {
    return MODES[this.mode].teamSize;
  }

  startLoop() {
    if (this._tickInterval) return;
    const dt = 1 / SERVER_TICK_HZ;
    this._tickInterval = setInterval(() => this.tick(dt), 1000 / SERVER_TICK_HZ);
  }

  stopLoop() {
    if (this._tickInterval) {
      clearInterval(this._tickInterval);
      this._tickInterval = null;
    }
  }

  humanCount() {
    let count = 0;
    for (const p of this.players.values()) {
      if (!p.isBot && p.connected) count++;
    }
    return count;
  }

  addPlayer({ id, name, countryCode, ws }) {
    this.lastActivityAt = Date.now();
    const existing = this.players.get(id);
    if (existing) {
      existing.connected = true;
      if (ws) this.clients.set(id, ws);
      this.broadcastState();
      return existing;
    }

    if (this.players.size >= this.maxPlayers) {
      const botToEvict = [...this.players.values()].find((p) => p.isBot);
      if (botToEvict && this.phase === 'lobby') {
        this.players.delete(botToEvict.id);
      } else {
        return null;
      }
    }

    const team = this._pickBalancedTeam();
    const country = COUNTRIES.find((c) => c.code === countryCode) || COUNTRIES[this.players.size % COUNTRIES.length];
    const cleanName = String(name || 'Athlete').trim().slice(0, 16) || 'Athlete';

    const player = {
      id,
      name: cleanName,
      baseName: cleanName,
      reconnectToken: Math.random().toString(36).slice(2) + Date.now().toString(36),
      country: country.code,
      team,
      isBot: false,
      ready: false,
      connected: true,
      adrenaline: 0,
      combo: 0,
      qteActive: false,
      qteStartedAt: 0,
      qteResult: null,
      squadBoostTimer: 0,
      totalMatchPoints: 0,
      medals: { gold: 0, silver: 0, bronze: 0 },
      ev: {},
    };

    this.players.set(id, player);
    if (ws) this.clients.set(id, ws);
    if (!this.hostId || !this.players.has(this.hostId)) {
      this.hostId = id;
    }
    this.broadcastState();
    return player;
  }

  resolveClientId(clientId) {
    return this._clientAliases.get(clientId) || clientId;
  }

  markDisconnected(playerId, onExpire) {
    const p = this.players.get(playerId);
    if (!p) return;
    this.clients.delete(playerId);
    p.connected = false;
    p.isBot = true;
    p.name = `${p.baseName || p.name} (AI)`;
    if (this._disconnectTimers.has(playerId)) clearTimeout(this._disconnectTimers.get(playerId));
    const timer = setTimeout(() => {
      this._disconnectTimers.delete(playerId);
      if (onExpire && !p.connected) onExpire();
    }, 25000);
    if (typeof timer.unref === 'function') timer.unref();
    this._disconnectTimers.set(playerId, timer);
    this.broadcastState();
  }

  reconnectPlayer(reconnectToken, ws, newClientId) {
    const p = [...this.players.values()].find((pl) => pl.reconnectToken && pl.reconnectToken === reconnectToken);
    if (!p) return null;
    if (this._disconnectTimers.has(p.id)) {
      clearTimeout(this._disconnectTimers.get(p.id));
      this._disconnectTimers.delete(p.id);
    }
    p.connected = true;
    p.isBot = false;
    p.name = p.baseName || p.name.replace(/\s+\(AI\)$/, '');
    if (ws) this.clients.set(p.id, ws);
    if (newClientId && newClientId !== p.id) this._clientAliases.set(newClientId, p.id);
    this.lastActivityAt = Date.now();
    this.broadcastState();
    return p;
  }

  removePlayer(id) {
    if (this._disconnectTimers.has(id)) {
      clearTimeout(this._disconnectTimers.get(id));
      this._disconnectTimers.delete(id);
    }
    this.clients.delete(id);
    const p = this.players.get(id);
    if (!p) return;

    if (this.phase === 'lobby') {
      this.players.delete(id);
    } else {
      p.connected = false;
      p.isBot = true;
      p.name = `${p.baseName || p.name} (AI)`;
    }

    if (this.hostId === id) {
      const nextHuman = [...this.players.values()].find((pl) => !pl.isBot && pl.connected);
      this.hostId = nextHuman ? nextHuman.id : null;
    }
    this.broadcastState();
  }

  _pickBalancedTeam() {
    let alphaCount = 0;
    let bravoCount = 0;
    for (const p of this.players.values()) {
      if (p.team === 'alpha') alphaCount++;
      else bravoCount++;
    }
    return alphaCount <= bravoCount ? 'alpha' : 'bravo';
  }

  handleMessage(playerId, msg) {
    this.lastActivityAt = Date.now();
    const player = this.players.get(playerId);
    if (!player) return;

    switch (msg.type) {
      case 'lobby_config': {
        if (playerId !== this.hostId || this.phase !== 'lobby') return;
        if (msg.mode && MODES[msg.mode]) {
          this.mode = msg.mode;
          this._trimExcessPlayers();
        }
        if (msg.playlist && PLAYLISTS[msg.playlist]) {
          this.playlistId = msg.playlist;
          this.eventQueue = [...PLAYLISTS[this.playlistId].events];
        }
        if (typeof msg.fillBots === 'boolean') this.fillBots = msg.fillBots;
        if (typeof msg.isPublic === 'boolean') this.isPublic = msg.isPublic;
        if (msg.difficulty && DIFFICULTIES[msg.difficulty]) this.difficulty = msg.difficulty;
        this.broadcastState();
        break;
      }

      case 'player_update': {
        if (this.phase !== 'lobby') return;
        if (msg.team === 'alpha' || msg.team === 'bravo') {
          const teamCount = [...this.players.values()].filter((p) => p.team === msg.team && p.id !== playerId).length;
          if (teamCount < this.teamSize) player.team = msg.team;
        }
        if (msg.country && COUNTRIES.some((c) => c.code === msg.country)) player.country = msg.country;
        if (typeof msg.name === 'string') {
          const trimmed = msg.name.trim().slice(0, 16);
          if (trimmed) {
            player.name = trimmed;
            player.baseName = trimmed;
          }
        }
        if (typeof msg.ready === 'boolean') player.ready = msg.ready;
        this.broadcastState();
        break;
      }

      case 'start_match': {
        if (playerId !== this.hostId) return;
        if (this.phase !== 'lobby' && this.phase !== 'podium') return;
        this.startMatch();
        break;
      }

      case 'back_to_lobby': {
        if (playerId !== this.hostId) return;
        this.resetToLobby();
        break;
      }

      case 'qte_start': {
        if (this.phase !== 'active') return;
        if (this.currentEventId === 'tennis') {
          if (player.adrenaline < 50 || player.qteActive) return;
          this._handleTennisSpecial(player, 'smash', msg.x);
          return;
        }
        if (player.adrenaline < 100 || player.qteActive) return;
        if ((this.currentEventId === 'sprint' || this.currentEventId === 'hurdles' || this.currentEventId === 'swimming') && !this.arena.started) return;
        if (player.ev.finished) return;

        // Instant non-blocking surge during live races/courts so opponents NEVER outrun you during a popup!
        if (['sprint', 'hurdles', 'swimming', 'basketball'].includes(this.currentEventId)) {
          player.adrenaline = 0;
          this._applyQteResult(player, 172);
          return;
        }
        this._triggerQte(player, this.currentEventId);
        break;
      }

      case 'qte_result': {
        if (this.phase !== 'active' || !player.qteActive) return;
        this._applyQteResult(player, Number(msg.score) || 0);
        break;
      }

      case 'sprint_tap':
        this._handleUniversalTap(player, msg.foot);
        break;

      case 'jump_press':
        this._handleJumpPress(player);
        break;

      case 'throw_action':
        if (this.phase === 'active' && this.currentEventId === 'javelin') {
          this._handleJavelinAction(player, msg.angle);
        }
        break;

      case 'skeet_aim':
        if (this.phase === 'active' && this.currentEventId === 'skeet') {
          player.ev.aimX = clamp(Number(msg.x) || 0.5, 0.03, 0.97);
          player.ev.aimY = clamp(Number(msg.y) || 0.5, 0.05, 0.92);
        }
        break;

      case 'skeet_fire':
        if (this.phase === 'active' && this.currentEventId === 'skeet') {
          this._handleSkeetFire(player, msg.x, msg.y);
        }
        break;

      case 'archery_aim':
        if (this.phase === 'active' && this.currentEventId === 'archery') {
          player.ev.aimX = clamp(Number(msg.x) || 0, -1.25, 1.25);
          player.ev.aimY = clamp(Number(msg.y) || 0, -1.25, 1.25);
          if (typeof msg.drawing === 'boolean') player.ev.drawing = msg.drawing;
        }
        break;

      case 'archery_release':
        if (this.phase === 'active' && this.currentEventId === 'archery') {
          this._handleArcheryRelease(player, msg.x, msg.y, msg.draw);
        }
        break;

      case 'shot_tap':
        if (this.phase === 'active' && this.currentEventId === 'shotput') {
          this._handleShotTap(player);
        }
        break;

      case 'shot_release':
        if (this.phase === 'active' && this.currentEventId === 'shotput') {
          this._handleShotRelease(player, msg.angle);
        }
        break;

      case 'tennis_move':
        if (this.phase === 'active' && this.currentEventId === 'tennis') {
          player.ev.playerX = clamp(Number(msg.x) || 0, -1, 1);
        }
        break;

      case 'tennis_swing':
        if (this.phase === 'active' && this.currentEventId === 'tennis') {
          this._handleTennisSwing(player, msg.x);
        }
        break;

      case 'tennis_special':
        if (this.phase === 'active' && this.currentEventId === 'tennis') {
          this._handleTennisSpecial(player, msg.kind === 'drop' ? 'drop' : 'smash', msg.x);
        }
        break;

      case 'bball_shoot':
        if (this.phase === 'active' && this.currentEventId === 'basketball') {
          this._handleBasketballShoot(player, msg.power, msg.aimX);
        }
        break;
    }
  }

  _triggerQte(player, eventId, contextLabel = null) {
    player.qteActive = true;
    player.qteStartedAt = this.eventElapsed;
    player.adrenaline = 0;
    const evMeta = EVENTS.find((e) => e.id === eventId);
    this.sendToPlayer(player.id, {
      type: 'qte_trigger',
      eventId,
      qteType: evMeta?.qteType || 'tap_swipe',
      contextLabel,
    });
  }

  _trimExcessPlayers() {
    while (this.players.size > this.maxPlayers) {
      const bot = [...this.players.values()].find((p) => p.isBot);
      if (bot) this.players.delete(bot.id);
      else break;
    }
    const alphas = [];
    const bravos = [];
    for (const p of this.players.values()) {
      if (p.team === 'alpha') alphas.push(p);
      else bravos.push(p);
    }
    while (alphas.length > this.teamSize && bravos.length < this.teamSize) {
      const p = alphas.pop();
      p.team = 'bravo';
      bravos.push(p);
    }
    while (bravos.length > this.teamSize && alphas.length < this.teamSize) {
      const p = bravos.pop();
      p.team = 'alpha';
      alphas.push(p);
    }
  }

  _populateBotsIfNeeded() {
    if (!this.fillBots) return;
    const usedCountries = new Set([...this.players.values()].map((p) => p.country));
    while (this.players.size < this.maxPlayers) {
      const team = this._pickBalancedTeam();
      const idx = ++this._botSeq;
      const country = COUNTRIES.find((c) => !usedCountries.has(c.code)) || COUNTRIES[idx % COUNTRIES.length];
      usedCountries.add(country.code);
      const botId = `bot_${idx}`;
      this.players.set(botId, {
        id: botId,
        name: `${BOT_NAMES[(idx - 1) % BOT_NAMES.length]} (AI)`,
        country: country.code,
        team,
        isBot: true,
        ready: true,
        connected: true,
        adrenaline: 0,
        combo: 0,
        qteActive: false,
        qteStartedAt: 0,
        qteResult: null,
        squadBoostTimer: 0,
        totalMatchPoints: 0,
        medals: { gold: 0, silver: 0, bronze: 0 },
        ev: {},
      });
    }
  }

  startMatch() {
    this._trimExcessPlayers();
    this._populateBotsIfNeeded();
    this.matchSeq += 1;
    this.matchId = `${this.code}-${this.matchSeq}`;
    this.eventQueue = [...PLAYLISTS[this.playlistId].events];
    this.eventIndex = 0;
    this.teamScores = { alpha: 0, bravo: 0 };
    this.eventHistory = [];
    this.boostFeed = [];

    for (const p of this.players.values()) {
      p.totalMatchPoints = 0;
      p.medals = { gold: 0, silver: 0, bronze: 0 };
    }
    this._beginEventIntro();
  }

  resetToLobby() {
    for (const [id, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(id);
      else {
        p.ready = false;
        p.adrenaline = 0;
        p.combo = 0;
        p.qteActive = false;
        p.qteResult = null;
        p.squadBoostTimer = 0;
        p.ev = {};
      }
    }
    this.phase = 'lobby';
    this.phaseTimer = 0;
    this.matchId = '';
    this.arena = {};
    this.boostFeed = [];
    this.broadcastState();
  }

  _beginEventIntro() {
    this.currentEventId = this.eventQueue[this.eventIndex];
    this.phase = 'intro';
    this.phaseTimer = 3.0;
    this.eventElapsed = 0;
    this.boostFeed = [];
    this._setupEventState(this.currentEventId);
    this.broadcastState();
  }

  _setupEventState(eventId) {
    for (const p of this.players.values()) {
      p.adrenaline = 0;
      p.combo = 0;
      p.qteActive = false;
      p.qteStartedAt = 0;
      p.qteResult = null;
      p.squadBoostTimer = 0;
      p.ev = {};
    }

    let lane = 0;
    if (eventId === 'sprint' || eventId === 'hurdles' || eventId === 'swimming') {
      this.arena = {
        started: false,
        finishOrder: [],
        hurdles: eventId === 'hurdles' ? [...HURDLE_POSITIONS] : [],
        hurdleStates: {},
        contacts: [],
      };
      for (const p of this.players.values()) {
        p.ev = {
          lane: lane++,
          laneOffset: 0,
          dist: 0,
          y: 0,
          vy: 0,
          speed: 0,
          lastFoot: null,
          taps: 0,
          finished: false,
          finishTime: null,
          surgeTimer: 0,
          surgeMult: 1,
          jumpTimer: 0,
          stumbleTimer: 0,
          clearedHurdles: 0,
          nextHurdleIdx: 0,
          drafting: false,
          flippedTurn: false,
          botNextTapAt: 1.35 + Math.random() * 0.15,
        };
      }
    } else if (eventId === 'longjump') {
      this.arena = {
        attempt: 1,
        maxAttempts: 2,
        attemptTimer: 16.0,
        attemptPause: 0,
        boardDist: 24,
      };
      for (const p of this.players.values()) {
        p.ev = {
          lane: lane++,
          stage: 'run',
          dist: 0,
          speed: 0,
          lastFoot: null,
          airTimer: 0,
          airDuration: 1.15,
          fouled: false,
          currentMark: 0,
          bestMark: 0,
          attempts: [],
          surgeMult: 1,
          botNextTapAt: 0.15,
          botTakeoffDist: 24 - (0.3 + Math.random() * 1.4),
        };
      }
    } else if (eventId === 'tennis') {
      this.arena = { rallies: 0 };
      for (const p of this.players.values()) {
        p.ev = {
          playerX: 0,
          oppX: 0,
          oppZ: 0.04,
          ballX: (Math.random() - 0.5) * 0.45,
          ballY: 1.55,
          ballZ: 0.08,
          ballVx: (Math.random() - 0.5) * 0.28,
          ballVy: 5.2,
          ballVz: 0.52,
          ballDir: 1,
          bounces: 0,
          shotKind: 'drive',
          swingTimer: 0,
          swingSide: 'fh',
          oppSwingTimer: 0,
          oppSwingSide: 'fh',
          score: 0,
          hits: 0,
          winners: 0,
          combo: 0,
          rally: 0,
          hyperTimer: 0,
          hyperMult: 1,
          waitTimer: 0,
          lastHitText: 'READY!',
          botSpecialCooldown: 1.6,
        };
      }
    } else if (eventId === 'basketball') {
      this.arena = { spots: [-4.5, 0, 4.5] };
      for (const p of this.players.values()) {
        p.ev = {
          spot: 1,
          score: 0,
          shots: 0,
          makes: 0,
          streak: 0,
          inFlight: false,
          flightTimer: 0,
          flightDuration: 0.95,
          shotPower: 0.67,
          sweetSpot: Number((0.42 + Math.random() * 0.40).toFixed(2)),
          shotAimX: 0,
          shotMade: false,
          shotSwish: false,
          fireTimer: 0,
          botShootTimer: 1.1 + Math.random() * 0.9,
        };
      }
    } else if (eventId === 'javelin') {
      this.arena = {
        attempt: 1,
        maxAttempts: 2,
        attemptTimer: 16.0,
        attemptPause: 0,
        windX: this._randomWind(3.5),
      };
      for (const p of this.players.values()) {
        p.ev = {
          lane: lane++,
          stage: 'run', // run | angle | flight | done
          dist: 0,
          speed: 0,
          lastFoot: null,
          angle: 36,
          anglePhase: Math.random() * Math.PI * 2,
          flightTimer: 0,
          flightDuration: 3.4,
          fouled: false,
          currentDistance: 0,
          bestDistance: 0,
          attempts: [],
          surgeMult: 1,
          titanActive: false,
          botNextTapAt: 0.14,
          botTargetDist: 17 + Math.random() * 4.0,
          botTargetAngle: 31 + Math.random() * 10,
        };
      }
    } else if (eventId === 'shotput') {
      this.arena = { attempt: 1, maxAttempts: 2, attemptTimer: 16.0, attemptPause: 0 };
      for (const p of this.players.values()) {
        p.ev = {
          lane: lane++,
          stage: 'tap',
          power: 0,
          lastFoot: null,
          angle: 45,
          anglePhase: Math.random() * Math.PI * 2,
          flightTimer: 0,
          flightDuration: 3.0,
          fouled: false,
          currentDistance: 0,
          bestDistance: 0,
          attempts: [],
          titanMult: 1,
          titanActive: false,
          botTapTimer: 0.14,
          botTargetPower: 76 + Math.random() * 20,
          botTargetAngle: 37 + Math.random() * 14,
        };
      }
    } else if (eventId === 'archery') {
      this.arena = {
        round: 1,
        maxRounds: 2,
        roundTimer: 10.0,
        roundCooldown: 0,
        windX: this._randomWind(4.2),
        windY: this._randomWind(2.0),
      };
      for (const p of this.players.values()) {
        p.ev = {
          aimX: 0,
          aimY: 0,
          drawing: false,
          arrowsLeftInRound: 3,
          arrows: [],
          score: 0,
          eagleArrows: 0,
          eagleMult: 1,
          botShootTimer: 1.2 + Math.random() * 1.0,
        };
      }
    } else if (eventId === 'skeet') {
      this.arena = { clays: [], nextClayId: 1, spawnTimer: 0.35, hitEffects: [] };
      for (const p of this.players.values()) {
        p.ev = {
          aimX: 0.5,
          aimY: 0.5,
          score: 0,
          hits: 0,
          shots: 0,
          combo: 0,
          cooldown: 0,
          frenzyTimer: 0,
          frenzyMult: 1,
          botThinkTimer: 0.35 + Math.random() * 0.3,
        };
      }
    }
  }

  _randomWind(maxMag) {
    return Number(((Math.random() * 2 - 1) * maxMag).toFixed(1));
  }

  tick(dt) {
    if (this.phase === 'lobby' || this.phase === 'podium') return;

    if (this.phase === 'intro') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'active';
        this.eventElapsed = 0;
        this.phaseTimer = EVENTS.find((e) => e.id === this.currentEventId)?.durationSec || 18;
      }
      this.broadcastState();
      return;
    }

    if (this.phase === 'event_summary') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.eventIndex++;
        if (this.eventIndex < this.eventQueue.length) {
          this._beginEventIntro();
        } else {
          this.phase = 'podium';
          this.broadcastState();
        }
      }
      return;
    }

    if (this.phase === 'active') {
      this.eventElapsed += dt;
      this.phaseTimer -= dt;

      // Update Squad Assist timers & Boost Feed TTLs
      for (const p of this.players.values()) {
        p.squadBoostTimer = Math.max(0, p.squadBoostTimer - dt);
        if (p.qteActive && this.eventElapsed - p.qteStartedAt > 3.8) {
          this._applyQteResult(p, 85);
        }
      }
      this.boostFeed = this.boostFeed.filter((b) => this.eventElapsed - b.at < 2.6);

      switch (this.currentEventId) {
        case 'sprint':
        case 'hurdles':
        case 'swimming':
          this._tickRace(dt);
          break;
        case 'longjump':
          this._tickJumps(dt);
          break;
        case 'javelin':
          this._tickJavelin(dt);
          break;
        case 'shotput':
          this._tickShotput(dt);
          break;
        case 'archery':
          this._tickArchery(dt);
          break;
        case 'skeet':
          this._tickSkeet(dt);
          break;
        case 'tennis':
          this._tickTennis(dt);
          break;
        case 'basketball':
          this._tickBasketball(dt);
          break;
      }

      this.broadcastState();
    }
  }

  _applyQteResult(player, rawScore) {
    const score = clamp(Math.round(rawScore), 0, 200);
    const rating = rateQteScore(score);
    player.qteActive = false;
    player.qteResult = {
      rating: rating.id,
      label: rating.label,
      mult: rating.mult,
      score,
      at: this.eventElapsed,
    };

    // 2v2 Squad Assist: Buff teammate on Great / Amazing / Unstoppable!
    if (this.mode === '2v2' && score >= 75) {
      for (const mate of this.players.values()) {
        if (mate.id !== player.id && mate.team === player.team) {
          mate.squadBoostTimer = 2.8;
          mate.adrenaline = clamp(mate.adrenaline + 25, 0, 100);
        }
      }
      this.boostFeed.push({
        text: `${player.name}: ${rating.label} (+SQUAD ASSIST!)`,
        team: player.team,
        at: this.eventElapsed,
      });
    } else {
      this.boostFeed.push({
        text: `${player.name}: ${rating.label}`,
        team: player.team,
        at: this.eventElapsed,
      });
    }

    const evId = this.currentEventId;
    if (evId === 'sprint' || evId === 'hurdles' || evId === 'swimming') {
      player.ev.surgeTimer = 3.2;
      player.ev.surgeMult = rating.mult;
      player.ev.speed = Math.max(player.ev.speed, 11.4 * Math.min(rating.mult, 1.45));
    } else if (evId === 'longjump') {
      player.ev.surgeMult = 1 + (rating.mult - 1) * 0.25;
      if (player.ev.currentMark > 0) {
        player.ev.currentMark = Number((player.ev.currentMark * player.ev.surgeMult).toFixed(2));
        if (player.ev.currentMark > player.ev.bestMark) {
          player.ev.bestMark = player.ev.currentMark;
          player.ev.attempts[player.ev.attempts.length - 1] = player.ev.bestMark;
        }
      }
    } else if (evId === 'tennis') {
      player.ev.hyperTimer = 4.2;
      player.ev.hyperMult = Math.min(rating.mult, 1.85);
      this.boostFeed.push({ text: `${player.name}: SUPER SMASH READY!`, team: player.team, at: this.eventElapsed });
    } else if (evId === 'basketball') {
      player.ev.fireTimer = 4.5;
    } else if (evId === 'javelin') {
      player.ev.titanActive = true;
      player.ev.surgeMult = 1 + (rating.mult - 1) * 0.35;
    } else if (evId === 'shotput') {
      player.ev.titanActive = true;
      player.ev.titanMult = 1 + (rating.mult - 1) * 0.44;
      player.ev.power = Math.max(player.ev.power, clamp(68 + score * 0.24, 72, 115));
    } else if (evId === 'archery') {
      player.ev.eagleArrows = rating.id === 'unstoppable' ? 3 : 2;
      player.ev.eagleMult = rating.mult;
    } else if (evId === 'skeet') {
      player.ev.frenzyTimer = 4.5;
      player.ev.frenzyMult = rating.mult;
      const bonus = rating.id === 'unstoppable' ? 4 : 3;
      for (let i = 0; i < bonus; i++) this._spawnClay(true);
    }
  }

  // ==================== UNIVERSAL TAP (RACES, JUMPS, JAVELIN) ====================
  _handleUniversalTap(player, foot) {
    const id = this.currentEventId;
    if (id === 'sprint' || id === 'hurdles' || id === 'swimming') {
      if (this.eventElapsed < 1.3 || player.ev.finished || player.qteActive) return;
      const isFirst = player.ev.taps === 0;
      const isAlt = player.ev.lastFoot !== foot;
      player.ev.lastFoot = foot;
      player.ev.taps++;
      if (isAlt) player.combo++;
      else player.combo = 0;

      // Reaction Start Bonus within 0.32s of GO! (Rookie bots don't get instant starts!)
      const allowReaction = !player.isBot || Math.random() < this.botCfg.reactionChance;
      if (isFirst && (id === 'sprint' || id === 'hurdles') && this.eventElapsed <= 1.62 && allowReaction) {
        player.ev.speed = Math.max(player.ev.speed, 6.2);
        player.adrenaline = clamp(player.adrenaline + 25, 0, 100);
        this.boostFeed.push({ text: `${player.name}: PERFECT START!`, team: player.team, at: this.eventElapsed });
      }
      if (!isAlt && player.ev.taps > 1) {
        player.ev.missedBeatAt = this.eventElapsed;
        player.ev.missedBeatFoot = foot;
      }

      const squadMult = player.squadBoostTimer > 0 ? 1.14 : 1;
      const baseTop = id === 'swimming' ? 7.8 : 11.7;
      const maxSpd = (player.ev.surgeTimer > 0 ? baseTop * Math.min(player.ev.surgeMult, 1.44) : baseTop) * squadMult;
      const boost = (id === 'swimming' ? 1.8 : 2.4) * (isAlt ? 1 : 0.45);
      player.ev.speed = clamp(player.ev.speed + boost, 0, maxSpd);

      if (player.ev.surgeTimer <= 0) {
        player.adrenaline = clamp(player.adrenaline + (isAlt ? 7.8 : 3), 0, 100);
      }
      return;
    }

    if (id === 'longjump' && player.ev.stage === 'run') {
      const isAlt = player.ev.lastFoot !== foot;
      player.ev.lastFoot = foot;
      const boost = isAlt ? 2.5 : 1.1;
      player.ev.speed = clamp(player.ev.speed + boost, 0, 12.6);
      player.adrenaline = clamp(player.adrenaline + (isAlt ? 9 : 3.5), 0, 100);
    } else if (id === 'javelin' && player.ev.stage === 'run') {
      const isAlt = player.ev.lastFoot !== foot;
      player.ev.lastFoot = foot;
      const boost = isAlt ? 2.5 : 1.1;
      player.ev.speed = clamp(player.ev.speed + boost, 0, 12.6);
      player.adrenaline = clamp(player.adrenaline + (isAlt ? 9 : 3.5), 0, 100);
    } else if (id === 'shotput' && player.ev.stage === 'tap') {
      const isAlt = player.ev.lastFoot !== foot;
      player.ev.lastFoot = foot;
      player.ev.power = clamp(player.ev.power + (isAlt ? 9.5 : 4.2), 0, 105);
      if (!player.ev.titanActive) {
        player.adrenaline = clamp(player.adrenaline + (isAlt ? 8.5 : 3.5), 0, 100);
      }
    }
  }

  // ==================== RACES: SPRINT, HURDLES, SWIMMING ====================
  _handleJumpPress(player) {
    const id = this.currentEventId;
    if (id === 'hurdles') {
      if (!this.arena.started || player.ev.finished || (player.ev.y || 0) > 0.05 || player.ev.stumbleTimer > 0) return;
      player.ev.vy = 6.95;
      player.ev.jumpTimer = 0.65;
      const nextH = this.arena.hurdles[player.ev.nextHurdleIdx];
      if (nextH && nextH - player.ev.dist <= 5.2 && nextH - player.ev.dist >= -0.6) {
        player.adrenaline = clamp(player.adrenaline + 16, 0, 100);
      }
      return;
    }

    if (id === 'longjump') {
      this._handleJumpEventPress(player);
    }
  }

  _tickRace(dt) {
    if (this.eventElapsed >= 1.3) this.arena.started = true;
    const isHurdles = this.currentEventId === 'hurdles';
    const isSwim = this.currentEventId === 'swimming';

    const allList = [...this.players.values()];
    if (this.arena.started) {
      this.arena.contacts = resolveAthleteCollisions(allList, 0.98, 2.8);
    }

    let allFinished = true;
    for (const p of allList) {
      const ev = p.ev;
      if (ev.finished) continue;
      allFinished = false;

      if (!this.arena.started) continue;

      if ((ev.y || 0) > 0 || (ev.vy || 0) > 0) {
        ev.vy = (ev.vy || 0) - JUMP_GRAVITY * dt;
        ev.y = Math.max(0, (ev.y || 0) + ev.vy * dt);
        if (ev.y === 0) {
          ev.vy = 0;
          ev.jumpTimer = 0;
        } else {
          ev.jumpTimer = Math.max(0.05, ev.jumpTimer - dt);
        }
      } else {
        ev.jumpTimer = 0;
      }
      if (ev.stumbleTimer > 0) ev.stumbleTimer = Math.max(0, ev.stumbleTimer - dt);

      if (p.isBot && !p.qteActive) {
        const cfg = this.botCfg;
        if (p.adrenaline >= 100 && Math.random() < cfg.qteChance) {
          p.adrenaline = 0;
          this._applyQteResult(p, 55 + Math.random() * (cfg.qteMax - 55));
        } else if (p.adrenaline >= 100) {
          p.adrenaline = 40;
        } else if (isHurdles && (ev.y || 0) <= 0.02 && ev.stumbleTimer <= 0) {
          const nextH = this.arena.hurdles[ev.nextHurdleIdx];
          if (nextH && nextH - ev.dist < 3.4 && nextH - ev.dist > 0.3 && Math.random() > cfg.ttMissChance * 0.4) {
            this._handleJumpPress(p);
          }
        }
        if (this.eventElapsed >= ev.botNextTapAt) {
          this._handleUniversalTap(p, ev.lastFoot === 'L' ? 'R' : 'L');
          ev.botNextTapAt = this.eventElapsed + cfg.tapMin + Math.random() * cfg.tapJitter;
        }
      }

      const draftMult = !isSwim ? computeDraftingFactor(p, allList) : 1.0;
      ev.drafting = draftMult < 1.0;

      if (ev.surgeTimer > 0) {
        ev.surgeTimer = Math.max(0, ev.surgeTimer - dt);
        const target = (isSwim ? 8.2 : 12.2) * Math.min(ev.surgeMult, 1.44);
        ev.speed = Math.max(ev.speed, target * 0.92);
      } else if (p.qteActive) {
        ev.speed = Math.max(ev.speed * (1 - 0.5 * dt), isSwim ? 5.5 : 7.6);
      } else {
        const drag = (isSwim ? 3.2 : 4.2) * draftMult;
        ev.speed = Math.max(0, ev.speed - drag * dt);
      }

      ev.dist += ev.speed * dt;

      if (isHurdles && ev.nextHurdleIdx < this.arena.hurdles.length) {
        const hIdx = ev.nextHurdleIdx;
        const hx = this.arena.hurdles[hIdx];
        if (ev.dist >= hx - 0.4 && ev.dist <= hx + 0.55) {
          const collided = checkHurdleCollision(ev.dist, ev.y || 0, hx);
          if (collided && ev.surgeTimer <= 0) {
            ev.nextHurdleIdx++;
            ev.stumbleTimer = 0.5;
            ev.speed *= 0.48;
            p.combo = 0;
            this.arena.hurdleStates[`${ev.lane}_${hIdx}`] = true;
            ev.lastHurdleResult = { ok: false, idx: hIdx, at: this.eventElapsed };
          }
        } else if (ev.dist > hx + 0.55) {
          ev.nextHurdleIdx++;
          ev.clearedHurdles++;
          // Perfect Hurdle Clear gives instant momentum boost!
          ev.speed = Math.min(14.5, ev.speed + 2.1);
          ev.surgeTimer = Math.max(ev.surgeTimer, 1.4);
          ev.surgeMult = Math.max(ev.surgeMult, 1.32);
          p.adrenaline = clamp(p.adrenaline + 22, 0, 100);
          ev.lastHurdleResult = { ok: true, idx: hIdx, at: this.eventElapsed };
          this.boostFeed.push({ text: `${p.name}: PERFECT CLEAR! +BOOST`, team: p.team, at: this.eventElapsed });
        }
      }

      // Swimming 50m wall flip-turn instant dolphin-kick boost (no blocking popup!)
      if (isSwim && !ev.flippedTurn && ev.dist >= 50) {
        ev.flippedTurn = true;
        ev.surgeTimer = 2.6;
        ev.surgeMult = 1.48;
        ev.speed = Math.max(ev.speed, 10.6);
        this.boostFeed.push({ text: `${p.name}: FLIP-TURN BOOST!`, team: p.team, at: this.eventElapsed });
      }

      if (ev.dist >= 100) {
        ev.dist = 100;
        ev.finished = true;
        ev.finishTime = Number((this.eventElapsed - 1.3).toFixed(2));
        this.arena.finishOrder.push(p.id);
      }
    }

    if (allFinished || this.phaseTimer <= 0) {
      const ranked = [...this.players.values()].sort((a, b) => {
        if (a.ev.finished && b.ev.finished) return a.ev.finishTime - b.ev.finishTime;
        if (a.ev.finished) return -1;
        if (b.ev.finished) return 1;
        return b.ev.dist - a.ev.dist;
      });
      this._finalizeEvent(
        ranked.map((p, idx) => ({
          playerId: p.id,
          rank: idx + 1,
          unfinished: !p.ev.finished,
          fouled: false,
          stat: p.ev.finished ? `${p.ev.finishTime.toFixed(2)}s` : `DNF (${p.ev.dist.toFixed(1)}m)`,
        }))
      );
    }
  }

  // ==================== LONG JUMP ====================
  _handleJumpEventPress(player) {
    const id = this.currentEventId;
    const ev = player.ev;
    const board = this.arena.boardDist;

    if (id === 'longjump' && ev.stage === 'run') {
      if (ev.dist < 6.0) {
        ev.tooEarlyAt = this.eventElapsed;
        return;
      }
      const foul = ev.dist > board + 0.35;
      if (foul) {
        ev.fouled = true;
        ev.takeoffGrade = 'FOUL!';
        this._recordJumpMark(player, 0);
        return;
      }
      const gap = board - ev.dist;
      let grade = 'EARLY';
      let gradeMult = 0.76;
      if (gap <= 1.5) {
        grade = 'PERFECT BOARD!';
        gradeMult = 1.18;
        player.adrenaline = clamp(player.adrenaline + 32, 0, 100);
      } else if (gap <= 3.6) {
        grade = 'GOOD';
        gradeMult = 1.0;
        player.adrenaline = clamp(player.adrenaline + 16, 0, 100);
      }
      const speedNorm = clamp(ev.speed / 12.6, 0.25, 1.12);
      const boostMult = (ev.surgeTimer || 0) > 0 || (player.squadBoostTimer || 0) > 0 ? 1.16 : 1.0;
      const aiScale = player.isBot ? this.botCfg.perfMult : 1.0;
      const mark = Number(clamp((4.3 + speedNorm * 4.1) * gradeMult * boostMult * aiScale, 3.2, 9.2).toFixed(2));
      ev.stage = 'air';
      ev.airTimer = 0;
      ev.airDuration = 1.35;
      ev.takeoffDist = ev.dist;
      ev.takeoffGrade = grade;
      ev.currentMark = mark;
      ev.landingDist = Math.min(board + 19.2, ev.dist + mark * 2.15);
      this._recordJumpMark(player, mark, false);
    }
  }

  _recordJumpMark(player, val, finishNow = true) {
    const ev = player.ev;
    ev.attempts.push(val);
    if (val > ev.bestMark) ev.bestMark = val;
    if (finishNow) ev.stage = 'done';
  }

  _tickJumps(dt) {
    if (this.arena.attemptPause > 0) {
      this.arena.attemptPause -= dt;
      if (this.arena.attemptPause <= 0) {
        if (this.arena.attempt >= this.arena.maxAttempts) {
          const ranked = [...this.players.values()].sort((a, b) => b.ev.bestMark - a.ev.bestMark);
          this._finalizeEvent(
            ranked.map((p, idx) => {
              const mark = p.ev.bestMark || 0;
              const didFoul = mark <= 0 && Boolean(p.ev.fouled);
              const didNotFinish = mark <= 0 && !didFoul;
              return {
                playerId: p.id,
                rank: idx + 1,
                fouled: didFoul,
                unfinished: didNotFinish,
                stat: mark > 0 ? `${mark.toFixed(2)}m` : didFoul ? 'FOUL (0.00m)' : 'DNF (no mark)',
              };
            })
          );
          return;
        }
        this.arena.attempt++;
        this.arena.attemptTimer = 16.0;
        this.phaseTimer = 16.0;
        for (const p of this.players.values()) {
          p.ev.stage = 'run';
          p.ev.dist = 0;
          p.ev.speed = 0;
          p.ev.airTimer = 0;
          p.ev.phaseTimer = 0;
          p.ev.fouled = false;
          p.ev.currentMark = 0;
          p.ev.takeoffGrade = null;
          p.ev.takeoffDist = 0;
          p.ev.landingDist = 0;
          p.ev.botTakeoffDist = this.arena.boardDist - (0.3 + Math.random() * 1.4);
        }
      }
      return;
    }

    this.arena.attemptTimer = Math.max(0, this.arena.attemptTimer - dt);
    this.phaseTimer = this.arena.attemptTimer;
    let allDone = true;

    for (const p of this.players.values()) {
      const ev = p.ev;
      if (ev.stage !== 'done') allDone = false;

      if (ev.stage === 'run') {
        if (p.isBot && this.eventElapsed >= ev.botNextTapAt) {
          const cfg = this.botCfg;
          this._handleUniversalTap(p, ev.lastFoot === 'L' ? 'R' : 'L');
          ev.botNextTapAt = this.eventElapsed + cfg.tapMin + Math.random() * cfg.tapJitter;
          if (ev.dist >= ev.botTakeoffDist) this._handleJumpEventPress(p);
        }
        ev.speed = Math.max(0, ev.speed - 2.2 * dt);
        ev.dist += ev.speed * dt;
        if (ev.dist > this.arena.boardDist + 0.5) {
          ev.fouled = true;
          this._recordJumpMark(p, 0);
        }
      } else if (ev.stage === 'hop' || ev.stage === 'step') {
        ev.phaseTimer += dt;
        ev.dist += ev.speed * 0.75 * dt;
        if (p.isBot && ev.phaseTimer >= 0.45) {
          this._handleJumpEventPress(p);
        } else if (ev.phaseTimer > 0.95) {
          this._handleJumpEventPress(p);
        }
      } else if (ev.stage === 'air' || ev.stage === 'arch' || ev.stage === 'jump') {
        ev.airTimer += dt;
        ev.dist += ev.speed * 0.65 * dt;
        if (ev.airTimer >= ev.airDuration) {
          ev.stage = 'done';
        }
      }
    }

    if (allDone || this.arena.attemptTimer <= 0) {
      for (const p of this.players.values()) {
        if (p.ev.stage !== 'done') {
          this._recordJumpMark(p, 0);
        }
      }
      this.arena.attemptPause = 1.25;
    }
  }

  // ==================== JAVELIN THROW ====================
  _handleJavelinAction(player, clientAngle) {
    const ev = player.ev;
    if (player.qteActive) return;
    if (ev.stage === 'run') {
      ev.stage = 'angle';
      return;
    }
    if (ev.stage === 'angle') {
      const angle = clamp(Number(clientAngle ?? ev.angle) || 36, 10, 75);
      ev.angle = angle;
      ev.stage = 'flight';
      ev.flightTimer = 0;

      const foul = ev.dist > 22.3;
      ev.fouled = foul;
      const rad = (angle * Math.PI) / 180;
      const speedNorm = clamp(ev.speed / 12.6, 0.25, 1.05);
      const surgeMult = ev.titanActive ? ev.surgeMult : 1;
      const aiScale = player.isBot ? this.botCfg.perfMult : 1.0;
      const launchV = (20.5 + speedNorm * 10.5) * surgeMult * aiScale;
      ev.releaseGrade = foul ? 'FOUL' : angle < 24 ? 'LOW' : angle > 48 ? 'LATE' : (angle >= 30 && angle <= 42) ? 'PERFECT' : 'GOOD';

      ev.proj = foul
        ? null
        : {
            x: 0,
            y: 1.9,
            vx: Math.cos(rad) * launchV,
            vy: Math.sin(rad) * launchV,
            pitch: rad,
          };

      // Simulate exact landing distance using stepProjectile so visual landing matches score!
      let dist = 0;
      if (ev.proj) {
        const sim = { ...ev.proj };
        for (let step = 0; step < 200 && sim.y > 0.1; step++) {
          stepProjectile(sim, 0.05, { gravity: GRAVITY, windX: (this.arena.windX || 0) * 0.6, drag: 0.015 });
        }
        dist = Number(Math.max(0, sim.x).toFixed(2));
      }

      ev.currentDistance = dist;
      ev.attempts.push(ev.currentDistance);
      if (ev.currentDistance > ev.bestDistance) ev.bestDistance = ev.currentDistance;
      ev.titanActive = false;
    }
  }

  _tickJavelin(dt) {
    if (this.arena.attemptPause > 0) {
      this.arena.attemptPause -= dt;
      if (this.arena.attemptPause <= 0) {
        if (this.arena.attempt >= this.arena.maxAttempts) {
          const ranked = [...this.players.values()].sort((a, b) => b.ev.bestDistance - a.ev.bestDistance);
          this._finalizeEvent(
            ranked.map((p, idx) => {
              const dist = p.ev.bestDistance || 0;
              const didFoul = dist <= 0 && Boolean(p.ev.fouled);
              const didNotFinish = dist <= 0 && !didFoul;
              return {
                playerId: p.id,
                rank: idx + 1,
                fouled: didFoul,
                unfinished: didNotFinish,
                stat: dist > 0 ? `${dist.toFixed(2)}m` : didFoul ? 'FOUL (0.00m)' : 'DNF (no throw)',
              };
            })
          );
          return;
        }
        this.arena.attempt++;
        this.arena.attemptTimer = 16.0;
        this.phaseTimer = 16.0;
        this.arena.windX = this._randomWind(3.5);
        for (const p of this.players.values()) {
          p.ev.stage = 'run';
          p.ev.dist = 0;
          p.ev.speed = 0;
          p.ev.flightTimer = 0;
          p.ev.fouled = false;
          p.ev.proj = null;
          p.ev.releaseGrade = null;
          p.ev.currentDistance = 0;
          p.ev.titanActive = false;
          p.ev.botTargetDist = 17 + Math.random() * 4.0;
        }
      }
      return;
    }

    this.arena.attemptTimer = Math.max(0, this.arena.attemptTimer - dt);
    this.phaseTimer = this.arena.attemptTimer;
    let allDone = true;

    for (const p of this.players.values()) {
      const ev = p.ev;
      if (ev.stage !== 'done') allDone = false;

      if (ev.stage === 'run') {
        if (p.isBot && this.eventElapsed >= ev.botNextTapAt) {
          const cfg = this.botCfg;
          this._handleUniversalTap(p, ev.lastFoot === 'L' ? 'R' : 'L');
          ev.botNextTapAt = this.eventElapsed + cfg.tapMin + Math.random() * cfg.tapJitter;
          if (ev.dist >= ev.botTargetDist) {
            if (p.adrenaline >= 100 && Math.random() < cfg.qteChance) {
              p.adrenaline = 0;
              this._applyQteResult(p, 55 + Math.random() * (cfg.qteMax - 55));
            } else if (p.adrenaline >= 100) {
              p.adrenaline = 40;
            }
            this._handleJavelinAction(p);
          }
        } else if (this.arena.attemptTimer <= 2.5 && !p.qteActive) {
          this._handleJavelinAction(p);
        }
        ev.speed = Math.max(0, ev.speed - 2.2 * dt);
        ev.dist += ev.speed * dt;
        if (ev.dist > 22.5) {
          ev.fouled = true;
          ev.stage = 'done';
          ev.attempts.push(0);
        }
      } else if (ev.stage === 'angle') {
        ev.anglePhase += dt * 3.4;
        ev.angle = 36 + Math.sin(ev.anglePhase) * 26;
        if (p.isBot && Math.abs(ev.angle - ev.botTargetAngle) < 5) {
          this._handleJavelinAction(p, ev.angle);
        } else if (this.arena.attemptTimer <= 0.6) {
          this._handleJavelinAction(p, ev.angle);
        }
      } else if (ev.stage === 'flight') {
        ev.flightTimer += dt;
        if (ev.proj) {
          stepProjectile(ev.proj, dt, { gravity: GRAVITY, windX: (this.arena.windX || 0) * 0.6, drag: 0.015 });
          if (ev.proj.y <= 0.1 || ev.flightTimer >= ev.flightDuration) {
            ev.proj.y = 0.1;
            ev.stage = 'done';
          }
        } else if (ev.flightTimer >= ev.flightDuration) {
          ev.stage = 'done';
        }
      }
    }

    if (allDone || this.arena.attemptTimer <= 0) {
      for (const p of this.players.values()) {
        if (p.ev.stage !== 'done') {
          p.ev.stage = 'done';
          p.ev.attempts.push(0);
        }
      }
      this.arena.attemptPause = 1.25;
    }
  }

  // ==================== SHOT PUT ====================
  _handleShotTap(player) {
    if (player.qteActive || player.ev.stage !== 'tap') return;
    player.ev.power = clamp(player.ev.power + 7.8, 0, 105);
    if (!player.ev.titanActive) {
      player.adrenaline = clamp(player.adrenaline + 7.5, 0, 100);
    }
  }

  _handleShotRelease(player, clientAngle) {
    if (player.qteActive) return;
    if (player.ev.stage !== 'tap' && player.ev.stage !== 'angle') return;

    if (player.ev.stage === 'tap') {
      player.ev.stage = 'angle';
      return;
    }

    const angle = clamp(Number(clientAngle ?? player.ev.angle) || 45, 5, 85);
    player.ev.angle = angle;
    player.ev.stage = 'flight';
    player.ev.flightTimer = 0;

    const rad = (angle * Math.PI) / 180;
    const powerNorm = clamp(player.ev.power / 100, 0.15, 1.15);
    const titanMult = player.ev.titanActive ? player.ev.titanMult : 1;
    const aiScale = player.isBot ? this.botCfg.perfMult : 1.0;

    const foul = angle < 12 || angle > 78 || player.ev.power < 12;
    player.ev.fouled = foul;
    player.ev.releaseGrade = foul
      ? 'FOUL'
      : player.ev.power < 40
      ? 'WEAK'
      : (angle >= 38 && angle <= 52)
      ? 'PERFECT'
      : 'CLEAN';

    const launchV = (8.4 + powerNorm * 6.4) * titanMult * aiScale;
    player.ev.proj = foul
      ? null
      : {
          x: 0,
          y: 1.85,
          vx: Math.cos(rad) * launchV,
          vy: Math.sin(rad) * launchV,
          bounced: false,
        };
    let dist = 0;
    if (player.ev.proj) {
      const sim = { ...player.ev.proj };
      for (let step = 0; step < 160 && sim.y > 0.28; step++) {
        stepProjectile(sim, 0.05, { gravity: GRAVITY, drag: 0.01 });
      }
      dist = Number(clamp(sim.x, 0, 24.5).toFixed(2));
    }

    player.ev.currentDistance = dist;
    player.ev.attempts.push(dist);
    if (dist > player.ev.bestDistance) player.ev.bestDistance = dist;

    if (angle >= 40 && angle <= 50 && !player.ev.titanActive) {
      player.adrenaline = clamp(player.adrenaline + 25, 0, 100);
    }
    player.ev.titanActive = false;
    player.ev.titanMult = 1;
  }

  _tickShotput(dt) {
    if (this.arena.attemptPause > 0) {
      this.arena.attemptPause -= dt;
      if (this.arena.attemptPause <= 0) {
        if (this.arena.attempt >= this.arena.maxAttempts) {
          const ranked = [...this.players.values()].sort((a, b) => b.ev.bestDistance - a.ev.bestDistance);
          this._finalizeEvent(
            ranked.map((p, idx) => {
              const dist = p.ev.bestDistance || 0;
              const didFoul = dist <= 0 && Boolean(p.ev.fouled);
              const didNotFinish = dist <= 0 && !didFoul;
              return {
                playerId: p.id,
                rank: idx + 1,
                fouled: didFoul,
                unfinished: didNotFinish,
                stat: dist > 0 ? `${dist.toFixed(2)}m` : didFoul ? 'FOUL (0.00m)' : 'DNF (no put)',
              };
            })
          );
          return;
        }
        this.arena.attempt++;
        this.arena.attemptTimer = 16.0;
        this.phaseTimer = 16.0;
        for (const p of this.players.values()) {
          p.ev.stage = 'tap';
          p.ev.power = 0;
          p.ev.lastFoot = null;
          p.ev.fouled = false;
          p.ev.proj = null;
          p.ev.releaseGrade = null;
          p.ev.currentDistance = 0;
          p.ev.flightTimer = 0;
          p.ev.titanActive = false;
          p.ev.titanMult = 1;
        }
      }
      return;
    }

    this.arena.attemptTimer = Math.max(0, this.arena.attemptTimer - dt);
    this.phaseTimer = this.arena.attemptTimer;
    let allDone = true;

    for (const p of this.players.values()) {
      const ev = p.ev;
      if (ev.stage !== 'done') allDone = false;

      if (ev.stage === 'tap') {
        ev.power = Math.max(0, ev.power - 3.8 * dt);
        if (p.isBot && !p.qteActive) {
          const cfg = this.botCfg;
          if (p.adrenaline >= 100 && Math.random() < cfg.qteChance) {
            p.adrenaline = 0;
            this._applyQteResult(p, 55 + Math.random() * (cfg.qteMax - 55));
            ev.stage = 'angle';
            continue;
          } else if (p.adrenaline >= 100) {
            p.adrenaline = 40;
          }
          ev.botTapTimer -= dt;
          if (ev.botTapTimer <= 0) {
            this._handleShotTap(p);
            ev.botTapTimer = cfg.tapMin + Math.random() * cfg.tapJitter;
            if (ev.power >= ev.botTargetPower) ev.stage = 'angle';
          }
        } else if (this.arena.attemptTimer <= 2.5 && !p.qteActive) {
          ev.stage = 'angle';
        }
      } else if (ev.stage === 'angle') {
        ev.anglePhase += dt * 3.2;
        ev.angle = 45 + Math.sin(ev.anglePhase) * 32;
        if (p.isBot && Math.abs(ev.angle - ev.botTargetAngle) < 5.5) {
          this._handleShotRelease(p, ev.angle);
        } else if (this.arena.attemptTimer <= 0.6) {
          this._handleShotRelease(p, ev.angle);
        }
      } else if (ev.stage === 'flight') {
        ev.flightTimer += dt;
        if (ev.proj) {
          stepProjectile(ev.proj, dt, { gravity: GRAVITY, drag: 0.01 });
          if (ev.proj.y <= 0.28) {
            ev.proj.y = 0.28;
            if (!ev.proj.bounced) {
              ev.proj.bounced = true;
              ev.proj.vy = Math.abs(ev.proj.vy) * 0.34;
              ev.proj.vx *= 0.42;
            } else {
              ev.stage = 'done';
            }
          }
        }
        if (ev.flightTimer >= ev.flightDuration) ev.stage = 'done';
      }
    }

    if (allDone || this.arena.attemptTimer <= 0) {
      for (const p of this.players.values()) {
        if (p.ev.stage !== 'done') {
          p.ev.stage = 'done';
          p.ev.attempts.push(0);
        }
      }
      this.arena.attemptPause = 1.25;
    }
  }

  // ==================== SKEET SHOOTING ====================
  _spawnClay(isGold = false) {
    const fromLeft = Math.random() < 0.5;
    this.arena.clays.push({
      id: this.arena.nextClayId++,
      x: fromLeft ? 0.04 : 0.96,
      y: 0.62 + Math.random() * 0.14,
      vx: (fromLeft ? 1 : -1) * (0.28 + Math.random() * 0.18) * (isGold ? 1.18 : 1),
      vy: -(0.46 + Math.random() * 0.18),
      r: isGold ? 0.037 : 0.044,
      isGold,
      points: isGold ? 250 : 100,
    });
  }

  _handleSkeetFire(player, rawX, rawY) {
    if (player.qteActive || player.ev.cooldown > 0) return;
    const x = clamp(Number(rawX ?? player.ev.aimX) || 0.5, 0.02, 0.98);
    const y = clamp(Number(rawY ?? player.ev.aimY) || 0.5, 0.04, 0.94);
    player.ev.aimX = x;
    player.ev.aimY = y;
    player.ev.shots++;
    player.ev.cooldown = player.ev.frenzyTimer > 0 ? 0.14 : 0.24;

    const magnet = player.ev.frenzyTimer > 0 ? 0.048 : 0.025;
    let hitIndex = -1;
    let bestDist = Infinity;

    for (let i = 0; i < this.arena.clays.length; i++) {
      const c = this.arena.clays[i];
      const d = Math.hypot(c.x - x, c.y - y);
      if (d <= c.r + magnet && d < bestDist) {
        bestDist = d;
        hitIndex = i;
      }
    }

    if (hitIndex !== -1) {
      const clay = this.arena.clays.splice(hitIndex, 1)[0];
      player.ev.hits++;
      player.ev.combo++;
      const comboBonus = Math.min(player.ev.combo - 1, 5) * 20;
      const squadMult = player.squadBoostTimer > 0 ? 1.15 : 1;
      const mult = (player.ev.frenzyTimer > 0 ? Math.min(player.ev.frenzyMult, 2) : 1) * squadMult;
      const pts = Math.round((clay.points + comboBonus) * mult);
      player.ev.score += pts;

      if (player.ev.frenzyTimer <= 0) {
        player.adrenaline = clamp(player.adrenaline + (clay.isGold ? 28 : 22), 0, 100);
      }
      this.arena.hitEffects.push({
        x: clay.x,
        y: clay.y,
        pts,
        team: player.team,
        isGold: clay.isGold,
        ttl: 0.65,
      });
    } else {
      player.ev.combo = 0;
    }
  }

  _tickSkeet(dt) {
    for (let i = this.arena.clays.length - 1; i >= 0; i--) {
      const c = this.arena.clays[i];
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vy += 0.42 * dt;
      if (c.x < -0.08 || c.x > 1.08 || c.y > 1.08) this.arena.clays.splice(i, 1);
    }
    for (let i = this.arena.hitEffects.length - 1; i >= 0; i--) {
      this.arena.hitEffects[i].ttl -= dt;
      if (this.arena.hitEffects[i].ttl <= 0) this.arena.hitEffects.splice(i, 1);
    }

    this.arena.spawnTimer -= dt;
    if (this.arena.spawnTimer <= 0 && this.arena.clays.length < 7) {
      const count = Math.random() < 0.45 ? 2 : 1;
      for (let i = 0; i < count; i++) this._spawnClay(Math.random() < 0.2);
      this.arena.spawnTimer = 0.95 + Math.random() * 0.5;
    }

    for (const p of this.players.values()) {
      p.ev.cooldown = Math.max(0, p.ev.cooldown - dt);
      p.ev.frenzyTimer = Math.max(0, p.ev.frenzyTimer - dt);

      if (p.isBot && !p.qteActive) {
        const cfg = this.botCfg;
        if (p.adrenaline >= 100 && Math.random() < cfg.qteChance) {
          p.adrenaline = 0;
          this._applyQteResult(p, 55 + Math.random() * (cfg.qteMax - 55));
          continue;
        } else if (p.adrenaline >= 100) {
          p.adrenaline = 40;
        }
        p.ev.botThinkTimer -= dt;
        const target = this.arena.clays[0];
        if (target) {
          const track = cfg.ttTrack * 0.9;
          p.ev.aimX += (target.x - p.ev.aimX) * Math.min(1, track * dt);
          p.ev.aimY += (target.y - p.ev.aimY) * Math.min(1, track * dt);
          if (p.ev.botThinkTimer <= 0 && p.ev.cooldown <= 0) {
            const err = cfg.shootErr * 0.32;
            this._handleSkeetFire(p, p.ev.aimX + (Math.random() - 0.5) * err, p.ev.aimY + (Math.random() - 0.5) * err);
            p.ev.botThinkTimer = cfg.shootDelay * 0.5 + Math.random() * 0.45;
          }
        }
      }
    }

    if (this.phaseTimer <= 0) {
      const ranked = [...this.players.values()].sort((a, b) => b.ev.score - a.ev.score);
      this._finalizeEvent(
        ranked.map((p, idx) => ({
          playerId: p.id,
          rank: idx + 1,
          fouled: false,
          unfinished: (p.ev.shots || 0) === 0,
          stat: (p.ev.shots || 0) === 0 ? 'DNF (0 shots)' : `${p.ev.score} pts (${p.ev.hits}/${p.ev.shots})`,
        }))
      );
    }
  }

  // ==================== ARCHERY ====================
  _handleArcheryRelease(player, rawX, rawY, rawDraw) {
    if (player.qteActive || player.ev.arrowsLeftInRound <= 0 || this.arena.roundCooldown > 0) return;
    const ax = clamp(Number(rawX ?? player.ev.aimX) || 0, -1.25, 1.25);
    const ay = clamp(Number(rawY ?? player.ev.aimY) || 0, -1.25, 1.25);
    const draw = clamp(Number(rawDraw ?? 1), 0.35, 1);

    const hasEagle = player.ev.eagleArrows > 0;
    const windFactor = hasEagle ? 0.018 : 0.085;
    const dropFactor = hasEagle ? 0 : (1 - draw) * 0.32;

    const impactX = ax + this.arena.windX * windFactor;
    const impactY = ay + this.arena.windY * (windFactor * 0.75) + dropFactor;
    const dist = Math.hypot(impactX, impactY);

    let basePts = 0;
    let isBull = false;
    if (dist <= 0.11) {
      basePts = 10;
      isBull = true;
    } else if (dist <= 1.0) {
      basePts = clamp(11 - Math.ceil(dist * 10), 1, 10);
    }

    let finalPts = basePts;
    if (hasEagle && basePts > 0) {
      finalPts = Math.round(basePts * Math.min(player.ev.eagleMult, 1.6));
      player.ev.eagleArrows--;
    } else if (basePts >= 8) {
      player.adrenaline = clamp(player.adrenaline + (basePts === 10 ? 35 : 22), 0, 100);
    }

    player.ev.score += finalPts;
    player.ev.arrowsLeftInRound--;
    player.ev.drawing = false;
    player.ev.arrows.push({
      x: Number(impactX.toFixed(3)),
      y: Number(impactY.toFixed(3)),
      score: finalPts,
      basePts,
      isBull,
      eagle: hasEagle,
      round: this.arena.round,
    });
  }

  _tickArchery(dt) {
    if (this.arena.roundCooldown > 0) {
      this.arena.roundCooldown -= dt;
      if (this.arena.roundCooldown <= 0) {
        if (this.arena.round >= this.arena.maxRounds) {
          const ranked = [...this.players.values()].sort((a, b) => b.ev.score - a.ev.score);
          this._finalizeEvent(
            ranked.map((p, idx) => ({
              playerId: p.id,
              rank: idx + 1,
              fouled: false,
              unfinished: (p.ev.arrows || []).length === 0,
              stat: (p.ev.arrows || []).length === 0 ? 'DNF (0 arrows)' : `${p.ev.score} pts (${(p.ev.arrows || []).length} arrows)`,
            }))
          );
          return;
        }
        this.arena.round++;
        this.arena.roundTimer = 10.0;
        this.arena.windX = this._randomWind(4.4);
        this.arena.windY = this._randomWind(2.2);
        for (const p of this.players.values()) {
          p.ev.arrowsLeftInRound = 3;
          p.ev.botShootTimer = 1.0 + Math.random() * 0.9;
        }
      }
      return;
    }

    this.arena.roundTimer -= dt;
    let allEmpty = true;

    for (const p of this.players.values()) {
      if (p.ev.arrowsLeftInRound > 0) {
        allEmpty = false;
        if (p.isBot && !p.qteActive) {
          const cfg = this.botCfg;
          if (p.adrenaline >= 100 && Math.random() < cfg.qteChance) {
            p.adrenaline = 0;
            this._applyQteResult(p, 55 + Math.random() * (cfg.qteMax - 55));
            continue;
          } else if (p.adrenaline >= 100) {
            p.adrenaline = 40;
          }
          p.ev.botShootTimer -= dt;
          if (p.ev.botShootTimer <= 0) {
            const comp = p.ev.eagleArrows > 0 ? 0.018 : 0.085;
            const spread = cfg.shootErr * 1.15;
            const targetX = -this.arena.windX * comp + (Math.random() - 0.5) * spread;
            const targetY = -this.arena.windY * (comp * 0.75) + (Math.random() - 0.5) * spread;
            this._handleArcheryRelease(p, targetX, targetY, 0.95);
            p.ev.botShootTimer = cfg.shootDelay + Math.random() * 0.85;
          }
        }
      }
    }

    if (allEmpty || this.arena.roundTimer <= 0) {
      this.arena.roundCooldown = 1.25;
    }
  }

  // ==================== LAWN TENNIS (REAL 3D RALLY + Q SMASH / E DROP) ====================
  _handleTennisSwing(player, clientX) {
    const ev = player.ev;
    if (player.qteActive || ev.waitTimer > 0) return;
    if (typeof clientX === 'number') ev.playerX = clamp(clientX, -1, 1);
    const side = ev.ballX >= ev.playerX ? 'fh' : 'bh';
    ev.swingTimer = 0.30;
    ev.swingSide = side;

    if (ev.ballDir !== 1) {
      ev.lastHitText = 'WAIT!';
      return;
    }
    if (ev.ballZ < 0.56) {
      ev.lastHitText = 'EARLY!';
      return;
    }
    if (ev.ballZ > 1.24 || ev.bounces > 1) {
      ev.lastHitText = 'LATE!';
      return;
    }
    const reach = ev.hyperTimer > 0 ? 0.56 : 0.44;
    const offset = ev.ballX - ev.playerX;
    if (Math.abs(offset) > reach) {
      ev.lastHitText = 'OUT OF REACH!';
      return;
    }
    if (Math.abs(offset) <= reach) {
      const perfect = ev.ballZ >= 0.78 && ev.ballZ <= 1.06;
      ev.hits++;
      ev.combo++;
      ev.rally++;
      const squadMult = player.squadBoostTimer > 0 ? 1.15 : 1;
      const pts = Math.round(((perfect ? 140 : 95) + Math.min(ev.rally - 1, 6) * 20) * squadMult);
      ev.score += pts;
      ev.lastHitText = perfect
        ? (side === 'fh' ? `FOREHAND +${pts}` : `BACKHAND +${pts}`)
        : `RALLY x${ev.rally} +${pts}`;

      const steer = clamp(offset * 1.35 - ev.playerX * 0.42, -0.78, 0.78);
      ev.ballDir = -1;
      ev.bounces = 0;
      ev.shotKind = 'drive';
      ev.ballVx = steer;
      ev.ballVz = -(0.66 + Math.min(ev.rally * 0.03, 0.22));
      ev.ballVy = perfect ? 5.6 : 6.4;
      ev.ballY = Math.max(ev.ballY, 0.95);
      player.adrenaline = clamp(player.adrenaline + (perfect ? 26 : 18), 0, 100);
    }
  }

  _handleTennisSpecial(player, kind = 'smash', clientX) {
    const ev = player.ev;
    if (player.qteActive || ev.waitTimer > 0) return;
    const isSuper = player.adrenaline >= 100;
    const cost = isSuper ? 100 : 50;
    if (player.adrenaline < 50) {
      ev.lastHitText = 'NEED 50% BOOST!';
      return;
    }
    if (typeof clientX === 'number') ev.playerX = clamp(clientX, -1, 1);

    if (ev.ballDir !== 1 || ev.ballZ < 0.42 || ev.ballZ > 1.28) {
      ev.lastHitText = 'WAIT FOR BALL!';
      return;
    }
    const reach = 0.68;
    if (Math.abs(ev.ballX - ev.playerX) > reach) {
      ev.lastHitText = 'OUT OF REACH!';
      return;
    }

    player.adrenaline = Math.max(0, player.adrenaline - cost);
    ev.hits++;
    ev.combo++;
    ev.rally++;
    ev.swingTimer = 0.36;
    ev.bounces = 0;
    ev.ballDir = -1;
    ev.ballY = Math.max(ev.ballY, kind === 'smash' ? 2.15 : 1.05);

    if (kind === 'drop') {
      ev.swingSide = 'drop';
      ev.shotKind = 'drop';
      const targetSide = (ev.oppX || 0) >= 0 ? -0.58 : 0.58;
      ev.ballVx = clamp(targetSide - ev.ballX * 0.45, -0.72, 0.72);
      ev.ballVz = -0.39;
      ev.ballVy = 6.9;
      const pts = isSuper ? 300 : 210;
      ev.score += pts;
      ev.lastHitText = `DROP SHOT +${pts}!`;
      this.boostFeed.push({ text: `${player.name}: 🪶 DROP SHOT!`, team: player.team, at: this.eventElapsed });
    } else {
      ev.swingSide = 'smash';
      ev.shotKind = 'smash';
      const corner = (ev.oppX || 0) >= 0 ? -0.82 : 0.82;
      ev.ballVx = clamp(corner - ev.ballX * 0.5, -0.95, 0.95);
      ev.ballVz = isSuper ? -1.32 : -1.08;
      ev.ballVy = isSuper ? 2.1 : 2.9;
      const pts = isSuper ? 340 : 240;
      ev.score += pts;
      ev.lastHitText = isSuper ? `SUPER SMASH +${pts}!` : `POWER SMASH +${pts}!`;
      this.boostFeed.push({ text: `${player.name}: ⚡ ${isSuper ? 'SUPER ' : ''}SMASH!`, team: player.team, at: this.eventElapsed });
      if (isSuper) {
        for (const mate of this.players.values()) {
          if (mate.id !== player.id && mate.team === player.team) {
            mate.squadBoostTimer = 3.0;
            mate.adrenaline = clamp(mate.adrenaline + 25, 0, 100);
          }
        }
      }
    }
  }

  _tickTennis(dt) {
    const TENNIS_G = 14.5;
    for (const p of this.players.values()) {
      const ev = p.ev;
      ev.swingTimer = Math.max(0, ev.swingTimer - dt);
      ev.oppSwingTimer = Math.max(0, (ev.oppSwingTimer || 0) - dt);
      ev.hyperTimer = Math.max(0, ev.hyperTimer - dt);
      ev.botSpecialCooldown = Math.max(0, (ev.botSpecialCooldown || 0) - dt);

      if (ev.waitTimer > 0) {
        ev.waitTimer -= dt;
        if (ev.waitTimer <= 0) {
          ev.ballX = (Math.random() - 0.5) * 0.55;
          ev.ballVx = (Math.random() - 0.5) * 0.34;
          ev.ballY = 1.55;
          ev.ballVy = 5.4;
          ev.ballZ = 0.08;
          ev.ballVz = 0.52 + Math.random() * 0.08;
          ev.ballDir = 1;
          ev.bounces = 0;
          ev.shotKind = 'drive';
          ev.rally = 0;
          ev.oppZ = 0.04;
        }
        continue;
      }

      ev.ballZ += ev.ballVz * dt;
      ev.ballX += ev.ballVx * dt;
      ev.ballY += ev.ballVy * dt;
      ev.ballVy -= TENNIS_G * dt;

      if (ev.ballY <= 0.20 && ev.ballVy < 0) {
        ev.ballY = 0.20;
        const bounceDamp = ev.shotKind === 'drop' ? 0.38 : ev.shotKind === 'smash' ? 0.72 : 0.62;
        ev.ballVy = Math.abs(ev.ballVy) * bounceDamp;
        ev.bounces++;
        if (ev.shotKind === 'drop') {
          ev.ballVz *= 0.45;
          ev.ballVx *= 0.55;
        }
      }

      const targetOppZ = ev.ballDir === -1 && ev.shotKind === 'drop' ? 0.36 : 0.04;
      const oppSpeed = ev.shotKind === 'smash' ? 2.4 : 4.2;
      if (ev.ballDir === -1) {
        ev.oppX += (ev.ballX - ev.oppX) * Math.min(1, oppSpeed * dt);
        ev.oppZ += (targetOppZ - ev.oppZ) * Math.min(1, 2.2 * dt);
      } else {
        ev.oppX += (0 - ev.oppX) * Math.min(1, 2.0 * dt);
        ev.oppZ += (0.04 - ev.oppZ) * Math.min(1, 1.8 * dt);
      }

      if (p.isBot && !p.qteActive) {
        const cfg = this.botCfg;
        if (ev.ballDir === 1) {
          ev.playerX += (ev.ballX - ev.playerX) * Math.min(1, cfg.ttTrack * 0.85 * dt);
          if (ev.ballZ >= 0.82 && ev.ballZ <= 1.04 && ev.swingTimer <= 0) {
            if (p.adrenaline >= 50 && Math.random() < cfg.qteChance * 0.45 && ev.botSpecialCooldown <= 0) {
              this._handleTennisSpecial(p, Math.random() < 0.6 ? 'smash' : 'drop', ev.playerX);
              ev.botSpecialCooldown = 2.6;
            } else if (Math.random() > cfg.ttMissChance) {
              this._handleTennisSwing(p, ev.playerX + (Math.random() - 0.5) * 0.22);
            } else {
              ev.swingTimer = 0.36;
            }
          }
        }
      }

      if (ev.ballDir === 1 && (ev.ballZ > 1.24 || ev.bounces >= 2)) {
        ev.combo = 0;
        ev.rally = 0;
        ev.lastHitText = ev.bounces >= 2 ? 'DOUBLE BOUNCE!' : 'OUT!';
        ev.waitTimer = 0.65;
      } else if (ev.ballDir === -1 && (ev.ballZ <= Math.max(0.06, ev.oppZ) || (ev.ballZ < 0.48 && ev.bounces >= 2))) {
        const missDist = Math.abs(ev.ballX - ev.oppX);
        const dropShort = ev.shotKind === 'drop' && ev.ballZ > 0.26 && ev.oppZ < 0.24;
        const oppMiss = dropShort || missDist > 0.38 || (ev.shotKind === 'smash' && Math.random() < 0.62);
        ev.oppSwingTimer = 0.30;
        ev.oppSwingSide = ev.ballX >= ev.oppX ? 'fh' : 'bh';
        if (oppMiss) {
          ev.winners++;
          const bonus = ev.shotKind === 'drop' ? 280 : ev.shotKind === 'smash' ? 320 : 220;
          ev.score += bonus;
          ev.lastHitText = ev.shotKind === 'drop' ? `DROP WINNER +${bonus}!` : ev.shotKind === 'smash' ? `SMASH ACE +${bonus}!` : `WINNER +${bonus}!`;
          ev.rally = 0;
          ev.waitTimer = 0.8;
        } else {
          ev.ballDir = 1;
          ev.bounces = 0;
          ev.shotKind = 'drive';
          ev.ballZ = Math.max(0.08, ev.oppZ);
          ev.ballVz = clamp(0.54 + ev.rally * 0.032, 0.54, 0.84);
          ev.ballVx = clamp((Math.random() - 0.5) * 0.68 - ev.ballX * 0.28, -0.62, 0.62);
          ev.ballVy = 5.5;
          ev.ballY = 1.05;
        }
      }
    }

    if (this.phaseTimer <= 0) {
      const ranked = [...this.players.values()].sort((a, b) => b.ev.score - a.ev.score);
      this._finalizeEvent(
        ranked.map((p, idx) => ({
          playerId: p.id,
          rank: idx + 1,
          fouled: false,
          unfinished: (p.ev.hits || 0) === 0 && (p.ev.winners || 0) === 0 && (p.ev.score || 0) === 0,
          stat:
            (p.ev.hits || 0) === 0 && (p.ev.winners || 0) === 0 && (p.ev.score || 0) === 0
              ? 'DNF (0 hits)'
              : `${p.ev.score} pts (${p.ev.winners} W)`,
        }))
      );
    }
  }

  // ==================== BASKETBALL 3PT ====================
  _handleBasketballShoot(player, rawPower, rawAimX) {
    const ev = player.ev;
    if (player.qteActive || ev.inFlight) return;
    const power = clamp(Number(rawPower) || 0.67, 0.15, 1);
    const aimX = clamp(Number(rawAimX) || 0, -0.7, 0.7);
    ev.shots++;
    ev.inFlight = true;
    ev.flightTimer = 0;
    ev.shotPower = power;
    ev.shotAimX = aimX;

    const onFire = ev.fireTimer > 0 || player.squadBoostTimer > 0;
    const targetPower = typeof ev.sweetSpot === 'number' ? ev.sweetSpot : 0.67;
    const tolPower = onFire ? 0.22 : 0.15;
    const tolAim = onFire ? 0.48 : 0.38;
    const errP = Math.abs(power - targetPower);
    const errA = Math.abs(aimX);

    const made = errP <= tolPower && errA <= tolAim;
    const swish = made && errP <= 0.055 && errA <= 0.15;
    const isMoneyball = ev.shots % 3 === 0;
    ev.shotMade = made;
    ev.shotSwish = swish;
    ev.lastShotSeq = (ev.lastShotSeq || 0) + 1;

    if (made) {
      ev.makes++;
      ev.streak++;
      const pts = (swish ? 3 : 2) + (isMoneyball ? 1 : 0) + (ev.fireTimer > 0 ? 2 : 0);
      ev.score += pts;
      ev.lastShotPts = pts;
      ev.lastShotResult = isMoneyball ? 'MONEYBALL' : swish ? 'SWISH' : 'MADE';
      if (isMoneyball) {
        this.boostFeed.push({ text: `${player.name}: MONEYBALL +${pts}!`, team: player.team, at: this.eventElapsed });
      }
      if (ev.fireTimer <= 0) {
        player.adrenaline = clamp(player.adrenaline + (swish ? 28 : 20) + (isMoneyball ? 10 : 0), 0, 100);
      }
    } else {
      ev.streak = 0;
      ev.lastShotPts = 0;
      ev.lastShotResult = errP > 0.28 || errA > 0.52 ? 'AIRBALL' : 'RIM';
    }

    // Shift the sweet-spot zone every single shot for dynamic skill play!
    ev.sweetSpot = Number((0.36 + Math.random() * 0.48).toFixed(2));
  }

  _tickBasketball(dt) {
    for (const p of this.players.values()) {
      const ev = p.ev;
      ev.fireTimer = Math.max(0, ev.fireTimer - dt);

      if (ev.inFlight) {
        ev.flightTimer += dt;
        if (ev.flightTimer >= ev.flightDuration) {
          ev.inFlight = false;
          ev.spot = (ev.spot + 1) % 3;
        }
        continue;
      }

      if (p.isBot && !p.qteActive) {
        const cfg = this.botCfg;
        if (p.adrenaline >= 100 && Math.random() < cfg.qteChance) {
          p.adrenaline = 0;
          this._applyQteResult(p, 55 + Math.random() * (cfg.qteMax - 55));
          continue;
        }
        ev.botShootTimer -= dt;
        if (ev.botShootTimer <= 0) {
          const targetPwr = typeof ev.sweetSpot === 'number' ? ev.sweetSpot : 0.67;
          const pwr = clamp(targetPwr + (Math.random() - 0.5) * cfg.shootErr, 0.2, 0.96);
          const aim = (Math.random() - 0.5) * (cfg.shootErr * 1.45);
          this._handleBasketballShoot(p, pwr, aim);
          ev.botShootTimer = cfg.shootDelay + Math.random() * 0.7;
        }
      }
    }

    if (this.phaseTimer <= 0) {
      const ranked = [...this.players.values()].sort((a, b) => b.ev.score - a.ev.score);
      this._finalizeEvent(
        ranked.map((p, idx) => ({
          playerId: p.id,
          rank: idx + 1,
          fouled: false,
          unfinished: (p.ev.shots || 0) === 0,
          stat: (p.ev.shots || 0) === 0 ? 'DNF (0 shots)' : `${p.ev.score} pts (${p.ev.makes}/${p.ev.shots})`,
        }))
      );
    }
  }

  // ==================== SCORING & SUMMARY ====================
  _finalizeEvent(rankedRows) {
    const placementPoints = this.mode === '1v1' ? [10, 5] : [10, 6, 4, 2];
    const teamEventTotal = { alpha: 0, bravo: 0 };

    rankedRows.forEach((row, idx) => {
      const p = this.players.get(row.playerId);
      if (!p) return;
      const pts = placementPoints[idx] ?? 1;
      row.pointsAwarded = pts;
      row.name = p.name;
      row.country = p.country;
      row.team = p.team;
      p.totalMatchPoints += pts;
      teamEventTotal[p.team] += pts;

      if (idx === 0) p.medals.gold++;
      else if (idx === 1) p.medals.silver++;
      else if (idx === 2) p.medals.bronze++;
    });

    const teamDelta = { alpha: 0, bravo: 0 };
    if (teamEventTotal.alpha > teamEventTotal.bravo) {
      teamDelta.alpha = EVENT_TEAM_POINTS.win;
      teamDelta.bravo = EVENT_TEAM_POINTS.loss;
    } else if (teamEventTotal.bravo > teamEventTotal.alpha) {
      teamDelta.bravo = EVENT_TEAM_POINTS.win;
      teamDelta.alpha = EVENT_TEAM_POINTS.loss;
    } else {
      teamDelta.alpha = EVENT_TEAM_POINTS.draw;
      teamDelta.bravo = EVENT_TEAM_POINTS.draw;
    }
    this.teamScores.alpha += teamDelta.alpha;
    this.teamScores.bravo += teamDelta.bravo;

    this.eventHistory.push({
      matchId: this.matchId,
      eventId: this.currentEventId,
      teamEventTotal,
      teamDelta,
      teamScoresAfter: { alpha: this.teamScores.alpha, bravo: this.teamScores.bravo },
      rows: rankedRows,
    });

    this.phase = 'event_summary';
    this.phaseTimer = 3.5;
    this.broadcastState();
  }

  getPublicInfo() {
    return {
      code: this.code,
      mode: this.mode,
      playlistId: this.playlistId,
      phase: this.phase,
      humans: this.humanCount(),
      totalPlayers: this.players.size,
      maxPlayers: this.maxPlayers,
    };
  }

  buildSnapshot(forPlayerId = null) {
    const players = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      country: p.country,
      team: p.team,
      isBot: p.isBot,
      ready: p.ready,
      connected: p.connected,
      adrenaline: Math.round(p.adrenaline),
      combo: p.combo,
      qteActive: p.qteActive,
      qteResult: p.qteResult,
      squadBoostTimer: Number(p.squadBoostTimer.toFixed(2)),
      totalMatchPoints: p.totalMatchPoints,
      medals: p.medals,
      ev: p.ev,
    }));

    return {
      type: 'state',
      youId: forPlayerId,
      code: this.code,
      matchSeq: this.matchSeq,
      matchId: this.matchId,
      hostId: this.hostId,
      mode: this.mode,
      playlistId: this.playlistId,
      difficulty: this.difficulty,
      fillBots: this.fillBots,
      isPublic: this.isPublic,
      phase: this.phase,
      eventIndex: this.eventIndex,
      eventCount: this.eventQueue.length,
      currentEventId: this.currentEventId,
      phaseTimer: Number(Math.max(0, this.phaseTimer).toFixed(2)),
      eventElapsed: Number(this.eventElapsed.toFixed(2)),
      teamScores: this.teamScores,
      teamsMeta: TEAMS,
      boostFeed: this.boostFeed,
      arena: this.arena,
      players,
      eventHistory: this.eventHistory,
    };
  }

  sendToPlayer(playerId, obj) {
    const ws = this.clients.get(playerId);
    if (ws && !ws.closed) ws.sendJSON(obj);
  }

  broadcastState() {
    for (const [playerId, ws] of this.clients.entries()) {
      if (!ws.closed) ws.sendJSON(this.buildSnapshot(playerId));
    }
  }
}
