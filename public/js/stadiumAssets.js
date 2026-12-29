import * as THREE from '/vendor/three.module.min.js';
import { loadGLBCached } from './sportAssets.js';

function makeNoiseBumpCanvas(size = 256, speckles = 1400, contrast = 48) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < speckles; i++) {
    const shade = 128 + (((i * 29) % 100) / 100 - 0.5) * contrast;
    const v = Math.max(0, Math.min(255, Math.round(shade)));
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect((i * 47) % size, (i * 83) % size, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function createRichTextures() {
  // 1. Neutral Championship Arena Banner (no Rio Stadium branding, warm architectural tones)
  const bannerCanvas = document.createElement('canvas');
  bannerCanvas.width = 1024;
  bannerCanvas.height = 128;
  const bctx = bannerCanvas.getContext('2d');
  const bg = bctx.createLinearGradient(0, 0, 1024, 0);
  bg.addColorStop(0, '#1f2937');
  bg.addColorStop(0.5, '#7f1d1d');
  bg.addColorStop(1, '#1f2937');
  bctx.fillStyle = bg;
  bctx.fillRect(0, 0, 1024, 128);
  bctx.fillStyle = '#d4af37';
  bctx.fillRect(0, 0, 1024, 10);
  bctx.fillRect(0, 118, 1024, 10);
  bctx.fillStyle = '#f8fafc';
  bctx.font = '900 38px sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText('TRACK AND FIELD  •  CHAMPIONSHIP GAMES', 512, 66);
  const bannerTex = new THREE.CanvasTexture(bannerCanvas);
  bannerTex.colorSpace = THREE.SRGBColorSpace;
  bannerTex.wrapS = THREE.RepeatWrapping;
  bannerTex.repeat.set(3, 1);

  // 2. Finish Gate Digital Banner
  const finCanvas = document.createElement('canvas');
  finCanvas.width = 512;
  finCanvas.height = 128;
  const fctx = finCanvas.getContext('2d');
  fctx.fillStyle = '#18181b';
  fctx.fillRect(0, 0, 512, 128);
  fctx.strokeStyle = '#d4af37';
  fctx.lineWidth = 10;
  fctx.strokeRect(5, 5, 502, 118);
  fctx.fillStyle = '#fef3c7';
  fctx.font = '900 58px sans-serif';
  fctx.textAlign = 'center';
  fctx.textBaseline = 'middle';
  fctx.fillText('FINISH', 256, 66);
  const finishBannerTex = new THREE.CanvasTexture(finCanvas);
  finishBannerTex.colorSpace = THREE.SRGBColorSpace;

  // 3. Natural Mowed Turf with soft organic variation (no harsh repeating dot grid!)
  const turfCanvas = document.createElement('canvas');
  turfCanvas.width = 512;
  turfCanvas.height = 512;
  const tctx = turfCanvas.getContext('2d');
  tctx.fillStyle = '#2a7f42';
  tctx.fillRect(0, 0, 512, 512);
  tctx.fillStyle = '#24743b';
  tctx.fillRect(0, 0, 256, 512);
  let tSeed = 1337;
  const tRand = () => {
    tSeed = (tSeed * 16807) % 2147483647;
    return (tSeed - 1) / 2147483646;
  };
  for (let i = 0; i < 6500; i++) {
    const px = tRand() * 512;
    const py = tRand() * 512;
    const w = 1 + tRand() * 2.4;
    const h = 2 + tRand() * 5.0;
    const bright = tRand() > 0.5;
    tctx.fillStyle = bright ? 'rgba(214,240,188,0.055)' : 'rgba(12,48,22,0.075)';
    tctx.fillRect(px, py, w, h);
  }
  const turfTex = new THREE.CanvasTexture(turfCanvas);
  turfTex.colorSpace = THREE.SRGBColorSpace;
  turfTex.wrapS = THREE.RepeatWrapping;
  turfTex.wrapT = THREE.RepeatWrapping;
  turfTex.repeat.set(14, 14);

  const turfBumpTex = makeNoiseBumpCanvas(256, 2000, 32);
  turfBumpTex.repeat.set(14, 14);

  // 4. Mondo Track Grain + Micro-texture Bump
  const trackCanvas = document.createElement('canvas');
  trackCanvas.width = 256;
  trackCanvas.height = 256;
  const rctx = trackCanvas.getContext('2d');
  rctx.fillStyle = '#0284c7';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 950; i++) {
    rctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(12,74,110,0.16)';
    rctx.fillRect((i * 37) % 256, (i * 53) % 256, 2, 2);
  }
  const trackTex = new THREE.CanvasTexture(trackCanvas);
  trackTex.colorSpace = THREE.SRGBColorSpace;
  trackTex.wrapS = THREE.RepeatWrapping;
  trackTex.wrapT = THREE.RepeatWrapping;
  trackTex.repeat.set(16, 2);

  const trackBumpTex = makeNoiseBumpCanvas(256, 2200, 80);
  trackBumpTex.repeat.set(16, 2);

  // 5. Maple Basketball Hardwood Planks + Bump
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 256;
  woodCanvas.height = 256;
  const wctx = woodCanvas.getContext('2d');
  wctx.fillStyle = '#d97706';
  wctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    wctx.fillStyle = y % 32 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(120,53,15,0.16)';
    wctx.fillRect(0, y, 256, 14);
    wctx.fillStyle = 'rgba(0,0,0,0.14)';
    wctx.fillRect((y * 7) % 220, y, 2, 16);
  }
  const woodTex = new THREE.CanvasTexture(woodCanvas);
  woodTex.colorSpace = THREE.SRGBColorSpace;
  woodTex.wrapS = THREE.RepeatWrapping;
  woodTex.wrapT = THREE.RepeatWrapping;
  woodTex.repeat.set(5, 5);

  const woodBumpTex = makeNoiseBumpCanvas(256, 900, 42);
  woodBumpTex.repeat.set(5, 5);

  // 6. Olympic Pool Tile + Shimmer Caustics
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = 256;
  waterCanvas.height = 256;
  const pctx = waterCanvas.getContext('2d');
  pctx.fillStyle = '#0ea5e9';
  pctx.fillRect(0, 0, 256, 256);
  pctx.strokeStyle = 'rgba(224,242,254,0.32)';
  pctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) {
    pctx.beginPath();
    pctx.moveTo(i, 0);
    pctx.lineTo(i, 256);
    pctx.moveTo(0, i);
    pctx.lineTo(256, i);
    pctx.stroke();
  }
  for (let i = 0; i < 42; i++) {
    pctx.fillStyle = 'rgba(255,255,255,0.16)';
    pctx.beginPath();
    pctx.arc((i * 59) % 256, (i * 97) % 256, 6 + (i % 6), 0, Math.PI * 2);
    pctx.fill();
  }
  const waterTex = new THREE.CanvasTexture(waterCanvas);
  waterTex.colorSpace = THREE.SRGBColorSpace;
  waterTex.wrapS = THREE.RepeatWrapping;
  waterTex.wrapT = THREE.RepeatWrapping;
  waterTex.repeat.set(10, 3);

  // 7. High-Res 10-Ring Olympic Archery Target
  const archCanvas = document.createElement('canvas');
  archCanvas.width = 512;
  archCanvas.height = 512;
  const actx = archCanvas.getContext('2d');
  const cx = 256;
  const cy = 256;
  const rings = [
    '#f8fafc', '#f8fafc',
    '#1e293b', '#1e293b',
    '#0284c7', '#0284c7',
    '#dc2626', '#dc2626',
    '#facc15', '#facc15',
  ];
  for (let i = 0; i < 10; i++) {
    const r = 250 * ((10 - i) / 10);
    actx.fillStyle = rings[i];
    actx.beginPath();
    actx.arc(cx, cy, r, 0, Math.PI * 2);
    actx.fill();
    actx.strokeStyle = i === 2 || i === 3 ? '#f8fafc' : '#0f172a';
    actx.lineWidth = 2;
    actx.stroke();
  }
  actx.strokeStyle = '#92400e';
  actx.lineWidth = 2;
  actx.beginPath();
  actx.arc(cx, cy, 12, 0, Math.PI * 2);
  actx.stroke();
  const archeryTargetTex = new THREE.CanvasTexture(archCanvas);
  archeryTargetTex.colorSpace = THREE.SRGBColorSpace;

  // 8. Basketball Pebble Leather + Black Seam Lines
  const ballCanvas = document.createElement('canvas');
  ballCanvas.width = 256;
  ballCanvas.height = 256;
  const bb = ballCanvas.getContext('2d');
  bb.fillStyle = '#ea580c';
  bb.fillRect(0, 0, 256, 256);
  bb.strokeStyle = '#111827';
  bb.lineWidth = 6;
  bb.beginPath();
  bb.moveTo(0, 128);
  bb.lineTo(256, 128);
  bb.moveTo(128, 0);
  bb.lineTo(128, 256);
  bb.stroke();
  bb.beginPath();
  bb.arc(0, 128, 96, -Math.PI / 2, Math.PI / 2);
  bb.stroke();
  bb.beginPath();
  bb.arc(256, 128, 96, Math.PI / 2, Math.PI * 1.5);
  bb.stroke();
  const basketballTex = new THREE.CanvasTexture(ballCanvas);
  basketballTex.colorSpace = THREE.SRGBColorSpace;

  // 9. Soft Contact Shadow Blob Texture
  const shCanvas = document.createElement('canvas');
  shCanvas.width = 128;
  shCanvas.height = 128;
  const sctx = shCanvas.getContext('2d');
  const sg = sctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  sg.addColorStop(0, 'rgba(0,0,0,0.45)');
  sg.addColorStop(1, 'rgba(0,0,0,0)');
  sctx.fillStyle = sg;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadowTex = new THREE.CanvasTexture(shCanvas);

  // 10. Procedural Tree Bark Texture (vertical furrowed grain)
  const barkCanvas = document.createElement('canvas');
  barkCanvas.width = 128;
  barkCanvas.height = 256;
  const bkCtx = barkCanvas.getContext('2d');
  bkCtx.fillStyle = '#5c3a21';
  bkCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 64; i++) {
    const x = (i * 19) % 128;
    bkCtx.fillStyle = i % 2 === 0 ? 'rgba(30,15,5,0.42)' : 'rgba(138,94,58,0.28)';
    bkCtx.fillRect(x, 0, 3 + (i % 4), 256);
  }
  const barkTex = new THREE.CanvasTexture(barkCanvas);
  barkTex.colorSpace = THREE.SRGBColorSpace;
  barkTex.wrapS = THREE.RepeatWrapping;
  barkTex.wrapT = THREE.RepeatWrapping;

  // 11. Procedural Mossy Cliff Albedo + Displacement Map
  const cliffCanvas = document.createElement('canvas');
  cliffCanvas.width = 256;
  cliffCanvas.height = 256;
  const clCtx = cliffCanvas.getContext('2d');
  clCtx.fillStyle = '#475569';
  clCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const y = (i * 73) % 256;
    const isMoss = y < 95 && i % 3 === 0;
    clCtx.fillStyle = isMoss ? 'rgba(22,163,74,0.42)' : i % 2 === 0 ? 'rgba(15,23,42,0.35)' : 'rgba(148,163,184,0.22)';
    clCtx.fillRect((i * 41) % 256, y, 6 + (i % 8), 3 + (i % 6));
  }
  const cliffTex = new THREE.CanvasTexture(cliffCanvas);
  cliffTex.colorSpace = THREE.SRGBColorSpace;
  cliffTex.wrapS = THREE.RepeatWrapping;
  cliffTex.wrapT = THREE.RepeatWrapping;
  const cliffDispTex = makeNoiseBumpCanvas(256, 2200, 140);

  // 12. Alpha-Masked Leaf / Fern Frond Cutout Card Texture
  const leafCanvas = document.createElement('canvas');
  leafCanvas.width = 128;
  leafCanvas.height = 128;
  const lfCtx = leafCanvas.getContext('2d');
  lfCtx.clearRect(0, 0, 128, 128);
  lfCtx.fillStyle = '#15803d';
  lfCtx.beginPath();
  lfCtx.ellipse(64, 64, 10, 56, 0, 0, Math.PI * 2);
  lfCtx.fill();
  for (let i = 0; i < 6; i++) {
    const y = 24 + i * 16;
    const w = 44 - Math.abs(i - 2.5) * 8;
    lfCtx.fillStyle = i % 2 === 0 ? '#16a34a' : '#22c55e';
    lfCtx.beginPath();
    lfCtx.ellipse(64 - w * 0.55, y, w * 0.6, 8, -0.35, 0, Math.PI * 2);
    lfCtx.fill();
    lfCtx.beginPath();
    lfCtx.ellipse(64 + w * 0.55, y, w * 0.6, 8, 0.35, 0, Math.PI * 2);
    lfCtx.fill();
  }
  const leafCutoutTex = new THREE.CanvasTexture(leafCanvas);
  leafCutoutTex.colorSpace = THREE.SRGBColorSpace;

  return {
    bannerTex,
    finishBannerTex,
    turfTex,
    turfBumpTex,
    trackTex,
    trackBumpTex,
    woodTex,
    woodBumpTex,
    waterTex,
    archeryTargetTex,
    basketballTex,
    contactShadowTex,
    barkTex,
    cliffTex,
    cliffDispTex,
    leafCutoutTex,
  };
}

export function makeTrackDecalTexture(text, color = 'rgba(255,255,255,0.92)') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.font = '900 54px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildOlympicHurdle() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.45, roughness: 0.35 });
  const topMat = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.45 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 });

  // Weighted L-feet
  for (const s of [-1.1, 1.1]) {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.14), frameMat);
    foot.position.set(-0.22, 0.04, s);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.96, 0.08), frameMat);
    post.position.set(0, 0.5, s);
    g.add(foot, post);
  }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 2.42), topMat);
  bar.position.set(0, 0.98, 0);
  bar.castShadow = true;
  const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.38), stripeMat);
  stripeL.position.set(0, 0.98, -0.78);
  const stripeR = stripeL.clone();
  stripeR.position.z = 0.78;
  g.add(bar, stripeL, stripeR);
  return g;
}

export function buildStadiumEnvironment(scene, textures) {
  const bay = new THREE.Mesh(
    new THREE.RingGeometry(115, 290, 48),
    new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.25, metalness: 0.15 })
  );
  bay.rotation.x = -Math.PI / 2;
  bay.position.y = -0.35;
  scene.add(bay);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(240, 240),
    new THREE.MeshStandardMaterial({
      map: textures.turfTex,
      bumpMap: textures.turfBumpTex,
      bumpScale: 0.08,
      roughness: 0.9,
    })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.receiveShadow = true;
  scene.add(ground);

  // Blender-authored Hills (`rio_mountains.glb`)
  loadGLBCached('/assets/models/rio_mountains.glb')
    .then((model) => {
      scene.add(model.clone(true));
    })
    .catch(() => {});

  // Blender-authored Tropical Palm Trees encircling the stadium (`rio_tree.glb`)
  const treeAnchors = [];
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    treeAnchors.push({ x: Math.cos(ang) * 98, z: Math.sin(ang) * 60, rot: i * 0.9, scale: 0.92 + (i % 3) * 0.14 });
  }
  loadGLBCached('/assets/models/rio_tree.glb')
    .then((treeProto) => {
      treeAnchors.forEach((a) => {
        const tree = treeProto.clone(true);
        tree.position.set(a.x, -0.05, a.z);
        tree.rotation.y = a.rot;
        tree.scale.setScalar(a.scale);
        scene.add(tree);
      });
    })
    .catch(() => {});

  // Blender-authored Architectural Precast Concrete & Steel Grandstands (NO blue tint!)
  const stadiumAnchor = new THREE.Group();
  scene.add(stadiumAnchor);
  loadGLBCached('/assets/models/grand_stadium.glb')
    .then((model) => {
      stadiumAnchor.add(model.clone(true));
    })
    .catch(() => {
      const standMat = new THREE.MeshStandardMaterial({ color: '#b5aea4', roughness: 0.86 });
      const base = new THREE.Mesh(new THREE.BoxGeometry(162, 2.8, 16), standMat);
      base.position.set(0, 1.4, -39);
      stadiumAnchor.add(base);
    });

  // Blender-authored Sculpted Arena Concourse Ground & Drainage Curbing (`arena_ground.glb`)
  loadGLBCached('/assets/models/arena_ground.glb')
    .then((model) => {
      scene.add(model.clone(true));
    })
    .catch(() => {});

  // Inner Perimeter Digital Fascia Banners (North & South) with neutral Championship branding
  const bannerMat = new THREE.MeshBasicMaterial({ map: textures.bannerTex });
  [-30.82, 30.82].forEach((bz) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(160, 1.65, 0.16), bannerMat);
    b.position.set(0, 1.48, bz);
    scene.add(b);
  });

  // Subtle Warm Volumetric Floodlight Haze Cones (kept high & soft so they never slash across track!)
  const coneMat = new THREE.MeshBasicMaterial({
    color: '#fef3c7',
    transparent: true,
    opacity: 0.016,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  [
    [-82, -40],
    [82, -40],
    [-82, 40],
    [82, 40],
  ].forEach(([lx, lz]) => {
    const ray = new THREE.Mesh(new THREE.ConeGeometry(12, 34, 12, 1, true), coneMat);
    ray.position.set(lx * 0.72, 24.5, lz * 0.72);
    ray.lookAt(0, 4, 0);
    ray.rotateX(Math.PI / 2);
    scene.add(ray);
  });

  // Blender-authored Olympic Cauldron Torch Tower (`olympic_cauldron.glb`)
  const cauldronAnchor = new THREE.Group();
  cauldronAnchor.position.set(62, 0, -28);
  scene.add(cauldronAnchor);
  loadGLBCached('/assets/models/olympic_cauldron.glb')
    .then((model) => cauldronAnchor.add(model.clone(true)))
    .catch(() => {
      const p = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.8, 16, 10),
        new THREE.MeshStandardMaterial({ color: '#d4af37', metalness: 0.5, roughness: 0.35 })
      );
      p.position.y = 8;
      cauldronAnchor.add(p);
    });
  const flameCore = new THREE.Mesh(
    new THREE.ConeGeometry(1.45, 4.4, 10),
    new THREE.MeshBasicMaterial({ color: '#ff9100' })
  );
  flameCore.position.set(62, 19.4, -28);
  scene.add(flameCore);

  // Real Sculpted Blender Human Audience across the Sloped Seating Rows (3 poses!)
  const crowdGroup = new THREE.Group();
  scene.add(crowdGroup);
  const audienceItems = [];
  const palette = [
    '#7f1d1d', '#9a3412', '#a16207', '#3f6212', '#374151',
    '#e7e5e4', '#57534e', '#be123c', '#b45309', '#44403c',
  ];

  Promise.all([
    loadGLBCached('/assets/models/audience_cheer.glb'),
    loadGLBCached('/assets/models/audience_clap.glb'),
    loadGLBCached('/assets/models/audience_seat.glb'),
  ])
    .then((protos) => {
      // Populate North & South grandstands (8 rows × varied natural spacing, skipping stair aisles!)
      const rows = 8;
      const innerDist = 31.2;
      const depth = 16.5;
      const rise = 7.6;
      let seed = 1;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };

      for (const side of [-1, 1]) {
        for (let r = 0; r < rows; r++) {
          const t = (r + 0.5) / rows;
          const z = side * (innerDist + t * depth);
          const y = 2.4 + t * rise + 0.42;

          // Distribute across grandstand avoiding radial stair gaps
          for (let x = -74; x <= 74; x += 2.85) {
            if (rand() < 0.28) continue; // realistic scattered empty seats!
            // Skip radial stairways around -68, -45, -22, 0, 22, 45, 68
            const nearStair = [-68, -45, -22.5, 0, 22.5, 45, 68].some((sx) => Math.abs(x - sx) < 1.35);
            if (nearStair) continue;

            const poseIdx = Math.floor(rand() * protos.length);
            const spec = protos[poseIdx].clone(true);
            const shirtColor = palette[Math.floor(rand() * palette.length)];
            spec.traverse((n) => {
              if (!n.isMesh) return;
              n.castShadow = false;
              n.receiveShadow = true;
              if (n.name === 'Aud_Shirt' || n.name.startsWith('Aud_UArm')) {
                n.material = n.material.clone();
                n.material.color.set(shirtColor);
              }
            });
            const s = 0.94 + rand() * 0.14;
            spec.scale.setScalar(s);
            spec.position.set(x + (rand() - 0.5) * 0.4, y, z);
            // GLB faces +Z locally after Y-up export (from -Y in Blender): North side (-Z) faces +Z toward center!
            spec.rotation.y = side < 0 ? 0 : Math.PI;
            spec.rotation.y += (rand() - 0.5) * 0.18;
            crowdGroup.add(spec);
            audienceItems.push({ obj: spec, baseY: y, phase: rand() * Math.PI * 2, lively: poseIdx === 0 });
          }
        }
      }
    })
    .catch(() => {});

  return { crowdMesh: null, crowdHeads: null, crowdBase: [], audienceItems, flameCore };
}
