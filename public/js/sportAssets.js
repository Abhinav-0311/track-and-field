import * as THREE from '/vendor/three.module.min.js';
import { GLTFLoader } from '/vendor/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const glbCache = new Map();
const gltfFullCache = new Map();

/**
 * Load and cache a full GLTF payload `{ scene, animations }` for rigged animated characters.
 */
export function loadGLTFWithAnims(url) {
  if (!gltfFullCache.has(url)) {
    gltfFullCache.set(
      url,
      new Promise((resolve, reject) => {
        gltfLoader.load(
          url,
          (gltf) => {
            gltf.scene.traverse((obj) => {
              if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
              }
            });
            resolve({ scene: gltf.scene, animations: gltf.animations || [] });
          },
          undefined,
          (err) => {
            console.warn('[sportAssets] GLTF anim load failed:', url, err);
            reject(err);
          }
        );
      })
    );
  }
  return gltfFullCache.get(url);
}

/**
 * Load and cache a Blender-authored GLB asset once, returning a Promise<THREE.Group>.
 */
export function loadGLBCached(url) {
  if (!glbCache.has(url)) {
    glbCache.set(
      url,
      new Promise((resolve, reject) => {
        gltfLoader.load(
          url,
          (gltf) => {
            gltf.scene.traverse((obj) => {
              if (obj.isMesh) {
                obj.castShadow = true;
                obj.receiveShadow = true;
              }
            });
            resolve(gltf.scene);
          },
          undefined,
          (err) => {
            console.warn('[sportAssets] GLB load failed:', url, err);
            reject(err);
          }
        );
      })
    );
  }
  return glbCache.get(url);
}

/**
 * Helper: attach a Blender GLB inside `container`, swapping out `fallback` cleanly on load.
 */
function swapWithGLB(container, fallback, url, onReady = null) {
  if (fallback) container.add(fallback);
  loadGLBCached(url)
    .then((scene) => {
      const model = scene.clone(true);
      if (onReady) onReady(model);
      if (fallback) container.remove(fallback);
      container.add(model);
      container.userData.glbReady = true;
    })
    .catch(() => {});
  return container;
}

/**
 * Blender-authored Olympic Competition Arrow (`olympic_arrow.glb`):
 * carbon shaft, crest wrap, gold bands & ferrule collar, lathe steel parabolic
 * tip + 3 broadhead blades, 3 helical sculpted feather vanes, pin-nock + forked ears.
 * Local orientation: tip points along -Z (downrange toward target).
 */
export function build3DArrow(featherColor = '#22c55e') {
  const arrow = new THREE.Group();
  const fallback = new THREE.Group();

  const shaftMat = new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.48, roughness: 0.26 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.016, 1.48, 12), shaftMat);
  shaft.rotation.x = Math.PI / 2;
  fallback.add(shaft);

  const goldMat = new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.88, roughness: 0.2 });
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.028, 0.19, 10),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.96, roughness: 0.14 })
  );
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -0.82;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.017, 0.05, 10), goldMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.z = -0.74;
  fallback.add(collar, tip);

  return swapWithGLB(arrow, fallback, '/assets/models/olympic_arrow.glb', (model) => {
    model.traverse((node) => {
      if (node.isMesh && node.name.startsWith('Arrow_Vane')) {
        node.material = node.material.clone();
        node.material.color.set(featherColor);
      }
    });
  });
}

/**
 * Blender-authored Olympic Recurve Bow (`recurve_bow.glb`, 25 parts).
 */
export function buildRecurveBow() {
  const group = new THREE.Group();
  const fallback = new THREE.Group();
  const riser = new THREE.Mesh(
    new THREE.BoxGeometry(0.07, 0.78, 0.1),
    new THREE.MeshStandardMaterial({ color: '#0284c7', metalness: 0.55, roughness: 0.28 })
  );
  fallback.add(riser);
  swapWithGLB(group, fallback, '/assets/models/recurve_bow.glb');

  // Flexing Bowstring anchored to curved Blender limb tips
  const strGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 1.06, 0.28),
    new THREE.Vector3(-0.04, 0.05, 0.32),
    new THREE.Vector3(0, -1.04, 0.28),
  ]);
  const bowstring = new THREE.Line(strGeo, new THREE.LineBasicMaterial({ color: '#f8fafc' }));
  group.add(bowstring);

  const arrow = build3DArrow('#22c55e');
  arrow.position.set(-0.05, 0.05, -0.32);
  group.add(arrow);

  return { group, arrow, bowstring };
}

/**
 * Blender-authored Tournament Table Tennis Table (`pingpong_table.glb`).
 */
export function buildPingPongTable() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.BoxGeometry(5.6, 0.14, 9.8),
    new THREE.MeshStandardMaterial({ color: '#0369a1', roughness: 0.52, metalness: 0.04 })
  );
  fallback.position.y = 1.38;
  return swapWithGLB(group, fallback, '/assets/models/pingpong_table.glb', (model) => {
    model.traverse((n) => {
      if (!n.isMesh) return;
      if (n.name.startsWith('TT_Net')) {
        n.castShadow = false;
      } else if (n.material && typeof n.material.roughness === 'number' && !n.name.includes('Leg') && !n.name.includes('Frame')) {
        n.material = n.material.clone();
        n.material.roughness = Math.max(0.48, n.material.roughness);
        n.material.metalness = Math.min(0.05, n.material.metalness || 0);
      }
    });
  });
}

/**
 * Blender-authored Competition Table Tennis Paddle (`pingpong_paddle.glb`).
 */
export function buildPingPongPaddle() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.4, 0.05, 20),
    new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.48 })
  );
  fallback.rotation.x = Math.PI / 2;
  group.scale.setScalar(0.84);
  return swapWithGLB(group, fallback, '/assets/models/pingpong_paddle.glb', (model) => {
    model.traverse((n) => {
      if (n.isMesh && n.material) {
        n.material = n.material.clone();
        n.material.transparent = true;
        n.material.opacity = 1;
      }
    });
  });
}

/**
 * Blender-authored Grand Slam Lawn Tennis Court (`tennis_court.glb`).
 */
export function buildTennisCourt() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.BoxGeometry(20.6, 0.14, 31.6),
    new THREE.MeshStandardMaterial({ color: '#1f7a3e', roughness: 0.85 })
  );
  fallback.position.y = -0.06;
  return swapWithGLB(group, fallback, '/assets/models/tennis_court.glb', (model) => {
    model.traverse((n) => {
      if (n.isMesh && (n.name.startsWith('TC_NetV') || n.name.startsWith('TC_NetH'))) {
        n.castShadow = false;
      }
    });
  });
}

/**
 * Blender-authored Tournament Tennis Racket (`tennis_racket.glb`).
 */
export function buildTennisRacket() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.22, 0.04, 16),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.35 })
  );
  fallback.position.y = 0.98;
  fallback.rotation.x = Math.PI / 2;
  return swapWithGLB(group, fallback, '/assets/models/tennis_racket.glb');
}

/**
 * Blender-authored Optic-Yellow Tennis Ball (`tennis_ball.glb`).
 */
export function buildTennisBall() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 18, 18),
    new THREE.MeshStandardMaterial({ color: '#d9f924', emissive: '#bef264', emissiveIntensity: 0.2, roughness: 0.78 })
  );
  return swapWithGLB(group, fallback, '/assets/models/tennis_ball.glb');
}

/**
 * Blender-authored Competition Long Jump Venue (`longjump_pit.glb`).
 * Aligned 1:1 with Three.js coords: start x=-16, board x=+8, pit x=+8.6..+27.6.
 */
export function buildLongJumpPit() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.BoxGeometry(50, 0.14, 14.5),
    new THREE.MeshStandardMaterial({ color: '#d4a353', roughness: 0.95 })
  );
  fallback.position.set(4.5, -0.06, 0);
  return swapWithGLB(group, fallback, '/assets/models/longjump_pit.glb');
}

/**
 * Blender-authored Arena Basketball Hoop (`basketball_hoop.glb`).
 * Rim centered locally at (0, 4.3, 0).
 */
export function buildBasketballHoop() {
  const group = new THREE.Group();
  const fallback = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 5.1, 0.42),
    new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.4 })
  );
  pole.position.set(0, 2.55, -2.05);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.52, 0.05, 10, 24),
    new THREE.MeshStandardMaterial({ color: '#ea580c' })
  );
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 4.3, 0);
  fallback.add(pole, rim);

  return swapWithGLB(group, fallback, '/assets/models/basketball_hoop.glb', (model) => {
    model.traverse((n) => {
      if (n.isMesh && n.name === 'BB_Backboard') {
        n.material = new THREE.MeshStandardMaterial({
          color: '#e0f2fe',
          transparent: true,
          opacity: 0.36,
          roughness: 0.08,
          metalness: 0.1,
        });
        n.castShadow = false;
      }
    });
  });
}

/**
 * Blender-authored Competition Hurdle (`olympic_hurdle.glb`).
 */
export function buildOlympicHurdleGLB() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 0.14, 2.4),
    new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.45 })
  );
  fallback.position.y = 0.98;
  return swapWithGLB(group, fallback, '/assets/models/olympic_hurdle.glb');
}

/**
 * Blender-authored Competition Javelin (`javelin.glb`).
 */
export function buildJavelinGLB() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8),
    new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.65, roughness: 0.25 })
  );
  fallback.rotation.z = Math.PI / 2;
  return swapWithGLB(group, fallback, '/assets/models/javelin.glb');
}

/**
 * Blender-authored Archery Target Stand & Straw Boss (`archery_target.glb`).
 */
export function buildArcheryTargetStand() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.CylinderGeometry(3.28, 3.28, 0.28, 28),
    new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.7 })
  );
  fallback.rotation.x = Math.PI / 2;
  fallback.position.set(0, 3.2, -0.22);
  return swapWithGLB(group, fallback, '/assets/models/archery_target.glb');
}

/**
 * Blender-authored Rio Finish Gate Gantry (`finish_gate.glb`).
 */
export function buildFinishGate() {
  const group = new THREE.Group();
  const fallback = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 1.1, 17.5),
    new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.35 })
  );
  fallback.position.y = 8.2;
  return swapWithGLB(group, fallback, '/assets/models/finish_gate.glb');
}

/**
 * 4-Ring Monument Sign (EXACTLY 4 rings instead of 5!) +
 * Blender-authored Broadcast Cameras + Country Pennants.
 */
export function buildStadiumDecor() {
  const group = new THREE.Group();

  // 4-Ring Monument Sign behind North stands (Blender GLB with 4-ring fallback!)
  const monument = new THREE.Group();
  monument.position.set(0, 17.2, -39);
  const ringFallback = new THREE.Group();
  const ringColors = ['#0284c7', '#facc15', '#16a34a', '#ef4444'];
  const ringOffsets = [
    [-4.95, 1.95],
    [-1.65, 0.35],
    [1.65, 1.95],
    [4.95, 0.35],
  ];
  ringOffsets.forEach(([ox, oy], i) => {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(1.9, 0.26, 14, 36),
      new THREE.MeshStandardMaterial({ color: ringColors[i], metalness: 0.45, roughness: 0.24 })
    );
    r.position.set(ox, oy, 0);
    ringFallback.add(r);
  });
  swapWithGLB(monument, ringFallback, '/assets/models/rings_monument.glb');
  group.add(monument);

  // Blender-authored Broadcast Camera Tripods around the infield
  const camAnchors = [
    [-32, -13],
    [11, -13.5],
    [34, -13],
    [48, 12.5],
  ];
  const camContainers = camAnchors.map(([cx, cz]) => {
    const c = new THREE.Group();
    c.position.set(cx, 0, cz);
    c.lookAt(cx, 0, 0);
    group.add(c);
    return c;
  });

  loadGLBCached('/assets/models/broadcast_camera.glb')
    .then((scene) => {
      camContainers.forEach((c) => c.add(scene.clone(true)));
    })
    .catch(() => {});

  // Colorful Country Pennant Flags ringing the inner stadium rim (warm neutral/championship palette)
  const flagColors = ['#991b1b', '#d4af37', '#1f2937', '#3f6212', '#f8fafc'];
  const poleMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.5, roughness: 0.3 });
  for (let i = 0; i < 20; i++) {
    const fx = -70 + i * 7.4;
    for (const fz of [-31.2, 31.2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 4.2, 6), poleMat);
      pole.position.set(fx, 6.2, fz);
      const flag = new THREE.Mesh(
        new THREE.BoxGeometry(1.5, 0.9, 0.06),
        new THREE.MeshBasicMaterial({ color: flagColors[(i + (fz > 0 ? 2 : 0)) % flagColors.length] })
      );
      flag.position.set(fx + 0.78, 7.8, fz);
      group.add(pole, flag);
    }
  }

  return group;
}
