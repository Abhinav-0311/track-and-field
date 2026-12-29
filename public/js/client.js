import { COUNTRIES, EVENTS, MODES, PLAYLISTS, TEAMS, clamp } from '/shared/constants.js';
import { sfx } from './audio.js';
import { QteController } from './qte.js';
import { ArenaRenderer } from './renderer.js';

const $ = (id) => document.getElementById(id);

const els = {
  menuOverlay: $('menuOverlay'),
  homePanel: $('homePanel'),
  roomLobbyPanel: $('roomLobbyPanel'),
  hudOverlay: $('hudOverlay'),
  connStatusPill: $('connStatusPill'),
  appearanceSelect: $('appearanceSelect'),
  noticeBanner: $('noticeBanner'),
  errorBanner: $('errorBanner'),

  inviteJoinView: $('inviteJoinView'),
  standardLobbyView: $('standardLobbyView'),
  inviteCodeBadge: $('inviteCodeBadge'),
  inviteNameInput: $('inviteNameInput'),
  inviteJoinBtn: $('inviteJoinBtn'),
  showFullLobbyBtn: $('showFullLobbyBtn'),

  playerNameInput: $('playerNameInput'),
  countrySelect: $('countrySelect'),
  createDifficultySelect: $('createDifficultySelect'),
  createModeSelect: $('createModeSelect'),
  createPlaylistSelect: $('createPlaylistSelect'),
  createVisibilitySelect: $('createVisibilitySelect'),
  playSoloBtn: $('playSoloBtn'),
  playSoloLabel: $('playSoloLabel'),
  playSoloHint: $('playSoloHint'),
  quickTrySprintBtn: $('quickTrySprintBtn'),
  createRoomBtn: $('createRoomBtn'),
  joinCodeInput: $('joinCodeInput'),
  joinRoomBtn: $('joinRoomBtn'),
  refreshRoomsBtn: $('refreshRoomsBtn'),
  activeRoomsList: $('activeRoomsList'),
  sportShowcaseGrid: $('sportShowcaseGrid'),

  careerMatches: $('careerMatches'),
  careerWins: $('careerWins'),
  careerGolds: $('careerGolds'),
  careerBest: $('careerBest'),
  careerStreak: $('careerStreak'),
  resetCareerBtn: $('resetCareerBtn'),

  lobbyRoomCode: $('lobbyRoomCode'),
  copyCodeBtn: $('copyCodeBtn'),
  copyLinkBtn: $('copyLinkBtn'),
  switchTeamBtn: $('switchTeamBtn'),
  leaveRoomBtn: $('leaveRoomBtn'),
  lobbyPlayerCount: $('lobbyPlayerCount'),
  lobbyMaxCount: $('lobbyMaxCount'),
  lobbyPlayerList: $('lobbyPlayerList'),
  lobbyModeSelect: $('lobbyModeSelect'),
  lobbyPlaylistSelect: $('lobbyPlaylistSelect'),
  lobbyVisibilitySelect: $('lobbyVisibilitySelect'),
  lobbyDifficultySelect: $('lobbyDifficultySelect'),
  lobbyBotsSelect: $('lobbyBotsSelect'),
  readyBtn: $('readyBtn'),
  startMatchBtn: $('startMatchBtn'),
  waitingHostNote: $('waitingHostNote'),

  hudRoomCode: $('hudRoomCode'),
  hudPingVal: $('hudPingVal'),
  hudAlphaScore: $('hudAlphaScore'),
  hudBravoScore: $('hudBravoScore'),
  hudModeTitle: $('hudModeTitle'),
  hudTimerOrWave: $('hudTimerOrWave'),
  hudMatchupStrip: $('hudMatchupStrip'),
  raceProgressStrip: $('raceProgressStrip'),
  hudSubInfo: $('hudSubInfo'),
  hudMyScore: $('hudMyScore'),
  archeryWindHud: $('archeryWindHud'),
  windArrowGroup: $('windArrowGroup'),
  windSpeedVal: $('windSpeedVal'),
  windDirVal: $('windDirVal'),
  timeOfDayBtn: $('timeOfDayBtn'),
  hawkeyeCallout: $('hawkeyeCallout'),
  touchToggleBtn: $('touchToggleBtn'),
  muteBtn: $('muteBtn'),
  volumeSlider: $('volumeSlider'),
  hudScoreboardBtn: $('hudScoreboardBtn'),
  hudLeaveBtn: $('hudLeaveBtn'),
  boostFeedBox: $('boostFeedBox'),

  adrenalinePct: $('adrenalinePct'),
  adrenalineFill: $('adrenalineFill'),
  surgeBtn: $('surgeBtn'),
  firstCuePill: $('firstCuePill'),
  eventControls: $('eventControls'),
  stageModal: $('stageModal'),
  scoreboardModal: $('scoreboardModal'),
  gameCanvas: $('gameCanvas'),
};

let ws = null;
let pingTimer = null;
let state = null;
let lastRenderedEventId = null;
let lastPhase = null;
let lastDynamicStage = null;
let lastRaceStarted = false;
let lastMissedBeatAt = -1;
let forceTouch = false;
let lastTouchUi = null;
let lastRoomCode = null;
let reconnectToken = null;
let intentionalLeave = false;
const recordedSummaryKeys = new Set();
const newPBEvents = new Set();
let activeMatchIdSeen = null;
let lastModalKey = '';
let rematchPending = false;
let firstAttemptKey = '';
let firstAttemptDone = false;
let errTimer = null;
let noticeTimer = null;
const pendingMsgs = [];
let wakeTimer = null;

function resolveNetConfig() {
  const cfg = window.TF_NET || {};
  const params = new URLSearchParams(window.location.search);
  const override = (params.get('backend') || '').trim().replace(/\/+$/, '');
  const raw = override || String(cfg.apiBase || cfg.wsUrl || '').trim().replace(/\/+$/, '');
  if (!raw) {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return {
      apiBase: '',
      wsUrl: `${proto}//${window.location.host}`,
      backendOverride: '',
    };
  }
  try {
    const parsed = new URL(raw);
    const isSecure = parsed.protocol === 'https:' || parsed.protocol === 'wss:';
    const httpBase = `${isSecure ? 'https:' : 'http:'}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
    const wsUrl = `${isSecure ? 'wss:' : 'ws:'}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
    return { apiBase: httpBase, wsUrl, backendOverride: override };
  } catch {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return { apiBase: '', wsUrl: `${proto}//${window.location.host}`, backendOverride: '' };
  }
}

const NET = resolveNetConfig();

const localInput = {
  aimX: 0.5,
  aimY: 0.5,
  archAimX: 0,
  archAimY: 0,
  effectiveArchX: 0,
  effectiveArchY: 0,
  archDrawing: false,
  archDraw: 0,
  tennisX: 0,
  tennisMoveVel: 0,
  tennisSwingAnim: 0,
  tennisSwingSide: 'fh',
  tennisLastMoveAt: 0,
  bballCharging: false,
  bballPower: 0,
  keysDown: new Set(),
};

let hawkTimer = null;
function showHawkEye(kicker, headline, sub, tone = 'normal') {
  if (!els.hawkeyeCallout) return;
  els.hawkeyeCallout.className = `hawkeye-callout${tone === 'foul' ? ' hk-foul' : tone === 'perfect' ? ' hk-perfect' : ''}`;
  els.hawkeyeCallout.innerHTML = `<span class="hk-kicker">${kicker}</span><strong>${headline}</strong><span class="hk-sub">${sub}</span>`;
  clearTimeout(hawkTimer);
  hawkTimer = setTimeout(() => els.hawkeyeCallout.classList.add('hidden'), 1900);
}

const renderer = new ArenaRenderer(els.gameCanvas, $('worldPopups'), {
  onHawkEye: showHawkEye,
  onTennisBounce: () => sfx.tennisBounce(),
  onApplause: () => sfx.applause(),
  onGasp: () => sfx.crowdGasp(),
});

const SKY_MODES = [
  { id: 'day', label: 'DAY' },
  { id: 'golden', label: 'GOLD' },
  { id: 'night', label: 'NIGHT' },
];
let skyModeIdx = 0;

const qte = new QteController({
  dockEl: $('qteDock'),
  titleEl: $('qteTitle'),
  arenaEl: $('qteArena'),
  meterFillEl: $('qteMeterFill'),
  tierTextEl: $('qteTierText'),
  onFinish: (score) => send({ type: 'qte_result', score }),
});

function loadCareer() {
  try {
    const parsed = JSON.parse(localStorage.getItem('ga-career') || localStorage.getItem('rio-career') || 'null');
    if (parsed && typeof parsed === 'object') {
      return {
        matches: Number(parsed.matches) || 0,
        wins: Number(parsed.wins) || 0,
        golds: Number(parsed.golds) || 0,
        best: Number(parsed.best) || 0,
        streak: Number(parsed.streak) || 0,
        recordedMatchIds: Array.isArray(parsed.recordedMatchIds) ? parsed.recordedMatchIds.slice(-50) : [],
      };
    }
  } catch {}
  return { matches: 0, wins: 0, golds: 0, best: 0, streak: 0, recordedMatchIds: [] };
}

function saveCareer(data) {
  try {
    localStorage.setItem('ga-career', JSON.stringify(data));
  } catch {}
  renderCareer();
}

function renderCareer() {
  const c = loadCareer();
  els.careerMatches.textContent = c.matches;
  els.careerWins.textContent = c.wins;
  els.careerGolds.textContent = c.golds;
  els.careerBest.textContent = c.best;
  els.careerStreak.textContent = c.streak;
}

function loadPBs() {
  try {
    return JSON.parse(localStorage.getItem('ga-pbs') || '{}') || {};
  } catch {
    return {};
  }
}

function savePB(evId, label, numericVal, lowerIsBetter = false) {
  if (!evId || !Number.isFinite(numericVal) || numericVal <= 0) return false;
  const pbs = loadPBs();
  const prev = pbs[evId];
  const isBetter = !prev || (lowerIsBetter ? numericVal < prev.val : numericVal > prev.val);
  if (isBetter) {
    pbs[evId] = { val: numericVal, label };
    try {
      localStorage.setItem('ga-pbs', JSON.stringify(pbs));
    } catch {}
    renderShowcaseCards();
    return true;
  }
  return false;
}

function isTouchUi() {
  if (forceTouch || document.body.classList.contains('touch-pad-on')) return true;
  return Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches && window.innerWidth <= 960);
}

function updatePlaySoloCopy() {
  const plId = els.createPlaylistSelect?.value || 'decathlon';
  const pl = PLAYLISTS[plId] || PLAYLISTS.decathlon;
  const diffSel = els.createDifficultySelect;
  const diffRaw = diffSel?.options?.[diffSel.selectedIndex]?.text || 'Rookie';
  const diffShort = diffRaw.replace(/\s*\(.*\)/, '');
  let btnText = `Play ${pl.label}`;
  let hintText = `vs ${diffShort} AI · Saves your PB & record`;

  if (plId === 'decathlon') {
    btnText = 'Play 10-Sport Championship';
    hintText = `Full 10-sport run (~3 min) · vs ${diffShort} AI · Saves PB & record`;
  } else if (plId === 'medley') {
    btnText = 'Play 4-Sport Medley';
    hintText = `Sprint, Archery, Tennis & Hoops · vs ${diffShort} AI`;
  } else if (plId === 'track') {
    btnText = 'Play Track & Aquatics (3)';
    hintText = `Sprint, Hurdles & Swimming · vs ${diffShort} AI`;
  } else if (plId === 'courts') {
    btnText = 'Play Courts & Range (4)';
    hintText = `Archery, Skeet, Tennis & Hoops · vs ${diffShort} AI`;
  } else if (pl.events?.length === 1) {
    const ev = EVENTS.find((e) => e.id === pl.events[0]);
    if (ev) {
      btnText = `Play ${ev.name} (1 Sport)`;
      hintText = `Quick solo event · vs ${diffShort} AI · Try to beat your PB`;
    }
  }
  if (els.playSoloLabel) els.playSoloLabel.textContent = btnText;
  if (els.playSoloHint) els.playSoloHint.textContent = hintText;
}

function renderShowcaseCards() {
  if (!els.sportShowcaseGrid) return;
  const pbs = loadPBs();
  els.sportShowcaseGrid.innerHTML = EVENTS.map(
    (ev, idx) => `
    <button type="button" class="mini-card playable" data-quick-sport="${ev.id}" title="Play ${ev.name} now">
      <span class="chip ${idx === 0 || idx === 9 ? 'chip-accent' : ''}">${ev.category}</span>
      <strong>${ev.name}</strong>
      <p>${ev.subtitle}</p>
      ${pbs[ev.id]?.label ? `<span class="mini-pb">Best: ${pbs[ev.id].label}</span>` : ''}
      <span class="mini-play-cue">Play →</span>
    </button>`
  ).join('');

  els.sportShowcaseGrid.querySelectorAll('[data-quick-sport]').forEach((card) => {
    card.addEventListener('click', () => {
      sfx.uiClick();
      send({
        type: 'create_room',
        name: els.playerNameInput.value || 'Striker',
        country: els.countrySelect.value,
        mode: '1v1',
        playlist: card.dataset.quickSport,
        difficulty: els.createDifficultySelect?.value || 'rookie',
        isPublic: false,
        autoStart: true,
      });
    });
  });
}

function flashPad(btnId) {
  const el = document.getElementById(btnId);
  if (!el) return;
  el.classList.add('tap-flash');
  clearTimeout(el._flashTimer);
  el._flashTimer = setTimeout(() => el.classList.remove('tap-flash'), 90);
}

function applyTheme(mode) {
  try {
    localStorage.setItem('ga-appearance', mode);
  } catch {}
  const sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = mode === 'dark' || (mode === 'system' && sysDark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.content = dark ? '#0B0B0C' : '#F4EFE6';
  });
}

function initUI() {
  // Appearance
  let savedTheme = 'system';
  try {
    savedTheme = localStorage.getItem('ga-appearance') || localStorage.getItem('rio-appearance') || 'system';
  } catch {}
  els.appearanceSelect.value = savedTheme;
  els.appearanceSelect.addEventListener('change', () => applyTheme(els.appearanceSelect.value));

  // Populate Countries & Playlists
  COUNTRIES.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.code;
    opt.textContent = `${c.flag} ${c.name}`;
    els.countrySelect.appendChild(opt);
  });

  Object.values(PLAYLISTS).forEach((pl) => {
    [els.createPlaylistSelect, els.lobbyPlaylistSelect].forEach((sel) => {
      const opt = document.createElement('option');
      opt.value = pl.id;
      opt.textContent = pl.label;
      sel.appendChild(opt);
    });
  });

  // Populate clickable 10-Sport Showcase Grid with Personal Bests
  renderShowcaseCards();
  updatePlaySoloCopy();
  els.createPlaylistSelect?.addEventListener('change', updatePlaySoloCopy);
  els.createDifficultySelect?.addEventListener('change', updatePlaySoloCopy);

  // Handle ?room=CODE invite-first view
  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get('room');
  if (roomParam) {
    const code = roomParam.trim().toUpperCase();
    els.joinCodeInput.value = code;
    els.inviteCodeBadge.textContent = code;
    els.inviteJoinView.classList.remove('hidden');
    els.standardLobbyView.classList.add('hidden');
  }

  renderCareer();
}

function connectWS() {
  ws = new WebSocket(NET.wsUrl);
  if (wakeTimer) clearTimeout(wakeTimer);
  wakeTimer = setTimeout(() => {
    if (ws && ws.readyState === WebSocket.CONNECTING) {
      els.connStatusPill.textContent = 'Waking server (~50s)…';
      els.connStatusPill.className = 'conn-pill conn-connecting';
    }
  }, 4500);

  ws.addEventListener('open', () => {
    if (wakeTimer) {
      clearTimeout(wakeTimer);
      wakeTimer = null;
    }
    els.connStatusPill.textContent = 'Connected';
    els.connStatusPill.className = 'conn-pill conn-ok';
    clearNotice();
    if (pingTimer) clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN) send({ type: 'ping', t: Date.now() });
    }, 3000);
    if (lastRoomCode && !intentionalLeave) {
      els.connStatusPill.textContent = `Rejoining ${lastRoomCode}…`;
      send({
        type: 'join_room',
        code: lastRoomCode,
        reconnectToken,
        name: els.playerNameInput.value || 'Striker',
        country: els.countrySelect.value,
      });
    }
    intentionalLeave = false;
    while (pendingMsgs.length > 0 && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(pendingMsgs.shift()));
    }
  });

  ws.addEventListener('message', (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }

    if (msg.type === 'pong') {
      const rtt = Math.max(1, Date.now() - msg.t);
      els.hudPingVal.textContent = `${rtt} ms`;
      return;
    }
    if (msg.type === 'session') {
      lastRoomCode = msg.code || lastRoomCode;
      if (msg.reconnectToken) reconnectToken = msg.reconnectToken;
      return;
    }
    if (msg.type === 'error') {
      rematchPending = false;
      const rematchBtn = document.getElementById('rematchBtn');
      if (rematchBtn) {
        rematchBtn.disabled = false;
        rematchBtn.textContent = state?.eventCount === 1 ? 'Play Again' : 'Rematch';
      }
      if (String(msg.message || '').toLowerCase().includes('not found') || String(msg.message || '').toLowerCase().includes('full')) {
        lastRoomCode = null;
        reconnectToken = null;
      }
      showError(msg.message);
      return;
    }
    if (msg.type === 'left_room') {
      lastRoomCode = null;
      reconnectToken = null;
      state = null;
      lastModalKey = '';
      rematchPending = false;
      activeMatchIdSeen = null;
      qte.stop(false);
      els.firstCuePill?.classList.add('hidden');
      showScreen('home');
      refreshPublicRooms();
      return;
    }
    if (msg.type === 'qte_trigger') {
      qte.start({ eventId: msg.eventId, qteType: msg.qteType, contextLabel: msg.contextLabel });
      return;
    }
    if (msg.type === 'state') {
      state = msg;
      if (msg.code) lastRoomCode = msg.code;
      onStateUpdate();
    }
  });

  ws.addEventListener('close', () => {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
    sfx.stopAmbience();
    els.connStatusPill.textContent = 'Reconnecting…';
    els.connStatusPill.className = 'conn-pill conn-connecting';
    setTimeout(connectWS, 1500);
  });
}

const FIRST_ACTION_TYPES = new Set([
  'sprint_tap',
  'jump_press',
  'throw_action',
  'shot_release',
  'archery_release',
  'skeet_fire',
  'tennis_swing',
  'tennis_special',
  'bball_shoot',
]);

function send(obj) {
  if (obj && FIRST_ACTION_TYPES.has(obj.type)) {
    firstAttemptDone = true;
  }
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  } else if (obj && (obj.type === 'create_room' || obj.type === 'join_room')) {
    if (!pendingMsgs.some((m) => m.type === obj.type && m.playlist === obj.playlist && m.code === obj.code)) {
      pendingMsgs.push(obj);
    }
    showNotice('Connecting to server… starting automatically.');
  }
}

function clearNotice() {
  clearTimeout(noticeTimer);
  els.noticeBanner?.classList.add('hidden');
}

function showNotice(msg) {
  if (!els.noticeBanner) return;
  els.errorBanner.classList.add('hidden');
  els.noticeBanner.textContent = msg;
  els.noticeBanner.classList.remove('hidden');
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => els.noticeBanner.classList.add('hidden'), 5000);
}

function showError(msg) {
  clearNotice();
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove('hidden');
  clearTimeout(errTimer);
  errTimer = setTimeout(() => els.errorBanner.classList.add('hidden'), 4200);
}

function showScreen(screen) {
  const inGame = screen === 'game';
  els.menuOverlay.classList.toggle('hidden', inGame);
  els.homePanel.classList.toggle('hidden', screen !== 'home');
  els.roomLobbyPanel.classList.toggle('hidden', screen !== 'lobby');
  els.hudOverlay.classList.toggle('hidden', !inGame);
}

async function refreshPublicRooms() {
  try {
    const res = await fetch(`${NET.apiBase}/api/rooms`);
    const data = await res.json();
    const rooms = data.rooms || [];
    if (rooms.length === 0) {
      els.activeRoomsList.innerHTML = '<div class="empty-rooms">No public rooms open. Create a match room above.</div>';
      return;
    }
    els.activeRoomsList.innerHTML = rooms
      .map(
        (r) => `
      <div class="room-row">
        <div>
          <strong>${r.code}</strong> · ${MODES[r.mode]?.label || r.mode}
          <span style="color:var(--muted);"> (${r.humans}/${r.maxPlayers})</span>
        </div>
        <button type="button" class="btn-secondary" data-join="${r.code}">Join</button>
      </div>`
      )
      .join('');

    els.activeRoomsList.querySelectorAll('[data-join]').forEach((btn) => {
      btn.addEventListener('click', () => {
        send({
          type: 'join_room',
          code: btn.dataset.join,
          name: els.playerNameInput.value,
          country: els.countrySelect.value,
        });
      });
    });
  } catch {
    els.activeRoomsList.innerHTML = '<div class="empty-rooms">Could not load rooms.</div>';
  }
}

function clearHeldInputs(releaseActive = false) {
  localInput.keysDown.clear();
  if (releaseActive) {
    if (localInput.archDrawing) releaseBow();
    if (localInput.bballCharging) releaseBasketballShot();
  } else {
    localInput.archDrawing = false;
    localInput.archDraw = 0;
    localInput.bballCharging = false;
    localInput.bballPower = 0;
  }
}

function onStateUpdate() {
  if (!state) return;
  if (state.matchId && state.matchId !== activeMatchIdSeen) {
    activeMatchIdSeen = state.matchId;
    newPBEvents.clear();
    rematchPending = false;
  }
  if (state.phase !== 'podium') {
    rematchPending = false;
  }
  if (state.phase !== lastPhase || state.currentEventId !== lastRenderedEventId) {
    clearHeldInputs(false);
    lastPhase = state.phase;
    lastMissedBeatAt = -1;
  }
  if (state.phase === 'lobby') {
    lastModalKey = '';
    activeMatchIdSeen = null;
    rematchPending = false;
    lastRaceStarted = false;
    sfx.stopAmbience();
    qte.stop(false);
    lastRenderedEventId = null;
    els.firstCuePill?.classList.add('hidden');
    showScreen('lobby');
    renderLobby();
    return;
  }
  sfx.startAmbience();
  showScreen('game');
  renderHud();
}

function renderLobby() {
  const isHost = state.hostId === state.youId;
  els.lobbyRoomCode.textContent = state.code;
  els.lobbyPlayerCount.textContent = state.players.length;
  els.lobbyMaxCount.textContent = MODES[state.mode]?.maxPlayers || 2;

  els.lobbyModeSelect.disabled = !isHost;
  els.lobbyPlaylistSelect.disabled = !isHost;
  els.lobbyVisibilitySelect.disabled = !isHost;
  if (els.lobbyDifficultySelect) {
    els.lobbyDifficultySelect.disabled = !isHost;
    els.lobbyDifficultySelect.value = state.difficulty || 'rookie';
  }
  els.lobbyBotsSelect.disabled = !isHost;
  els.lobbyModeSelect.value = state.mode;
  els.lobbyPlaylistSelect.value = state.playlistId;
  els.lobbyVisibilitySelect.value = state.isPublic ? 'public' : 'private';
  els.lobbyBotsSelect.value = String(state.fillBots);

  els.startMatchBtn.classList.toggle('hidden', !isHost);
  els.waitingHostNote.classList.toggle('hidden', isHost);

  const me = state.players.find((p) => p.id === state.youId);
  els.readyBtn.textContent = me?.ready ? 'Unready' : 'Ready Up';

  els.lobbyPlayerList.innerHTML = state.players
    .map((p) => {
      const c = COUNTRIES.find((ct) => ct.code === p.country) || COUNTRIES[0];
      return `
      <li class="player-item ${p.team}">
        <div>
          <span title="${c.name}">${c.flag}</span> <strong>${p.name}</strong> ${p.id === state.hostId ? '<span class="host-tag">HOST</span>' : ''}
          <span style="font-size:0.78rem;color:var(--muted);">(${c.code} · ${TEAMS[p.team]?.short})</span>
        </div>
        <span style="font-size:0.78rem;font-weight:700;color:${p.ready ? 'var(--ok-ink)' : 'var(--muted)'};">
          ${p.ready ? 'READY' : 'WAITING'}
        </span>
      </li>`;
    })
    .join('');
}

function renderHud() {
  const evMeta = EVENTS.find((e) => e.id === state.currentEventId) || EVENTS[0];
  const me = state.players.find((p) => p.id === state.youId);

  if (state.phase === 'active' && state.arena?.started && !lastRaceStarted) {
    lastRaceStarted = true;
    sfx.pistolCrack();
  } else if (state.phase !== 'active') {
    lastRaceStarted = false;
  }

  els.hudRoomCode.textContent = state.code;
  els.hudAlphaScore.textContent = state.teamScores?.alpha ?? 0;
  els.hudBravoScore.textContent = state.teamScores?.bravo ?? 0;
  els.hudModeTitle.textContent = `SPORT ${state.eventIndex + 1}/${state.eventCount} · ${evMeta.name.toUpperCase()}`;
  const isMultiAttempt = ['longjump', 'javelin', 'shotput'].includes(state.currentEventId) && state.phase === 'active';
  const liveTimer = isMultiAttempt && typeof state.arena?.attemptTimer === 'number' ? state.arena.attemptTimer : state.phaseTimer;
  els.hudTimerOrWave.textContent = `${Math.max(0, liveTimer).toFixed(1)}s`;
  els.hudMyScore.textContent = me?.totalMatchPoints ?? 0;

  // Missed-beat feedback for alternating stride events
  if (['sprint', 'hurdles', 'swimming'].includes(state.currentEventId) && me?.ev?.missedBeatAt && me.ev.missedBeatAt !== lastMissedBeatAt) {
    lastMissedBeatAt = me.ev.missedBeatAt;
    const btnId = me.ev.missedBeatFoot === 'L' ? 'padLeftBtn' : 'padRightBtn';
    const el = document.getElementById(btnId);
    if (el) {
      el.classList.add('miss-flash');
      clearTimeout(el._missTimer);
      el._missTimer = setTimeout(() => el.classList.remove('miss-flash'), 190);
    }
  }

  // Dedicated Archery Wind Compass HUD
  const showWind = state.phase === 'active' && state.currentEventId === 'archery';
  els.archeryWindHud.classList.toggle('hidden', !showWind);
  if (showWind) {
    const wx = state.arena?.windX || 0;
    const wy = state.arena?.windY || 0;
    const mag = Math.hypot(wx, wy);
    const deg = (Math.atan2(wy, wx) * 180) / Math.PI;
    els.windArrowGroup.setAttribute('transform', `translate(40,40) rotate(${deg.toFixed(1)})`);
    els.windSpeedVal.textContent = `${mag.toFixed(1)} m/s`;
    const hDir = wx > 0.4 ? '→ E' : wx < -0.4 ? '← W' : '';
    const vDir = wy > 0.4 ? '↓ S' : wy < -0.4 ? '↑ N' : '';
    els.windDirVal.textContent = mag < 0.3 ? 'CALM' : `${vDir} ${hDir}`.trim() + ' · Aim upwind';
  }

  // Dynamic SubInfo & Matchup Pills + Live 0→100m Race Bar
  els.hudSubInfo.textContent = formatSubInfo(state.currentEventId, me, evMeta);
  const isRace = ['sprint', 'hurdles', 'swimming'].includes(state.currentEventId) && state.phase === 'active';
  if (els.raceProgressStrip) {
    els.raceProgressStrip.classList.toggle('hidden', !isRace);
    if (isRace) {
      const dots = (state.players || [])
        .map((p) => {
          const c = COUNTRIES.find((ct) => ct.code === p.country) || COUNTRIES[0];
          const pct = Math.max(2, Math.min(96, (p.ev?.dist || 0) * 0.94 + 2));
          return `<span class="race-marker ${p.team} ${p.id === state.youId ? 'is-me' : ''}" style="left:${pct.toFixed(1)}%;" title="${c.name} · ${p.name}: ${Math.round(p.ev?.dist || 0)}m" aria-label="${c.name} ${p.name}">${c.flag}</span>`;
        })
        .join('');
      els.raceProgressStrip.innerHTML = `<div class="race-progress-line"></div>${dots}<span class="race-flag-end">FIN</span>`;
    }
  }
  els.hudMatchupStrip.innerHTML = (state.players || [])
    .map((p) => {
      const c = COUNTRIES.find((ct) => ct.code === p.country) || COUNTRIES[0];
      const liveStat = getShortStat(state.currentEventId, p);
      const label = p.name.replace(' (AI)', ' AI').slice(0, 12);
      return `<span class="matchup-pill ${p.team}">${c.flag} ${label} <strong>${liveStat}</strong></span>`;
    })
    .join('');

  // Boost Feed
  els.boostFeedBox.innerHTML = (state.boostFeed || [])
    .map((b) => `<div class="boost-pill">${b.text}</div>`)
    .join('');

  const touchNow = isTouchUi();
  const adr = me?.adrenaline ?? 0;
  els.adrenalinePct.textContent = `${adr}%`;
  els.adrenalineFill.style.width = `${adr}%`;
  const isTennis = state.currentEventId === 'tennis';
  const canSurge = state.phase === 'active' && adr >= (isTennis ? 50 : 100) && !me?.qteActive && !me?.ev?.finished;
  els.surgeBtn.disabled = !canSurge;
  els.surgeBtn.classList.toggle('ready', canSurge);
  els.surgeBtn.textContent = isTennis
    ? (touchNow ? 'Smash / Drop' : 'Smash (Q) / Drop (E)')
    : (touchNow ? 'Boost' : 'Boost (Q)');

  const smashBtn = document.getElementById('tennisSmashBtn');
  const dropBtn = document.getElementById('tennisDropBtn');
  if (smashBtn) smashBtn.disabled = adr < 50;
  if (dropBtn) dropBtn.disabled = adr < 50;

  // Rebuild sport control deck when event, stage, or input mode (touch/keyboard) changes
  const stageKey = me?.ev?.stage || 'base';
  if (state.currentEventId !== lastRenderedEventId || stageKey !== lastDynamicStage || touchNow !== lastTouchUi) {
    lastRenderedEventId = state.currentEventId;
    lastDynamicStage = stageKey;
    lastTouchUi = touchNow;
    renderEventControls(state.currentEventId, me);
  }

  // First-attempt non-blocking cue across all 10 sports
  updateFirstAttemptCue(evMeta, me);

  // Phase Modals (Intro, Summary, Podium) — keep DOM & focus stable across state updates
  const matchKeyBase = state.matchId || `${state.code}-${state.matchSeq || 0}`;
  if (state.phase === 'intro') {
    qte.stop(false);
    const countLabel = state.phaseTimer > 2 ? '3' : state.phaseTimer > 1 ? '2' : state.phaseTimer > 0.35 ? '1' : 'GO!';
    const modalKey = `intro:${matchKeyBase}:${state.eventIndex}:${state.currentEventId}:${isTouchUi() ? 'touch' : 'kb'}`;
    els.stageModal.classList.remove('hidden');
    if (lastModalKey !== modalKey) {
      lastModalKey = modalKey;
      els.stageModal.innerHTML = `
        <div class="modal-card">
          <span class="kicker">SPORT ${state.eventIndex + 1} OF ${state.eventCount}</span>
          <h2>${evMeta.name}</h2>
          <div id="introCount" class="intro-countdown">${countLabel}</div>
          ${renderIntroKeycaps(state.currentEventId)}
          <p style="color:var(--muted);margin-top:6px;font-size:0.86rem;">${evMeta.subtitle}</p>
        </div>
      `;
    } else {
      const cnt = document.getElementById('introCount');
      if (cnt && cnt.textContent !== countLabel) cnt.textContent = countLabel;
    }
  } else if (state.phase === 'event_summary') {
    qte.stop(false);
    const latest = state.eventHistory[state.eventHistory.length - 1];
    const sumKey = `${matchKeyBase}:${state.eventIndex}:${state.currentEventId}`;
    if (!recordedSummaryKeys.has(sumKey) && me) {
      recordedSummaryKeys.add(sumKey);
      const myEv = me.ev || {};
      const evId = state.currentEventId;
      let isNewPB = false;
      if (['sprint', 'hurdles', 'swimming'].includes(evId) && myEv.finishTime > 0) {
        isNewPB = savePB(evId, `${myEv.finishTime.toFixed(2)}s`, myEv.finishTime, true);
      } else if (evId === 'longjump' && myEv.bestMark > 0) {
        isNewPB = savePB(evId, `${myEv.bestMark.toFixed(2)}m`, myEv.bestMark);
      } else if ((evId === 'javelin' || evId === 'shotput') && myEv.bestDistance > 0) {
        isNewPB = savePB(evId, `${myEv.bestDistance.toFixed(2)}m`, myEv.bestDistance);
      } else if (['archery', 'skeet', 'tennis', 'basketball'].includes(evId) && myEv.score > 0) {
        isNewPB = savePB(evId, `${myEv.score} pts`, myEv.score);
      }
      if (isNewPB) newPBEvents.add(evId);
    }
    const isLastEvent = state.eventIndex + 1 >= state.eventCount;
    const nextLabel = isLastEvent ? 'Final standings in' : 'Next sport in';
    const pct = Math.max(0, Math.min(100, (state.phaseTimer / 3.5) * 100));
    const myRow = (latest?.rows || []).find((r) => r.playerId === state.youId);
    const deltaA = latest?.teamDelta?.alpha ?? 0;
    const deltaB = latest?.teamDelta?.bravo ?? 0;
    const modalKey = `summary:${sumKey}:${newPBEvents.has(state.currentEventId) ? 'pb' : 'nopb'}`;
    els.stageModal.classList.remove('hidden');
    if (lastModalKey !== modalKey) {
      lastModalKey = modalKey;
      els.stageModal.innerHTML = `
        <div class="modal-card">
          <span class="kicker">EVENT ${state.eventIndex + 1} OF ${state.eventCount} COMPLETE</span>
          <h2>${evMeta.name}</h2>
          ${
            myRow
              ? `<p style="font-size:0.86rem;margin:2px 0 4px;">You placed <strong>#${myRow.rank}</strong> · <strong>${myRow.stat}</strong> · earned <strong>+${myRow.pointsAwarded} athlete pts</strong>${newPBEvents.has(state.currentEventId) ? ' <span class="status-badge badge-pb">NEW PB</span>' : ''}</p>`
              : ''
          }
          <div class="results-section-label">Team Championship Score</div>
          <div class="summary-team-strip">
            <div class="summary-team-box alpha">
              <span class="st-name">ALPHA</span>
              <strong class="st-score">${state.teamScores.alpha}</strong>
              <span class="st-delta">+${deltaA} this event</span>
            </div>
            <span class="summary-team-vs">VS</span>
            <div class="summary-team-box bravo">
              <span class="st-name">BRAVO</span>
              <strong class="st-score">${state.teamScores.bravo}</strong>
              <span class="st-delta">+${deltaB} this event</span>
            </div>
          </div>
          <div class="results-section-label">Athlete Marks &amp; Placement Points</div>
          <table class="results-table">
            <thead><tr><th>#</th><th>Athlete</th><th>Team</th><th>Event Mark</th><th>Athlete Pts</th></tr></thead>
            <tbody>
              ${(latest?.rows || [])
                .map((r) => {
                  const statusBadge = r.fouled
                    ? '<span class="status-badge badge-foul">FOUL</span>'
                    : r.unfinished
                    ? '<span class="status-badge badge-dnf">DNF</span>'
                    : r.playerId === state.youId && newPBEvents.has(state.currentEventId)
                    ? '<span class="status-badge badge-pb">NEW PB</span>'
                    : '';
                  return `
                <tr>
                  <td>${r.rank === 1 ? '<span aria-label="Gold medal">🥇</span> 1' : r.rank === 2 ? '<span aria-label="Silver medal">🥈</span> 2' : r.rank === 3 ? '<span aria-label="Bronze medal">🥉</span> 3' : r.rank}</td>
                  <td>${r.name}</td>
                  <td style="color:${TEAMS[r.team]?.color};font-weight:700;">${TEAMS[r.team]?.short}</td>
                  <td>${r.stat}${statusBadge}</td>
                  <td><strong>+${r.pointsAwarded}</strong></td>
                </tr>`;
                })
                .join('')}
            </tbody>
          </table>
          <div class="summary-countdown-wrap">
            <span id="summaryCountdownText" class="summary-countdown-text">${nextLabel} ${state.phaseTimer.toFixed(1)}s</span>
            <div class="summary-progress-track"><div id="summaryProgressFill" class="summary-progress-fill" style="width:${pct.toFixed(1)}%;"></div></div>
          </div>
        </div>
      `;
    } else {
      const txt = document.getElementById('summaryCountdownText');
      const bar = document.getElementById('summaryProgressFill');
      if (txt) txt.textContent = `${nextLabel} ${state.phaseTimer.toFixed(1)}s`;
      if (bar) bar.style.width = `${pct.toFixed(1)}%`;
    }
  } else if (state.phase === 'podium') {
    qte.stop(false);
    recordMatchCareer(me);
    const winner =
      state.teamScores.alpha > state.teamScores.bravo
        ? 'TEAM ALPHA WINS!'
        : state.teamScores.bravo > state.teamScores.alpha
        ? 'TEAM BRAVO WINS!'
        : 'DEAD HEAT TIE!';
    const ranked = [...state.players].sort((a, b) => b.totalMatchPoints - a.totalMatchPoints);
    const isHost = state.hostId === state.youId;
    const replayLabel = state.eventCount === 1 ? 'Play Again' : 'Rematch';
    const rankedSig = ranked.map((p) => `${p.id}:${p.totalMatchPoints}:${p.medals?.gold || 0}`).join('|');
    const pbList = [...newPBEvents]
      .map((id) => EVENTS.find((e) => e.id === id)?.name)
      .filter(Boolean);
    const modalKey = `podium:${matchKeyBase}:${isHost ? 'h' : 'g'}:${state.teamScores.alpha}:${state.teamScores.bravo}:${rankedSig}:${pbList.join(',')}`;

    els.stageModal.classList.remove('hidden');
    if (lastModalKey !== modalKey) {
      lastModalKey = modalKey;
      els.stageModal.innerHTML = `
        <div class="modal-card">
          <span class="kicker">TRACK AND FIELD MEDAL CEREMONY</span>
          <h2>${winner}</h2>
          ${
            pbList.length > 0
              ? `<p style="font-size:0.8rem;margin:2px 0 6px;"><span class="status-badge badge-pb">NEW PB</span> ${pbList.join(', ')}</p>`
              : ''
          }
          <div class="results-section-label">Final Team Championship Score</div>
          <div class="summary-team-strip">
            <div class="summary-team-box alpha">
              <span class="st-name">TEAM ALPHA</span>
              <strong class="st-score">${state.teamScores.alpha}</strong>
            </div>
            <span class="summary-team-vs">FINAL</span>
            <div class="summary-team-box bravo">
              <span class="st-name">TEAM BRAVO</span>
              <strong class="st-score">${state.teamScores.bravo}</strong>
            </div>
          </div>
          <div class="results-section-label">Individual Athlete Points &amp; Medals</div>
          <table class="results-table">
            <thead><tr><th>#</th><th>Athlete</th><th>Team</th><th>Medals</th><th>Total Pts</th></tr></thead>
            <tbody>
              ${ranked
                .map(
                  (p, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td>${p.name}</td>
                  <td style="color:${TEAMS[p.team]?.color};font-weight:700;">${TEAMS[p.team]?.short}</td>
                  <td aria-label="${p.medals.gold} gold, ${p.medals.silver} silver, ${p.medals.bronze} bronze">🥇 ${p.medals.gold} · 🥈 ${p.medals.silver} · 🥉 ${p.medals.bronze}</td>
                  <td><strong>${p.totalMatchPoints}</strong></td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
          <div class="podium-actions">
            ${isHost ? `<button id="rematchBtn" class="primary" style="width:auto;" type="button" ${rematchPending ? 'disabled' : ''}>${rematchPending ? 'Starting…' : replayLabel}</button>` : ''}
            ${isHost ? `<button id="backLobbyBtn" class="btn-secondary" type="button">Back to Lobby</button>` : ''}
            <button id="exitGameBtn" class="btn-danger-outline" type="button">Leave Room</button>
          </div>
        </div>
      `;
      els.stageModal.querySelector('#rematchBtn')?.addEventListener('click', (e) => {
        if (rematchPending) return;
        rematchPending = true;
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = 'Starting…';
        send({ type: 'start_match' });
      });
      els.stageModal.querySelector('#backLobbyBtn')?.addEventListener('click', () => {
        send({ type: 'back_to_lobby' });
      });
      els.stageModal.querySelector('#exitGameBtn')?.addEventListener('click', () => {
        intentionalLeave = true;
        send({ type: 'leave_room' });
      });
      const focusTarget = els.stageModal.querySelector(isHost ? '#rematchBtn' : '#exitGameBtn');
      focusTarget?.focus({ preventScroll: true });
    }
  } else {
    lastModalKey = '';
    els.stageModal.classList.add('hidden');
  }
}

function getFirstAttemptCue(evId, me) {
  const touch = isTouchUi();
  const stage = me?.ev?.stage || 'run';
  if (evId === 'sprint') {
    return touch
      ? 'After <strong>GO</strong>: alternate <strong>L / R</strong> fast.'
      : 'After <strong>GO</strong>: alternate <strong>A / D</strong> fast.';
  }
  if (evId === 'hurdles') {
    return touch
      ? 'Alternate <strong>L / R</strong> to run · tap <strong>Jump</strong> before each hurdle.'
      : 'Alternate <strong>A / D</strong> to run · press <strong>Space</strong> before each hurdle.';
  }
  if (evId === 'longjump') {
    const dist = me?.ev?.dist || 0;
    const board = state.arena?.boardDist || 24;
    if (stage === 'run' && dist >= board - 5) {
      return touch ? '<strong>Green board:</strong> tap <strong>Jump</strong> before the red foul.' : '<strong>Green board:</strong> press <strong>Space</strong> before the red foul.';
    }
    return touch
      ? 'Alternate <strong>L / R</strong> · tap <strong>Jump</strong> on the <strong>green board</strong>.'
      : 'Alternate <strong>A / D</strong> · press <strong>Space</strong> on the <strong>green board</strong>.';
  }
  if (evId === 'javelin') {
    if (stage === 'angle') {
      return touch ? 'Step 2/2: tap <strong>Throw</strong> inside gold <strong>30–42 deg</strong>.' : 'Step 2/2: press <strong>Space</strong> inside gold <strong>30–42 deg</strong>.';
    }
    return touch
      ? 'Step 1/2: alternate <strong>L / R</strong> · tap <strong>Aim</strong> before 22m foul.'
      : 'Step 1/2: alternate <strong>A / D</strong> · press <strong>Space</strong> before 22m foul.';
  }
  if (evId === 'shotput') {
    if (stage === 'angle') {
      return touch ? 'Step 2/2: tap <strong>Throw</strong> inside gold <strong>38–52 deg</strong>.' : 'Step 2/2: press <strong>Space</strong> inside gold <strong>38–52 deg</strong>.';
    }
    return touch
      ? 'Step 1/2: alternate <strong>L / R</strong> for power · tap <strong>Lock Angle</strong>.'
      : 'Step 1/2: alternate <strong>A / D</strong> for power · press <strong>Space</strong> to lock angle.';
  }
  if (evId === 'archery') {
    return touch
      ? 'Check wind compass · aim upwind · <strong>hold and release</strong> button to shoot.'
      : 'Check wind compass · aim upwind · <strong>hold and release</strong> Mouse or <strong>Space</strong>.';
  }
  if (evId === 'skeet') {
    return touch
      ? 'Track flying clays · <strong>tap a clay</strong> or tap <strong>Fire</strong>.'
      : 'Track flying clays · <strong>click a clay</strong> or aim and press <strong>Space</strong>.';
  }
  if (evId === 'tennis') {
    return touch
      ? 'Tap <strong>L / R</strong> to move · tap <strong>Swing</strong> as ball arrives (<strong>Smash / Drop</strong> at 50%).'
      : 'Move with <strong>A / D</strong> · press <strong>Space</strong> as ball arrives (<strong>Q</strong> Smash · <strong>E</strong> Drop).';
  }
  if (evId === 'basketball') {
    return touch
      ? '<strong>Hold and release</strong> button in the <strong>gold zone</strong> (shifts every shot).'
      : '<strong>Hold and release Space</strong> in the <strong>gold zone</strong> (shifts every shot).';
  }
  if (evId === 'swimming') {
    const dist = me?.ev?.dist || 0;
    if (dist >= 42 && dist <= 52 && !me?.ev?.flippedTurn) {
      return '<strong>50m wall ahead:</strong> keep stroking for auto <strong>Flip-Turn boost</strong>.';
    }
    return touch
      ? 'Alternate <strong>L / R</strong> strokes · hit <strong>50m wall</strong> for Flip-Turn boost.'
      : 'Alternate <strong>A / D</strong> strokes · hit <strong>50m wall</strong> for Flip-Turn boost.';
  }
  return '';
}

function updateFirstAttemptCue(evMeta, me) {
  if (!els.firstCuePill) return;
  if (state.phase !== 'active' || qte.active) {
    els.firstCuePill.classList.add('hidden');
    return;
  }
  const stage = me?.ev?.stage || 'run';
  const cueKey = `${state.matchId || state.code}:${state.eventIndex}:${state.currentEventId}`;
  if (firstAttemptKey !== cueKey) {
    firstAttemptKey = cueKey;
    firstAttemptDone = false;
  }
  // Contextual phase reminders stay visible even after the first tap!
  const needsBoardCue = state.currentEventId === 'longjump' && stage === 'run' && (me?.ev?.dist || 0) >= (state.arena?.boardDist || 24) - 5;
  const needsReleaseCue = (state.currentEventId === 'javelin' || state.currentEventId === 'shotput') && stage === 'angle';
  const needsTurnCue = state.currentEventId === 'swimming' && (me?.ev?.dist || 0) >= 42 && (me?.ev?.dist || 0) <= 52 && !me?.ev?.flippedTurn;
  const showInitial = !firstAttemptDone && state.eventElapsed < 11.0;

  if (!showInitial && !needsBoardCue && !needsReleaseCue && !needsTurnCue) {
    els.firstCuePill.classList.add('hidden');
    return;
  }
  const cue = getFirstAttemptCue(evMeta.id, me);
  if (!cue) {
    els.firstCuePill.classList.add('hidden');
    return;
  }
  if (els.firstCuePill.innerHTML !== cue) els.firstCuePill.innerHTML = cue;
  els.firstCuePill.classList.remove('hidden');
}

function renderIntroKeycaps(evId) {
  const touch = isTouchUi();
  if (evId === 'sprint' || evId === 'swimming') {
    const verb = evId === 'swimming' ? 'Stroke Fast' : 'Run Fast';
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">L</span><span class="keycap-badge alt">R</span><span>${verb}</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Boost</span><span>At 100%</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">A</span><span class="keycap-badge alt">D</span><span>${verb}</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Q</span><span>Boost</span></div>
        </div>`;
  }
  if (evId === 'hurdles') {
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">L</span><span class="keycap-badge alt">R</span><span>Run</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Jump</span><span>Clear Hurdle</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">A</span><span class="keycap-badge alt">D</span><span>Run</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Space</span><span>Jump Hurdle</span></div>
        </div>`;
  }
  if (evId === 'longjump' || evId === 'javelin' || evId === 'shotput') {
    const step1 = evId === 'shotput' ? 'Spin Power' : 'Build Speed';
    const step2 = evId === 'longjump' ? 'Jump at Board' : 'Lock Angle & Throw';
    const k2 = evId === 'longjump' ? 'Jump' : 'Aim / Throw';
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">L</span><span class="keycap-badge alt">R</span><span>${step1}</span></div>
          <div class="keycap-pair"><span class="keycap-badge">${k2}</span><span>${step2}</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">A</span><span class="keycap-badge alt">D</span><span>${step1}</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Space</span><span>${step2}</span></div>
        </div>`;
  }
  if (evId === 'archery') {
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">Drag</span><span>Aim Upwind</span></div>
          <div class="keycap-pair"><span class="keycap-badge alt">Hold &amp; Release</span><span>Shoot Arrow</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">Mouse</span><span>Aim Upwind</span></div>
          <div class="keycap-pair"><span class="keycap-badge alt">Hold Space</span><span>Release to Shoot</span></div>
        </div>`;
  }
  if (evId === 'skeet') {
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">Tap Clay</span><span>Aim &amp; Shoot</span></div>
          <div class="keycap-pair"><span class="keycap-badge alt">Fire</span><span>Button</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">Mouse</span><span>Track Clay</span></div>
          <div class="keycap-pair"><span class="keycap-badge alt">Click / Space</span><span>Fire</span></div>
        </div>`;
  }
  if (evId === 'tennis') {
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">L</span><span class="keycap-badge alt">R</span><span>Move</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Swing</span><span>Hit Ball</span></div>
          <div class="keycap-pair"><span class="keycap-badge alt">Smash / Drop</span><span>50% Boost</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">A</span><span class="keycap-badge alt">D</span><span>Run Baseline</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Space</span><span>Swing</span></div>
          <div class="keycap-pair"><span class="keycap-badge">Q</span><span>Smash</span><span class="keycap-badge alt">E</span><span>Drop Shot</span></div>
        </div>`;
  }
  if (evId === 'basketball') {
    return touch
      ? `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">Hold &amp; Release</span><span>Hit Gold Zone</span></div>
        </div>`
      : `<div class="intro-keycaps">
          <div class="keycap-pair"><span class="keycap-badge">Hold Space</span><span>Charge Bar</span></div>
          <div class="keycap-pair"><span class="keycap-badge alt">Release</span><span>Hit Gold Zone</span></div>
        </div>`;
  }
  return '';
}

function recordMatchCareer(me) {
  const matchKey = state.matchId || `${state.code}-${state.matchSeq || 0}-${state.eventHistory.length}`;
  if (!me) return;

  const c = loadCareer();
  if (!Array.isArray(c.recordedMatchIds)) c.recordedMatchIds = [];
  if (c.recordedMatchIds.includes(matchKey)) return;
  c.recordedMatchIds.push(matchKey);
  if (c.recordedMatchIds.length > 50) c.recordedMatchIds = c.recordedMatchIds.slice(-50);

  const myTeamWon =
    (me.team === 'alpha' && state.teamScores.alpha > state.teamScores.bravo) ||
    (me.team === 'bravo' && state.teamScores.bravo > state.teamScores.alpha);

  c.matches++;
  if (myTeamWon) {
    c.wins++;
    c.streak++;
  } else {
    c.streak = 0;
  }
  c.golds += me.medals?.gold || 0;
  if ((me.totalMatchPoints || 0) > c.best) c.best = me.totalMatchPoints;
  saveCareer(c);
}

function getShortStat(evId, p) {
  const ev = p.ev || {};
  if (evId === 'sprint' || evId === 'hurdles' || evId === 'swimming') return `${Math.round(ev.dist || 0)}m`;
  if (evId === 'longjump') return `${(ev.bestMark || 0).toFixed(1)}m`;
  if (evId === 'javelin' || evId === 'shotput') return `${(ev.bestDistance || 0).toFixed(1)}m`;
  if (evId === 'archery' || evId === 'skeet' || evId === 'tennis' || evId === 'basketball') return `${ev.score || 0}`;
  return `${p.totalMatchPoints}`;
}

function formatSubInfo(evId, me, evMeta) {
  if (!me) return evMeta.subtitle;
  const ev = me.ev || {};
  if (evId === 'sprint' || evId === 'hurdles' || evId === 'swimming') {
    return `${(ev.dist || 0).toFixed(1)}m / 100m · Speed ${(ev.speed || 0).toFixed(1)} m/s${me.squadBoostTimer > 0 ? ' · SQUAD BOOST!' : ''}`;
  }
  if (evId === 'longjump') {
    return `Attempt ${state.arena?.attempt || 1}/2 · Stage: ${String(ev.stage || 'run').toUpperCase()} · Best: ${(ev.bestMark || 0).toFixed(2)}m`;
  }
  if (evId === 'javelin') {
    return `Attempt ${state.arena?.attempt || 1}/2 · Stage: ${String(ev.stage || 'run').toUpperCase()} · Angle: ${Math.round(ev.angle || 36)}° · Best: ${(ev.bestDistance || 0).toFixed(2)}m`;
  }
  if (evId === 'shotput') {
    return `Attempt ${state.arena?.attempt || 1}/2 · Power: ${Math.round(ev.power || 0)}% · Angle: ${Math.round(ev.angle || 45)}° · Best: ${(ev.bestDistance || 0).toFixed(2)}m`;
  }
  if (evId === 'archery') {
    return `End ${state.arena?.round || 1}/2 · Wind X:${state.arena?.windX || 0} Y:${state.arena?.windY || 0} m/s · Arrows: ${ev.arrowsLeftInRound ?? 0} · Score: ${ev.score || 0}`;
  }
  if (evId === 'skeet') {
    return `Score: ${ev.score || 0} · Hits: ${ev.hits || 0}/${ev.shots || 0} · Combo: ${ev.combo || 0}x`;
  }
  if (evId === 'tennis') {
    return `Score: ${ev.score || 0} · Rally: ${ev.rally || 0}x · Winners: ${ev.winners || 0}${ev.lastHitText ? ` · ${ev.lastHitText}` : ''}`;
  }
  if (evId === 'basketball') {
    const isMoney = ((ev.shots || 0) + 1) % 3 === 0;
    const sweetPct = Math.round((typeof ev.sweetSpot === 'number' ? ev.sweetSpot : 0.67) * 100);
    const sweetZoneEl = document.getElementById('bballSweetZone');
    const sweetLabelEl = document.getElementById('bballTargetLabel');
    if (sweetZoneEl) {
      const zl = Math.max(4, Math.min(80, Math.round(((typeof ev.sweetSpot === 'number' ? ev.sweetSpot : 0.67) - 0.09) * 100)));
      sweetZoneEl.style.left = `${zl}%`;
    }
    if (sweetLabelEl) {
      const lo = Math.max(15, sweetPct - 9);
      const hi = Math.min(99, sweetPct + 9);
      sweetLabelEl.textContent = `GOLD ${lo}–${hi}% (SHIFTS)`;
    }
    const pwr = localInput.bballCharging ? ` · POWER ${Math.round(localInput.bballPower * 100)}%` : ev.inFlight ? ' · IN FLIGHT…' : '';
    const lastRes = ev.lastShotResult ? ` · ${ev.lastShotResult}${ev.lastShotPts ? ` +${ev.lastShotPts}` : ''}` : '';
    return `Score: ${ev.score || 0} (${ev.makes || 0}/${ev.shots || 0})${lastRes}${isMoney ? ' · MONEYBALL NEXT' : ''}${ev.fireTimer > 0 ? ' · ON FIRE' : ''}${pwr}`;
  }
  return evMeta.subtitle;
}

function renderEventControls(evId, me) {
  els.eventControls.classList.remove('is-tennis');
  const stage = me?.ev?.stage || 'run';
  const touch = isTouchUi();
  const kL = touch ? 'L' : 'A';
  const kR = touch ? 'R' : 'D';
  const kJump = touch ? 'Jump' : 'Jump (Space)';
  if (evId === 'sprint' || evId === 'swimming') {
    const noun = evId === 'swimming' ? 'Stroke' : 'Foot';
    els.eventControls.innerHTML = `
      <button type="button" id="padLeftBtn" class="pad-btn">${touch ? `L · ${noun}` : `Left ${noun} (A)`}</button>
      <button type="button" id="padRightBtn" class="pad-btn">${touch ? `R · ${noun}` : `Right ${noun} (D)`}</button>
    `;
    bindLRPads();
  } else if (evId === 'hurdles') {
    els.eventControls.innerHTML = `
      <button type="button" id="padLeftBtn" class="pad-btn">${kL}</button>
      <button type="button" id="padJumpBtn" class="pad-btn accent">${touch ? 'Jump' : 'Jump Hurdle (Space)'}</button>
      <button type="button" id="padRightBtn" class="pad-btn">${kR}</button>
    `;
    bindLRPads();
    els.eventControls.querySelector('#padJumpBtn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sfx.tap(480);
      send({ type: 'jump_press' });
    });
  } else if (evId === 'longjump') {
    const dist = me?.ev?.dist || 0;
    const board = state.arena?.boardDist || 24;
    const pct = Math.min(100, Math.round((dist / board) * 100));
    const spdPct = Math.min(100, Math.round(((me?.ev?.speed || 0) / 12.6) * 100));
    els.eventControls.innerHTML = `
      <div style="flex:1;min-width:210px;">
        <div style="display:flex;justify-content:space-between;font-size:0.72rem;font-weight:800;margin-bottom:3px;">
          <span id="ljLabel">${touch ? 'RUN: L / R · JUMP AT BOARD' : 'RUN: A / D · JUMP AT BOARD (SPACE)'}</span>
          <span id="ljStat">${dist.toFixed(1)}m / ${board}m</span>
        </div>
        <div class="qte-timing-bar" style="height:14px;">
          <div class="qte-sweet-zone" style="left:82%;width:16%;background:#22c55e;"></div>
          <div id="ljDistBar" style="height:100%;width:${pct}%;background:#0284c7;border-radius:4px;"></div>
        </div>
        <div style="font-size:0.68rem;color:var(--muted);margin-top:2px;">Speed: <strong id="ljSpd">${spdPct}%</strong></div>
      </div>
      <button type="button" id="padLeftBtn" class="pad-btn" style="max-width:110px;">${kL}</button>
      <button type="button" id="padRightBtn" class="pad-btn" style="max-width:110px;">${kR}</button>
      <button type="button" id="padJumpBtn" class="pad-btn accent" style="max-width:185px;">${kJump}</button>
    `;
    bindLRPads();
    els.eventControls.querySelector('#padJumpBtn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sfx.tap(520);
      send({ type: 'jump_press' });
    });
  } else if (evId === 'tennis') {
    const canSpec = (me?.adrenaline || 0) >= 50;
    els.eventControls.classList.add('is-tennis');
    els.eventControls.innerHTML = `
      <button type="button" id="tnLeftBtn" class="pad-btn tn-move">${kL}</button>
      <button type="button" id="tnSwingBtn" class="pad-btn accent tn-swing">Swing${touch ? '' : ' <span class="key-hint">(Space)</span>'}</button>
      <button type="button" id="tennisSmashBtn" class="pad-btn tn-spec tn-smash" ${canSpec ? '' : 'disabled'}>Smash${touch ? '' : ' <span class="key-hint">(Q)</span>'} 50%</button>
      <button type="button" id="tennisDropBtn" class="pad-btn tn-spec tn-drop" ${canSpec ? '' : 'disabled'}>Drop${touch ? '' : ' <span class="key-hint">(E)</span>'} 50%</button>
      <button type="button" id="tnRightBtn" class="pad-btn tn-move">${kR}</button>
    `;
    els.eventControls.querySelector('#tnLeftBtn').addEventListener('pointerdown', () => {
      localInput.tennisX = clamp(localInput.tennisX - 0.34, -1, 1);
      send({ type: 'tennis_move', x: localInput.tennisX });
    });
    els.eventControls.querySelector('#tnRightBtn').addEventListener('pointerdown', () => {
      localInput.tennisX = clamp(localInput.tennisX + 0.34, -1, 1);
      send({ type: 'tennis_move', x: localInput.tennisX });
    });
    els.eventControls.querySelector('#tnSwingBtn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      triggerTennisSwing(me);
    });
    els.eventControls.querySelector('#tennisSmashBtn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      triggerTennisSpecial('smash');
    });
    els.eventControls.querySelector('#tennisDropBtn').addEventListener('pointerdown', (e) => {
      e.preventDefault();
      triggerTennisSpecial('drop');
    });
  } else if (evId === 'basketball') {
    const sweet = typeof me?.ev?.sweetSpot === 'number' ? me.ev.sweetSpot : 0.67;
    const sweetPct = Math.round(sweet * 100);
    const zoneLeft = Math.max(4, Math.min(80, Math.round((sweet - 0.09) * 100)));
    els.eventControls.innerHTML = `
      <div style="flex:1;min-width:190px;">
        <div style="display:flex;justify-content:space-between;font-size:0.74rem;font-weight:800;margin-bottom:4px;">
          <span id="bballTargetLabel">TARGET ${sweetPct}% (SHIFTS)</span>
          <span id="bballMeterText">${touch ? 'HOLD BUTTON TO CHARGE' : 'HOLD SPACE TO CHARGE'}</span>
        </div>
        <div class="qte-timing-bar" style="height:18px;">
          <div class="qte-sweet-zone" id="bballSweetZone" style="left:${zoneLeft}%;width:18%;"></div>
          <div class="qte-needle" id="bballNeedle" style="left:0%;"></div>
        </div>
      </div>
      <button type="button" id="bballShootBtn" class="pad-btn accent" style="max-width:220px;">${touch ? 'Hold &amp; Release' : 'Hold &amp; Release (Space)'}</button>
    `;
    const btn = els.eventControls.querySelector('#bballShootBtn');
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      startBasketballCharge();
    });
    btn.addEventListener('pointerup', () => releaseBasketballShot());
  } else if (evId === 'javelin') {
    if (stage === 'run') {
      const spdPct = Math.min(100, Math.round(((me?.ev?.speed || 0) / 12.6) * 100));
      const dist = (me?.ev?.dist || 0).toFixed(1);
      els.eventControls.innerHTML = `
        <div style="flex:1;min-width:160px;">
          <div style="display:flex;justify-content:space-between;font-size:0.72rem;font-weight:800;margin-bottom:3px;">
            <span>PHASE 1/2 · RUN-UP (ALTERNATE ${kL} / ${kR})</span>
            <span id="javDistStat">${dist}m / 22m FOUL</span>
          </div>
          <div class="qte-timing-bar" style="height:14px;">
            <div id="javSpeedBar" style="height:100%;width:${spdPct}%;background:#0284c7;border-radius:4px;"></div>
          </div>
        </div>
        <button type="button" id="padLeftBtn" class="pad-btn" style="max-width:110px;">${kL}</button>
        <button type="button" id="padRightBtn" class="pad-btn" style="max-width:110px;">${kR}</button>
        <button type="button" id="padThrowBtn" class="pad-btn accent" style="max-width:190px;">${touch ? 'Aim' : 'Aim (Space)'}</button>
      `;
      bindLRPads();
      els.eventControls.querySelector('#padThrowBtn').addEventListener('pointerdown', (e) => {
        e.preventDefault();
        send({ type: 'throw_action' });
      });
    } else if (stage === 'angle') {
      const ang = Math.round(me?.ev?.angle || 36);
      const angPct = Math.max(0, Math.min(100, ((ang - 10) / 52) * 100));
      els.eventControls.innerHTML = `
        <div style="flex:1;min-width:210px;">
          <div style="display:flex;justify-content:space-between;font-size:0.72rem;font-weight:800;margin-bottom:3px;">
            <span>PHASE 2/2 · RELEASE IN GOLD 30–42 deg</span>
            <span id="javAngleStat">${ang}°</span>
          </div>
          <div class="qte-timing-bar" style="height:18px;">
            <div class="qte-sweet-zone" style="left:38.5%;width:23.1%;"></div>
            <div class="qte-needle" id="javAngleNeedle" style="left:${angPct}%;"></div>
          </div>
        </div>
        <button type="button" id="padThrowBtn" class="pad-btn accent" style="max-width:220px;">${touch ? 'Throw' : 'Throw (Space)'}</button>
      `;
      els.eventControls.querySelector('#padThrowBtn').addEventListener('pointerdown', (e) => {
        e.preventDefault();
        sfx.gunshot();
        send({ type: 'throw_action', angle: me?.ev?.angle });
      });
    } else {
      els.eventControls.innerHTML = `<span style="color:var(--muted);font-size:0.86rem;">Measuring javelin flight…</span>`;
    }
  } else if (evId === 'shotput') {
    if (stage === 'tap') {
      const pwrPct = Math.min(100, Math.round(me?.ev?.power || 0));
      els.eventControls.innerHTML = `
        <div style="flex:1;min-width:190px;">
          <div style="display:flex;justify-content:space-between;font-size:0.72rem;font-weight:800;margin-bottom:3px;">
            <span>PHASE 1/2 · SPIN POWER (ALTERNATE ${kL} / ${kR})</span>
            <span id="shotPowerStat">${pwrPct}%</span>
          </div>
          <div class="qte-timing-bar" style="height:14px;">
            <div id="shotPowerBar" style="height:100%;width:${pwrPct}%;background:#ea580c;border-radius:4px;"></div>
          </div>
        </div>
        <button type="button" id="padLeftBtn" class="pad-btn" style="max-width:110px;">${kL}</button>
        <button type="button" id="padRightBtn" class="pad-btn" style="max-width:110px;">${kR}</button>
        <button type="button" id="shotNextBtn" class="pad-btn accent" style="max-width:195px;">${touch ? 'Lock Angle' : 'Lock Angle (Space)'}</button>
      `;
      bindLRPads();
      els.eventControls.querySelector('#shotNextBtn').addEventListener('pointerdown', (e) => {
        e.preventDefault();
        send({ type: 'shot_release' });
      });
    } else if (stage === 'angle') {
      const ang = Math.round(me?.ev?.angle || 45);
      const angPct = Math.max(0, Math.min(100, ((ang - 13) / 64) * 100));
      els.eventControls.innerHTML = `
        <div style="flex:1;min-width:210px;">
          <div style="display:flex;justify-content:space-between;font-size:0.72rem;font-weight:800;margin-bottom:3px;">
            <span>PHASE 2/2 · RELEASE IN GOLD 38–52 deg</span>
            <span id="shotAngleStat">${ang}°</span>
          </div>
          <div class="qte-timing-bar" style="height:18px;">
            <div class="qte-sweet-zone" style="left:39%;width:21.9%;"></div>
            <div class="qte-needle" id="shotAngleNeedle" style="left:${angPct}%;"></div>
          </div>
        </div>
        <button type="button" id="shotReleaseBtn" class="pad-btn accent" style="max-width:220px;">${touch ? 'Throw' : 'Throw (Space)'}</button>
      `;
      els.eventControls.querySelector('#shotReleaseBtn').addEventListener('pointerdown', (e) => {
        e.preventDefault();
        sfx.gunshot();
        send({ type: 'shot_release', angle: me?.ev?.angle });
      });
    } else {
      els.eventControls.innerHTML = `<span style="color:var(--muted);font-size:0.86rem;">Measuring throw distance…</span>`;
    }
  } else if (evId === 'archery') {
    els.eventControls.innerHTML = `
      <span style="font-size:0.84rem;color:var(--muted);">${touch ? 'Aim upwind on the target, hold & release to shoot.' : 'Aim upwind with Mouse, hold Space or click to draw, release to shoot.'}</span>
      <button type="button" id="archFireBtn" class="pad-btn accent" style="max-width:210px;">${touch ? 'Hold &amp; Release' : 'Hold &amp; Release (Space)'}</button>
    `;
    const btn = els.eventControls.querySelector('#archFireBtn');
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      startBowDraw();
    });
    btn.addEventListener('pointerup', () => releaseBow());
  } else if (evId === 'skeet') {
    els.eventControls.innerHTML = `
      <span style="font-size:0.8rem;color:var(--muted);flex:1;">${touch ? 'Tap any flying clay or press Fire.' : 'Track clays with Mouse, click or press Space to fire.'}</span>
      <button type="button" id="skeetFireBtn" class="pad-btn accent" style="max-width:190px;">${touch ? 'Fire' : 'Fire (Space)'}</button>
    `;
    els.eventControls.querySelector('#skeetFireBtn')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sfx.gunshot();
      send({ type: 'skeet_fire', x: localInput.aimX, y: localInput.aimY });
    });
  }
}

function bindLRPads() {
  els.eventControls.querySelector('#padLeftBtn')?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.tap(290);
    send({ type: 'sprint_tap', foot: 'L' });
  });
  els.eventControls.querySelector('#padRightBtn')?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sfx.tap(340);
    send({ type: 'sprint_tap', foot: 'R' });
  });
}

function startBowDraw() {
  if (!state || state.phase !== 'active' || state.currentEventId !== 'archery' || qte.active) return;
  localInput.archDrawing = true;
  localInput.archDraw = 0.25;
}

function releaseBow() {
  if (!localInput.archDrawing) return;
  localInput.archDrawing = false;
  sfx.bowRelease();
  send({
    type: 'archery_release',
    x: localInput.effectiveArchX ?? localInput.archAimX,
    y: localInput.effectiveArchY ?? localInput.archAimY,
    draw: localInput.archDraw,
  });
  localInput.archDraw = 0;
}

function triggerTennisSwing(me) {
  const bx = me?.ev?.ballX ?? 0;
  localInput.tennisSwingSide = bx >= localInput.tennisX ? 'fh' : 'bh';
  localInput.tennisSwingAnim = 0.30;
  sfx.tennisHit('drive');
  send({ type: 'tennis_swing', x: localInput.tennisX });
}

function triggerTennisSpecial(kind = 'smash') {
  if (!state || state.phase !== 'active' || state.currentEventId !== 'tennis') return;
  localInput.tennisSwingSide = kind;
  localInput.tennisSwingAnim = 0.30;
  sfx.tennisHit(kind);
  send({ type: 'tennis_special', kind, x: localInput.tennisX });
}

function startBasketballCharge() {
  if (!state || state.phase !== 'active' || state.currentEventId !== 'basketball' || qte.active) return;
  const me = state.players?.find((p) => p.id === state.youId);
  if (me?.ev?.inFlight) return;
  localInput.bballCharging = true;
  localInput.bballPower = 0.15;
}

function releaseBasketballShot() {
  if (!localInput.bballCharging) return;
  localInput.bballCharging = false;
  sfx.ballRelease();
  send({ type: 'bball_shoot', power: localInput.bballPower, aimX: localInput.aimX - 0.5 });
  localInput.bballPower = 0;
}

function showScoreboardModal(show) {
  if (!show || !state) {
    els.scoreboardModal.classList.add('hidden');
    return;
  }
  const ranked = [...state.players].sort((a, b) => b.totalMatchPoints - a.totalMatchPoints);
  els.scoreboardModal.classList.remove('hidden');
  els.scoreboardModal.innerHTML = `
    <div class="modal-card">
      <span class="kicker">LIVE OLYMPIC STANDINGS</span>
      <h2>Alpha ${state.teamScores.alpha} — ${state.teamScores.bravo} Bravo</h2>
      <table class="results-table">
        <thead><tr><th>#</th><th>Athlete</th><th>Team</th><th>Medals</th><th>Pts</th></tr></thead>
        <tbody>
          ${ranked
            .map(
              (p, i) => `
            <tr>
              <td>${i + 1}</td>
              <td>${p.name}</td>
              <td style="color:${TEAMS[p.team]?.color};font-weight:700;">${TEAMS[p.team]?.short}</td>
              <td aria-label="${p.medals.gold} gold, ${p.medals.silver} silver, ${p.medals.bronze} bronze">🥇 ${p.medals.gold} · 🥈 ${p.medals.silver} · 🥉 ${p.medals.bronze}</td>
              <td><strong>${p.totalMatchPoints}</strong></td>
            </tr>`
            )
            .join('')}
        </tbody>
      </table>
      <p style="font-size:0.8rem;color:var(--muted);">Release TAB or click Close</p>
      <button type="button" id="closeScoreboardBtn" class="btn-secondary">Close</button>
    </div>
  `;
  els.scoreboardModal.querySelector('#closeScoreboardBtn').addEventListener('click', () => showScoreboardModal(false));
}

function bindEvents() {
  els.inviteJoinBtn.addEventListener('click', () => {
    send({
      type: 'join_room',
      code: els.inviteCodeBadge.textContent,
      name: els.inviteNameInput.value || els.playerNameInput.value,
      country: els.countrySelect.value,
    });
  });

  els.showFullLobbyBtn.addEventListener('click', () => {
    els.inviteJoinView.classList.add('hidden');
    els.standardLobbyView.classList.remove('hidden');
  });

  els.playSoloBtn?.addEventListener('click', () => {
    sfx.uiClick();
    send({
      type: 'create_room',
      name: els.playerNameInput.value || 'Striker',
      country: els.countrySelect.value,
      mode: '1v1',
      playlist: els.createPlaylistSelect.value || 'decathlon',
      difficulty: els.createDifficultySelect?.value || 'rookie',
      isPublic: false,
      autoStart: true,
    });
  });

  els.quickTrySprintBtn?.addEventListener('click', () => {
    sfx.uiClick();
    send({
      type: 'create_room',
      name: els.playerNameInput.value || 'Striker',
      country: els.countrySelect.value,
      mode: '1v1',
      playlist: 'sprint',
      difficulty: els.createDifficultySelect?.value || 'rookie',
      isPublic: false,
      autoStart: true,
    });
  });

  els.createRoomBtn.addEventListener('click', () => {
    sfx.uiClick();
    send({
      type: 'create_room',
      name: els.playerNameInput.value,
      country: els.countrySelect.value,
      mode: els.createModeSelect.value,
      playlist: els.createPlaylistSelect.value,
      difficulty: els.createDifficultySelect?.value || 'rookie',
      isPublic: els.createVisibilitySelect.value === 'public',
    });
  });

  els.joinRoomBtn.addEventListener('click', () => {
    const code = els.joinCodeInput.value.trim().toUpperCase();
    if (!code) return showError('Enter a 4-letter room code.');
    send({
      type: 'join_room',
      code,
      name: els.playerNameInput.value,
      country: els.countrySelect.value,
    });
  });

  els.refreshRoomsBtn.addEventListener('click', refreshPublicRooms);
  els.resetCareerBtn.addEventListener('click', () =>
    saveCareer({ matches: 0, wins: 0, golds: 0, best: 0, streak: 0, recordedMatchIds: [] })
  );

  els.copyCodeBtn.addEventListener('click', async () => {
    if (!state?.code) return;
    try {
      await navigator.clipboard.writeText(state.code);
      els.copyCodeBtn.textContent = 'Copied!';
      setTimeout(() => (els.copyCodeBtn.textContent = 'Copy Code'), 1400);
    } catch {}
  });

  els.copyLinkBtn.addEventListener('click', async () => {
    if (!state?.code) return;
    try {
      const invite = new URL(`${window.location.origin}/`);
      invite.searchParams.set('room', state.code);
      if (NET.backendOverride) invite.searchParams.set('backend', NET.backendOverride);
      await navigator.clipboard.writeText(invite.toString());
      els.copyLinkBtn.textContent = 'Copied!';
      setTimeout(() => (els.copyLinkBtn.textContent = 'Copy Invite Link'), 1400);
    } catch {}
  });

  els.switchTeamBtn.addEventListener('click', () => {
    const me = state?.players.find((p) => p.id === state.youId);
    if (!me) return;
    send({ type: 'player_update', team: me.team === 'alpha' ? 'bravo' : 'alpha' });
  });

  els.leaveRoomBtn.addEventListener('click', () => {
    intentionalLeave = true;
    send({ type: 'leave_room' });
  });
  els.hudLeaveBtn.addEventListener('click', () => {
    intentionalLeave = true;
    send({ type: 'leave_room' });
  });

  els.lobbyModeSelect.addEventListener('change', () => send({ type: 'lobby_config', mode: els.lobbyModeSelect.value }));
  els.lobbyPlaylistSelect.addEventListener('change', () => send({ type: 'lobby_config', playlist: els.lobbyPlaylistSelect.value }));
  els.lobbyDifficultySelect?.addEventListener('change', () =>
    send({ type: 'lobby_config', difficulty: els.lobbyDifficultySelect.value })
  );
  els.lobbyVisibilitySelect.addEventListener('change', () =>
    send({ type: 'lobby_config', isPublic: els.lobbyVisibilitySelect.value === 'public' })
  );
  els.lobbyBotsSelect.addEventListener('change', () =>
    send({ type: 'lobby_config', fillBots: els.lobbyBotsSelect.value === 'true' })
  );

  els.readyBtn.addEventListener('click', () => {
    const me = state?.players.find((p) => p.id === state.youId);
    send({ type: 'player_update', ready: !me?.ready });
  });
  els.startMatchBtn.addEventListener('click', () => send({ type: 'start_match' }));

  els.muteBtn.addEventListener('click', () => {
    const muted = sfx.toggleMute();
    els.muteBtn.textContent = muted ? 'SFX: OFF' : 'SFX: ON';
  });
  if (els.volumeSlider) {
    els.volumeSlider.value = String(Math.round((sfx.volume ?? 0.72) * 100));
    els.volumeSlider.addEventListener('input', () => {
      sfx.setVolume(Number(els.volumeSlider.value) / 100);
      if (sfx.muted && Number(els.volumeSlider.value) > 0) {
        sfx.toggleMute();
        els.muteBtn.textContent = 'SFX: ON';
      }
    });
  }
  els.touchToggleBtn.addEventListener('click', () => {
    forceTouch = !forceTouch;
    document.body.classList.toggle('touch-pad-on', forceTouch);
    els.touchToggleBtn.classList.toggle('touch-active', forceTouch);
    els.touchToggleBtn.textContent = forceTouch ? 'PAD: ON' : 'PAD';
    if (state && state.phase !== 'lobby') renderHud();
  });
  els.timeOfDayBtn?.addEventListener('click', () => {
    skyModeIdx = (skyModeIdx + 1) % SKY_MODES.length;
    const mode = SKY_MODES[skyModeIdx];
    renderer.setTimeOfDay(mode.id);
    els.timeOfDayBtn.textContent = mode.label;
    sfx.uiClick();
  });
  els.hudScoreboardBtn.addEventListener('click', () => {
    const isHidden = els.scoreboardModal.classList.contains('hidden');
    showScoreboardModal(isHidden);
  });
  els.surgeBtn.addEventListener('click', () => send({ type: 'qte_start' }));

  // Canvas 3D Aiming & Shooting
  els.gameCanvas.addEventListener('pointermove', (e) => {
    if (!state || state.phase !== 'active') return;
    const x = clamp(e.clientX / window.innerWidth, 0, 1);
    const y = clamp(e.clientY / window.innerHeight, 0, 1);
    if (state.currentEventId === 'skeet') {
      const hit = renderer.projectSkeetAim(e.clientX, e.clientY);
      localInput.aimX = hit ? hit.x : x;
      localInput.aimY = hit ? hit.y : y;
      send({ type: 'skeet_aim', x: localInput.aimX, y: localInput.aimY });
    } else if (state.currentEventId === 'archery') {
      const hit = renderer.projectArcheryAim(e.clientX, e.clientY);
      if (hit) {
        localInput.archAimX = hit.x;
        localInput.archAimY = hit.y;
      } else {
        localInput.archAimX = clamp((x - 0.5) * 2.2, -1.25, 1.25);
        localInput.archAimY = clamp((y - 0.5) * 2.2, -1.25, 1.25);
      }
    } else if (state.currentEventId === 'tennis') {
      localInput.tennisX = clamp((x - 0.5) * 2.2, -1, 1);
      send({ type: 'tennis_move', x: localInput.tennisX });
    } else if (state.currentEventId === 'basketball') {
      localInput.aimX = x;
    }
  });

  els.gameCanvas.addEventListener('pointerdown', (e) => {
    if (!state || state.phase !== 'active' || qte.active) return;
    const x = clamp(e.clientX / window.innerWidth, 0, 1);
    const y = clamp(e.clientY / window.innerHeight, 0, 1);
    if (state.currentEventId === 'skeet') {
      const hit = renderer.projectSkeetAim(e.clientX, e.clientY);
      localInput.aimX = hit ? hit.x : x;
      localInput.aimY = hit ? hit.y : y;
      sfx.gunshot();
      send({ type: 'skeet_fire', x: localInput.aimX, y: localInput.aimY });
    } else if (state.currentEventId === 'archery') {
      const hit = renderer.projectArcheryAim(e.clientX, e.clientY);
      if (hit) {
        localInput.archAimX = hit.x;
        localInput.archAimY = hit.y;
      } else {
        localInput.archAimX = clamp((x - 0.5) * 2.2, -1.25, 1.25);
        localInput.archAimY = clamp((y - 0.5) * 2.2, -1.25, 1.25);
      }
      startBowDraw();
    } else if (state.currentEventId === 'tennis') {
      const me = state.players.find((p) => p.id === state.youId);
      localInput.tennisX = clamp((x - 0.5) * 2.2, -1, 1);
      triggerTennisSwing(me);
    } else if (state.currentEventId === 'basketball') {
      localInput.aimX = x;
      startBasketballCharge();
    }
  });

  const cancelHeldActions = () => clearHeldInputs(true);

  window.addEventListener('pointerup', cancelHeldActions);
  window.addEventListener('pointercancel', () => clearHeldInputs(false));
  window.addEventListener('blur', () => clearHeldInputs(false));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearHeldInputs(false);
  });

  // Global Keyboard Controls
  window.addEventListener('keydown', (e) => {
    localInput.keysDown.add(e.code);
    if (e.code === 'Tab' && state && state.phase !== 'lobby') {
      e.preventDefault();
      showScoreboardModal(true);
      return;
    }
    if (!state || state.phase !== 'active' || qte.active) return;

    const id = state.currentEventId;
    const me = state.players.find((p) => p.id === state.youId);

    if (e.code === 'KeyQ') {
      if (id === 'tennis') {
        e.preventDefault();
        triggerTennisSpecial('smash');
        return;
      }
      if (!els.surgeBtn.disabled) {
        send({ type: 'qte_start' });
        return;
      }
    }

    if (e.code === 'KeyE' && id === 'tennis') {
      e.preventDefault();
      triggerTennisSpecial('drop');
      return;
    }

    if (['sprint', 'hurdles', 'swimming', 'longjump', 'javelin', 'shotput'].includes(id)) {
      if (e.code === 'KeyA' || e.code === 'ArrowLeft') {
        e.preventDefault();
        sfx.tap(290);
        flashPad('padLeftBtn');
        send({ type: 'sprint_tap', foot: 'L' });
        return;
      }
      if (e.code === 'KeyD' || e.code === 'ArrowRight') {
        e.preventDefault();
        sfx.tap(340);
        flashPad('padRightBtn');
        send({ type: 'sprint_tap', foot: 'R' });
        return;
      }
    }

    if (['hurdles', 'longjump'].includes(id) && e.code === 'Space') {
      e.preventDefault();
      sfx.tap(500);
      send({ type: 'jump_press' });
    } else if (id === 'tennis' && e.code === 'Space') {
      e.preventDefault();
      triggerTennisSwing(me);
    } else if (id === 'basketball' && e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      startBasketballCharge();
    } else if (id === 'javelin' && e.code === 'Space') {
      e.preventDefault();
      if (me?.ev?.stage === 'angle') sfx.gunshot();
      send({ type: 'throw_action', angle: me?.ev?.angle });
    } else if (id === 'skeet' && e.code === 'Space') {
      e.preventDefault();
      sfx.gunshot();
      send({ type: 'skeet_fire', x: localInput.aimX, y: localInput.aimY });
    } else if (id === 'archery' && e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      startBowDraw();
    } else if (id === 'shotput') {
      if (me?.ev?.stage === 'tap' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        send({ type: 'shot_release' });
      } else if (me?.ev?.stage === 'angle' && (e.code === 'Space' || e.code === 'Enter')) {
        e.preventDefault();
        sfx.gunshot();
        send({ type: 'shot_release', angle: me.ev.angle });
      }
    }
  });

  window.addEventListener('keyup', (e) => {
    localInput.keysDown.delete(e.code);
    if (e.code === 'Tab') showScoreboardModal(false);
    if (state?.currentEventId === 'archery' && e.code === 'Space') releaseBow();
    if (state?.currentEventId === 'basketball' && e.code === 'Space') releaseBasketballShot();
  });
}

let lastFrame = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  if (state?.phase === 'active' && !qte.active) {
    const dx =
      (localInput.keysDown.has('ArrowRight') || localInput.keysDown.has('KeyD') ? 1 : 0) -
      (localInput.keysDown.has('ArrowLeft') || localInput.keysDown.has('KeyA') ? 1 : 0);
    const dy =
      (localInput.keysDown.has('ArrowDown') || localInput.keysDown.has('KeyS') ? 1 : 0) -
      (localInput.keysDown.has('ArrowUp') || localInput.keysDown.has('KeyW') ? 1 : 0);

    if (localInput.tennisSwingAnim > 0) localInput.tennisSwingAnim = Math.max(0, localInput.tennisSwingAnim - dt);
    localInput.tennisMoveVel = 0;

    // Live 60fps HUD gauge updates for Long Jump, Javelin & Shot Put!
    const meLive = state.players?.find((p) => p.id === state.youId);
    if (meLive) {
      const ev = meLive.ev || {};
      if (state.currentEventId === 'longjump') {
        const board = state.arena?.boardDist || 24;
        const bar = document.getElementById('ljDistBar');
        const st = document.getElementById('ljStat');
        const sp = document.getElementById('ljSpd');
        const pct = Math.min(100, Math.round(((ev.dist || 0) / board) * 100));
        const lbl = document.getElementById('ljLabel');
        if (bar) {
          bar.style.width = `${pct}%`;
          bar.style.background = pct >= 94 ? '#dc2626' : pct >= 82 ? '#22c55e' : '#0284c7';
        }
        if (lbl) {
          const touchNow = isTouchUi();
          if (ev.stage === 'air') {
            lbl.textContent = `IN FLIGHT · ${ev.takeoffGrade || 'JUMP'}`;
            lbl.classList.remove('lj-foul-warn');
          } else if (ev.stage === 'done') {
            lbl.textContent = ev.fouled ? 'FOUL OVER BOARD' : `MARK: ${(ev.currentMark || 0).toFixed(2)}m`;
            lbl.classList.toggle('lj-foul-warn', Boolean(ev.fouled));
          } else {
            const warn = (ev.dist || 0) >= board - 3.5;
            lbl.textContent = warn
              ? (touchNow ? 'BOARD! TAP JUMP NOW' : 'BOARD! JUMP NOW (SPACE)')
              : (touchNow ? 'RUN: L / R · JUMP AT BOARD' : 'RUN: A / D · JUMP AT BOARD (SPACE)');
            lbl.classList.toggle('lj-foul-warn', warn);
          }
        }
        if (st) st.textContent = ev.stage === 'run' ? `${(ev.dist || 0).toFixed(1)}m / ${board}m` : `${(ev.bestMark || 0).toFixed(2)}m best`;
        if (sp) sp.textContent = `${Math.min(100, Math.round(((ev.speed || 0) / 12.6) * 100))}%`;
      } else if (state.currentEventId === 'javelin') {
        if (ev.stage === 'run') {
          const bar = document.getElementById('javSpeedBar');
          const st = document.getElementById('javDistStat');
          if (bar) bar.style.width = `${Math.min(100, Math.round(((ev.speed || 0) / 12.6) * 100))}%`;
          if (st) st.textContent = `${(ev.dist || 0).toFixed(1)}m / 22m FOUL`;
        } else if (ev.stage === 'angle') {
          const ang = Math.round(ev.angle || 36);
          const pct = Math.max(0, Math.min(100, ((ang - 10) / 52) * 100));
          const needle = document.getElementById('javAngleNeedle');
          const st = document.getElementById('javAngleStat');
          if (needle) needle.style.left = `calc(${pct}% - 2px)`;
          if (st) st.textContent = `${ang}°`;
        }
      } else if (state.currentEventId === 'shotput') {
        if (ev.stage === 'tap') {
          const pwr = Math.min(100, Math.round(ev.power || 0));
          const bar = document.getElementById('shotPowerBar');
          const st = document.getElementById('shotPowerStat');
          if (bar) bar.style.width = `${pwr}%`;
          if (st) st.textContent = `${pwr}%`;
        } else if (ev.stage === 'angle') {
          const ang = Math.round(ev.angle || 45);
          const pct = Math.max(0, Math.min(100, ((ang - 13) / 64) * 100));
          const needle = document.getElementById('shotAngleNeedle');
          const st = document.getElementById('shotAngleStat');
          if (needle) needle.style.left = `calc(${pct}% - 2px)`;
          if (st) st.textContent = `${ang}°`;
        }
      }
    }

    if (state.currentEventId === 'skeet' && (dx || dy)) {
      localInput.aimX = clamp(localInput.aimX + dx * 0.75 * dt, 0.03, 0.97);
      localInput.aimY = clamp(localInput.aimY + dy * 0.75 * dt, 0.05, 0.92);
    } else if (state.currentEventId === 'archery') {
      if (dx || dy) {
        localInput.archAimX = clamp(localInput.archAimX + dx * 1.1 * dt, -1.25, 1.25);
        localInput.archAimY = clamp(localInput.archAimY + dy * 1.1 * dt, -1.25, 1.25);
      }
      if (localInput.archDrawing) {
        localInput.archDraw = clamp(localInput.archDraw + dt * 1.25, 0.25, 1);
      }
    } else if (state.currentEventId === 'tennis' && dx) {
      localInput.tennisMoveVel = dx;
      localInput.tennisX = clamp(localInput.tennisX + dx * 2.15 * dt, -1, 1);
      if (now - localInput.tennisLastMoveAt >= 33) {
        localInput.tennisLastMoveAt = now;
        send({ type: 'tennis_move', x: localInput.tennisX });
      }
    } else if (state.currentEventId === 'basketball') {
      if (dx) localInput.aimX = clamp(localInput.aimX + dx * 0.6 * dt, 0.2, 0.8);
      if (localInput.bballCharging) {
        localInput.bballPower = clamp(localInput.bballPower + dt * 0.95, 0.15, 1);
        const needle = document.getElementById('bballNeedle');
        const sweet = typeof meLive?.ev?.sweetSpot === 'number' ? meLive.ev.sweetSpot : 0.67;
        const inZone = Math.abs(localInput.bballPower - sweet) <= 0.095;
        if (needle) {
          needle.style.left = `calc(${localInput.bballPower * 100}% - 2px)`;
          needle.style.background = inZone ? '#22c55e' : 'var(--ink)';
        }
        const label = document.getElementById('bballMeterText');
        if (label) label.textContent = inZone ? `RELEASE! ${Math.round(localInput.bballPower * 100)}%` : `POWER ${Math.round(localInput.bballPower * 100)}%`;
      }
    }
  }

  renderer.render(state, localInput, now / 1000);
  requestAnimationFrame(loop);
}

initUI();
bindEvents();
connectWS();
refreshPublicRooms();
requestAnimationFrame(loop);
