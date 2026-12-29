import * as THREE from '/vendor/three.module.min.js';
import { clamp } from '/shared/constants.js';
import { loadGLBCached, loadGLTFWithAnims } from './sportAssets.js';

/**
 * Dependency-free SkeletonUtils.clone() for SkinnedMesh GLTFs:
 * ensures every athlete owns an independent 65-bone Skeleton instance!
 */
function cloneSkinnedScene(source) {
  const sourceLookup = new Map();
  const cloneLookup = new Map();
  const clone = source.clone(true);

  const parallelTraverse = (a, b, cb) => {
    cb(a, b);
    for (let i = 0; i < a.children.length; i++) {
      parallelTraverse(a.children[i], b.children[i], cb);
    }
  };
  parallelTraverse(source, clone, (srcNode, dstNode) => {
    sourceLookup.set(dstNode, srcNode);
    cloneLookup.set(srcNode, dstNode);
  });

  clone.traverse((node) => {
    if (!node.isSkinnedMesh) return;
    const srcMesh = sourceLookup.get(node);
    const srcBones = srcMesh.skeleton.bones;
    node.skeleton = srcMesh.skeleton.clone();
    node.bindMatrix.copy(srcMesh.bindMatrix);
    node.skeleton.bones = srcBones.map((b) => cloneLookup.get(b) || b);
    node.bind(node.skeleton, node.bindMatrix);
  });
  return clone;
}

const _down = new THREE.Vector3(0, -1, 0);
const _delta = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _bend = new THREE.Vector3();
const _diff = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _ankle = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _wrist = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _anchor = new THREE.Vector3();

function twoBoneIK(a, b, dir, len1, len2, one, two) {
  _delta.subVectors(b, a);
  const d = clamp(_delta.length(), Math.abs(len1 - len2) + 0.002, len1 + len2 - 0.001);
  _delta.normalize();
  const first = (len1 * len1 - len2 * len2 + d * d) / (2 * d);
  const lift = Math.sqrt(Math.max(0, len1 * len1 - first * first));
  _bend.copy(dir).addScaledVector(_delta, -_delta.dot(dir)).normalize();
  _mid.copy(a).addScaledVector(_delta, first).addScaledVector(_bend, lift);
  b.copy(a).addScaledVector(_delta, d);

  one.position.copy(a);
  one.quaternion.setFromUnitVectors(_down, _diff.subVectors(_mid, a).normalize());
  two.position.copy(_mid);
  two.quaternion.setFromUnitVectors(_down, _diff.subVectors(b, _mid).normalize());
}

function makeRibbon(colorHex) {
  const segs = 12;
  const xyz = new Float32Array((segs + 1) * 2 * 3);
  const idx = [];
  for (let j = 0; j < segs; j++) {
    const k = j * 2;
    idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(xyz, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setIndex(idx);

  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide })
  );
  mesh.frustumCulled = false;
  return { mesh, segs };
}

export class AthleteRig {
  constructor(country, teamMeta, contactShadowTex = null) {
    this.root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({ color: country.skin || '#e8b996', roughness: 0.6 });
    const jerseyMat = new THREE.MeshStandardMaterial({ color: country.jersey, roughness: 0.5 });
    const trimMat = new THREE.MeshStandardMaterial({ color: country.trim, roughness: 0.45 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
    const hairMat = new THREE.MeshStandardMaterial({ color: country.hair || '#1e1b18', roughness: 0.7 });

    // Pelvis / Hips pivot
    this.hips = new THREE.Group();
    const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.28, 14), trimMat);
    this.hips.add(shorts);

    // Torso pivot
    this.body = new THREE.Group();
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.25, 0.66, 14), jerseyMat);
    chest.position.y = 0.36;
    chest.castShadow = true;

    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 8, 16), trimMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.68;

    const bib = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.34), shoeMat);
    bib.position.set(0.27, 0.38, 0);
    const backStripe = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.62, 0.14), trimMat);
    backStripe.position.set(-0.26, 0.36, 0);
    this.body.add(chest, collar, bib, backStripe);

    // Head pivot
    this.headGroup = new THREE.Group();
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.31, 18, 18), skinMat);
    head.castShadow = true;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.325, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat
    );
    hair.position.y = 0.04;
    const headband = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.04, 8, 20), trimMat);
    headband.rotation.x = Math.PI / 2;
    headband.position.y = 0.1;

    const scleraMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const pupilMat = new THREE.MeshBasicMaterial({ color: '#111827' });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), scleraMat);
    eyeL.position.set(0.26, 0.02, -0.1);
    const pupL = new THREE.Mesh(new THREE.SphereGeometry(0.033, 8, 8), pupilMat);
    pupL.position.set(0.3, 0.02, -0.1);
    const eyeR = eyeL.clone();
    eyeR.position.set(0.26, 0.02, 0.1);
    const pupR = pupL.clone();
    pupR.position.set(0.3, 0.02, 0.1);

    const smile = new THREE.Mesh(
      new THREE.TorusGeometry(0.08, 0.016, 6, 12, Math.PI),
      pupilMat
    );
    smile.rotation.set(0, Math.PI / 2, Math.PI);
    smile.position.set(0.28, -0.09, 0);

    this.headGroup.add(head, hair, headband, eyeL, pupL, eyeR, pupR, smile);

    // Swap in sculpted Blender torso & head GLBs while preserving country colors!
    loadGLBCached('/assets/models/athlete_torso.glb')
      .then((proto) => {
        const model = proto.clone(true);
        model.traverse((n) => {
          if (!n.isMesh) return;
          if (n.name === 'Ath_Torso') n.material = jerseyMat;
          else if (n.name === 'Ath_Collar' || n.name === 'Ath_BackStripe') n.material = trimMat;
          else if (n.name === 'Ath_Bib') n.material = shoeMat;
        });
        this.body.clear();
        this.body.add(model);
      })
      .catch(() => {});

    loadGLBCached('/assets/models/athlete_head.glb')
      .then((proto) => {
        const model = proto.clone(true);
        model.traverse((n) => {
          if (!n.isMesh) return;
          if (n.name === 'Ath_Head' || n.name === 'Ath_Nose') n.material = skinMat;
          else if (n.name.startsWith('Ath_Hair') || n.name.startsWith('Ath_Brow')) n.material = hairMat;
          else if (n.name === 'Ath_Headband') n.material = trimMat;
          else if (n.name.startsWith('Ath_EyeW')) n.material = scleraMat;
          else if (n.name.startsWith('Ath_Pupil')) n.material = pupilMat;
        });
        this.headGroup.clear();
        this.headGroup.add(model);
      })
      .catch(() => {});

    // 2-Bone Legs (Thigh + Shin + Sneaker)
    this.legs = [];
    const thighGeo = new THREE.CylinderGeometry(0.11, 0.085, 0.44, 10);
    thighGeo.translate(0, -0.22, 0);
    const shinGeo = new THREE.CylinderGeometry(0.082, 0.068, 0.44, 10);
    shinGeo.translate(0, -0.22, 0);
    const shoeGeo = new THREE.BoxGeometry(0.27, 0.12, 0.16);

    for (const s of [-1, 1]) {
      const thigh = new THREE.Mesh(thighGeo, skinMat);
      const shin = new THREE.Mesh(shinGeo, skinMat);
      const boot = new THREE.Mesh(shoeGeo, shoeMat);
      thigh.castShadow = true;
      shin.castShadow = true;
      this.root.add(thigh, shin, boot);
      this.legs.push({ s, thigh, shin, boot });
    }

    // 2-Bone Arms (Upper + Fore + Hand)
    this.arms = [];
    const upperGeo = new THREE.CylinderGeometry(0.08, 0.068, 0.34, 10);
    upperGeo.translate(0, -0.17, 0);
    const foreGeo = new THREE.CylinderGeometry(0.065, 0.055, 0.32, 10);
    foreGeo.translate(0, -0.16, 0);
    const handGeo = new THREE.SphereGeometry(0.068, 10, 10);

    for (const s of [-1, 1]) {
      const upper = new THREE.Mesh(upperGeo, skinMat);
      const fore = new THREE.Mesh(foreGeo, skinMat);
      const hand = new THREE.Mesh(handGeo, skinMat);
      upper.castShadow = true;
      this.root.add(upper, fore, hand);
      this.arms.push({ s, upper, fore, hand });
    }

    // Held Sport Props (attached to right hand)
    this.propJavelin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 2.5, 8),
      new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.4, roughness: 0.3 })
    );
    this.propJavelin.rotation.z = Math.PI / 2;
    this.propJavelin.visible = false;

    this.propShot = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 12),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.7, roughness: 0.25 })
    );
    this.propShot.visible = false;

    this.propPaddle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16),
      new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.5 })
    );
    this.propPaddle.rotation.z = Math.PI / 2;
    this.propPaddle.visible = false;

    // Blender-authored Tournament Tennis Racket (handle butt at origin, head extends +Y)
    this.propRacket = new THREE.Group();
    this.propRacket.scale.setScalar(1.08);
    this.propRacket.visible = false;
    loadGLBCached('/assets/models/tennis_racket.glb')
      .then((proto) => {
        const rk = proto.clone(true);
        rk.rotation.y = Math.PI / 2;
        this.propRacket.add(rk);
      })
      .catch(() => {});

    this.arms[1].hand.add(this.propJavelin, this.propShot, this.propPaddle, this.propRacket);

    // Flowing Headband / Scarf Ribbon (AAYUX pilot.ts style)
    this.ribbon = makeRibbon(country.trim);
    this.root.add(this.ribbon.mesh);

    // Ground Team Ring + Boost Aura
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 24),
      new THREE.MeshBasicMaterial({ color: teamMeta.color, side: THREE.DoubleSide })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.05;

    this.aura = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.12, 24),
      new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide })
    );
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.position.y = 0.07;
    this.aura.visible = false;

    if (contactShadowTex) {
      const shadowDisc = new THREE.Mesh(
        new THREE.PlaneGeometry(1.45, 1.45),
        new THREE.MeshBasicMaterial({ map: contactShadowTex, transparent: true, depthWrite: false })
      );
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.03;
      this._shadowDisc = shadowDisc;
      this.root.add(shadowDisc);
    }

    this.root.add(this.hips, this.body, this.headGroup, this.ring, this.aura);

    // Blender-authored 65-bone sculpted hero athlete (`athlete_hero.glb`, ZERO shape stacking!)
    // Oriented facing Blender -Y -> glTF +Z -> rotated +PI/2 around Y to face local +X!
    this._mixer = null;
    this._actions = {};
    this._activeAction = null;
    this._glbGroup = null;
    this._socketRacket = null;
    this._socketJavelin = null;
    this._socketShot = null;
    this._headBone = null;
    this._lastSwingKey = '';
    loadGLTFWithAnims('/assets/models/athlete_hero.glb')
      .then(({ scene: proto, animations }) => {
        if (!animations || animations.length === 0) return;
        const model = cloneSkinnedScene(proto);
        model.rotation.y = Math.PI / 2;
        model.traverse((n) => {
          if (n.isMesh && n.material) {
            const mats = Array.isArray(n.material) ? n.material : [n.material];
            const mapped = mats.map((m) => {
              const name = m.name || '';
              if (name === 'Mat_Jersey_Primary' || name === 'Mat_Trousers') {
                // Preserve razor-sharp RGBA alpha-mask singlet & split-shorts cutouts!
                const c = m.clone();
                c.alphaTest = 0.45;
                c.transparent = false;
                c.side = THREE.DoubleSide;
                c.depthWrite = true;
                // Keep garment map bright while adding subtle country kit tint on singlet
                if (name === 'Mat_Jersey_Primary') {
                  const base = new THREE.Color('#ffffff');
                  const tint = new THREE.Color(country.jersey || teamMeta.color || '#2563eb');
                  c.color.copy(base.lerp(tint, 0.35));
                } else {
                  c.color.set('#ffffff');
                }
                return c;
              }
              if (name === 'Mat_Jersey_Accent') {
                const c = m.clone();
                c.color.set(country.trim || '#d4af37');
                return c;
              }
              if (name === 'Mat_Wristband') {
                const c = m.clone();
                c.color.set(country.jersey || '#ffffff');
                return c;
              }
              if (name === 'Mat_Hair') {
                const c = m.clone();
                c.color.set(country.hair ? new THREE.Color(country.hair).lerp(new THREE.Color('#3a2518'), 0.45) : '#2a1a12');
                return c;
              }
              if (name === 'Mat_Skin' && country.skin) {
                // Subtle warm luminance blend on painted MPFB2 skin albedo (keeps lips/nails natural!)
                const c = m.clone();
                c.color.set(new THREE.Color('#ffffff').lerp(new THREE.Color(country.skin), 0.35));
                return c;
              }
              return m;
            });
            n.material = Array.isArray(n.material) ? mapped : mapped[0];
            n.castShadow = true;
            n.receiveShadow = true;
            n.frustumCulled = false;
          }
          if (n.isBone && (n.name === 'Head' || n.name === 'mixamorig:Head')) this._headBone = n;
          if (n.isBone && n.name === 'Racket_Socket') {
            loadGLBCached('/assets/models/tennis_racket.glb')
              .then((rkProto) => {
                const rk = rkProto.clone(true);
                rk.scale.setScalar(1.08);
                rk.rotation.set(0.18, Math.PI / 2, -0.35);
                rk.visible = false;
                n.add(rk);
                this._socketRacket = rk;
              })
              .catch(() => {});
          }
          if (n.isBone && n.name === 'Javelin_Socket') {
            loadGLBCached('/assets/models/javelin.glb')
              .then((jvProto) => {
                const jv = jvProto.clone(true);
                jv.scale.setScalar(0.95);
                jv.rotation.set(Math.PI / 2, 0, 0);
                jv.visible = false;
                n.add(jv);
                this._socketJavelin = jv;
              })
              .catch(() => {});
          }
          if (n.isBone && n.name === 'Ball_Socket_R') {
            const shot = new THREE.Mesh(
              new THREE.SphereGeometry(0.13, 14, 14),
              new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.78, roughness: 0.22 })
            );
            shot.visible = false;
            n.add(shot);
            this._socketShot = shot;
          }
        });
        model.visible = true;
        this._glbGroup = model;
        this.root.add(model);
        this._mixer = new THREE.AnimationMixer(model);
        animations.forEach((clip) => {
          this._actions[clip.name] = this._mixer.clipAction(clip);
        });
        this._playClip('Idle', true, 1.0);
      })
      .catch(() => {});
    this._lastNowSec = 0;
  }

  _playClip(name, loop = true, timeScale = 1.0) {
    const next = this._actions[name];
    if (!next) return;
    if (this._activeAction === next) {
      next.timeScale = timeScale;
      return;
    }
    if (this._activeAction) this._activeAction.fadeOut(0.12);
    next.reset().setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !loop;
    next.timeScale = timeScale;
    next.fadeIn(0.12).play();
    this._activeAction = next;
  }

  update({
    speed = 0,
    airborne = false,
    longJumpPhase = -1,
    swim = false,
    stumble = false,
    boosting = false,
    celebrate = false,
    prop = null,
    swingPhase = 0,
    swingSide = 'fh',
    nowSec = 0,
    phaseOffset = 0,
  }) {
    const gait = clamp(speed * 0.22, 0, 1);
    const sprint = clamp((speed - 5) / 8, 0, 1);
    const walk = nowSec * (6.5 + speed * 1.35) + phaseOffset;
    const stride = Math.sin(walk) * gait;
    const isLJAir = longJumpPhase >= 0 && longJumpPhase <= 1;
    const dt = this._lastNowSec > 0 ? Math.min(0.05, Math.max(0, nowSec - this._lastNowSec)) : 0.016;
    this._lastNowSec = nowSec;

    // Drive the 65-bone sculpted hero GLB across ALL sports once loaded!
    const useGLB = Boolean(this._mixer && this._glbGroup);
    if (this._glbGroup) this._glbGroup.visible = useGLB;
    this.hips.visible = !useGLB;
    this.body.visible = !useGLB;
    this.headGroup.visible = !useGLB;
    this.legs.forEach((l) => { l.thigh.visible = !useGLB; l.shin.visible = !useGLB; l.boot.visible = !useGLB; });
    this.arms.forEach((a) => { a.upper.visible = !useGLB; a.fore.visible = !useGLB; a.hand.visible = !useGLB; });

    if (useGLB) {
      if (this._socketRacket) this._socketRacket.visible = prop === 'tennis';
      if (this._socketJavelin) this._socketJavelin.visible = prop === 'javelin';
      if (this._socketShot) this._socketShot.visible = prop === 'shotput';

      if (isLJAir) {
        this._playClip('LJ_Hang', false, 0.72);
        if (this._actions.LJ_Hang) {
          this._actions.LJ_Hang.time = clamp(longJumpPhase, 0, 1) * this._actions.LJ_Hang.getClip().duration;
        }
      } else if (prop === 'tennis') {
        if (swingPhase > 0.02) {
          const clipMap = { smash: 'Tennis_Smash', bh: 'Tennis_Backhand', drop: 'Tennis_Drop', fh: 'Tennis_Forehand' };
          const clipName = clipMap[swingSide] || 'Tennis_Forehand';
          this._playClip(clipName, false, 1.35);
        } else {
          this._playClip('Tennis_Ready', true, 1.0);
        }
      } else if (swim) {
        const ts = clamp(0.75 + speed * 0.14, 0.65, 2.2);
        this._playClip('Swim_Freestyle', true, ts);
      } else if (airborne) {
        this._playClip('Hurdle_Jump', false, 1.15);
      } else if (celebrate) {
        this._playClip('Celebrate', true, 1.0);
      } else if (speed > 0.9) {
        const ts = clamp(0.65 + speed * 0.14, 0.65, 2.4);
        this._playClip('Sprint', true, ts);
      } else {
        this._playClip('Idle', true, 1.0);
      }
      this._glbGroup.rotation.z = stumble ? -0.28 : 0;
      this._mixer.update(dt);
      this.aura.visible = boosting;
      this.ribbon.mesh.visible = false;
      const gy = -this.root.position.y + 0.06;
      this.ring.position.y = gy;
      this.aura.position.y = gy + 0.02;
      if (this._shadowDisc) this._shadowDisc.position.y = gy - 0.02;
      return;
    }

    // Body twist during Lawn Tennis groundstroke / overhead smash
    let bodyTwist = 0.1 * stride;
    let bodyTiltBonus = 0;
    if (prop === 'tennis' && swingPhase > 0) {
      const s = Math.sin(swingPhase * Math.PI);
      if (swingSide === 'smash') {
        bodyTwist = (0.5 - swingPhase) * 1.3;
        bodyTiltBonus = (swingPhase - 0.35) * -0.42;
      } else if (swingSide === 'bh') {
        bodyTwist = (-0.55 + swingPhase * 1.25) * s;
      } else if (swingSide === 'drop') {
        bodyTwist = 0.22 * s;
        bodyTiltBonus = -0.18 * s;
      } else {
        bodyTwist = (0.6 - swingPhase * 1.35) * s;
      }
    }

    // Bob & lean forward at high speed — or lie flat face-down for Freestyle swimming
    const bob = airborne || swim || isLJAir ? 0 : Math.abs(Math.sin(walk)) * 0.06 * gait;
    const tilt = swim
      ? -Math.PI / 2 + 0.08
      : isLJAir
      ? (longJumpPhase < 0.45 ? 0.22 - longJumpPhase * 0.35 : -0.35 * (longJumpPhase - 0.45))
      : stumble
      ? -0.42
      : -(0.06 + 0.28 * sprint) * gait + bodyTiltBonus;

    if (swim) {
      const roll = Math.sin(walk) * 0.22;
      this.hips.position.set(0, 0.26, 0);
      this.hips.rotation.set(roll, 0, tilt);
      this.body.position.copy(this.hips.position);
      this.body.rotation.set(roll * 0.85, 0, tilt);
      // Head slightly forward with rhythmic freestyle side breathing turn
      const breath = Math.max(0, Math.sin(walk - 0.5)) * 0.65;
      this.headGroup.position.set(0.92, 0.34, 0);
      this.headGroup.rotation.set(breath * 0.4, breath * 0.55, 0.12);
    } else {
      const tennisCrouch = prop === 'tennis' ? 0.07 : 0;
      this.hips.position.set(0, 0.92 - bob - tennisCrouch, 0.025 * stride);
      this.hips.rotation.set(0, 0.16 * stride + bodyTwist * 0.4, -0.06 * stride);

      this.body.position.copy(this.hips.position);
      this.body.rotation.set(0, bodyTwist, tilt);

      this.headGroup.position.set(this.body.position.x + Math.sin(-tilt) * 0.96, this.body.position.y + Math.cos(-tilt) * 0.96, 0);
      this.headGroup.rotation.set(0, bodyTwist * 0.25, tilt * 0.25);
    }

    // Legs IK (local athlete faces +X)
    const stepLen = (0.34 + 0.24 * sprint) * gait;
    for (const { s, thigh, shin, boot } of this.legs) {
      if (swim) {
        const kick = Math.sin(walk * 2.2 + (s === 1 ? 0 : Math.PI)) * 0.16;
        _hip.set(-0.08, 0.26, s * 0.15);
        _ankle.set(-0.92, 0.24 + kick, s * 0.15);
        twoBoneIK(_hip, _ankle, _pole.set(0, 1, 0), 0.44, 0.44, thigh, shin);
        boot.position.copy(_ankle);
        boot.rotation.set(0, 0, Math.PI / 2 + kick * 0.6);
        continue;
      }
      if (isLJAir) {
        // Real 3-stage Long Jump flight: Takeoff Drive -> Hang/Sail -> Landing Pike!
        _hip.set(0, 0.88, s * 0.16);
        if (longJumpPhase < 0.35) {
          const isLead = s === 1;
          _ankle.set(isLead ? 0.56 : -0.45, isLead ? 0.52 : 0.22, s * 0.16);
        } else if (longJumpPhase < 0.72) {
          const tuck = Math.sin(((longJumpPhase - 0.35) / 0.37) * Math.PI);
          _ankle.set(0.18 + tuck * 0.28, 0.26 + tuck * 0.34, s * 0.16);
        } else {
          // Deep pike landing: both heels kick straight forward for max sand reach!
          const p = (longJumpPhase - 0.72) / 0.28;
          _ankle.set(0.45 + p * 0.34, 0.36 - p * 0.14, s * 0.16);
        }
        twoBoneIK(_hip, _ankle, _pole.set(1, 0.4, 0), 0.44, 0.44, thigh, shin);
        boot.position.copy(_ankle);
        boot.rotation.set(0, 0, longJumpPhase >= 0.72 ? -0.45 : 0.3);
        continue;
      }
      const phase = walk + (s === 1 ? 0 : Math.PI);
      const swing = Math.sin(phase);
      const lift = airborne ? 0.26 : Math.max(0, Math.cos(phase)) * gait * (0.2 + 0.18 * sprint);

      _hip.set(0, prop === 'tennis' ? 0.82 : 0.88, s * 0.15);
      _ankle.set(
        airborne ? (s === 1 ? 0.35 : -0.22) : swing * stepLen,
        0.1 + lift,
        s * 0.15
      );

      twoBoneIK(_hip, _ankle, _pole.set(1, 0.15, 0), 0.44, 0.44, thigh, shin);
      boot.position.copy(_ankle);
      boot.rotation.set(0, 0, airborne ? 0.35 : -swing * 0.25);
    }

    // Arms IK
    for (const { s, upper, fore, hand } of this.arms) {
      const phase = walk + (s === 1 ? Math.PI : 0);
      if (swim) {
        const reach = Math.cos(phase);
        const vert = Math.sin(phase);
        _shoulder.set(0.62, 0.28, s * 0.34);
        _wrist.set(
          _shoulder.x + reach * 0.56,
          vert >= 0 ? 0.32 + vert * 0.46 : 0.26 + vert * 0.36,
          s * (vert >= 0 ? 0.44 : 0.32)
        );
        twoBoneIK(_shoulder, _wrist, _pole.set(0, vert >= 0 ? 1 : -1, s * 0.3), 0.34, 0.32, upper, fore);
        hand.position.copy(_wrist);
        hand.quaternion.copy(fore.quaternion);
        continue;
      }
      const shoulderX = this.body.position.x + Math.sin(-tilt) * 0.58;
      const shoulderY = this.body.position.y + Math.cos(-tilt) * 0.58;
      _shoulder.set(shoulderX, shoulderY, s * 0.36);

      if (isLJAir) {
        if (longJumpPhase < 0.72) {
          // Explosive hang arms overhead & arching
          _wrist.set(shoulderX + 0.25 - longJumpPhase * 0.35, shoulderY + 0.56, s * 0.44);
        } else {
          // Sweep arms straight forward into landing pike
          _wrist.set(shoulderX + 0.62, shoulderY + 0.08, s * 0.36);
        }
      } else if (prop === 'shotput' && s === 1) {
        _wrist.set(0.18, _shoulder.y + 0.12, 0.18);
      } else if (prop === 'javelin' && s === 1) {
        _wrist.set(-0.08, _shoulder.y + 0.32, 0.34);
      } else if (prop === 'tennis' && s === 1) {
        if (swingPhase > 0) {
          const p = swingPhase;
          if (swingSide === 'smash') {
            // Dramatic overhead reach → fierce slam down-forward!
            const slam = Math.sin(p * Math.PI);
            _wrist.set(
              shoulderX + (p < 0.38 ? -0.18 : 0.68 * ((p - 0.38) / 0.62)),
              shoulderY + (p < 0.38 ? 0.66 : 0.66 - 0.92 * ((p - 0.38) / 0.62)),
              0.25 - slam * 0.45
            );
            this.propRacket.rotation.set(0.2, 0, p < 0.38 ? 0.25 : -1.15);
          } else if (swingSide === 'bh') {
            // Backhand sweep from left-rear across chest to right-front
            _wrist.set(
              shoulderX + (-0.15 + p * 0.85),
              shoulderY - 0.12 + p * 0.28,
              -0.38 + p * 0.92
            );
            this.propRacket.rotation.set(0.15, -0.35, -0.55 - p * 0.9);
          } else if (swingSide === 'drop') {
            // Delicate feathered open-face upward scoop
            _wrist.set(
              shoulderX + 0.36 + p * 0.22,
              shoulderY - 0.28 + Math.sin(p * Math.PI) * 0.26,
              0.24 - p * 0.18
            );
            this.propRacket.rotation.set(-0.45, 0.25, -0.65);
          } else {
            // Classic looping forehand whip low-back → forward-over-shoulder!
            _wrist.set(
              shoulderX + (-0.34 + p * 1.04),
              shoulderY - 0.26 + p * 0.56,
              0.56 - p * 0.88
            );
            this.propRacket.rotation.set(0.22, 0.28, -0.4 - p * 1.05);
          }
        } else {
          // Athletic ready stance holding racket upright in front!
          _wrist.set(shoulderX + 0.36, shoulderY - 0.18, 0.26);
          this.propRacket.rotation.set(-0.18, 0.1, -0.45);
        }
      } else {
        _wrist.set(
          Math.sin(phase) * (0.38 * gait + 0.15 * sprint) + 0.08,
          _shoulder.y - 0.38 + Math.max(0, Math.sin(phase)) * 0.22 * gait,
          s * 0.38
        );
      }

      twoBoneIK(_shoulder, _wrist, _pole.set(-1, -0.35, s * 0.2), 0.34, 0.32, upper, fore);
      hand.position.copy(_wrist);
      hand.quaternion.copy(fore.quaternion);
    }

    this.propJavelin.visible = prop === 'javelin';
    this.propShot.visible = prop === 'shotput';
    this.propPaddle.visible = prop === 'tabletennis';
    this.propRacket.visible = prop === 'tennis';

    this.aura.visible = boosting;
    this.ribbon.mesh.visible = !swim;
    if (swim) return;

    // Flowing cloth ribbon trailing behind headband
    const wind = clamp(speed / 10 + (boosting ? 0.7 : 0), 0.15, 1.8);
    _anchor.set(this.headGroup.position.x - 0.26, this.headGroup.position.y + 0.08, 0);
    const posAttr = this.ribbon.mesh.geometry.getAttribute('position');
    const segs = this.ribbon.segs;
    for (let j = 0; j <= segs; j++) {
      const f = j / segs;
      const ph = f * 6.5 - nowSec * (4 + wind * 7) + phaseOffset;
      const rx = _anchor.x - f * (0.45 + wind * 0.48);
      const ry = _anchor.y + Math.sin(ph) * 0.08 * f - f * 0.14;
      const rz = _anchor.z + Math.cos(ph * 0.8) * 0.07 * f;
      const halfW = 0.065 * (1 - f * 0.55);
      posAttr.setXYZ(j * 2, rx, ry + halfW, rz - halfW * 0.5);
      posAttr.setXYZ(j * 2 + 1, rx, ry - halfW, rz + halfW * 0.5);
    }
    posAttr.needsUpdate = true;
  }
}
