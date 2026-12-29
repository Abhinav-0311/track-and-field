import * as THREE from '/vendor/three.module.min.js';

function pseudoNoise(t, seed) {
  const x = Math.sin(t * 12.9898 + seed * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function makeSoftPuffTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.52)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ShakeRig {
  constructor() {
    this.trauma = 0;
    this.time = 0;
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt, camera) {
    this.time += dt;
    this.trauma = Math.max(0, this.trauma - 1.5 * dt);
    if (this.trauma <= 0) return;
    const shake = this.trauma * this.trauma;
    const freq = this.time * 32;
    camera.position.x += 0.45 * shake * pseudoNoise(freq, 1);
    camera.position.y += 0.45 * shake * pseudoNoise(freq, 2);
    camera.rotation.z += 0.06 * shake * pseudoNoise(freq, 3);
  }
}

/**
 * Multi-layered GPU-instanced Particle System:
 *  - Layer 1 (sparks): crisp diamond shards with gravity for impacts, smashes & flares
 *  - Layer 2 (puffs): soft radial billboards for dust clouds, water spray, mist & smoke
 *  - Layer 3 (confetti): tumbling ribbons for podiums, swishes, bullseyes & squad boosts
 *  - Layer 4 (ambient): gentle sunlit stadium dust motes drifting across the arena
 */
export class ParticlePool {
  constructor(scene, maxCount = 260) {
    this.maxCount = maxCount;
    this.mesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.16, 0),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      maxCount
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.items = Array.from({ length: maxCount }, () => ({
      life: 0, maxLife: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
      scale: 1, gravity: 9.5, drag: 0.98,
    }));
    this.cursor = 0;

    // Layer 2: Soft Puff / Mist / Water Spray / Dust Pool
    this.puffMax = 140;
    this.puffTex = makeSoftPuffTexture();
    this.puffMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshBasicMaterial({
        map: this.puffTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
      this.puffMax
    );
    this.puffMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffMesh.frustumCulled = false;
    this.puffs = Array.from({ length: this.puffMax }, () => ({
      life: 0, maxLife: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
      startScale: 0.4, endScale: 1.8, gravity: -0.8, drag: 0.94,
    }));
    this.puffCursor = 0;

    // Layer 3: Tumbling Confetti / Ribbon Flakes
    this.confettiMax = 120;
    this.confettiMesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.28, 0.14),
      new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
      this.confettiMax
    );
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confettiMesh.frustumCulled = false;
    this.confetti = Array.from({ length: this.confettiMax }, () => ({
      life: 0, maxLife: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
      scale: 1, phase: 0,
    }));
    this.confettiCursor = 0;

    // Layer 4: Ambient Sunlit Stadium Motes
    this.moteCount = 90;
    const mPos = new Float32Array(this.moteCount * 3);
    this.moteSeed = [];
    for (let i = 0; i < this.moteCount; i++) {
      mPos[i * 3] = (Math.random() - 0.5) * 120;
      mPos[i * 3 + 1] = 1.5 + Math.random() * 20;
      mPos[i * 3 + 2] = (Math.random() - 0.5) * 56;
      this.moteSeed.push(Math.random() * Math.PI * 2);
    }
    const mGeo = new THREE.BufferGeometry();
    mGeo.setAttribute('position', new THREE.BufferAttribute(mPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.motes = new THREE.Points(
      mGeo,
      new THREE.PointsMaterial({
        map: this.puffTex,
        color: '#fef9c3',
        size: 0.52,
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      })
    );
    this.motes.frustumCulled = false;
    this._moteTime = 0;

    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this._sparkColorDirty = false;
    this._puffColorDirty = false;
    this._confettiColorDirty = false;

    for (let i = 0; i < maxCount; i++) {
      this._dummy.position.set(0, -999, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
      this.mesh.setColorAt(i, this._color.set('#facc15'));
    }
    for (let i = 0; i < this.puffMax; i++) {
      this.puffMesh.setMatrixAt(i, this._dummy.matrix);
      this.puffMesh.setColorAt(i, this._color.set('#e0f2fe'));
    }
    for (let i = 0; i < this.confettiMax; i++) {
      this.confettiMesh.setMatrixAt(i, this._dummy.matrix);
      this.confettiMesh.setColorAt(i, this._color.set('#facc15'));
    }

    scene.add(this.mesh, this.puffMesh, this.confettiMesh, this.motes);
  }

  emit(x, y, z, vx, vy, vz, colorHex = '#facc15', scale = 1, life = 0.55, gravity = 9.5) {
    const idx = this.cursor;
    const p = this.items[idx];
    this.cursor = (this.cursor + 1) % this.maxCount;
    p.life = life;
    p.maxLife = life;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.scale = scale;
    p.gravity = gravity;
    p.drag = 0.985;
    this.mesh.setColorAt(idx, this._color.set(colorHex));
    this._sparkColorDirty = true;
  }

  emitPuff(x, y, z, vx, vy, vz, colorHex = '#e2e8f0', startScale = 0.45, endScale = 1.9, life = 0.72, gravity = -0.7) {
    const idx = this.puffCursor;
    const p = this.puffs[idx];
    this.puffCursor = (this.puffCursor + 1) % this.puffMax;
    p.life = life;
    p.maxLife = life;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.drag = 0.95;
    this.puffMesh.setColorAt(idx, this._color.set(colorHex));
    this._puffColorDirty = true;
  }

  emitDust(x, y, z, count = 4, colorHex = '#d6d3d1') {
    for (let i = 0; i < count; i++) {
      this.emitPuff(
        x + (Math.random() - 0.5) * 0.6,
        y + 0.15,
        z + (Math.random() - 0.5) * 0.6,
        (Math.random() - 0.5) * 1.4,
        0.7 + Math.random() * 1.1,
        (Math.random() - 0.5) * 1.4,
        colorHex,
        0.35, 1.45, 0.55 + Math.random() * 0.25, -0.4
      );
    }
  }

  emitWaterSpray(x, y, z, count = 5) {
    for (let i = 0; i < count; i++) {
      this.emitPuff(
        x + (Math.random() - 0.5) * 0.5,
        y,
        z + (Math.random() - 0.5) * 0.5,
        (Math.random() - 0.5) * 2.2,
        1.4 + Math.random() * 1.6,
        (Math.random() - 0.5) * 2.2,
        '#e0f2fe',
        0.28, 1.25, 0.48 + Math.random() * 0.2, 1.2
      );
    }
  }

  emitEmber(x, y, z, colorHex = '#ff9100') {
    this.emit(
      x + (Math.random() - 0.5) * 0.9,
      y,
      z + (Math.random() - 0.5) * 0.9,
      (Math.random() - 0.5) * 0.9,
      2.8 + Math.random() * 2.4,
      (Math.random() - 0.5) * 0.9,
      colorHex, 0.75 + Math.random() * 0.45, 0.85, -1.6
    );
  }

  confettiBurst(x, y, z, count = 28) {
    const colors = ['#facc15', '#0284c7', '#22c55e', '#ef4444', '#f8fafc'];
    for (let i = 0; i < count; i++) {
      const idx = this.confettiCursor;
      const c = this.confetti[idx];
      this.confettiCursor = (this.confettiCursor + 1) % this.confettiMax;
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 5.2;
      c.life = 1.6 + Math.random() * 1.2;
      c.maxLife = c.life;
      c.x = x; c.y = y; c.z = z;
      c.vx = Math.cos(a) * spd;
      c.vy = 3.6 + Math.random() * 4.5;
      c.vz = Math.sin(a) * spd;
      c.scale = 0.85 + Math.random() * 0.7;
      c.phase = Math.random() * Math.PI * 2;
      this.confettiMesh.setColorAt(idx, this._color.set(colors[i % colors.length]));
      this._confettiColorDirty = true;
    }
  }

  burst(x, y, z, count, colorHex = '#facc15', speed = 6, scale = 1.1) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const lift = 1.6 + (i % 3) * 1.4;
      this.emit(x, y, z, Math.cos(a) * speed * 0.75, lift, Math.sin(a) * speed * 0.75, colorHex, scale, 0.56);
    }
    this.emitPuff(x, y, z, 0, 1.1, 0, colorHex, 0.4, 2.1, 0.42, -0.5);
  }

  update(dt, camera = null) {
    this._moteTime += dt;

    // 1. Update Sparks / Shards
    for (let i = 0; i < this.maxCount; i++) {
      const p = this.items[i];
      if (p.life <= 0) {
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.vx *= p.drag; p.vz *= p.drag;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const s = p.scale * Math.max(0.05, p.life / p.maxLife);
      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.rotation.set(p.life * 6.5, p.life * 4.5, 0);
      this._dummy.scale.setScalar(s);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this._sparkColorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this._sparkColorDirty = false;
    }

    // 2. Update Soft Billboard Puffs (Dust / Mist / Water Spray)
    for (let i = 0; i < this.puffMax; i++) {
      const p = this.puffs[i];
      if (p.life <= 0) {
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.puffMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.vx *= p.drag; p.vz *= p.drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const lifeRatio = Math.max(0, p.life / p.maxLife);
      const t = 1 - lifeRatio;
      const fadeEnvelope = Math.pow(lifeRatio, 0.72) * Math.min(1, t * 5.0 + 0.15);
      const s = (p.startScale + (p.endScale - p.startScale) * t) * fadeEnvelope;
      this._dummy.position.set(p.x, p.y, p.z);
      if (camera) this._dummy.quaternion.copy(camera.quaternion);
      this._dummy.scale.setScalar(Math.max(0.001, s));
      this._dummy.updateMatrix();
      this.puffMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.puffMesh.instanceMatrix.needsUpdate = true;
    if (this._puffColorDirty && this.puffMesh.instanceColor) {
      this.puffMesh.instanceColor.needsUpdate = true;
      this._puffColorDirty = false;
    }

    // 3. Update Tumbling Confetti Ribbons
    for (let i = 0; i < this.confettiMax; i++) {
      const c = this.confetti[i];
      if (c.life <= 0) {
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.confettiMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      c.life -= dt;
      c.vy = Math.max(-2.6, c.vy - 4.8 * dt);
      c.vx = c.vx * 0.96 + Math.sin(this._moteTime * 5 + c.phase) * 0.14;
      c.vz = c.vz * 0.96 + Math.cos(this._moteTime * 4 + c.phase) * 0.14;
      c.x += c.vx * dt;
      c.y = Math.max(0.08, c.y + c.vy * dt);
      c.z += c.vz * dt;
      this._dummy.position.set(c.x, c.y, c.z);
      this._dummy.rotation.set(this._moteTime * 6 + c.phase, this._moteTime * 4, this._moteTime * 3);
      this._dummy.scale.setScalar(c.scale * Math.min(1, c.life / 0.4));
      this._dummy.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this._confettiColorDirty && this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
      this._confettiColorDirty = false;
    }

    // 4. Update Ambient Sunlit Stadium Motes
    const posAttr = this.motes.geometry.getAttribute('position');
    for (let i = 0; i < this.moteCount; i++) {
      const ph = this.moteSeed[i];
      let x = posAttr.getX(i) + Math.sin(this._moteTime * 0.6 + ph) * dt * 0.85;
      let y = posAttr.getY(i) + Math.cos(this._moteTime * 0.45 + ph) * dt * 0.32;
      if (y > 22) y = 1.5;
      if (y < 1.5) y = 22;
      posAttr.setXY(i, x, y);
    }
    posAttr.needsUpdate = true;
  }
}

export class ShockwavePool {
  constructor(scene, count = 8) {
    this.rings = [];
    this.cursor = 0;
    const geo = new THREE.RingGeometry(0.65, 1.0, 28);
    geo.rotateX(-Math.PI / 2);

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#facc15',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.rings.push({ mesh, mat, age: 0, maxAge: 0.45, maxScale: 4 });
    }
  }

  spawn(x, y, z, colorHex = '#facc15', maxScale = 4.2, duration = 0.45) {
    const r = this.rings[this.cursor];
    this.cursor = (this.cursor + 1) % this.rings.length;
    r.age = 0.001;
    r.maxAge = duration;
    r.maxScale = maxScale;
    r.mat.color.set(colorHex);
    r.mat.opacity = 0.9;
    r.mesh.position.set(x, y, z);
    r.mesh.scale.setScalar(0.35);
    r.mesh.visible = true;
  }

  update(dt) {
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const t = r.age / r.maxAge;
      if (t >= 1) {
        r.mesh.visible = false;
        continue;
      }
      const ease = 1 - Math.pow(1 - t, 3);
      r.mesh.scale.setScalar(0.35 + ease * r.maxScale);
      r.mat.opacity = 0.85 * (1 - t);
    }
  }
}

const _segTangent = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _side = new THREE.Vector3();

export class RibbonTrail {
  constructor(parent, maxPoints = 18, width = 0.28, colorHex = '#facc15') {
    this.maxPoints = maxPoints;
    this.width = width;
    this.samples = Array.from({ length: maxPoints }, () => new THREE.Vector3());
    this.head = 0;
    this.count = 0;

    const xyz = new Float32Array(maxPoints * 2 * 3);
    const idx = [];
    for (let j = 0; j < maxPoints - 1; j++) {
      const k = j * 2;
      idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(xyz, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);

    this.mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  reset(x, y, z) {
    this.count = 0;
    for (let i = 0; i < this.maxPoints; i++) this.samples[i].set(x, y, z);
    this.mesh.visible = false;
  }

  update(x, y, z, active, camera) {
    if (!active) {
      if (this.count > 0) this.reset(x, y, z);
      return;
    }

    const lastIdx = (this.head + this.maxPoints - 1) % this.maxPoints;
    const prev = this.samples[lastIdx];
    if (this.count === 0 || prev.distanceToSquared(_segTangent.set(x, y, z)) > 0.04) {
      this.samples[this.head].set(x, y, z);
      this.head = (this.head + 1) % this.maxPoints;
      this.count = Math.min(this.maxPoints, this.count + 1);
    }

    if (this.count < 3) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;

    const posAttr = this.mesh.geometry.getAttribute('position');
    const startIdx = (this.head - this.count + this.maxPoints) % this.maxPoints;

    for (let i = 0; i < this.maxPoints; i++) {
      const sampleIdx = i < this.count ? (startIdx + i) % this.maxPoints : (startIdx + this.count - 1) % this.maxPoints;
      const cur = this.samples[sampleIdx];
      const nextIdx = i + 1 < this.count ? (startIdx + i + 1) % this.maxPoints : sampleIdx;
      const next = this.samples[nextIdx];

      _segTangent.subVectors(next, cur);
      if (_segTangent.lengthSq() < 1e-5) _segTangent.set(1, 0, 0);
      _segTangent.normalize();

      _toCam.subVectors(camera.position, cur).normalize();
      _side.crossVectors(_segTangent, _toCam).normalize();

      const t = i / Math.max(1, this.count - 1);
      const halfW = this.width * t;
      posAttr.setXYZ(i * 2, cur.x + _side.x * halfW, cur.y + _side.y * halfW, cur.z + _side.z * halfW);
      posAttr.setXYZ(i * 2 + 1, cur.x - _side.x * halfW, cur.y - _side.y * halfW, cur.z - _side.z * halfW);
    }
    posAttr.needsUpdate = true;
  }
}

/**
 * Broforce-inspired jagged starburst CanvasTexture 3D sprites for major moments
 * (SMASH!, DROP!, PERFECT!, FOUL!, BULLSEYE!, FINISH!). Properly disposed on expiry.
 */
export class StarburstPopupPool {
  constructor(scene) {
    this.scene = scene;
    this.active = [];
  }

  spawn(text, x, y, z, color = '#fde047', bg = '#c2410c') {
    if (this.active.length >= 6) {
      const oldest = this.active.shift();
      this.scene.remove(oldest.spr);
      oldest.tex.dispose();
      oldest.mat.dispose();
    }
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 112;
    const ctx = c.getContext('2d');

    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.moveTo(26, 56);
    ctx.lineTo(8, 18);
    ctx.lineTo(78, 28);
    ctx.lineTo(160, 8);
    ctx.lineTo(242, 28);
    ctx.lineTo(312, 16);
    ctx.lineTo(292, 56);
    ctx.lineTo(310, 96);
    ctx.lineTo(234, 86);
    ctx.lineTo(160, 106);
    ctx.lineTo(84, 86);
    ctx.lineTo(10, 96);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#111111';
    ctx.stroke();

    ctx.font = '900 34px "Instrument Sans", "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#111111';
    ctx.fillText(text, 163, 60);
    ctx.fillStyle = color;
    ctx.fillText(text, 160, 56);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const spr = new THREE.Sprite(mat);
    spr.position.set(x, y, z);
    spr.scale.set(4.0, 1.4, 1);
    this.scene.add(spr);
    this.active.push({ spr, tex, mat, life: 0.92, maxLife: 0.92 });
  }

  clear() {
    while (this.active.length > 0) {
      const it = this.active.pop();
      this.scene.remove(it.spr);
      it.tex.dispose();
      it.mat.dispose();
    }
  }

  update(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const it = this.active[i];
      it.life -= dt;
      if (it.life <= 0) {
        this.scene.remove(it.spr);
        it.tex.dispose();
        it.mat.dispose();
        this.active.splice(i, 1);
        continue;
      }
      const p = 1 - it.life / it.maxLife;
      it.spr.position.y += dt * 1.4;
      const bounce = p < 0.18 ? 0.62 + (p / 0.18) * 0.56 : 1.18 - p * 0.22;
      it.spr.scale.set(4.0 * bounce, 1.4 * bounce, 1);
      it.mat.opacity = Math.min(1, (it.life / it.maxLife) * 2.2);
    }
  }
}

/**
 * Moto-inspired persistent ground scuff & sand crater decal pool (InstancedMesh, zero GC).
 */
export class ScuffDecalPool {
  constructor(scene, maxCount = 64) {
    this.maxCount = maxCount;
    this.cursor = 0;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    g.addColorStop(0, 'rgba(30,22,14,0.68)');
    g.addColorStop(0.55, 'rgba(42,32,18,0.38)');
    g.addColorStop(1, 'rgba(42,32,18,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c);

    const geo = new THREE.PlaneGeometry(1.0, 1.0);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
      maxCount
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this._dummy = new THREE.Object3D();
    this._color = new THREE.Color();
    this.clear();
    scene.add(this.mesh);
  }

  stamp(x, y, z, scaleX = 0.8, scaleZ = 1.4, rotY = 0, colorHex = '#4a3520') {
    const idx = this.cursor;
    this.cursor = (this.cursor + 1) % this.maxCount;
    this._dummy.position.set(x, y, z);
    this._dummy.rotation.set(0, rotY, 0);
    this._dummy.scale.set(scaleX, 1, scaleZ);
    this._dummy.updateMatrix();
    this.mesh.setMatrixAt(idx, this._dummy.matrix);
    this.mesh.setColorAt(idx, this._color.set(colorHex));
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.setScalar(0.0001);
    this._dummy.updateMatrix();
    for (let i = 0; i < this.maxCount; i++) {
      this.mesh.setMatrixAt(i, this._dummy.matrix);
      this.mesh.setColorAt(i, this._color.set('#4a3520'));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.cursor = 0;
  }
}

/**
 * Moto-inspired razor-sharp velocity-aligned spark streaks (AdditiveBlending InstancedMesh).
 */
export class StreakSparkPool {
  constructor(scene, maxCount = 96) {
    this.maxCount = maxCount;
    this.cursor = 0;
    this.items = Array.from({ length: maxCount }, () => ({
      life: 0, maxLife: 0.4, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
    }));
    const geo = new THREE.BoxGeometry(0.04, 0.04, 0.65);
    this.mesh = new THREE.InstancedMesh(
      geo,
      new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
      maxCount
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this._dummy = new THREE.Object3D();
    this._dir = new THREE.Vector3();
    this._fwd = new THREE.Vector3(0, 0, 1);
    this._color = new THREE.Color();
    this._colorDirty = false;
    for (let i = 0; i < maxCount; i++) {
      this._dummy.position.set(0, -999, 0);
      this._dummy.scale.setScalar(0.0001);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
      this.mesh.setColorAt(i, this._color.set('#facc15'));
    }
    scene.add(this.mesh);
  }

  burst(x, y, z, count = 16, speed = 11, colorHex = '#facc15') {
    for (let i = 0; i < count; i++) {
      const idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.maxCount;
      const it = this.items[idx];
      const a = Math.random() * Math.PI * 2;
      const el = 0.15 + Math.random() * 0.7;
      const spd = (0.45 + Math.random() * 0.75) * speed;
      it.x = x; it.y = y; it.z = z;
      it.vx = Math.cos(a) * Math.cos(el) * spd;
      it.vy = Math.sin(el) * spd;
      it.vz = Math.sin(a) * Math.cos(el) * spd;
      it.life = 0.25 + Math.random() * 0.25;
      it.maxLife = it.life;
      this.mesh.setColorAt(idx, this._color.set(colorHex));
      this._colorDirty = true;
    }
  }

  update(dt) {
    for (let i = 0; i < this.maxCount; i++) {
      const it = this.items[i];
      if (it.life <= 0) {
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.setScalar(0.0001);
        this._dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      it.life -= dt;
      it.vy -= 12 * dt;
      it.x += it.vx * dt;
      it.y = Math.max(0.06, it.y + it.vy * dt);
      it.z += it.vz * dt;
      const ratio = Math.max(0.05, it.life / it.maxLife);
      this._dummy.position.set(it.x, it.y, it.z);
      this._dir.set(it.vx, it.vy, it.vz);
      if (this._dir.lengthSq() > 0.01) {
        this._dummy.quaternion.setFromUnitVectors(this._fwd, this._dir.normalize());
      }
      this._dummy.scale.set(ratio, ratio, 0.7 + ratio * 1.4);
      this._dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this._dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this._colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
      this._colorDirty = false;
    }
  }
}
