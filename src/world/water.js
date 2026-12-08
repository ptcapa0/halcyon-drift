import * as THREE from 'three';

const DEPTH_TEX_SIZE = 256;
const DEPTH_SPAN = 1400.0;

const WATER_VERT = /* glsl */ `
precision highp float;

uniform vec3 uOrigin;
uniform vec2 uCamOffset; // world camera (x, z)
uniform float uTime;
uniform vec2 uWaveDirs[4];
uniform vec3 uWaveParams[4]; // x=amp, y=freq, z=speed

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vCamDist;

void main() {
  // Position radial grid centered around camera world XZ
  vec3 worldPos = vec3(
    position.x + uCamOffset.x,
    0.0,
    position.z + uCamOffset.y
  );

  float h = 0.0;
  float dhdx = 0.0;
  float dhdz = 0.0;

  // Attenuate wave displacement softly in far distance to prevent horizon aliasing
  float radialDist = length(position.xz);
  float waveFade = 1.0 - smoothstep(450.0, 2600.0, radialDist);

  for (int i = 0; i < 4; i++) {
    vec2 d = uWaveDirs[i];
    float amp = uWaveParams[i].x * waveFade;
    float freq = uWaveParams[i].y;
    float spd = uWaveParams[i].z;
    float phase = dot(worldPos.xz, d) * freq + uTime * spd;
    float s = sin(phase);
    float c = cos(phase);
    h += s * amp;
    dhdx += c * amp * freq * d.x;
    dhdz += c * amp * freq * d.y;
  }

  worldPos.y = h;
  vWorldPos = worldPos;
  vNormal = normalize(vec3(-dhdx, 1.0, -dhdz));

  vec3 renderPos = vec3(worldPos.x - uOrigin.x, worldPos.y, worldPos.z - uOrigin.z);
  vec4 mvPos = viewMatrix * vec4(renderPos, 1.0);
  vCamDist = length(mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const WATER_FRAG = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vCamDist;

uniform vec3 uCameraWorldPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform vec3 uWaterShallow;
uniform vec3 uWaterDeep;
uniform vec2 uDepthCenter;
uniform sampler2D uDepthTex;
uniform float uTime;
uniform float uDayFactor;
uniform float uGoldenFactor;
uniform float uUnderwater;
uniform float uFogDensity;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 V = normalize(uCameraWorldPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  // Micro wave normal ripple for crisp sun glitter & silky reflection
  float r1 = noise2(vWorldPos.xz * 0.48 + vec2(uTime * 0.55, uTime * 0.35)) - 0.5;
  float r2 = noise2(vWorldPos.xz * 0.92 - vec2(uTime * 0.42, -uTime * 0.61)) - 0.5;
  float rippleAtten = 1.0 - smoothstep(150.0, 1600.0, vCamDist);
  vec3 N = normalize(vNormal + vec3(r1 * 0.14, 0.0, r2 * 0.14) * rippleAtten);

  // Sample rolling terrain heightmap texture for pixel-accurate coastal depth
  vec2 depthUv = (vWorldPos.xz - uDepthCenter) / ${DEPTH_SPAN.toFixed(1)} + 0.5;
  float groundY = -28.0;
  if (depthUv.x > 0.02 && depthUv.x < 0.98 && depthUv.y > 0.02 && depthUv.y < 0.98) {
    float encoded = texture2D(uDepthTex, depthUv).r;
    groundY = encoded * 160.0 - 65.0;
  }

  float waterDepth = vWorldPos.y - groundY;

  if (uUnderwater > 0.35) {
    // Looking UP from underwater: Snell's window + radiant surface shimmer
    vec3 Ndown = -N;
    float cosTheta = clamp(dot(V, Ndown), 0.0, 1.0);
    float snellWindow = smoothstep(0.56, 0.78, cosTheta);
    vec3 windowCol = mix(uSkyHorizon, uSkyZenith, 0.5) * (0.35 + 0.65 * uDayFactor);
    vec3 reflectCol = vec3(0.03, 0.20, 0.30);
    vec3 col = mix(reflectCol, windowCol, snellWindow);
    float sunVis = smoothstep(-0.08, 0.14, L.y);
    float sunDisc = pow(max(dot(reflect(-V, Ndown), -L), 0.0), 32.0) * sunVis;
    col += uSunColor * sunDisc * 0.85;
    float uwFog = 1.0 - exp(-vCamDist * 0.016);
    col = mix(col, uFogColor, clamp(uwFog, 0.0, 1.0));
    gl_FragColor = vec4(col, 0.94);
    return;
  }

  // Above water view: shallow turquoise -> deep teal absorption
  float shallowFactor = exp(-max(0.0, waterDepth) * 0.13);
  vec3 waterBody = mix(uWaterDeep, uWaterShallow, shallowFactor);
  waterBody *= (0.28 + 0.72 * uDayFactor);

  // Schlick Fresnel reflection of sky dome
  float cosView = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = 0.03 + 0.97 * pow(1.0 - cosView, 4.4);
  vec3 R = reflect(-V, N);
  float skyMix = pow(1.0 - clamp(max(R.y, 0.0), 0.0, 1.0), 2.1);
  vec3 skyZen = mix(vec3(0.02, 0.04, 0.10), uSkyZenith, uDayFactor);
  vec3 skyHor = mix(vec3(0.06, 0.10, 0.18), uSkyHorizon, uDayFactor);
  skyHor = mix(skyHor, vec3(0.98, 0.58, 0.34), uGoldenFactor * 0.45);
  vec3 reflCol = mix(skyZen, skyHor, skyMix);

  vec3 col = mix(waterBody, reflCol, clamp(fresnel * 0.88, 0.0, 0.94));

  // Sun glitter specular highlight
  float sunVis = smoothstep(-0.06, 0.12, L.y);
  vec3 H = normalize(L + V);
  float specTight = pow(max(dot(N, H), 0.0), 220.0) * 1.85;
  float specBroad = pow(max(dot(N, H), 0.0), 24.0) * 0.22;
  vec3 sunTint = mix(uSunColor, vec3(1.0, 0.65, 0.35), uGoldenFactor * 0.6);
  col += sunTint * (specTight + specBroad) * sunVis;

  // Animated gentle shoreline surf foam where water meets beach
  float foamZone = (1.0 - smoothstep(0.0, 1.1, max(0.0, waterDepth))) * step(-0.25, waterDepth);
  float foamWave = sin(waterDepth * 9.0 - uTime * 2.6 + noise2(vWorldPos.xz * 0.25) * 4.0) * 0.5 + 0.5;
  float foam = foamZone * smoothstep(0.45, 0.85, foamWave) * (0.45 + 0.55 * uDayFactor);
  col = mix(col, vec3(0.95, 0.98, 1.0), clamp(foam * 0.72, 0.0, 0.75));

  // Translucent in crystal shallows, rich opaque in deep ocean
  float alpha = mix(0.96, 0.48, shallowFactor * (1.0 - fresnel * 0.7));
  if (waterDepth < 0.02) {
    alpha *= smoothstep(-0.18, 0.05, waterDepth);
  }

  float fogAmt = 1.0 - exp(-vCamDist * uFogDensity);
  col = mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0));

  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
}
`;

function buildRadialWaterGeometry(rings = 92, sectors = 96, maxRadius = 4600) {
  const positions = [];
  const indices = [];

  // Center vertex
  positions.push(0, 0, 0);

  for (let r = 1; r <= rings; r++) {
    const t = r / rings;
    // Quadratic-cubic radial expansion: fine near camera (~0.6m), expansive at horizon (4.6km)
    const radius = maxRadius * Math.pow(t, 2.75);
    for (let s = 0; s < sectors; s++) {
      const theta = (s / sectors) * Math.PI * 2.0;
      positions.push(Math.cos(theta) * radius, 0, Math.sin(theta) * radius);
    }
  }

  // Inner ring fan
  for (let s = 0; s < sectors; s++) {
    const next = (s + 1) % sectors;
    indices.push(0, 1 + next, 1 + s);
  }

  // Outer quads
  for (let r = 1; r < rings; r++) {
    const r0 = 1 + (r - 1) * sectors;
    const r1 = 1 + r * sectors;
    for (let s = 0; s < sectors; s++) {
      const next = (s + 1) % sectors;
      const a = r0 + s;
      const b = r0 + next;
      const c = r1 + s;
      const d = r1 + next;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  return geo;
}

export function createWaterSystem(world, worldRoot, skyUniforms) {
  const { genome } = world;
  const p = genome.palette;

  const depthData = new Uint8Array(DEPTH_TEX_SIZE * DEPTH_TEX_SIZE * 4);
  const depthTex = new THREE.DataTexture(depthData, DEPTH_TEX_SIZE, DEPTH_TEX_SIZE, THREE.RGBAFormat);
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.wrapS = THREE.ClampToEdgeWrapping;
  depthTex.wrapT = THREE.ClampToEdgeWrapping;
  depthTex.needsUpdate = true;

  const waveDirs = genome.waves.map((w) => new THREE.Vector2(w.dx, w.dz));
  const waveParams = genome.waves.map((w) => new THREE.Vector3(w.amp, w.freq, w.speed));

  const uniforms = {
    uOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uCamOffset: { value: new THREE.Vector2(0, 0) },
    uCameraWorldPos: { value: new THREE.Vector3(0, 10, 0) },
    uTime: skyUniforms.uTime,
    uSunDir: skyUniforms.uSunDir,
    uSunColor: skyUniforms.uSunColor,
    uSkyZenith: skyUniforms.uSkyZenith,
    uSkyHorizon: skyUniforms.uSkyHorizon,
    uFogColor: skyUniforms.uFogColor,
    uWaterShallow: { value: new THREE.Color(...p.waterShallow) },
    uWaterDeep: { value: new THREE.Color(...p.waterDeep) },
    uDepthCenter: { value: new THREE.Vector2(0, 0) },
    uDepthTex: { value: depthTex },
    uDayFactor: { value: 1.0 },
    uGoldenFactor: { value: 0.0 },
    uUnderwater: skyUniforms.uUnderwater,
    uFogDensity: { value: 0.00024 },
    uWaveDirs: { value: waveDirs },
    uWaveParams: { value: waveParams },
  };

  const waterGeo = buildRadialWaterGeometry(54, 64, 4600);
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.frustumCulled = false;
  waterMesh.renderOrder = 1;
  worldRoot.add(waterMesh);

  // Underwater rising bubble & caustic motes
  const BUBBLE_COUNT = 220;
  const bubblePos = new Float32Array(BUBBLE_COUNT * 3);
  const bubbleSeeds = new Float32Array(BUBBLE_COUNT);
  for (let i = 0; i < BUBBLE_COUNT; i++) {
    bubblePos[i * 3] = (Math.random() - 0.5) * 32;
    bubblePos[i * 3 + 1] = (Math.random() - 0.5) * 20;
    bubblePos[i * 3 + 2] = (Math.random() - 0.5) * 32;
    bubbleSeeds[i] = Math.random();
  }
  const bubbleGeo = new THREE.BufferGeometry();
  bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bubblePos, 3));
  bubbleGeo.setAttribute('aSeed', new THREE.BufferAttribute(bubbleSeeds, 1));
  const bubbleMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      attribute float aSeed;
      uniform float uTime;
      uniform float uAlpha;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + uTime * (1.2 + aSeed * 1.4) + 10.0, 20.0) - 10.0;
        p.x += sin(uTime * 1.5 + aSeed * 12.0) * 0.35;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((3.0 + aSeed * 4.5) * (16.0 / max(1.0, -mv.z)), 2.0, 12.0);
        vAlpha = uAlpha * (0.4 + 0.5 * aSeed) * (1.0 - smoothstep(4.0, 18.0, length(p)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5 || vAlpha < 0.01) discard;
        float rim = (1.0 - smoothstep(0.25, 0.5, d)) * (0.4 + 0.6 * smoothstep(0.1, 0.45, d));
        gl_FragColor = vec4(0.76, 0.96, 1.0, rim * vAlpha * 0.72);
      }
    `,
    uniforms: {
      uTime: skyUniforms.uTime,
      uAlpha: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
  });
  const bubbles = new THREE.Points(bubbleGeo, bubbleMat);
  bubbles.frustumCulled = false;
  worldRoot.add(bubbles);

  let lastDepthX = 1e9;
  let lastDepthZ = 1e9;

  function updateDepthMap(centerX, centerZ) {
    lastDepthX = centerX;
    lastDepthZ = centerZ;
    uniforms.uDepthCenter.value.set(centerX, centerZ);
    const half = DEPTH_SPAN * 0.5;
    const step = DEPTH_SPAN / DEPTH_TEX_SIZE;

    for (let j = 0; j < DEPTH_TEX_SIZE; j++) {
      const wz = centerZ - half + (j + 0.5) * step;
      for (let i = 0; i < DEPTH_TEX_SIZE; i++) {
        const wx = centerX - half + (i + 0.5) * step;
        const h = world.getTerrainHeight(wx, wz);
        const norm = Math.min(1, Math.max(0, (h + 65.0) / 160.0));
        const byte = Math.round(norm * 255);
        const idx = (j * DEPTH_TEX_SIZE + i) * 4;
        depthData[idx] = byte;
        depthData[idx + 1] = byte;
        depthData[idx + 2] = byte;
        depthData[idx + 3] = 255;
      }
    }
    depthTex.needsUpdate = true;
  }

  function update(cameraWorldPos, originX, originZ, skyInfo, underwaterAmount) {
    uniforms.uOrigin.value.set(originX, 0, originZ);
    uniforms.uCamOffset.value.set(cameraWorldPos.x, cameraWorldPos.z);
    uniforms.uCameraWorldPos.value.copy(cameraWorldPos);
    uniforms.uDayFactor.value = skyInfo.dayFactor;
    uniforms.uGoldenFactor.value = skyInfo.goldenFactor;
    uniforms.uFogDensity.value = 0.00024 + (1.0 - skyInfo.dayFactor) * 0.00009;

    if (Math.hypot(cameraWorldPos.x - lastDepthX, cameraWorldPos.z - lastDepthZ) > 95) {
      updateDepthMap(Math.round(cameraWorldPos.x / 20) * 20, Math.round(cameraWorldPos.z / 20) * 20);
    }

    bubbles.visible = underwaterAmount > 0.05;
    if (bubbles.visible) {
      bubbles.position.set(
        cameraWorldPos.x - originX,
        cameraWorldPos.y,
        cameraWorldPos.z - originZ
      );
      bubbleMat.uniforms.uAlpha.value = underwaterAmount;
    }
  }

  function dispose() {
    worldRoot.remove(waterMesh);
    worldRoot.remove(bubbles);
    waterGeo.dispose();
    waterMat.dispose();
    depthTex.dispose();
    bubbleGeo.dispose();
    bubbleMat.dispose();
  }

  return {
    update,
    dispose,
  };
}
