const SAMPLE_FILES = {
  ambience: 'stadium_ambience.mp3',
  cheer: 'crowd_cheer.mp3',
  pistol: 'pistol_crack.mp3',
  gunshot: 'shotgun_crack.mp3',
  splash: 'water_splash.mp3',
  footstep: 'footstep_track.mp3',
  hurdle: 'hurdle_clack.mp3',
  pingpong: 'court_hit.mp3',
  swish: 'net_swish.mp3',
  rim: 'metal_rim.mp3',
  shatter: 'glass_shatter.mp3',
  bow: 'bow_swish.mp3',
  arrow: 'arrow_thunk.mp3',
  surge: 'air_whoosh.mp3',
  fanfare: 'bell_fanfare.mp3',
  click: 'ui_click.mp3',
  tennisBounce: 'bounce_tennis.mp3',
  applause: 'crowd_applause.mp3',
  gasp: 'crowd_gasp.mp3',
};

/**
 * Sample-based Web Audio engine playing cleared, real recorded Foley & crowd clips
 * (Public Domain, CC0, and CC BY 4.0 from Wikimedia Commons — see public/assets/audio/ATTRIBUTION.md).
 */
class SoundFX {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.buffers = new Map();
    this.loading = new Map();
    this.failed = new Set();
    this.ambienceNode = null;
    this.ambienceGain = null;
    this.muted = false;
    this.volume = 0.72;
    this.lastTapMs = 0;

    try {
      const saved = Number(localStorage.getItem('ga-audio-vol') ?? localStorage.getItem('rio-audio-vol'));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 1) this.volume = saved;
    } catch {}
  }

  _ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
      this.preloadAll();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  preloadAll() {
    if (!this.ctx) return;
    for (const key of Object.keys(SAMPLE_FILES)) {
      this._loadSample(key);
    }
  }

  _loadSample(key) {
    if (this.buffers.has(key)) return Promise.resolve(this.buffers.get(key));
    if (this.failed.has(key)) return Promise.resolve(null);
    if (this.loading.has(key)) return this.loading.get(key);
    const filename = SAMPLE_FILES[key];
    if (!filename || !this.ctx) return Promise.resolve(null);

    const url = `/assets/audio/${encodeURIComponent(filename)}`;
    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((arr) => (arr ? this.ctx.decodeAudioData(arr) : null))
      .then((buf) => {
        if (buf) this.buffers.set(key, buf);
        else this.failed.add(key);
        this.loading.delete(key);
        return buf;
      })
      .catch(() => {
        this.failed.add(key);
        this.loading.delete(key);
        return null;
      });
    this.loading.set(key, promise);
    return promise;
  }

  _play(key, { gain = 0.7, rate = 1.0, rateJitter = 0.0, offset = 0, duration = null } = {}) {
    const ctx = this._ensure();
    if (!ctx || !this.master) return;

    const trigger = (buf) => {
      if (!buf || this.muted || !this.ctx || !this.master) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = Math.max(0.5, rate + (Math.random() - 0.5) * rateJitter);
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(this.master);
      const startOffset = Math.min(Math.max(0, offset), Math.max(0, buf.duration - 0.02));
      if (duration !== null) {
        src.start(0, startOffset, Math.min(duration, Math.max(0.02, buf.duration - startOffset)));
      } else {
        src.start(0, startOffset);
      }
    };

    const existing = this.buffers.get(key);
    if (existing) trigger(existing);
    else this._loadSample(key).then(trigger);
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    try {
      localStorage.setItem('ga-audio-vol', String(this.volume));
    } catch {}
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    if (this.muted) this.stopAmbience();
    return this.muted;
  }

  startAmbience() {
    const ctx = this._ensure();
    if (!ctx || !this.master || this.ambienceNode) return;
    this._loadSample('ambience').then((buf) => {
      if (!buf || this.muted || this.ambienceNode || !this.ctx || !this.master) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0.14;
      src.connect(g);
      g.connect(this.master);
      src.start(0);
      this.ambienceNode = src;
      this.ambienceGain = g;
    });
  }

  stopAmbience() {
    if (!this.ambienceNode) return;
    try {
      this.ambienceNode.stop();
      this.ambienceNode.disconnect();
    } catch {}
    this.ambienceNode = null;
    this.ambienceGain = null;
  }

  crowdRoar() {
    this._play('cheer', { gain: 0.58, rate: 1.0, rateJitter: 0.04 });
  }

  uiClick() {
    this._play('click', { gain: 0.42, rate: 1.08, duration: 0.22 });
  }

  tap(pitch = 320) {
    const now = performance.now();
    if (now - this.lastTapMs < 40) return;
    this.lastTapMs = now;
    const rate = Math.max(0.75, Math.min(1.4, pitch / 320));
    this._play('footstep', { gain: 0.55, rate, rateJitter: 0.12, duration: 0.32 });
  }

  splash() {
    this._play('splash', { gain: 0.6, rate: 1.0, rateJitter: 0.1, duration: 0.75 });
  }

  pistolCrack() {
    this._play('pistol', { gain: 0.9, rate: 1.02 });
    setTimeout(() => this.crowdRoar(), 180);
  }

  gunshot() {
    this._play('gunshot', { gain: 0.82, rate: 1.0, rateJitter: 0.06, duration: 1.1 });
  }

  hurdleClack() {
    this._play('hurdle', { gain: 0.78, rate: 1.0, rateJitter: 0.08, duration: 0.38 });
  }

  pingPongHit(smash = false) {
    this._play('pingpong', {
      gain: smash ? 0.85 : 0.62,
      rate: smash ? 1.38 : 1.18,
      rateJitter: 0.08,
      duration: 0.28,
    });
  }

  tennisHit(kind = 'drive') {
    if (kind === 'smash') {
      this._play('pingpong', { gain: 0.92, rate: 0.88, rateJitter: 0.05, duration: 0.34 });
      this._play('surge', { gain: 0.65, rate: 1.18, duration: 0.42 });
    } else if (kind === 'drop') {
      this._play('pingpong', { gain: 0.48, rate: 1.28, rateJitter: 0.05, duration: 0.22 });
    } else {
      this._play('pingpong', { gain: 0.78, rate: 0.96, rateJitter: 0.07, duration: 0.3 });
    }
  }

  tennisBounce() {
    this._play('tennisBounce', { gain: 0.56, rate: 1.06, rateJitter: 0.1, duration: 0.24 });
  }

  applause() {
    this._play('applause', { gain: 0.52, rate: 1.0, rateJitter: 0.04, duration: 2.2 });
  }

  crowdGasp() {
    this._play('gasp', { gain: 0.48, rate: 0.94, rateJitter: 0.04, duration: 1.4 });
  }

  ballRelease() {
    this._play('pingpong', { gain: 0.36, rate: 0.68, rateJitter: 0.05, duration: 0.24 });
    this._play('surge', { gain: 0.44, rate: 0.74, rateJitter: 0.04, duration: 0.34 });
  }

  basketSwish(made = true) {
    if (made) {
      this._play('swish', { gain: 0.85, rate: 1.0, rateJitter: 0.04 });
      setTimeout(() => this._play('cheer', { gain: 0.32, duration: 1.8 }), 140);
    } else {
      this._play('rim', { gain: 0.75, rate: 1.0, rateJitter: 0.06, duration: 1.0 });
    }
  }

  shatter() {
    this._play('shatter', { gain: 0.78, rate: 1.0, rateJitter: 0.08, duration: 0.9 });
  }

  bowRelease() {
    this._play('bow', { gain: 0.78, rate: 1.02, rateJitter: 0.05, duration: 0.75 });
  }

  arrowImpact() {
    this._play('arrow', { gain: 0.88, rate: 1.0, rateJitter: 0.06, duration: 0.9 });
  }

  qteSurge() {
    this._play('surge', { gain: 0.85, rate: 1.08 });
    setTimeout(() => this.crowdRoar(), 120);
  }

  fanfare() {
    this._play('fanfare', { gain: 0.82, rate: 1.0 });
    setTimeout(() => this.crowdRoar(), 180);
  }
}

export const sfx = new SoundFX();
