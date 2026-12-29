import * as THREE from '/vendor/three.module.min.js';
import { COUNTRIES, TEAMS } from '/shared/constants.js';
import { AthleteRig } from './athleteRig.js';
import { createFlowWaterMaterial, createSkyDome, FinishPipeline } from './shaders.js';
import { buildStadiumEnvironment, createRichTextures, makeTrackDecalTexture } from './stadiumAssets.js';
import {
  build3DArrow,
  buildArcheryTargetStand,
  buildBasketballHoop,
  buildFinishGate,
  buildJavelinGLB,
  buildLongJumpPit,
  buildOlympicHurdleGLB,
  buildPingPongPaddle,
  buildPingPongTable,
  buildRecurveBow,
  buildStadiumDecor,
  buildTennisBall,
  buildTennisCourt,
} from './sportAssets.js';
import { ParticlePool, RibbonTrail, ScuffDecalPool, ShakeRig, ShockwavePool, StarburstPopupPool, StreakSparkPool } from './vfx.js';

function getCountry(code) {
  return COUNTRIES.find((c) => c.code === code) || COUNTRIES[0];
}

export class ArenaRenderer {
  constructor(canvas, popupsEl = null, hooks = {}) {
    this.canvas = canvas;
    this.popupsEl = popupsEl;
    this.hooks = hooks || {};

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#e6e2da', 105, 290);

    this.camera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 350);
    this.cameraLook = new THREE.Vector3(0, 1.5, 0);
    this.baseFov = 54;
    this.targetFov = 54;

    this.textures = createRichTextures();
    this.shake = new ShakeRig();
    this.particles = new ParticlePool(this.scene, 260);
    this.shockwaves = new ShockwavePool(this.scene, 8);
    this.starbursts = new StarburstPopupPool(this.scene);
    this.scuffs = new ScuffDecalPool(this.scene, 64);
    this.streaks = new StreakSparkPool(this.scene, 96);
    this.skyDome = createSkyDome();
    this._lastTennisBounces = 0;
    this._timeOfDay = 'day';
    this.scene.add(this.skyDome);

    this.finishPass = new FinishPipeline(this.renderer);
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || false;
    this.travelBlur = 0;
    this.hitFlash = 0;

    this.activeSport = null;
    this.sportGroup = new THREE.Group();
    this.dynamicGroup = new THREE.Group();
    this.scene.add(this.sportGroup);
    this.scene.add(this.dynamicGroup);

    this.athleteRigs = new Map();
    this.athleteTrails = new Map();
    this.hurdleMeshes = new Map();
    this.clayMeshes = new Map();
    this.arrowMeshes = [];
    this.projectileMeshes = new Map();
    this.projectileTrails = new Map();
    this.reticleMeshes = new Map();
    this.bballMeshes = new Map();
    this.windFlag = null;
    this.eagleLaser = null;
    this.fpBowGroup = null;
    this.fpArrow = null;
    this.fpBowstring = null;
    this.fpShotgun = null;
    this.ttPaddle = null;
    this.ttBall = null;
    this.ttBounceRing = null;
    this.tennisBall = null;
    this.tennisBallShadow = null;
    this.tennisBallPos = null;
    this.tennisTargetRing = null;
    this.ljFlag = null;
    this.flyingArrows = [];
    this._lastArrowCounts = new Map();
    this.angleGaugeGroup = null;
    this.angleNeedle = null;
    this.arcDots = [];
    this.squadBeam = null;
    this.flowWaterMat = null;

    this._lastTimeSec = 0;
    this._lastHitFxCount = 0;
    this._lastStageByPlayer = new Map();
    this._lastScoreByPlayer = new Map();
    this._lastBoostByPlayer = new Map();
    this._scratchTargetPos = new THREE.Vector3();
    this._scratchLookPos = new THREE.Vector3();
    this._scratchProj = new THREE.Vector3();
    this._dummy = new THREE.Object3D();
    this._raycaster = new THREE.Raycaster();
    this._archTargetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 15.92);
    this._skeetPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 20.0);
    this._pointerNDC = new THREE.Vector2();
    this._rayHit = new THREE.Vector3();
    this.finishTape = null;
    this._tapeBroken = false;
    this.archScoreCanvas = null;
    this.archScoreTex = null;
    this._lastArchBadgeText = null;
    this._contextLost = false;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this._contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this._contextLost = false;
      this.resize();
    });

    this._setupLightsAndStadium();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /**
   * Project screen pointer directly onto the 3D Archery target face (z = -15.05)
   * so aiming follows the cursor naturally instead of relative screen ratios.
   */
  projectArcheryAim(clientX, clientY) {
    this._pointerNDC.set(
      (clientX / Math.max(1, window.innerWidth)) * 2 - 1,
      -(clientY / Math.max(1, window.innerHeight)) * 2 + 1
    );
    this._raycaster.setFromCamera(this._pointerNDC, this.camera);
    if (!this._raycaster.ray.intersectPlane(this._archTargetPlane, this._rayHit)) {
      return null;
    }
    return {
      x: Math.max(-1.25, Math.min(1.25, this._rayHit.x / 3.2)),
      y: Math.max(-1.25, Math.min(1.25, (3.2 - this._rayHit.y) / 3.2)),
    };
  }

  /**
   * Project screen pointer directly onto the 3D Skeet clay plane (z = -20)
   * so clicking/tapping directly on a flying clay always matches the reticle.
   */
  projectSkeetAim(clientX, clientY) {
    this._pointerNDC.set(
      (clientX / Math.max(1, window.innerWidth)) * 2 - 1,
      -(clientY / Math.max(1, window.innerHeight)) * 2 + 1
    );
    this._raycaster.setFromCamera(this._pointerNDC, this.camera);
    if (!this._raycaster.ray.intersectPlane(this._skeetPlane, this._rayHit)) {
      return null;
    }
    return {
      x: Math.max(0.02, Math.min(0.98, this._rayHit.x / 38 + 0.5)),
      y: Math.max(0.04, Math.min(0.94, (24 - this._rayHit.y) / 18)),
    };
  }

  _snapCameraForSport(eventId) {
    const presets = {
      sprint: [[-58, 10.5, 18.0], [-40, 1.2, 0]],
      hurdles: [[-57, 10.0, 18.0], [-38, 1.0, 0]],
      swimming: [[-34, 10.5, 16.5], [-18, 0.6, 0]],
      longjump: [[-19.5, 6.2, 15.8], [-11.2, 1.4, 0]],
      javelin: [[-34, 8.8, 19.0], [-20, 1.8, 0]],
      shotput: [[-20, 8.4, 18.5], [-6, 1.8, 0]],
      archery: [[0.12, 3.15, 1.8], [0, 3.65, -16]],
      skeet: [[0, 2.2, 11.5], [0, 12.2, -20]],
      tennis: [[0, 7.1, 24.4], [0, -0.35, 0.5]],
      basketball: [[0, 4.1, 8.6], [0, 3.1, -13.4]],
    };
    const [pos, look] = presets[eventId] || [[0, 16, 40], [0, 2, 0]];
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.cameraLook.set(look[0], look[1], look[2]);
    this.camera.lookAt(this.cameraLook);
    this.camera.fov = this.baseFov;
    this.targetFov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.finishPass.resize(w, h, dpr);
  }

  addTrauma(amount) {
    this.shake.addTrauma(amount);
  }

  triggerFlash(amount = 0.6) {
    this.hitFlash = Math.min(1, this.hitFlash + amount);
  }

  spawnPopup(x, y, z, text, color = '#facc15') {
    if (!this.popupsEl) return;
    this._scratchProj.set(x, y + 1.0, z).project(this.camera);
    if (this._scratchProj.z > 1) return;
    const sx = (this._scratchProj.x * 0.5 + 0.5) * window.innerWidth;
    const sy = Math.max(88, (-this._scratchProj.y * 0.5 + 0.5) * window.innerHeight);

    while (this.popupsEl.children.length >= 6) {
      this.popupsEl.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.className = 'world-popup';
    el.textContent = text;
    el.style.left = `${sx}px`;
    el.style.top = `${sy}px`;
    el.style.color = color;
    this.popupsEl.appendChild(el);
    setTimeout(() => el.remove(), 920);
  }

  _updateArchScoreBadge(label) {
    if (!this.archScoreCanvas || !this.archScoreTex || this._lastArchBadgeText === label) return;
    this._lastArchBadgeText = label;
    const ctx = this.archScoreCanvas.getContext('2d');
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#d4af37';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = label === '10' ? '#facc15' : label === 'MISS' ? '#fca5a5' : '#fcf9f2';
    ctx.font = '900 68px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 66);
    this.archScoreTex.needsUpdate = true;
  }

  _disposeGroup(group) {
    const sharedTex = new Set(Object.values(this.textures || {}));
    group.traverse((obj) => {
      if (obj.userData?.glbReady) return; // keep cloned GLB shared geometry intact
      if (obj.isMesh || obj.isLine) {
        if (obj.geometry && typeof obj.geometry.dispose === 'function') obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
        mats.forEach((m) => {
          if (m.map && !sharedTex.has(m.map) && typeof m.map.dispose === 'function') m.map.dispose();
          if (typeof m.dispose === 'function') m.dispose();
        });
      }
    });
    group.clear();
  }

  _setupLightsAndStadium() {
    const hemi = new THREE.HemisphereLight('#fffbf0', '#4a5d3f', 1.15);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff6e5', 1.72);
    this.sunLight = sun;
    sun.position.set(36, 54, -48);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.radius = 3.5;
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 185;
    sun.shadow.camera.left = -64;
    sun.shadow.camera.right = 64;
    sun.shadow.camera.top = 64;
    sun.shadow.camera.bottom = -64;
    this.scene.add(sun);

    const env = buildStadiumEnvironment(this.scene, this.textures);
    this.crowdMesh = env.crowdMesh;
    this.crowdHeads = env.crowdHeads;
    this.crowdBase = env.crowdBase;
    this.audienceItems = env.audienceItems || [];
    this.flameCore = env.flameCore;
    this.scene.add(buildStadiumDecor());
  }

  setTimeOfDay(mode = 'day') {
    this._timeOfDay = mode;
    const u = this.skyDome?.material?.uniforms;
    if (!u || !this.sunLight || !this.hemiLight) return;
    if (mode === 'golden') {
      u.uZenith.value.setRGB(0.16, 0.24, 0.56);
      u.uMidSky.value.setRGB(0.76, 0.44, 0.34);
      u.uHorizon.value.setRGB(0.99, 0.72, 0.42);
      u.uSunTint.value.setRGB(1.0, 0.68, 0.32);
      u.uNight.value = 0.15;
      this.sunLight.color.set('#ffd08a');
      this.sunLight.intensity = 1.85;
      this.sunLight.position.set(62, 22, -55);
      this.hemiLight.color.set('#ffd7a8');
      this.hemiLight.intensity = 0.85;
      this.scene.fog.color.set('#e6b992');
    } else if (mode === 'night') {
      u.uZenith.value.setRGB(0.02, 0.04, 0.12);
      u.uMidSky.value.setRGB(0.05, 0.09, 0.22);
      u.uHorizon.value.setRGB(0.12, 0.16, 0.28);
      u.uSunTint.value.setRGB(0.72, 0.82, 1.0);
      u.uNight.value = 1.0;
      this.sunLight.color.set('#dbeafe');
      this.sunLight.intensity = 0.92;
      this.sunLight.position.set(22, 62, -26);
      this.hemiLight.color.set('#93c5fd');
      this.hemiLight.intensity = 0.62;
      this.scene.fog.color.set('#141b2d');
    } else {
      u.uZenith.value.setRGB(0.07, 0.36, 0.78);
      u.uMidSky.value.setRGB(0.24, 0.64, 0.96);
      u.uHorizon.value.setRGB(0.74, 0.89, 0.99);
      u.uSunTint.value.setRGB(1.0, 0.88, 0.66);
      u.uNight.value = 0.0;
      this.sunLight.color.set('#fff6e5');
      this.sunLight.intensity = 1.72;
      this.sunLight.position.set(36, 54, -48);
      this.hemiLight.color.set('#fffbf0');
      this.hemiLight.intensity = 1.15;
      this.scene.fog.color.set('#e6e2da');
    }
  }

  _clearSportScene() {
    this._disposeGroup(this.sportGroup);
    this.dynamicGroup.clear();
    this.starbursts?.clear();
    this.scuffs?.clear();
    this._lastTennisBounces = 0;
    this.athleteRigs.clear();
    this.athleteTrails.clear();
    this.hurdleMeshes.clear();
    this.clayMeshes.clear();
    this.arrowMeshes = [];
    this.projectileMeshes.clear();
    this.projectileTrails.clear();
    this.reticleMeshes.clear();
    this.bballMeshes.clear();
    this.arcDots = [];
    this._lastStageByPlayer.clear();
    this._lastScoreByPlayer.clear();
    this._lastBoostByPlayer.clear();
    this._lastHitFxCount = 0;
    this.windFlag = null;
    this.eagleLaser = null;
    this.fpBowGroup = null;
    this.fpArrow = null;
    this.fpBowstring = null;
    this.fpShotgun = null;
    this.ttPaddle = null;
    this.ttBall = null;
    this.ttBounceRing = null;
    this.tennisBall = null;
    this.tennisBallShadow = null;
    this.tennisBallPos = null;
    this.tennisTargetRing = null;
    this.ljFlag = null;
    this.flyingArrows = [];
    this._lastArrowCounts.clear();
    this.angleGaugeGroup = null;
    this.angleNeedle = null;
    this.squadBeam = null;
    this.flowWaterMat = null;
    this.finishTape = null;
    this._tapeBroken = false;
    this.archScoreCanvas = null;
    this.archScoreTex = null;
    this._lastArchBadgeText = null;
    this._lastHurdleResAt = new Map();
    this._lastBbShotSeq = new Map();
    this._lastFlipped = new Map();
    this._lastTooEarlyAt = 0;
  }

  _buildSportScene(eventId) {
    this._clearSportScene();
    this.activeSport = eventId;

    if (!eventId || eventId === 'sprint' || eventId === 'hurdles') {
      const track = new THREE.Mesh(
        new THREE.BoxGeometry(114, 0.12, 16),
        new THREE.MeshStandardMaterial({
          map: this.textures.trackTex,
          bumpMap: this.textures.trackBumpTex,
          bumpScale: 0.06,
          roughness: 0.72,
        })
      );
      track.position.set(0, 0.01, 0);
      track.receiveShadow = true;
      this.sportGroup.add(track);

      for (let i = -2; i <= 2; i++) {
        const line = new THREE.Mesh(
          new THREE.BoxGeometry(114, 0.14, 0.14),
          new THREE.MeshBasicMaterial({ color: '#ffffff' })
        );
        line.position.set(0, 0.02, i * 3.2);
        this.sportGroup.add(line);
      }

      // Angled 2-Pedal Starting Blocks + Lane Numbers (1..4)
      const blockMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.35, roughness: 0.45 });
      for (let lane = 0; lane < 4; lane++) {
        const lz = (lane - 1.5) * 3.2;
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.1, 0.22), blockMat);
        rail.position.set(-50.6, 0.12, lz);
        const pad1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.24), blockMat);
        pad1.position.set(-50.8, 0.22, lz - 0.18);
        pad1.rotation.z = -0.35;
        const pad2 = pad1.clone();
        pad2.position.set(-50.4, 0.22, lz + 0.18);
        this.sportGroup.add(rail, pad1, pad2);

        const numDecal = new THREE.Mesh(
          new THREE.PlaneGeometry(1.4, 1.4),
          new THREE.MeshBasicMaterial({ map: makeTrackDecalTexture(String(lane + 1)), transparent: true })
        );
        numDecal.rotation.x = -Math.PI / 2;
        numDecal.rotation.z = -Math.PI / 2;
        numDecal.position.set(-48.5, 0.09, lz);
        this.sportGroup.add(numDecal);
      }

      [25, 50, 75].forEach((m) => {
        const decal = new THREE.Mesh(
          new THREE.PlaneGeometry(3.2, 3.2),
          new THREE.MeshBasicMaterial({ map: makeTrackDecalTexture(`${m}m`), transparent: true })
        );
        decal.rotation.x = -Math.PI / 2;
        decal.position.set(m - 50, 0.09, 0);
        this.sportGroup.add(decal);
      });

      // Blender-authored Finish Gate Gantry + Overhead Clock Board
      const finishGate = buildFinishGate();
      finishGate.position.set(50, 0, 0);
      const clockBoard = new THREE.Mesh(
        new THREE.BoxGeometry(0.82, 1.55, 7.2),
        new THREE.MeshBasicMaterial({ map: this.textures.finishBannerTex })
      );
      clockBoard.position.set(50, 9.75, 0);
      // Raised Track Curbs + Timing Mat + Breakable Finish-Line Tape Ribbon
      const curbMat = new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.78 });
      [-8.18, 8.18].forEach((cz) => {
        const curb = new THREE.Mesh(new THREE.BoxGeometry(114.6, 0.24, 0.36), curbMat);
        curb.position.set(0, 0.12, cz);
        curb.receiveShadow = true;
        this.sportGroup.add(curb);
      });
      const timingMat = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.11, 15.8),
        new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.65 })
      );
      timingMat.position.set(50.35, 0.04, 0);
      this.finishTape = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.16, 14.2),
        new THREE.MeshBasicMaterial({ color: '#dc2626' })
      );
      this.finishTape.position.set(50, 1.32, 0);
      this.sportGroup.add(timingMat, this.finishTape);

      const finishLine = new THREE.Mesh(
        new THREE.BoxGeometry(0.35, 0.14, 16),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      );
      finishLine.position.set(50, 0.02, 0);
      this.sportGroup.add(finishGate, clockBoard, finishLine);

      if (eventId === 'hurdles') {
        const stripMat = new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.65 });
        [18, 36, 54, 72, 90].forEach((m, hIdx) => {
          const x = m - 50;
          const strip = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 15.6), stripMat);
          strip.rotation.x = -Math.PI / 2;
          strip.position.set(x - 2.3, 0.08, 0);
          this.sportGroup.add(strip);

          for (let lane = 0; lane < 4; lane++) {
            const z = (lane - 1.5) * 3.2;
            const hurdle = buildOlympicHurdleGLB();
            hurdle.position.set(x, 0.06, z);
            this.sportGroup.add(hurdle);
            this.hurdleMeshes.set(`${lane}_${hIdx}`, hurdle);
          }
        });
      }
    } else if (eventId === 'swimming') {
      // Concrete apron border + subtle warm deck coping (replaces stark floating white slab)
      const apronBorder = new THREE.Mesh(
        new THREE.BoxGeometry(63.6, 0.22, 21.6),
        new THREE.MeshStandardMaterial({ color: '#78716c', roughness: 0.88 })
      );
      apronBorder.position.set(0, -0.09, 0);
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(62, 0.3, 20),
        new THREE.MeshStandardMaterial({ color: '#d6d3d1', roughness: 0.72 })
      );
      deck.position.set(0, -0.05, 0);
      deck.receiveShadow = true;
      const copingMat = new THREE.MeshStandardMaterial({ color: '#44403c', roughness: 0.65 });
      [-7.25, 7.25].forEach((cz) => {
        const edge = new THREE.Mesh(new THREE.BoxGeometry(51, 0.34, 0.55), copingMat);
        edge.position.set(0, 0.08, cz);
        this.sportGroup.add(edge);
      });
      this.sportGroup.add(apronBorder, deck);

      // Starting Blocks + Lane Numbers (1..4) along start wall
      const blockMat = new THREE.MeshStandardMaterial({ color: '#18181b', metalness: 0.3, roughness: 0.48 });
      const topPadMat = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.55 });
      for (let lane = 0; lane < 4; lane++) {
        const lz = (lane - 1.5) * 3.2;
        const blk = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.52, 0.82), blockMat);
        blk.position.set(-25.85, 0.32, lz);
        const topPad = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.78), topPadMat);
        topPad.position.set(-25.8, 0.62, lz);
        topPad.rotation.z = -0.14;
        const num = new THREE.Mesh(
          new THREE.PlaneGeometry(1.1, 1.1),
          new THREE.MeshBasicMaterial({ map: makeTrackDecalTexture(String(lane + 1), '#18181b'), transparent: true })
        );
        num.rotation.x = -Math.PI / 2;
        num.position.set(-27.1, 0.12, lz);
        this.sportGroup.add(blk, topPad, num);
      }

      // Overhead Backstroke Turn Flag Wires (5m from each wall)
      const poleMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.55, roughness: 0.3 });
      const flagColors = ['#dc2626', '#facc15', '#18181b', '#fcf9f2'];
      [-20, 20].forEach((fx) => {
        [-7.8, 7.8].forEach((fz) => {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.6, 6), poleMat);
          p.position.set(fx, 1.8, fz);
          this.sportGroup.add(p);
        });
        const wire = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 15.6), poleMat);
        wire.position.set(fx, 3.5, 0);
        this.sportGroup.add(wire);
        for (let fi = 0; fi < 14; fi++) {
          const f = new THREE.Mesh(
            new THREE.ConeGeometry(0.24, 0.55, 3),
            new THREE.MeshBasicMaterial({ color: flagColors[fi % flagColors.length] })
          );
          f.rotation.x = Math.PI;
          f.position.set(fx, 3.2, -6.5 + fi);
          this.sportGroup.add(f);
        }
      });

      this.flowWaterMat = createFlowWaterMaterial(this.textures.waterTex);
      const water = new THREE.Mesh(
        new THREE.BoxGeometry(50, 0.35, 14, 24, 1, 8),
        this.flowWaterMat
      );
      water.position.set(0, 0.05, 0);
      this.sportGroup.add(water);

      // Instanced Pool Lane Float Discs
      const floatCount = 3 * 40;
      const floats = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.14, 0.14, 0.22, 8),
        new THREE.MeshStandardMaterial({ roughness: 0.4 }),
        floatCount
      );
      const col = new THREE.Color();
      let idx = 0;
      for (let r = -1; r <= 1; r++) {
        for (let i = 0; i < 40; i++) {
          this._dummy.position.set(-24.4 + i * 1.25, 0.25, r * 3.2);
          this._dummy.rotation.set(0, 0, Math.PI / 2);
          this._dummy.updateMatrix();
          floats.setMatrixAt(idx, this._dummy.matrix);
          floats.setColorAt(idx, col.set(i < 4 || i > 35 ? '#ef4444' : i % 2 === 0 ? '#facc15' : '#ffffff'));
          idx++;
        }
      }
      this._dummy.rotation.set(0, 0, 0);
      this.sportGroup.add(floats);

      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 1.1, 14.5),
        new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.4 })
      );
      wall.position.set(25.2, 0.45, 0);
      this.sportGroup.add(wall);

      // Painted dark-blue lane center T-lines under water for crisp lane readability
      const laneLineMat = new THREE.MeshBasicMaterial({ color: '#0c4a6e', transparent: true, opacity: 0.55 });
      for (let lane = 0; lane < 4; lane++) {
        const lz = (lane - 1.5) * 3.2;
        const bar = new THREE.Mesh(new THREE.PlaneGeometry(44, 0.28), laneLineMat);
        bar.rotation.x = -Math.PI / 2;
        bar.position.set(0, 0.24, lz);
        this.sportGroup.add(bar);
      }
    } else if (eventId === 'longjump') {
      // Blender-authored Competition Long Jump Venue (`longjump_pit.glb`, 1:1 aligned!)
      this.sportGroup.add(buildLongJumpPit());

      // Distance labels floating flush over the Blender marker board plinths (5m..9m)
      [5, 6, 7, 8, 9].forEach((m) => {
        const tick = new THREE.Mesh(
          new THREE.PlaneGeometry(1.4, 1.4),
          new THREE.MeshBasicMaterial({ map: makeTrackDecalTexture(`${m}m`, '#facc15'), transparent: true })
        );
        tick.position.set(8 + m * 2.15, 0.92, -5.05);
        this.sportGroup.add(tick);
      });

      // Planted crimson distance measurement flag that drops where your feet touch the sand
      this.ljFlag = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 1.5, 8),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', metalness: 0.4, roughness: 0.35 })
      );
      pole.position.y = 0.75;
      const pennant = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.38, 0.05),
        new THREE.MeshBasicMaterial({ color: '#dc2626' })
      );
      pennant.position.set(0.32, 1.32, 0);
      this.ljFlag.add(pole, pennant);
      this.ljFlag.visible = false;
      this.sportGroup.add(this.ljFlag);
    } else if (eventId === 'javelin' || eventId === 'shotput') {
      const isJav = eventId === 'javelin';
      if (isJav) {
        // Dedicated Javelin Mondo runway + curved foul arc (NO Shot Put circle!)
        const runway = new THREE.Mesh(
          new THREE.BoxGeometry(30, 0.12, 6.2),
          new THREE.MeshStandardMaterial({ map: this.textures.trackTex, roughness: 0.72 })
        );
        runway.position.set(-28.7, 0.01, 0);
        const foulArc = new THREE.Mesh(
          new THREE.RingGeometry(4.6, 5.0, 28, 1, -0.68, 1.36),
          new THREE.MeshBasicMaterial({ color: '#dc2626', side: THREE.DoubleSide })
        );
        foulArc.rotation.x = -Math.PI / 2;
        foulArc.position.set(-18.5, 0.05, 0);
        this.sportGroup.add(runway, foulArc);

        // White sector boundary lines + labeled 20/40/60/80m arcs (scaled * 0.8)
        [20, 40, 60, 80].forEach((m) => {
          const r = m * 0.8;
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(r - 0.14, r + 0.14, 36, 1, -0.34, 0.68),
            new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(-14, 0.04, 0);
          const lbl = new THREE.Mesh(
            new THREE.PlaneGeometry(3.2, 1.6),
            new THREE.MeshBasicMaterial({ map: makeTrackDecalTexture(`${m}m`, '#fef08a'), transparent: true })
          );
          lbl.rotation.x = -Math.PI / 2;
          lbl.position.set(-14 + r, 0.06, -r * 0.36);
          this.sportGroup.add(ring, lbl);
        });
      } else {
        // Dedicated Shot Put concrete throwing circle + toe-board + labeled sector (NO blue runway!)
        const apron = new THREE.Mesh(
          new THREE.CircleGeometry(4.4, 32),
          new THREE.MeshStandardMaterial({ color: '#57534e', roughness: 0.9 })
        );
        apron.rotation.x = -Math.PI / 2;
        apron.position.set(-14, 0.01, 0);
        const circle = new THREE.Mesh(
          new THREE.CylinderGeometry(3.0, 3.0, 0.12, 32),
          new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.82 })
        );
        circle.position.set(-14, 0.04, 0);
        const rim = new THREE.Mesh(
          new THREE.RingGeometry(2.94, 3.12, 32),
          new THREE.MeshBasicMaterial({ color: '#f8fafc', side: THREE.DoubleSide })
        );
        rim.rotation.x = -Math.PI / 2;
        rim.position.set(-14, 0.11, 0);
        const toeBoard = new THREE.Mesh(
          new THREE.BoxGeometry(0.32, 0.24, 3.4),
          new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.55 })
        );
        toeBoard.position.set(-11.0, 0.18, 0);
        this.sportGroup.add(apron, circle, rim, toeBoard);

        [10, 15, 20, 25].forEach((m) => {
          const r = m * 1.75;
          const ring = new THREE.Mesh(
            new THREE.RingGeometry(r - 0.14, r + 0.14, 32, 1, -0.36, 0.72),
            new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
          );
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(-14, 0.04, 0);
          const lbl = new THREE.Mesh(
            new THREE.PlaneGeometry(3.0, 1.5),
            new THREE.MeshBasicMaterial({ map: makeTrackDecalTexture(`${m}m`, '#fef08a'), transparent: true })
          );
          lbl.rotation.x = -Math.PI / 2;
          lbl.position.set(-14 + r, 0.06, -r * 0.34);
          this.sportGroup.add(ring, lbl);
        });
      }

      // Larger, high-contrast camera-facing 3D Angle Gauge
      this.angleGaugeGroup = new THREE.Group();
      const sweetStart = isJav ? (30 * Math.PI) / 180 : (38 * Math.PI) / 180;
      const sweetSpan = isJav ? (12 * Math.PI) / 180 : (14 * Math.PI) / 180;
      const arcBg = new THREE.Mesh(
        new THREE.RingGeometry(2.55, 3.15, 28, 1, 0.16, 1.24),
        new THREE.MeshBasicMaterial({ color: '#111827', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      const sweetArc = new THREE.Mesh(
        new THREE.RingGeometry(2.5, 3.22, 18, 1, sweetStart, sweetSpan),
        new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide })
      );
      this.angleNeedle = new THREE.Mesh(
        new THREE.BoxGeometry(3.3, 0.16, 0.14),
        new THREE.MeshBasicMaterial({ color: '#facc15' })
      );
      this.angleNeedle.geometry.translate(1.65, 0, 0);
      this.angleGaugeGroup.add(arcBg, sweetArc, this.angleNeedle);
      this.angleGaugeGroup.visible = false;
      this.sportGroup.add(this.angleGaugeGroup);
    } else if (eventId === 'archery') {
      const targetPos = new THREE.Vector3(0, 3.2, -16);
      // Blender-authored Archery Target Easel & Woven Straw Boss (`archery_target.glb`)
      const targetStand = buildArcheryTargetStand();
      targetStand.position.set(0, 0, -16.12);
      this.sportGroup.add(targetStand);

      const targetFace = new THREE.Mesh(
        new THREE.CircleGeometry(3.2, 48),
        new THREE.MeshStandardMaterial({ map: this.textures.archeryTargetTex, roughness: 0.55 })
      );
      targetFace.position.set(targetPos.x, targetPos.y, targetPos.z + 0.08);

      // Dynamic Archery Last-Arrow Score Sign (starts as '—', updates on each shot!)
      this.archScoreCanvas = document.createElement('canvas');
      this.archScoreCanvas.width = 256;
      this.archScoreCanvas.height = 128;
      this.archScoreTex = new THREE.CanvasTexture(this.archScoreCanvas);
      this.archScoreTex.colorSpace = THREE.SRGBColorSpace;
      this._updateArchScoreBadge('—');
      const badgeSign = new THREE.Mesh(
        new THREE.BoxGeometry(2.2, 1.0, 0.16),
        new THREE.MeshBasicMaterial({ map: this.archScoreTex })
      );
      badgeSign.position.set(0, 6.72, -15.96);

      const fenceMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.55 });
      const fenceL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.72, 18), fenceMat);
      fenceL.position.set(-11.2, 0.38, -10);
      const fenceR = fenceL.clone();
      fenceR.position.set(11.2, 0.38, -10);

      this.sportGroup.add(targetFace, badgeSign, fenceL, fenceR);

      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 5.2),
        new THREE.MeshStandardMaterial({ color: '#f8fafc', metalness: 0.4, roughness: 0.3 })
      );
      pole.position.set(-5.6, 2.6, -15);
      this.windFlag = new THREE.Mesh(
        new THREE.ConeGeometry(0.48, 2.3, 12),
        new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.5 })
      );
      this.windFlag.position.set(-5.6, 4.9, -15);
      this.sportGroup.add(pole, this.windFlag);

      // Detailed First-Person Olympic Recurve Bow + 3D Feathered Arrow + String
      const bow = buildRecurveBow();
      this.fpBowGroup = bow.group;
      this.fpArrow = bow.arrow;
      this.fpBowstring = bow.bowstring;
      this.sportGroup.add(this.fpBowGroup);

      this.eagleLaser = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 12, 12),
        new THREE.MeshBasicMaterial({ color: '#facc15' })
      );
      this.eagleLaser.visible = false;
      this.sportGroup.add(this.eagleLaser);
    } else if (eventId === 'skeet') {
      // Concrete & timber trap houses (high-house left, low-house right)
      const houseMat = new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.8 });
      const roofMat = new THREE.MeshStandardMaterial({ color: '#9a3412', roughness: 0.7 });
      const winMat = new THREE.MeshStandardMaterial({ color: '#18181b', roughness: 0.5 });
      const makeHouse = (x, h) => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(3.2, h, 3.2), houseMat);
        body.position.y = h / 2;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.45, 3.6), roofMat);
        roof.position.y = h + 0.2;
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, 1.3), winMat);
        win.position.set(x < 0 ? 1.62 : -1.62, h - 1.1, 0);
        g.add(body, roof, win);
        g.position.set(x, 0, -20);
        return g;
      };
      this.sportGroup.add(makeHouse(-21.5, 6.8), makeHouse(21.5, 4.4));

      // Over-shoulder First-Person Twin Shotgun Barrels
      this.fpShotgun = new THREE.Group();
      const barrelMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.75, roughness: 0.3 });
      const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 2.8, 10), barrelMat);
      b1.rotation.x = Math.PI / 2;
      b1.position.set(-0.07, 0, -1.1);
      const b2 = b1.clone();
      b2.position.set(0.07, 0, -1.1);
      this.fpShotgun.add(b1, b2);
      this.sportGroup.add(this.fpShotgun);
    } else if (eventId === 'tennis') {
      // Blender-authored Grand Slam Center Lawn Tennis Court (`tennis_court.glb`)
      this.sportGroup.add(buildTennisCourt());

      // Blender-authored Optic-Yellow Pressurized Tennis Ball (`tennis_ball.glb`)
      this.tennisBall = buildTennisBall();
      this.tennisBallPos = new THREE.Vector3(0, 1.6, 0);
      this.sportGroup.add(this.tennisBall);

      // Soft contact shadow directly beneath the ball so height & bounce read effortlessly
      this.tennisBallShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.95),
        new THREE.MeshBasicMaterial({ map: this.textures.contactShadowTex, transparent: true, depthWrite: false })
      );
      this.tennisBallShadow.rotation.x = -Math.PI / 2;
      this.tennisBallShadow.position.y = 0.06;
      this.sportGroup.add(this.tennisBallShadow);

      // Dynamic landing / sweet-spot timing ring on player's side
      this.tennisTargetRing = new THREE.Mesh(
        new THREE.RingGeometry(0.45, 0.66, 28),
        new THREE.MeshBasicMaterial({ color: '#22c55e', side: THREE.DoubleSide })
      );
      this.tennisTargetRing.rotation.x = -Math.PI / 2;
      this.tennisTargetRing.position.set(0, 0.08, 8.8);
      this.sportGroup.add(this.tennisTargetRing);
    } else if (eventId === 'basketball') {
      const court = new THREE.Mesh(
        new THREE.BoxGeometry(24, 0.12, 22),
        new THREE.MeshStandardMaterial({
          map: this.textures.woodTex,
          bumpMap: this.textures.woodBumpTex,
          bumpScale: 0.05,
          roughness: 0.38,
        })
      );
      court.position.set(0, 0.01, -4);
      court.receiveShadow = true;

      const key = new THREE.Mesh(
        new THREE.BoxGeometry(7.2, 0.14, 9.5),
        new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.5 })
      );
      key.position.set(0, 0.02, -10.2);

      // Painted 3-Point Floor Arc
      const threePtArc = new THREE.Mesh(
        new THREE.RingGeometry(8.8, 9.0, 36, 1, 0.15, Math.PI - 0.3),
        new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide })
      );
      threePtArc.rotation.x = -Math.PI / 2;
      threePtArc.position.set(0, 0.09, -13.4);

      // Painted white court border lines + baseline + sideline apron so court sits grounded
      const borderMat = new THREE.MeshBasicMaterial({ color: '#f8fafc' });
      const bTop = new THREE.Mesh(new THREE.BoxGeometry(23.2, 0.14, 0.2), borderMat);
      bTop.position.set(0, 0.04, -14.7);
      const bBot = bTop.clone();
      bBot.position.z = 6.7;
      const sL = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 21.6), borderMat);
      sL.position.set(-11.5, 0.04, -4);
      const sR = sL.clone();
      sR.position.x = 11.5;
      const apron = new THREE.Mesh(
        new THREE.BoxGeometry(27.6, 0.08, 25.6),
        new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.82 })
      );
      apron.position.set(0, -0.02, -4);
      this.sportGroup.add(apron, bTop, bBot, sL, sR);

      // Blender-authored Arena Basketball Hoop Stanchion (`basketball_hoop.glb`)
      const hoop = buildBasketballHoop();
      hoop.position.set(0, 0, -13.4);
      this.sportGroup.add(court, key, threePtArc, hoop);

      const dotMat = new THREE.MeshBasicMaterial({ color: '#facc15' });
      const dotGeo = new THREE.SphereGeometry(0.11, 8, 8);
      for (let i = 0; i < 8; i++) {
        const d = new THREE.Mesh(dotGeo, dotMat);
        d.visible = false;
        this.sportGroup.add(d);
        this.arcDots.push(d);
      }
    }

    const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.squadBeam = new THREE.Line(
      beamGeo,
      new THREE.LineBasicMaterial({ color: '#facc15' })
    );
    this.squadBeam.visible = false;
    this.dynamicGroup.add(this.squadBeam);
    if (eventId) this._snapCameraForSport(eventId);
  }

  _getOrCreateRig(p) {
    if (this.athleteRigs.has(p.id)) return this.athleteRigs.get(p.id);
    const rig = new AthleteRig(getCountry(p.country), TEAMS[p.team] || TEAMS.alpha, this.textures.contactShadowTex);
    this.dynamicGroup.add(rig.root);
    this.athleteRigs.set(p.id, rig);
    this.athleteTrails.set(p.id, new RibbonTrail(this.dynamicGroup, 18, 0.3, '#facc15'));
    return rig;
  }

  render(state, localInput, nowSec) {
    if (this._contextLost) return;
    const dt = this._lastTimeSec > 0 ? Math.min(0.05, nowSec - this._lastTimeSec) : 0.016;
    this._lastTimeSec = nowSec;
    this.skyDome.material.uniforms.uClock.value = nowSec;

    // Animate flow-map pool ripples, mist spray & Olympic Cauldron flame/embers
    this.textures.waterTex.offset.x = (nowSec * 0.12) % 1;
    if (this.flowWaterMat) {
      this.flowWaterMat.uniforms.uClock.value = nowSec;
      if (Math.sin(nowSec * 16) > 0.6) {
        this.particles.emit(24.5, 0.45, (Math.sin(nowSec * 9) * 5), -1.2, 2.1, 0, '#e0f2fe', 0.65, 0.55);
      }
    }
    if (this.flameCore) {
      const flicker = 0.88 + Math.sin(nowSec * 14) * 0.14;
      this.flameCore.scale.set(flicker, 1 + Math.cos(nowSec * 18) * 0.18, flicker);
      if (Math.sin(nowSec * 20) > 0.65) {
        this.particles.emitEmber(62, 20.5, -28, Math.sin(nowSec * 7) > 0 ? '#ff9100' : '#facc15');
      }
      if (Math.sin(nowSec * 9) > 0.82) {
        this.particles.emitPuff(62, 21.8, -28, 0.4, 2.2, 0.1, '#fef3c7', 0.6, 2.8, 1.1, -0.8);
      }
    }

    const evId = state?.phase === 'lobby' || !state ? null : state.currentEventId;
    if (evId !== this.activeSport) {
      this._buildSportScene(evId);
    }

    if (this.audienceItems && this.audienceItems.length > 0) {
      for (let i = 0; i < this.audienceItems.length; i++) {
        const a = this.audienceItems[i];
        const sway = Math.sin(nowSec * (a.lively ? 5.2 : 2.1) + a.phase);
        a.obj.position.y = a.baseY + (a.lively ? Math.max(0, sway) * 0.22 : sway * 0.03);
      }
    }

    this.particles.update(dt, this.camera);
    this.shockwaves.update(dt);
    this.starbursts.update(dt);
    this.streaks.update(dt);
    this.hitFlash = Math.max(0, this.hitFlash - 2.6 * dt);
    let targetTravel = 0;

    if (!state || state.phase === 'lobby') {
      const angle = nowSec * 0.14;
      this.camera.position.set(Math.cos(angle) * 48, 20, Math.sin(angle) * 48);
      this.camera.lookAt(0, 3, 0);
      this.finishPass.render(this.scene, this.camera, 0, 0);
      return;
    }

    this.targetFov = this.baseFov;

    if (evId === 'sprint' || evId === 'hurdles' || evId === 'swimming') {
      targetTravel = this._updateRaces(state, nowSec, evId === 'swimming');
    } else if (evId === 'longjump') {
      targetTravel = this._updateLongJump(state, nowSec);
    } else if (evId === 'javelin' || evId === 'shotput') {
      this._updateThrows(state, nowSec, evId);
    } else if (evId === 'archery') {
      this._updateArchery(state, localInput, nowSec);
    } else if (evId === 'skeet') {
      this._updateSkeet(state, localInput, nowSec);
    } else if (evId === 'tennis') {
      this._updateTennis(state, localInput, nowSec);
    } else if (evId === 'basketball') {
      this._updateBasketball(state, localInput, nowSec);
    }

    // 2v2 Squad Assist Golden Link Beam
    if (this.squadBeam && state.mode === '2v2') {
      const boosted = (state.players || []).find((p) => (p.squadBoostTimer || 0) > 0);
      if (boosted) {
        const mate = state.players.find((p) => p.id !== boosted.id && p.team === boosted.team);
        const rA = this.athleteRigs.get(boosted.id);
        const rB = mate ? this.athleteRigs.get(mate.id) : null;
        if (rA && rB) {
          const pos = this.squadBeam.geometry.getAttribute('position');
          pos.setXYZ(0, rA.root.position.x, rA.root.position.y + 1.4, rA.root.position.z);
          pos.setXYZ(1, rB.root.position.x, rB.root.position.y + 1.4, rB.root.position.z);
          pos.needsUpdate = true;
          this.squadBeam.visible = true;
        } else {
          this.squadBeam.visible = false;
        }
      } else {
        this.squadBeam.visible = false;
      }
    }

    this.travelBlur += (targetTravel - this.travelBlur) * Math.min(1, 7 * dt);
    if (Math.abs(this.camera.fov - this.targetFov) > 0.05) {
      this.camera.fov += (this.targetFov - this.camera.fov) * Math.min(1, 8 * dt);
      this.camera.updateProjectionMatrix();
    }
    if (!this.reducedMotion) {
      this.shake.update(dt, this.camera);
    }

    const blurVal = this.reducedMotion ? 0 : this.travelBlur;
    this.finishPass.render(this.scene, this.camera, blurVal, this.hitFlash);

    window.__GAME_DEBUG__ = {
      sport: this.activeSport,
      phase: state.phase,
      fov: Number(this.camera.fov.toFixed(1)),
      travelBlur: Number(this.travelBlur.toFixed(2)),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
    };
  }

  _updateRaces(state, nowSec, isSwim) {
    let focusX = isSwim ? -25 : -50;
    let travel = 0;
    const players = state.players || [];

    players.forEach((p, idx) => {
      const rig = this._getOrCreateRig(p);
      const trail = this.athleteTrails.get(p.id);
      const ev = p.ev || {};
      const dist = ev.dist || 0;
      const laneZ = (idx - (players.length - 1) / 2) * 3.2;

      let x;
      let rotY = 0;
      if (isSwim) {
        if (dist <= 50) {
          x = dist - 25;
          rotY = 0;
        } else {
          x = 25 - (dist - 50);
          rotY = Math.PI;
        }
        rig.root.rotation.set(0, rotY, 0);
        rig.root.position.set(x, 0.18, laneZ);
        if ((ev.speed || 0) > 1.8 && Math.sin(nowSec * 18 + idx) > 0.65) {
          this.particles.emitWaterSpray(x, 0.32, laneZ, 2);
        }
      } else {
        x = dist - 50;
        const jumpY = ev.y || 0;
        rig.root.rotation.set(0, 0, 0);
        rig.root.position.set(x, jumpY, laneZ);
        if ((ev.speed || 0) > 4.5 && jumpY < 0.1 && Math.sin(nowSec * 15 + idx) > 0.78) {
          this.particles.emitDust(x - 0.3, 0.08, laneZ, 1, '#bae6fd');
        }
      }

      // Sync knocked-down hurdles from authoritative physics state
      if (state.currentEventId === 'hurdles' && state.arena?.hurdleStates) {
        for (const [key, hMesh] of this.hurdleMeshes.entries()) {
          const knocked = Boolean(state.arena.hurdleStates[key]);
          const targetRot = knocked ? -1.42 : 0;
          hMesh.rotation.z += (targetRot - hMesh.rotation.z) * 0.25;
        }
      }

      const boosting = (ev.surgeTimer || 0) > 0 || (p.squadBoostTimer || 0) > 0;
      const wasBoosting = this._lastBoostByPlayer.get(p.id) || false;
      if (!wasBoosting && boosting) {
        this.shockwaves.spawn(x, 0.2, laneZ, '#facc15', 4.5, 0.5);
        this.particles.confettiBurst(x, 1.8, laneZ, 16);
        if (p.id === state.youId) this.spawnPopup(x, 2.8, laneZ, 'SURGE!', '#facc15');
      }
      this._lastBoostByPlayer.set(p.id, boosting);

      rig.update({
        speed: ev.speed || 0,
        airborne: (ev.jumpTimer || 0) > 0,
        swim: isSwim,
        stumble: (ev.stumbleTimer || 0) > 0,
        boosting: boosting || p.qteActive,
        nowSec,
        phaseOffset: idx * 1.7,
      });

      trail?.update(x, isSwim ? 0.5 : 1.15, laneZ, boosting, this.camera);

      if (boosting && Math.sin(nowSec * 30 + idx) > 0.45) {
        this.particles.emit(x - 0.5, 0.9, laneZ, -3.5, 1.5, 0, '#facc15', 0.95, 0.36);
      }

      // Distinct Hurdles clear vs clip feedback
      if (state.currentEventId === 'hurdles' && ev.lastHurdleResult && p.id === state.youId) {
        const lastAt = this._lastHurdleResAt?.get(p.id) ?? -1;
        if (ev.lastHurdleResult.at !== lastAt) {
          this._lastHurdleResAt?.set(p.id, ev.lastHurdleResult.at);
          if (ev.lastHurdleResult.ok) {
            this.particles.burst(x, 1.1, laneZ, 12, '#22c55e', 5.2, 0.9);
            this.spawnPopup(x, 2.7, laneZ, 'CLEAR! +BOOST', '#22c55e');
          } else {
            this.shake.addTrauma(0.35);
            this.triggerFlash(0.45);
            this.particles.burst(x, 0.9, laneZ, 12, '#ef4444', 5.0, 0.95);
            this.spawnPopup(x, 2.7, laneZ, 'CLIP!', '#ef4444');
          }
        }
      }

      // Distinct Swimming 50m Flip-Turn feedback
      if (isSwim && ev.flippedTurn && !this._lastFlipped?.get(p.id)) {
        this._lastFlipped?.set(p.id, true);
        this.particles.emitWaterSpray(24.5, 0.6, laneZ, 14);
        this.shockwaves.spawn(24.5, 0.35, laneZ, '#38bdf8', 4.6, 0.55);
        if (p.id === state.youId) {
          this.shake.addTrauma(0.24);
          this.starbursts.spawn('FLIP-TURN!', 22, 3.0, laneZ, '#e0f2fe', '#0284c7');
        }
      }

      if (p.id === state.youId) {
        focusX = x;
        if (boosting) {
          this.targetFov = 64;
          travel = 0.85;
        } else if ((ev.speed || 0) > 9.5) {
          travel = 0.25;
        }
      }

      if (!isSwim && dist >= 100 && this.finishTape && !this._tapeBroken) {
        this._tapeBroken = true;
        this.finishTape.visible = false;
        this.particles.confettiBurst(50, 2.2, laneZ, 40);
        this.streaks.burst(50, 1.8, laneZ, 18, 12, '#facc15');
        this.shockwaves.spawn(50, 1.2, laneZ, '#dc2626', 6.0, 0.65);
        this.starbursts.spawn('FINISH!', 50, 3.6, laneZ, '#fde047', '#b91c1c');
        this.shake.addTrauma(0.28);
        this.hooks.onApplause?.();
      }
    });

    // Elevated Isometric 3/4 Stadium Broadcast Camera (looks ahead on Hurdles for jump timing!)
    const zoomBoost = state.players?.find((p) => p.id === state.youId)?.qteActive ? 0.78 : 1;
    const isHurdles = state.currentEventId === 'hurdles';
    if (isSwim) {
      this._scratchTargetPos.set(focusX - 9.0 * zoomBoost, 10.5 * zoomBoost, 16.5 * zoomBoost);
      this._scratchLookPos.set(focusX + 6.5, 0.6, 0);
    } else if (isHurdles) {
      this._scratchTargetPos.set(focusX - 8.5 * zoomBoost, 10.0 * zoomBoost, 18.0 * zoomBoost);
      this._scratchLookPos.set(focusX + 10.5, 1.0, 0);
    } else {
      this._scratchTargetPos.set(focusX - 11.0 * zoomBoost, 10.8 * zoomBoost, 18.0 * zoomBoost);
      this._scratchLookPos.set(focusX + 7.5, 1.2, 0);
    }
    this.camera.position.lerp(this._scratchTargetPos, 0.14);
    this.cameraLook.lerp(this._scratchLookPos, 0.16);
    this.camera.lookAt(this.cameraLook);
    return travel;
  }

  _updateLongJump(state, nowSec) {
    let focusX = -16;
    let focusY = 1.4;
    let camDist = 15.8;
    let travel = 0;
    const players = state.players || [];
    players.forEach((p, idx) => {
      const rig = this._getOrCreateRig(p);
      const trail = this.athleteTrails.get(p.id);
      const ev = p.ev || {};
      const laneZ = (idx - (players.length - 1) / 2) * 2.2;
      let x = (ev.dist || 0) - 16;
      let y = 0;
      let ljPhase = -1;

      if (ev.stage === 'air') {
        const prog = Math.min(1, (ev.airTimer || 0) / (ev.airDuration || 1.35));
        ljPhase = prog;
        const tDist = ev.takeoffDist ?? 23;
        const lDist = ev.landingDist ?? (tDist + (ev.currentMark || 6) * 2.15);
        x = tDist + (lDist - tDist) * prog - 16;
        y = Math.sin(prog * Math.PI) * (1.85 + Math.min(0.85, (ev.currentMark || 6) * 0.1));
      } else if (ev.stage === 'done' && !ev.fouled && (ev.currentMark || 0) > 0 && ev.landingDist) {
        x = ev.landingDist - 16;
      }

      const prevStage = this._lastStageByPlayer.get(p.id);
      if (p.id === state.youId && ev.tooEarlyAt && ev.tooEarlyAt !== this._lastTooEarlyAt) {
        this._lastTooEarlyAt = ev.tooEarlyAt;
        this.spawnPopup(x, 2.7, laneZ, 'RUN FIRST!', '#f59e0b');
      }

      if (prevStage === 'run' && ev.stage === 'air' && p.id === state.youId) {
        const cmGap = Math.round(((state.arena?.boardDist || 24) - (ev.takeoffDist ?? 24)) * 100);
        this.scuffs.stamp(x, 0.08, laneZ, 0.9, 0.45, 0, '#1e293b');
        this.particles.emitDust(x, 0.12, laneZ, 8, '#f8fafc');
        this.streaks.burst(x, 0.6, laneZ, 12, 9, ev.takeoffGrade === 'PERFECT BOARD!' ? '#22c55e' : '#facc15');
        this.shockwaves.spawn(x, 0.12, laneZ, '#22c55e', 3.4, 0.4);
        this.starbursts.spawn(
          ev.takeoffGrade === 'PERFECT BOARD!' ? 'PERFECT!' : ev.takeoffGrade || 'JUMP!',
          x, 3.1, laneZ,
          '#fef08a',
          ev.takeoffGrade === 'PERFECT BOARD!' ? '#15803d' : '#0284c7'
        );
        this.hooks.onHawkEye?.(
          'BOARD-CAM',
          `-${Math.max(0, cmGap)} cm`,
          `${ev.takeoffGrade || 'CLEAN'} · ${(ev.speed || 0).toFixed(1)} m/s`,
          ev.takeoffGrade === 'PERFECT BOARD!' ? 'perfect' : 'normal'
        );
      } else if (prevStage === 'air' && ev.stage === 'done') {
        if (ev.fouled || (ev.currentMark || 0) <= 0) {
          if (p.id === state.youId) {
            this.starbursts.spawn('FOUL!', x, 3.0, laneZ, '#fecaca', '#991b1b');
            this.hooks.onGasp?.();
          }
        } else {
          this.scuffs.stamp(x, 0.09, laneZ, 1.5, 1.1, 0, '#8a622a');
          this.particles.burst(x, 0.25, laneZ, 18, '#eab308', 5.4, 1.0);
          this.particles.emitDust(x, 0.18, laneZ, 16, '#fde68a');
          this.shockwaves.spawn(x, 0.15, laneZ, '#facc15', 4.6, 0.55);
          if (this.ljFlag && p.id === state.youId) {
            this.ljFlag.visible = true;
            this.ljFlag.position.set(x, 0.08, laneZ - 0.5);
          }
          if (p.id === state.youId) {
            this.shake.addTrauma(0.32);
            this.triggerFlash(0.45);
            this.starbursts.spawn(`${(ev.currentMark || 0).toFixed(2)}m!`, x, 3.2, laneZ, '#fef08a', '#b45309');
            this.hooks.onHawkEye?.(
              'MEASURED MARK',
              `${(ev.currentMark || 0).toFixed(2)} m`,
              `${ev.takeoffGrade || 'CLEAN'} · Pit landing`,
              ev.takeoffGrade === 'PERFECT BOARD!' ? 'perfect' : 'normal'
            );
            this.hooks.onApplause?.();
          }
        }
      } else if (prevStage === 'run' && ev.stage === 'done' && ev.fouled) {
        if (p.id === state.youId) {
          this.particles.emitDust(8.3, 0.2, laneZ, 12, '#dc2626');
          this.starbursts.spawn('FOUL!', 8.3, 3.0, laneZ, '#fecaca', '#991b1b');
          this.hooks.onHawkEye?.('BOARD-CAM', 'OVER BOARD', 'Stepped past red clay strip', 'foul');
          this.hooks.onGasp?.();
        }
      } else if (ev.stage === 'run' && p.id === state.youId && this.ljFlag) {
        this.ljFlag.visible = false;
      }
      this._lastStageByPlayer.set(p.id, ev.stage);

      rig.root.rotation.set(0, 0, 0);
      rig.root.position.set(x, y, laneZ);
      const boosting = (ev.surgeTimer || 0) > 0 || (p.squadBoostTimer || 0) > 0 || p.qteActive;
      rig.update({
        speed: ev.stage === 'done' ? 0 : ev.speed || 0,
        airborne: ev.stage === 'air',
        longJumpPhase: ljPhase,
        boosting,
        nowSec,
        phaseOffset: idx * 1.3,
      });
      trail?.update(x, y + 1.1, laneZ, ev.stage === 'air' || boosting, this.camera);

      if (p.id === state.youId) {
        focusX = x;
        focusY = ev.stage === 'air' ? 2.1 : 1.4;
        // Zoom closer as you hit the board, pull wide over the sand landing!
        camDist = ev.stage === 'air' ? 14.5 : (ev.dist || 0) > 17 ? 12.6 : 15.8;
        if ((ev.speed || 0) > 9 && ev.stage === 'run') travel = 0.35;
      }
    });

    this._scratchTargetPos.set(focusX - 3.5, 6.2, camDist);
    this._scratchLookPos.set(focusX + 4.8, focusY, 0);
    this.camera.position.lerp(this._scratchTargetPos, 0.14);
    this.cameraLook.lerp(this._scratchLookPos, 0.16);
    this.camera.lookAt(this.cameraLook);
    return travel;
  }

  _updateThrows(state, nowSec, evId) {
    let focusX = -14;
    const players = state.players || [];

    players.forEach((p, idx) => {
      const rig = this._getOrCreateRig(p);
      const ev = p.ev || {};
      const laneZ = (idx - (players.length - 1) / 2) * 2.6;
      const x = evId === 'javelin' ? (ev.dist || 0) - 36 : -14;
      rig.root.position.set(x, 0, laneZ);

      if (evId === 'shotput' && ev.stage === 'tap') {
        const spinRate = 1.6 + ((ev.power || 0) / 100) * 14.0;
        rig.root.rotation.y += spinRate * 0.016;
      } else {
        rig.root.rotation.y = 0;
      }

      const holdingProp = ev.stage === 'run' || ev.stage === 'tap' || ev.stage === 'angle' ? evId : null;
      rig.update({
        speed: ev.speed || 0,
        boosting: ev.titanActive || p.qteActive || (p.squadBoostTimer || 0) > 0,
        prop: holdingProp,
        nowSec,
        phaseOffset: idx * 1.5,
      });

      if (p.id === state.youId && this.angleGaugeGroup) {
        const showAngle = ev.stage === 'angle';
        this.angleGaugeGroup.visible = showAngle;
        if (showAngle) {
          this.angleGaugeGroup.position.set(x + 0.2, 1.6, laneZ + 1.2);
          this.angleNeedle.rotation.z = ((ev.angle || 45) * Math.PI) / 180;
        }
      }

      let proj = this.projectileMeshes.get(p.id);
      let pTrail = this.projectileTrails.get(p.id);
      if (!proj) {
        if (evId === 'javelin') {
          proj = buildJavelinGLB();
        } else {
          proj = new THREE.Mesh(
            new THREE.SphereGeometry(0.28, 14, 14),
            new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.75, roughness: 0.22 })
          );
        }
        this.dynamicGroup.add(proj);
        this.projectileMeshes.set(p.id, proj);
        pTrail = new RibbonTrail(this.dynamicGroup, 16, 0.22, '#facc15');
        this.projectileTrails.set(p.id, pTrail);
      }

      if (ev.stage === 'flight') {
        let px;
        let py;
        if (ev.proj) {
          const scale = evId === 'javelin' ? 0.8 : 1.75;
          px = -14 + ev.proj.x * scale;
          py = Math.max(0.2, ev.proj.y * 0.85);
          if (evId === 'javelin' && typeof ev.proj.pitch === 'number') {
            proj.rotation.z = ev.proj.pitch;
          }
        } else {
          const prog = Math.min(1, (ev.flightTimer || 0) / (ev.flightDuration || 1.2));
          const maxR = (ev.currentDistance || 15) * (evId === 'javelin' ? 0.45 : 1.6);
          px = -14 + prog * maxR;
          py = 1.6 + Math.sin(prog * Math.PI) * 6.5;
        }
        proj.visible = true;
        proj.position.set(px, py, laneZ);
        pTrail.update(px, py, laneZ, true, this.camera);
        if (p.id === state.youId) focusX = px;
      } else if (ev.stage === 'done' && ev.currentDistance > 0 && ev.proj) {
        // Keep javelin/shot visibly planted where it landed!
        const scale = evId === 'javelin' ? 0.8 : 1.75;
        const lx = -14 + ev.proj.x * scale;
        const prevStage = this._lastStageByPlayer.get(p.id);
        if (prevStage === 'flight') {
          this.particles.burst(lx, 0.3, laneZ, 16, '#facc15', 5.8, 1.0);
          this.particles.emitDust(lx, 0.15, laneZ, 8, '#fde68a');
          this.shockwaves.spawn(lx, 0.15, laneZ, '#facc15', 4.4, 0.5);
          if (p.id === state.youId) {
            this.shake.addTrauma(0.32);
            this.triggerFlash(0.5);
            this.spawnPopup(lx, 2.4, laneZ, `${ev.currentDistance.toFixed(2)}m!`, '#facc15');
          }
        }
        proj.visible = true;
        proj.position.set(lx, evId === 'javelin' ? 0.75 : 0.28, laneZ);
        if (evId === 'javelin') proj.rotation.z = -0.58;
        pTrail.reset(lx, 0.5, laneZ);
        if (p.id === state.youId) focusX = lx;
      } else {
        const prevStage = this._lastStageByPlayer.get(p.id);
        if (prevStage !== 'done' && ev.stage === 'done' && ev.fouled && p.id === state.youId) {
          this.spawnPopup(x, 2.4, laneZ, 'FOUL!', '#ef4444');
        }
        proj.visible = false;
        pTrail.reset(x, 1.5, laneZ);
        if (p.id === state.youId) focusX = x;
      }
      this._lastStageByPlayer.set(p.id, ev.stage);
    });

    this._scratchTargetPos.set(focusX - 6, 8.8, 19);
    this._scratchLookPos.set(focusX + 8, 1.8, 0);
    this.camera.position.lerp(this._scratchTargetPos, 0.1);
    this.cameraLook.lerp(this._scratchLookPos, 0.14);
    this.camera.lookAt(this.cameraLook);
  }

  _updateArchery(state, localInput, nowSec) {
    this._scratchTargetPos.set(0.12, 3.15, 1.8);
    this._scratchLookPos.set(0, 3.65, -16);
    this.camera.position.lerp(this._scratchTargetPos, 0.25);
    this.cameraLook.lerp(this._scratchLookPos, 0.25);
    this.camera.lookAt(this.cameraLook);

    const arena = state.arena || {};
    if (this.windFlag) {
      this.windFlag.rotation.z = -Math.atan2(arena.windX || 0, 2) + Math.sin(nowSec * 6) * 0.12;
    }

    if (this.fpBowGroup && localInput) {
      const pull = localInput.archDrawing ? localInput.archDraw * 0.45 : 0;
      this.fpBowGroup.position.set(1.52 + localInput.archAimX * 0.3, 2.9 - localInput.archAimY * 0.3, -4.7);
      this.fpBowGroup.rotation.y = 0.08;
      this.fpArrow.position.z = -0.35 + pull;
      if (this.fpBowstring) {
        const sPos = this.fpBowstring.geometry.getAttribute('position');
        sPos.setXYZ(1, -0.04, 0.05, 0.32 + pull * 1.15);
        sPos.needsUpdate = true;
      }
    }

    const expectedArrows = [];
    for (const p of state.players || []) {
      const col = TEAMS[p.team]?.color || '#facc15';
      const arrows = (p.ev?.arrows || []).filter((a) => a.round === arena.round);
      const prevCount = this._lastArrowCounts.get(p.id) || 0;
      if (arrows.length > prevCount) {
        const latest = arrows[arrows.length - 1];
        const fArrow = build3DArrow(col);
        this.dynamicGroup.add(fArrow);
        this.flyingArrows.push({
          mesh: fArrow,
          t: 0,
          sx: this.fpBowGroup ? this.fpBowGroup.position.x - 0.05 : 1.2,
          sy: this.fpBowGroup ? this.fpBowGroup.position.y + 0.05 : 2.75,
          sz: this.fpBowGroup ? this.fpBowGroup.position.z - 0.4 : -5.6,
          tx: latest.x * 3.2,
          ty: 3.2 - latest.y * 3.2,
          tz: -15.85,
        });
      }
      this._lastArrowCounts.set(p.id, arrows.length);
      for (const a of arrows) expectedArrows.push({ x: a.x, y: a.y, col });
    }

    for (let i = this.flyingArrows.length - 1; i >= 0; i--) {
      const fa = this.flyingArrows[i];
      fa.t += 0.055;
      const p = Math.min(1, fa.t);
      const sx = fa.sx ?? 1.2;
      const sy = fa.sy ?? 2.75;
      const sz = fa.sz ?? -5.6;
      const arc = Math.sin(p * Math.PI) * 0.9;
      fa.mesh.position.set(
        sx + (fa.tx - sx) * p,
        sy + (fa.ty - sy) * p + arc,
        sz + (fa.tz - sz) * p
      );
      if (p >= 1) {
        this.dynamicGroup.remove(fa.mesh);
        this.flyingArrows.splice(i, 1);
      }
    }

    while (this.arrowMeshes.length < expectedArrows.length) {
      const realArrow = build3DArrow('#facc15');
      this.dynamicGroup.add(realArrow);
      this.arrowMeshes.push(realArrow);
    }
    this.arrowMeshes.forEach((m, idx) => {
      const data = expectedArrows[idx];
      if (!data) m.visible = false;
      else {
        m.visible = true;
        m.position.set(data.x * 3.2, 3.2 - data.y * 3.2, -15.2);
      }
    });

    const me = state.players?.find((p) => p.id === state.youId);
    if (me && localInput) {
      const myArrows = me.ev?.arrows || [];
      if (myArrows.length > 0) {
        const lastA = myArrows[myArrows.length - 1];
        this._updateArchScoreBadge(lastA.basePts > 0 ? String(lastA.basePts) : 'MISS');
      } else {
        this._updateArchScoreBadge('—');
      }
      const prevScore = this._lastScoreByPlayer.get(me.id) || 0;
      if ((me.ev?.score || 0) > prevScore) {
        const gained = (me.ev?.score || 0) - prevScore;
        this.particles.burst(0, 3.2, -15.2, 16, gained >= 10 ? '#facc15' : '#22c55e', 6.5, 1.0);
        if (gained >= 10) {
          this.particles.confettiBurst(0, 4.2, -15, 24);
          this.triggerFlash(0.35);
        }
        this.spawnPopup(0, 4.6, -15, gained >= 10 ? `BULLSEYE +${gained}!` : `+${gained}`, gained >= 10 ? '#facc15' : '#22c55e');
      }
      this._lastScoreByPlayer.set(me.id, me.ev?.score || 0);

      const hasEagle = (me.ev?.eagleArrows || 0) > 0;
      const swayAmp = hasEagle ? 0 : 0.05;
      const aimX = localInput.archAimX + Math.sin(nowSec * 2.9) * swayAmp;
      const aimY = localInput.archAimY + Math.cos(nowSec * 2.1) * swayAmp;
      localInput.effectiveArchX = aimX;
      localInput.effectiveArchY = aimY;
      if (hasEagle) this.targetFov = 48;

      let ret = this.reticleMeshes.get('me');
      if (!ret) {
        ret = new THREE.Mesh(
          new THREE.RingGeometry(0.22, 0.3, 28),
          new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide })
        );
        this.dynamicGroup.add(ret);
        this.reticleMeshes.set('me', ret);
      }
      ret.visible = true;
      ret.material.color.set(hasEagle ? '#facc15' : '#22c55e');
      const s = 1 - (localInput.archDrawing ? localInput.archDraw * 0.45 : 0);
      ret.scale.set(s, s, 1);
      ret.position.set(aimX * 3.2, 3.2 - aimY * 3.2, -15.82);

      if (this.eagleLaser) {
        this.eagleLaser.visible = hasEagle;
        if (hasEagle) {
          this.eagleLaser.position.set(
            (aimX + (arena.windX || 0) * 0.018) * 3.2,
            3.2 - (aimY + (arena.windY || 0) * 0.0135) * 3.2,
            -15.8
          );
        }
      }
    }
  }

  _updateSkeet(state, localInput, nowSec) {
    // Pitch upward so open blue sky fills the top 75% behind flying orange clays!
    this._scratchTargetPos.set(0, 2.2, 11.5);
    this._scratchLookPos.set(0, 12.2, -20);
    this.camera.position.lerp(this._scratchTargetPos, 0.22);
    this.cameraLook.lerp(this._scratchLookPos, 0.22);
    this.camera.lookAt(this.cameraLook);

    if (this.fpShotgun && localInput) {
      this.fpShotgun.position.set(1.2 + (localInput.aimX - 0.5) * 1.4, 2.0 + (0.5 - localInput.aimY) * 0.9, 9.6);
      this.fpShotgun.rotation.y = (0.5 - localInput.aimX) * 0.65;
      this.fpShotgun.rotation.x = 0.28 + (0.5 - localInput.aimY) * 0.45;
    }

    const hitFx = state.arena?.hitEffects || [];
    if (hitFx.length > this._lastHitFxCount) {
      const fx = hitFx[hitFx.length - 1];
      const wx = (fx.x - 0.5) * 38;
      const wy = 24 - fx.y * 18;
      this.particles.burst(wx, wy, -20, 16, fx.isGold ? '#facc15' : '#ea580c', 8, 1.15);
      this.shockwaves.spawn(wx, wy, -20, fx.isGold ? '#facc15' : '#ea580c', 3.6, 0.38);
      this.spawnPopup(wx, wy + 1.2, -20, `+${fx.pts}`, fx.isGold ? '#facc15' : '#ffffff');
      this.shake.addTrauma(0.22);
      if (fx.isGold) this.triggerFlash(0.45);
    }
    this._lastHitFxCount = hitFx.length;

    const clays = state.arena?.clays || [];
    const activeIds = new Set(clays.map((c) => c.id));
    for (const [id, mesh] of this.clayMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.dynamicGroup.remove(mesh);
        this.clayMeshes.delete(id);
      }
    }

    for (const c of clays) {
      let mesh = this.clayMeshes.get(c.id);
      if (!mesh) {
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(1.1, 1.1, 0.28, 20),
          new THREE.MeshStandardMaterial({ color: c.isGold ? '#facc15' : '#ea580c', emissive: c.isGold ? '#ca8a04' : '#7c2d12', emissiveIntensity: 0.25, roughness: 0.35 })
        );
        this.dynamicGroup.add(mesh);
        this.clayMeshes.set(c.id, mesh);
      }
      mesh.position.set((c.x - 0.5) * 38, 24 - c.y * 18, -20);
      mesh.rotation.x = Math.PI / 2.4;
      mesh.rotation.z = nowSec * 6 + c.id;
    }

    for (const p of state.players || []) {
      const isMe = p.id === state.youId;
      let ret = this.reticleMeshes.get(p.id);
      if (!ret) {
        ret = new THREE.Mesh(
          new THREE.RingGeometry(isMe ? 0.72 : 0.48, isMe ? 0.94 : 0.64, 24),
          new THREE.MeshBasicMaterial({ color: isMe ? '#facc15' : TEAMS[p.team]?.color || '#fff', side: THREE.DoubleSide })
        );
        this.dynamicGroup.add(ret);
        this.reticleMeshes.set(p.id, ret);
      }
      const ax = isMe && localInput ? localInput.aimX : p.ev?.aimX ?? 0.5;
      const ay = isMe && localInput ? localInput.aimY : p.ev?.aimY ?? 0.5;
      ret.position.set((ax - 0.5) * 38, 24 - ay * 18, -19.6);
    }
  }

  _updateTennis(state, localInput, nowSec) {
    const players = state.players || [];
    const me = players.find((p) => p.id === state.youId);
    const opp = players.find((p) => p.id !== state.youId);

    const pxNorm = localInput ? localInput.tennisX : me?.ev?.playerX || 0;
    const worldPx = pxNorm * 4.5;
    const ballWorldX = (me?.ev?.ballX || 0) * 4.5;
    const ballWorldZ = -11.2 + (me?.ev?.ballZ ?? 0.5) * 22.4;
    const ballWorldY = me?.ev?.ballY ?? 1.2;

    // Responsive Grand Slam camera: keeps full athlete, shoes, racket contact, bounce & baseline ABOVE bottom deck!
    const isPortrait = this.camera.aspect < 1.0;
    const isCompactLand = this.camera.aspect >= 1.8 && window.innerHeight <= 520;
    const camY = isPortrait ? 8.8 : isCompactLand ? 7.6 : 7.1;
    const camZ = isPortrait ? 28.5 : isCompactLand ? 26.2 : 24.4;
    const lookY = isPortrait ? -0.9 : isCompactLand ? -1.1 : -0.35;
    const lookZ = isPortrait ? 1.5 : isCompactLand ? 2.2 : 0.5;
    this._scratchTargetPos.set(worldPx * 0.42, camY, camZ);
    this._scratchLookPos.set(ballWorldX * 0.22, lookY, lookZ);
    this.camera.position.lerp(this._scratchTargetPos, 0.18);
    this.cameraLook.lerp(this._scratchLookPos, 0.18);
    this.camera.lookAt(this.cameraLook);

    // Local Player Athlete (facing -Z toward far baseline → rotY = +Math.PI/2)
    if (me) {
      const ev = me.ev || {};
      const myRig = this._getOrCreateRig(me);
      myRig.root.rotation.set(0, Math.PI / 2, 0);
      myRig.root.position.set(worldPx, 0, 11.4);

      const localSw = localInput?.tennisSwingAnim > 0 ? 1 - localInput.tennisSwingAnim / 0.30 : 0;
      const srvSw = (ev.swingTimer || 0) > 0 ? 1 - ev.swingTimer / 0.36 : 0;
      const swingPhase = Math.max(localSw, srvSw);
      const swingSide = localInput?.tennisSwingSide || ev.swingSide || 'fh';

      myRig.update({
        speed: Math.abs(localInput?.tennisMoveVel || 0) * 5 + (swingPhase > 0 ? 3 : 0),
        prop: 'tennis',
        swingPhase,
        swingSide,
        boosting: (me.adrenaline || 0) >= 50 || (ev.shotKind === 'smash' && ev.ballDir === -1),
        nowSec,
        phaseOffset: 0.4,
      });

      const prevScore = this._lastScoreByPlayer.get(me.id) || 0;
      if ((ev.score || 0) > prevScore) {
        const gained = (ev.score || 0) - prevScore;
        const fxCol = ev.shotKind === 'smash' ? '#facc15' : ev.shotKind === 'drop' ? '#38bdf8' : '#22c55e';
        const isBig = gained >= 240;
        this.particles.burst(worldPx, 1.5, 10.2, isBig ? 22 : 12, fxCol, 6.2, 1.0);
        this.scuffs.stamp(worldPx, 0.05, 11.1, 0.75, 1.25, (localInput?.tennisMoveVel || 0) * 0.25, '#2b4728');
        if (isBig) {
          this.shockwaves.spawn(worldPx, 1.3, 10.2, fxCol, 4.5, 0.45);
          this.streaks.burst(worldPx, 1.6, 10.2, 20, 14, fxCol);
          this.particles.confettiBurst(ballWorldX, 1.8, Math.min(ballWorldZ, 0), 22);
          this.triggerFlash(0.45);
          this.shake.addTrauma(0.30);
          if (ev.shotKind === 'smash') {
            this.targetFov = 61;
            this.starbursts.spawn('SMASH!', worldPx, 3.2, 9.6, '#fef08a', '#c2410c');
            this.hooks.onHawkEye?.('HAWK-EYE', `IN · +${gained}`, 'Power Smash down the line!', 'perfect');
          } else if (ev.shotKind === 'drop') {
            this.starbursts.spawn('DROP!', worldPx, 3.2, 9.6, '#e0f2fe', '#0369a1');
            this.hooks.onHawkEye?.('HAWK-EYE', `WINNER · +${gained}`, 'Feathered drop inside service box', 'normal');
          } else {
            this.starbursts.spawn('WINNER!', ballWorldX, 2.8, Math.min(ballWorldZ, 0), '#fef08a', '#15803d');
          }
          this.hooks.onApplause?.();
        } else {
          this.shake.addTrauma(0.14);
          this.spawnPopup(worldPx, 2.7, 9.6, ev.lastHitText || `+${gained}`, fxCol);
        }
      }
      this._lastScoreByPlayer.set(me.id, ev.score || 0);

      // Authentic grass bounce puff + real tennis bounce audio!
      if ((ev.bounces || 0) > this._lastTennisBounces && (ev.waitTimer || 0) <= 0) {
        this.particles.emitDust(ballWorldX, 0.14, ballWorldZ, 4, '#bbf7d0');
        this.scuffs.stamp(ballWorldX, 0.05, ballWorldZ, 0.42, 0.42, 0, '#1f3d1f');
        this.hooks.onTennisBounce?.();
      }
      this._lastTennisBounces = ev.bounces || 0;
    }

    // Opponent Athlete (facing +Z toward player → rotY = -Math.PI/2)
    if (opp && me) {
      const oppRig = this._getOrCreateRig(opp);
      const ox = (me.ev?.oppX || 0) * 4.5;
      const oz = -11.2 + (me.ev?.oppZ ?? 0.04) * 22.4;
      oppRig.root.rotation.set(0, -Math.PI / 2, 0);
      oppRig.root.position.set(ox, 0, oz);
      const oppSw = (me.ev?.oppSwingTimer || 0) > 0 ? 1 - me.ev.oppSwingTimer / 0.30 : 0;
      oppRig.update({
        speed: Math.abs(me.ev?.ballVx || 0) * 4 + 1.5,
        prop: 'tennis',
        swingPhase: oppSw,
        swingSide: me.ev?.oppSwingSide || 'fh',
        nowSec,
        phaseOffset: 2.3,
      });
    }

    // Blender-authored Optic-Yellow Tennis Ball + Shadow + Ribbon Trail
    if (me && this.tennisBall) {
      const ballVisible = (me.ev?.waitTimer || 0) <= 0;
      this.tennisBall.visible = ballVisible;
      if (this.tennisBallShadow) this.tennisBallShadow.visible = ballVisible;

      if (!this.tennisBallPos) this.tennisBallPos = new THREE.Vector3(ballWorldX, ballWorldY, ballWorldZ);
      this._scratchTargetPos.set(ballWorldX, ballWorldY, ballWorldZ);
      if (this.tennisBallPos.distanceTo(this._scratchTargetPos) > 7.5) {
        this.tennisBallPos.copy(this._scratchTargetPos);
      } else {
        this.tennisBallPos.lerp(this._scratchTargetPos, 0.58);
      }
      this.tennisBall.position.copy(this.tennisBallPos);
      this.tennisBall.rotation.x = nowSec * (me.ev?.shotKind === 'smash' ? 22 : 12);
      if (this.tennisBallShadow) {
        this.tennisBallShadow.position.set(this.tennisBallPos.x, 0.06, this.tennisBallPos.z);
        const shScale = Math.max(0.45, 1.35 - this.tennisBallPos.y * 0.14);
        this.tennisBallShadow.scale.setScalar(shScale);
      }

      let bTrail = this.projectileTrails.get('tennis_ball');
      if (!bTrail) {
        bTrail = new RibbonTrail(this.dynamicGroup, 10, 0.09, '#e5ff3b');
        if (bTrail.mat) bTrail.mat.opacity = 0.42;
        this.projectileTrails.set('tennis_ball', bTrail);
      }
      if (bTrail.mesh?.material?.color) {
        bTrail.mesh.material.color.set(
          me.ev?.shotKind === 'smash' ? '#fb923c' : me.ev?.shotKind === 'drop' ? '#38bdf8' : '#e5ff3b'
        );
      }
      bTrail.update(this.tennisBallPos.x, this.tennisBallPos.y, this.tennisBallPos.z, ballVisible, this.camera);

      // Ground target ring showing ball zone + smash/drop availability
      if (this.tennisTargetRing) {
        this.tennisTargetRing.visible = ballVisible && me.ev?.ballDir === 1;
        this.tennisTargetRing.position.set(this.tennisBallPos.x, 0.08, 10.6);
        const inSweet = (me.ev?.ballZ ?? 0) >= 0.78 && (me.ev?.ballZ ?? 0) <= 1.06;
        const canSpecial = (me.adrenaline || 0) >= 50;
        this.tennisTargetRing.material.color.set(inSweet && canSpecial ? '#facc15' : inSweet ? '#22c55e' : '#fcf9f2');
        this.tennisTargetRing.scale.setScalar(inSweet ? 1.25 + Math.sin(nowSec * 20) * 0.1 : 0.95);
      }
    }
  }

  _updateBasketball(state, localInput, nowSec) {
    const spots = state.arena?.spots || [-4.5, 0, 4.5];
    const players = state.players || [];
    const meBb = players.find((p) => p.id === state.youId);
    const mySpotX = spots[meBb?.ev?.spot || 0] || 0;
    this._scratchTargetPos.set(mySpotX * 0.42, 4.1, 8.6);
    this._scratchLookPos.set(0, 3.1, -13.4);
    this.camera.position.lerp(this._scratchTargetPos, 0.16);
    this.cameraLook.lerp(this._scratchLookPos, 0.16);
    this.camera.lookAt(this.cameraLook);

    players.forEach((p, idx) => {
      const ev = p.ev || {};
      const rig = this._getOrCreateRig(p);
      const sx = spots[ev.spot || 0] + (idx - (players.length - 1) / 2) * 0.85;
      rig.root.rotation.set(0, Math.PI / 2, 0);
      rig.root.position.set(sx, 0, 0);
      rig.update({
        speed: 0,
        airborne: ev.inFlight && (ev.flightTimer || 0) < 0.3,
        boosting: (ev.fireTimer || 0) > 0 || (p.squadBoostTimer || 0) > 0 || p.qteActive,
        nowSec,
        phaseOffset: idx,
      });

      const prevSeq = this._lastBbShotSeq?.get(p.id) || 0;
      if ((ev.lastShotSeq || 0) > prevSeq) {
        this._lastBbShotSeq?.set(p.id, ev.lastShotSeq);
        const res = ev.lastShotResult;
        const pts = ev.lastShotPts || 0;
        if (ev.shotMade) {
          this.particles.burst(0, 4.3, -13.4, 18, '#facc15', 6.2, 1.05);
          this.particles.confettiBurst(0, 4.8, -13.4, res === 'MONEYBALL' ? 32 : 16);
          this.shockwaves.spawn(0, 4.3, -13.4, '#facc15', 3.4, 0.45);
          if (p.id === state.youId) {
            this.shake.addTrauma(0.24);
            this.triggerFlash(0.45);
            const label = res === 'MONEYBALL' ? `MONEYBALL +${pts}!` : res === 'SWISH' ? `SWISH +${pts}!` : `MADE +${pts}!`;
            this.spawnPopup(0, 5.2, -13.4, label, res === 'MONEYBALL' ? '#facc15' : '#22c55e');
          }
        } else if (p.id === state.youId) {
          this.shake.addTrauma(0.14);
          this.spawnPopup(0, 5.0, -13.4, res === 'AIRBALL' ? 'AIRBALL!' : 'RIM OUT!', '#fca5a5');
        }
      }
      this._lastScoreByPlayer.set(p.id, ev.score || 0);

      let ball = this.bballMeshes.get(p.id);
      let bTrail = this.projectileTrails.get(p.id);
      if (!ball) {
        ball = new THREE.Mesh(
          new THREE.SphereGeometry(0.32, 18, 18),
          new THREE.MeshStandardMaterial({ map: this.textures.basketballTex, roughness: 0.55 })
        );
        this.dynamicGroup.add(ball);
        this.bballMeshes.set(p.id, ball);
        bTrail = new RibbonTrail(this.dynamicGroup, 14, 0.2, '#facc15');
        this.projectileTrails.set(p.id, bTrail);
      }

      const isMoneyball = ((ev.shots || 0) + 1) % 3 === 0;
      ball.material.color.set(isMoneyball || (ev.fireTimer || 0) > 0 ? '#facc15' : '#ffffff');

      if (p.id === state.youId && this.arcDots.length > 0) {
        const showArc = Boolean(localInput?.bballCharging) && !ev.inFlight;
        const pwr = localInput?.bballPower || 0.67;
        const aimX = ((localInput?.aimX ?? 0.5) - 0.5) * 3.5;
        this.arcDots.forEach((dot, i) => {
          dot.visible = showArc;
          if (showArc) {
            const t = (i + 1) / (this.arcDots.length + 1);
            dot.position.set(
              sx + (aimX - sx) * t,
              2.0 + (4.3 - 2.0) * t + Math.sin(t * Math.PI) * (3.2 + pwr * 2.5),
              -13.4 * t
            );
          }
        });
      }

      if (ev.inFlight) {
        const t = Math.min(1, (ev.flightTimer || 0) / (ev.flightDuration || 0.95));
        const targetX = ev.shotMade ? 0 : (ev.shotAimX || 0.4) * 3.5;
        const bx = sx + (targetX - sx) * t;
        const bz = -13.4 * t;
        const by = 2.0 + (4.3 - 2.0) * t + Math.sin(t * Math.PI) * (3.2 + (ev.shotPower || 0.67) * 2.5);
        ball.position.set(bx, by, bz);
        ball.rotation.x = nowSec * 10;
        bTrail.update(bx, by, bz, isMoneyball || (ev.fireTimer || 0) > 0, this.camera);
      } else {
        ball.position.set(sx + 0.35, 1.45, -0.35);
        bTrail.reset(sx + 0.35, 1.45, -0.35);
      }
    });
  }
}
