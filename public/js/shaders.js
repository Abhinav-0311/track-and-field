import * as THREE from '/vendor/three.module.min.js';

export function createSkyDome() {
  const geo = new THREE.SphereGeometry(280, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uSun: { value: new THREE.Vector3(0.48, 0.42, -0.77).normalize() },
      uClock: { value: 0 },
      uZenith: { value: new THREE.Color(0.07, 0.36, 0.78) },
      uMidSky: { value: new THREE.Color(0.24, 0.64, 0.96) },
      uHorizon: { value: new THREE.Color(0.74, 0.89, 0.99) },
      uSunTint: { value: new THREE.Color(1.0, 0.88, 0.66) },
      uNight: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      uniform float uClock;
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uHorizon;
      uniform vec3 uSunTint;
      uniform float uNight;
      varying vec3 vDir;

      float hash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float alt = clamp(d.y, 0.0, 1.0);
        float sunDot = clamp(dot(d, normalize(uSun)), 0.0, 1.0);

        vec3 col = mix(uHorizon, uMidSky, smoothstep(0.0, 0.28, alt));
        col = mix(col, uZenith, smoothstep(0.25, 0.85, alt));

        float g = pow(sunDot, 5.0) * (1.0 - uNight * 0.85);
        col = mix(col, uSunTint, g * 0.44 * (1.0 - alt * 0.5));

        if (d.y > 0.02) {
          vec2 uv = d.xz / (d.y + 0.18) * 1.45 + vec2(uClock * 0.014, uClock * 0.004);
          float c = fbm(uv);
          float cloudMask = smoothstep(0.48, 0.78, c) * smoothstep(0.02, 0.22, d.y);
          vec3 cloudLit = mix(vec3(0.95, 0.98, 1.0), uSunTint, pow(sunDot, 3.0) * 0.55);
          cloudLit = mix(cloudLit, vec3(0.14, 0.18, 0.28), uNight * 0.82);
          col = mix(col, cloudLit, cloudMask * (0.72 - uNight * 0.28));
        }

        if (uNight > 0.2 && alt > 0.12) {
          float s = fract(sin(dot(floor(d * 210.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
          if (s > 0.9965) col += vec3(0.9, 0.93, 1.0) * uNight * (0.45 + 0.55 * alt);
        }

        float corona = (pow(sunDot, 36.0) * 0.35 + pow(sunDot, 280.0) * 0.85) * (1.0 - uNight * 0.8);
        float disc = smoothstep(0.9985, 0.9994, sunDot) * 2.2 * (1.0 - uNight);
        col += uSunTint * (corona + disc);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return mesh;
}

export function createFlowWaterMaterial(waterTex) {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      tWater: { value: waterTex },
      uClock: { value: 0 },
      uSkyColor: { value: new THREE.Color('#7dd3fc') },
      uCliffReflect: { value: new THREE.Color('#0e7490') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      uniform float uClock;
      void main() {
        vUv = uv;
        vec3 p = position;
        p.y += sin(p.x * 0.45 + uClock * 2.8) * 0.04 + cos(p.z * 0.7 - uClock * 2.2) * 0.03;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tWater;
      uniform float uClock;
      uniform vec3 uSkyColor;
      uniform vec3 uCliffReflect;
      varying vec2 vUv;
      varying vec3 vWorldPos;

      void main() {
        // Two-phase flow map ripple & foam advection
        vec2 flowDir = vec2(0.18, 0.04);
        float p0 = fract(uClock * 0.25);
        float p1 = fract(uClock * 0.25 + 0.5);
        vec3 c0 = texture2D(tWater, vUv * vec2(8.0, 2.5) + flowDir * p0 * 3.0).rgb;
        vec3 c1 = texture2D(tWater, vUv * vec2(8.0, 2.5) + flowDir * p1 * 3.0 + vec2(0.37, 0.19)).rgb;
        float blend = abs(2.0 * p0 - 1.0);
        vec3 waterCol = mix(c0, c1, blend);

        // Fresnel sky + cliff reflection sheen
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, viewDir.y), 3.0);
        vec3 reflectCol = mix(uCliffReflect, uSkyColor, clamp(vUv.y * 1.4, 0.0, 1.0));
        float foam = smoothstep(0.72, 0.92, sin(vWorldPos.x * 0.75 + uClock * 2.5) * 0.5 + 0.5) * 0.14;

        vec3 col = mix(waterCol, reflectCol, 0.26 + fresnel * 0.45) + vec3(foam);
        gl_FragColor = vec4(col, 0.88);
      }
    `,
  });
}

export class FinishPipeline {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;

    const w = Math.max(2, window.innerWidth);
    const h = Math.max(2, window.innerHeight);
    const isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);
    this.rt = new THREE.WebGLRenderTarget(w, h, {
      type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: isWebGL2 ? 2 : 0,
    });

    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        tScene: { value: this.rt.texture },
        uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
        uTravel: { value: 0 },
        uHit: { value: 0 },
        uExposure: { value: 1.05 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform vec2 uTexel;
        uniform float uTravel;
        uniform float uHit;
        uniform float uExposure;
        varying vec2 vUv;

        vec3 film(vec3 x) {
          x = max(vec3(0.0), x);
          vec3 a = x * (2.51 * x + 0.03);
          vec3 b = x * (2.43 * x + 0.59) + 0.14;
          return clamp(a / b, 0.0, 1.0);
        }

        vec3 sampleBloom(vec2 uv) {
          vec3 acc = vec3(0.0);
          vec2 off1 = uTexel * 4.0;
          vec2 off2 = uTexel * 9.0;
          acc += texture2D(tScene, uv + vec2(off1.x, off1.y)).rgb;
          acc += texture2D(tScene, uv + vec2(-off1.x, off1.y)).rgb;
          acc += texture2D(tScene, uv + vec2(off1.x, -off1.y)).rgb;
          acc += texture2D(tScene, uv + vec2(-off1.x, -off1.y)).rgb;
          acc += texture2D(tScene, uv + vec2(off2.x, 0.0)).rgb;
          acc += texture2D(tScene, uv + vec2(-off2.x, 0.0)).rgb;
          acc += texture2D(tScene, uv + vec2(0.0, off2.y)).rgb;
          acc += texture2D(tScene, uv + vec2(0.0, -off2.y)).rgb;
          acc *= 0.125;
          float luma = dot(acc, vec3(0.213, 0.715, 0.072));
          // High emissive threshold so white track lines & concrete stay crisp without milky haze
          return max(vec3(0.0), acc - 1.15) * smoothstep(1.15, 1.85, luma);
        }

        void main() {
          vec2 center = vUv - 0.5;
          float side = dot(center, center);

          vec3 col = texture2D(tScene, vUv).rgb;

          if (uTravel > 0.01) {
            vec2 motion = center * uTravel * side * 0.16;
            vec3 acc = vec3(0.0);
            for (int i = 0; i < 6; i++) {
              acc += texture2D(tScene, vUv - motion * (float(i) / 6.0)).rgb;
            }
            col = mix(col, acc / 6.0, clamp(uTravel * min(1.0, side * 3.4), 0.0, 0.85));
          }

          // Selective emissive-only bloom halo for flames, floodlights, and boost trails
          col += sampleBloom(vUv) * 0.38;

          col *= uExposure;
          col *= 1.0 - side * 0.34;
          col = film(col);

          float lum = dot(col, vec3(0.213, 0.715, 0.072));
          col = mix(vec3(lum), col, 1.06);
          col = pow(max(vec3(0.0), col), vec3(0.454545));

          col += vec3(0.85, 0.42, 0.08) * uHit * smoothstep(0.05, 0.42, side);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.scene.add(quad);
  }

  resize(w, h, dpr) {
    const rw = Math.max(2, Math.floor(w * dpr));
    const rh = Math.max(2, Math.floor(h * dpr));
    this.rt.setSize(rw, rh);
    this.mat.uniforms.uTexel.value.set(1 / rw, 1 / rh);
  }

  render(mainScene, mainCamera, travel, hitFlash) {
    if (!this.enabled) {
      this.renderer.render(mainScene, mainCamera);
      return;
    }
    this.mat.uniforms.uTravel.value = travel;
    this.mat.uniforms.uHit.value = hitFlash;

    this.renderer.setRenderTarget(this.rt);
    this.renderer.render(mainScene, mainCamera);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}
