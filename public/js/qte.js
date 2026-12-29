import { clamp, rateQteScore } from '/shared/constants.js';
import { sfx } from './audio.js';

const ARROWS = [
  { dir: 'left', symbol: '⬅️', keys: ['ArrowLeft', 'KeyA'] },
  { dir: 'up', symbol: '⬆️', keys: ['ArrowUp', 'KeyW'] },
  { dir: 'right', symbol: '➡️', keys: ['ArrowRight', 'KeyD'] },
  { dir: 'down', symbol: '⬇️', keys: ['ArrowDown', 'KeyS'] },
];

export class QteController {
  constructor({ dockEl, titleEl, arenaEl, meterFillEl, tierTextEl, onFinish }) {
    this.dockEl = dockEl;
    this.titleEl = titleEl;
    this.arenaEl = arenaEl;
    this.meterFillEl = meterFillEl;
    this.tierTextEl = tierTextEl;
    this.onFinish = onFinish;

    this.active = false;
    this.score = 0;
    this.rafId = null;
    this.cleanupFns = [];
  }

  start({ eventId, qteType, contextLabel }) {
    if (this.active) return;
    this.active = true;
    this.score = 0;
    this.dockEl.classList.remove('hidden');
    this._updateMeter(0);
    sfx.qteSurge();

    if (qteType === 'tap_swipe') {
      this._runTapAndSwipe(eventId, contextLabel);
    } else if (qteType === 'timing_swipe') {
      this._runTimingAndSwipeChain(contextLabel);
    } else {
      this._runDoubleTimingBar(contextLabel);
    }
  }

  stop(emitResult = false) {
    if (!this.active) return;
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.dockEl.classList.add('hidden');
    this.arenaEl.innerHTML = '';

    if (emitResult && this.onFinish) {
      this.onFinish(clamp(Math.round(this.score), 0, 200));
    }
  }

  _updateMeter(val) {
    this.score = clamp(val, 0, 200);
    this.meterFillEl.style.width = `${(this.score / 200) * 100}%`;
    const rating = rateQteScore(this.score);
    this.tierTextEl.textContent = `${Math.round(this.score)}% · ${rating.label}`;
    this.tierTextEl.style.color = rating.color;
  }

  _bindSwipeDetector(targetEl, onDirection) {
    let startX = null;
    let startY = null;

    const onDown = (e) => {
      const pt = e.touches ? e.touches[0] : e;
      startX = pt.clientX;
      startY = pt.clientY;
    };
    const onUp = (e) => {
      if (startX === null) return;
      const pt = e.changedTouches ? e.changedTouches[0] : e;
      const dx = pt.clientX - startX;
      const dy = pt.clientY - startY;
      startX = null;
      startY = null;
      if (Math.hypot(dx, dy) < 20) return;
      if (Math.abs(dx) > Math.abs(dy)) onDirection(dx > 0 ? 'right' : 'left');
      else onDirection(dy > 0 ? 'down' : 'up');
    };

    targetEl.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    this.cleanupFns.push(() => {
      targetEl.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
    });
  }

  _runTapAndSwipe(eventId, contextLabel) {
    this.titleEl.textContent = contextLabel || (eventId === 'shotput' ? 'TITAN POWER TAP!' : 'NITRO OVERDRIVE!');
    this.arenaEl.innerHTML = `
      <button type="button" id="qteTapBtn" class="qte-tap-ring">TAP!</button>
      <span style="font-size:0.82rem;color:var(--muted);">Tap ring or press <kbd>Space</kbd> rapidly!</span>
    `;

    const tapBtn = this.arenaEl.querySelector('#qteTapBtn');
    const doTap = () => {
      if (!this.active) return;
      this._updateMeter(this.score + 12);
      sfx.tap(360 + this.score * 2);
      tapBtn.classList.add('pulse');
      setTimeout(() => tapBtn.classList.remove('pulse'), 50);
    };

    tapBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      doTap();
    });
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        doTap();
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanupFns.push(() => window.removeEventListener('keydown', onKey));

    const startTime = performance.now();
    const tick = (now) => {
      if (!this.active) return;
      if (now - startTime >= 1450) {
        window.removeEventListener('keydown', onKey);
        const dir = eventId === 'shotput' || eventId === 'javelin' ? 'up' : 'right';
        this._promptSingleSwipe(dir);
        return;
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  _promptSingleSwipe(targetDir) {
    if (!this.active) return;
    const arrow = ARROWS.find((a) => a.dir === targetDir) || ARROWS[2];
    this.titleEl.textContent = `SWIPE ${arrow.dir.toUpperCase()} TO LAUNCH!`;
    this.arenaEl.innerHTML = `
      <button type="button" id="qteSwipeBtn" class="pad-btn accent" style="max-width:220px;">
        ${arrow.symbol} SWIPE / PRESS ${arrow.dir.toUpperCase()}
      </button>
    `;

    let finished = false;
    const complete = (dir) => {
      if (!this.active || finished) return;
      finished = true;
      if (dir === targetDir) {
        this._updateMeter(this.score + 58);
        sfx.fanfare();
      } else {
        this._updateMeter(this.score + 18);
      }
      setTimeout(() => this.stop(true), 180);
    };

    const btn = this.arenaEl.querySelector('#qteSwipeBtn');
    this._bindSwipeDetector(this.dockEl, complete);
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      complete(targetDir);
    });

    const onKey = (e) => {
      const matched = ARROWS.find((a) => a.keys.includes(e.code));
      if (matched) {
        e.preventDefault();
        complete(matched.dir);
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanupFns.push(() => window.removeEventListener('keydown', onKey));

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        this.stop(true);
      }
    }, 1200);
    this.cleanupFns.push(() => clearTimeout(timer));
  }

  _runTimingAndSwipeChain(contextLabel) {
    this.titleEl.textContent = contextLabel || 'HIT CENTER ZONE!';
    this.arenaEl.innerHTML = `
      <div style="width:100%;display:flex;flex-direction:column;gap:8px;">
        <div class="qte-timing-bar">
          <div class="qte-sweet-zone"></div>
          <div class="qte-needle" id="qteNeedle"></div>
        </div>
        <button type="button" id="qteLockBtn" class="pad-btn accent" style="min-height:40px;">LOCK (SPACE)</button>
      </div>
    `;

    const needle = this.arenaEl.querySelector('#qteNeedle');
    const lockBtn = this.arenaEl.querySelector('#qteLockBtn');
    const start = performance.now();
    let pos = 0;
    let locked = false;

    const lock = () => {
      if (!this.active || locked) return;
      locked = true;
      window.removeEventListener('keydown', onKey);
      const dist = Math.abs(pos - 0.5);
      const pts = dist <= 0.11 ? 95 : dist <= 0.22 ? 65 : 35;
      this._updateMeter(pts);
      sfx.tap(pts >= 80 ? 740 : 420);
      this._runSwipeChain(2);
    };

    lockBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      lock();
    });
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        lock();
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanupFns.push(() => window.removeEventListener('keydown', onKey));

    const animate = (now) => {
      if (!this.active || locked) return;
      const t = (now - start) / 1000;
      pos = 0.5 + 0.48 * Math.sin(t * 5.2);
      needle.style.left = `calc(${pos * 100}% - 2px)`;
      if (t > 1.6) {
        lock();
        return;
      }
      this.rafId = requestAnimationFrame(animate);
    };
    this.rafId = requestAnimationFrame(animate);
  }

  _runSwipeChain(count) {
    const seq = Array.from({ length: count }, () => ARROWS[Math.floor(Math.random() * ARROWS.length)]);
    let step = 0;

    const render = () => {
      if (!this.active) return;
      if (step >= seq.length) {
        sfx.fanfare();
        setTimeout(() => this.stop(true), 160);
        return;
      }
      const cur = seq[step];
      this.titleEl.textContent = `SWIPE ${step + 1}/${seq.length}: ${cur.dir.toUpperCase()}`;
      this.arenaEl.innerHTML = `
        <div style="display:flex;gap:8px;align-items:center;">
          ${ARROWS.map(
            (a) => `<button type="button" class="pad-btn ${a.dir === cur.dir ? 'accent' : ''}" style="min-width:56px;min-height:46px;" data-d="${a.dir}">${a.symbol}</button>`
          ).join('')}
        </div>
      `;
      this._bindSwipeDetector(this.dockEl, handle);
      this.arenaEl.querySelectorAll('[data-d]').forEach((btn) => {
        btn.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          handle(btn.dataset.d);
        });
      });
    };

    const handle = (dir) => {
      if (!this.active || step >= seq.length) return;
      if (dir === seq[step].dir) {
        this._updateMeter(this.score + 52);
        sfx.tap(560 + step * 120);
      } else {
        this._updateMeter(this.score + 15);
      }
      step++;
      render();
    };

    const onKey = (e) => {
      const matched = ARROWS.find((a) => a.keys.includes(e.code));
      if (matched) {
        e.preventDefault();
        handle(matched.dir);
      }
    };
    window.addEventListener('keydown', onKey);
    this.cleanupFns.push(() => window.removeEventListener('keydown', onKey));

    const timer = setTimeout(() => this.stop(true), 2000);
    this.cleanupFns.push(() => clearTimeout(timer));
    render();
  }

  _runDoubleTimingBar(contextLabel) {
    let stage = 1;
    const runStage = () => {
      if (!this.active) return;
      this.titleEl.textContent = contextLabel ? `${contextLabel} (${stage}/2)` : `PRECISION LOCK (${stage}/2)`;
      this.arenaEl.innerHTML = `
        <div style="width:100%;display:flex;flex-direction:column;gap:8px;">
          <div class="qte-timing-bar">
            <div class="qte-sweet-zone"></div>
            <div class="qte-needle" id="qteArchNeedle"></div>
          </div>
          <button type="button" id="qteArchLock" class="pad-btn accent" style="min-height:40px;">LOCK (SPACE / TAP)</button>
        </div>
      `;

      const needle = this.arenaEl.querySelector('#qteArchNeedle');
      const lockBtn = this.arenaEl.querySelector('#qteArchLock');
      const start = performance.now();
      let pos = 0;
      let done = false;

      const lock = () => {
        if (!this.active || done) return;
        done = true;
        window.removeEventListener('keydown', onKey);
        const dist = Math.abs(pos - 0.5);
        const pts = dist <= 0.1 ? 100 : dist <= 0.2 ? 70 : 35;
        this._updateMeter(this.score + pts);
        sfx.tap(pts >= 90 ? 820 : 450);

        if (stage === 1) {
          stage = 2;
          setTimeout(runStage, 150);
        } else {
          if (this.score >= 165) sfx.fanfare();
          setTimeout(() => this.stop(true), 180);
        }
      };

      lockBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        lock();
      });
      const onKey = (e) => {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          lock();
        }
      };
      window.addEventListener('keydown', onKey);
      this.cleanupFns.push(() => window.removeEventListener('keydown', onKey));

      const speed = stage === 1 ? 4.6 : 5.9;
      const tick = (now) => {
        if (!this.active || done) return;
        const t = (now - start) / 1000;
        pos = 0.5 + 0.48 * Math.sin(t * speed);
        needle.style.left = `calc(${pos * 100}% - 2px)`;
        if (t > 1.7) {
          lock();
          return;
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    };

    runStage();
  }
}
