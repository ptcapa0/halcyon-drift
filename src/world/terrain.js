import * as THREE from 'three';

const TERRAIN_VERT = /* glsl */ `
precision highp float;

attribute vec2 aClimate; // x = moisture, y = rockNoise

uniform vec3 uOrigin;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vClimate;
varying float vCamDist;
varying vec3 vViewRay;

void main() {
  vec4 localPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = vec3(localPos.x + uOrigin.x, localPos.y, localPos.z + uOrigin.z);
  vNormal = normalize(mat3(modelMatrix) * normal);
  vClimate = aClimate;
  vViewRay = normalize(localPos.xyz - cameraPosition);

  vec4 mvPos = viewMatrix * localPos;
  vCamDist = length(mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const TERRAIN_FRAG = /* glsl */ `
precision highp float;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vClimate;
varying float vCamDist;
varying vec3 vViewRay;

uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform vec3 uSandColor;
uniform vec3 uGrassColor;
uniform vec3 uMeadowColor;
uniform vec3 uRockColor;
uniform vec3 uSnowColor;
uniform float uSnowLine;
uniform float uBeachWidth;
uniform float uTime;
uniform float uDayFactor;
uniform float uUnderwater;
uniform float uFogDensity;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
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
  vec3 N = normalize(vNormal);
  float h = vWorldPos.y;
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  float moisture = vClimate.x;

  // World-space micro-detail grain + organic geological cliff strata + distant canopy mottling
  float micro = noise2(vWorldPos.xz * 0.14) * 0.65 + noise2(vWorldPos.xz * 0.45) * 0.35;
  float canopyDapple = noise2(vWorldPos.xz * 0.085) * 0.65 + noise2(vWorldPos.xz * 0.22) * 0.35;
  float warpH = h * 0.38 + noise2(vWorldPos.xz * 0.035) * 6.5 + noise2(vWorldPos.xz * 0.11) * 1.8;
  float strata = noise2(vec2(warpH * 0.55, vWorldPos.x * 0.015 + vWorldPos.z * 0.015));

  // Triplanar-like subtle rock variation
  vec3 rockCol = mix(uRockColor * 0.80, uRockColor * 1.16, strata * 0.65 + micro * 0.35);
  vec3 grassCol = mix(uMeadowColor, uGrassColor, clamp(moisture * 0.65 + canopyDapple * 0.45, 0.0, 1.0));
  grassCol *= 0.86 + 0.28 * mix(micro, canopyDapple, 0.5);

  // Coastal sand & wet shoreline darkening
  vec3 sandCol = uSandColor * (0.90 + 0.18 * micro);
  float wetMask = 1.0 - smoothstep(-0.4, 1.25, h);
  sandCol = mix(sandCol, sandCol * 0.58, wetMask * 0.75);

  // Biome altitude & slope blending
  vec3 baseCol = grassCol;
  float sandBlend = 1.0 - smoothstep(uBeachWidth * 0.4, uBeachWidth + 2.2, h);
  baseCol = mix(baseCol, sandCol, sandBlend);

  float rockMask = smoothstep(0.26, 0.48, slope);
  float highlandRock = smoothstep(uSnowLine * 0.68, uSnowLine * 0.98, h) * 0.65;
  baseCol = mix(baseCol, rockCol, clamp(rockMask + highlandRock, 0.0, 1.0));

  float snowMask = smoothstep(uSnowLine - 14.0, uSnowLine + 24.0, h) * (1.0 - smoothstep(0.30, 0.58, slope));
  vec3 snowCol = uSnowColor * (0.94 + 0.08 * micro);
  baseCol = mix(baseCol, snowCol, clamp(snowMask, 0.0, 1.0));

  // Soft sunlit underwater caustics on shallow reefs & seabed
  if (h < 0.35) {
    float c1 = noise2(vWorldPos.xz * 0.28 + vec2(uTime * 0.40, uTime * 0.28));
    float c2 = noise2(vWorldPos.xz * 0.34 - vec2(uTime * 0.32, -uTime * 0.36));
    float caustic = pow(clamp(1.0 - abs(c1 - c2) * 3.4, 0.0, 1.0), 2.2);
    float depthFade = exp(-max(0.0, -h) * 0.055);
    baseCol += vec3(0.11, 0.28, 0.31) * caustic * depthFade * (0.20 + 0.55 * uDayFactor);
  }

  // Serene wrap lighting + cool sky-bounce ambient shadows
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(-vViewRay);
  float sunVis = smoothstep(-0.08, 0.14, L.y);
  float wrapNdotL = clamp((dot(N, L) + 0.35) / 1.35, 0.0, 1.0);
  vec3 skyAmb = mix(vec3(0.09, 0.14, 0.25), vec3(0.40, 0.52, 0.68), uDayFactor);
  vec3 groundAmb = mix(vec3(0.05, 0.07, 0.11), vec3(0.24, 0.26, 0.24), uDayFactor);
  vec3 ambient = mix(groundAmb, skyAmb, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));

  vec3 lit = baseCol * (ambient * 0.84 + uSunColor * wrapNdotL * 1.06 * sunVis);

  // Crisp snow / wet sand specular glint
  float specMask = clamp(snowMask * 0.55 + wetMask * 0.45, 0.0, 1.0);
  if (specMask > 0.01 && sunVis > 0.01) {
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 30.0) * 0.35 * specMask * sunVis;
    lit += uSunColor * spec;
  }

  // Exponential aerial perspective fog with directional Mie sun-haze scattering
  float sunHaze = pow(max(dot(normalize(vViewRay), L), 0.0), 5.0) * 0.25 * sunVis * (1.0 - uUnderwater);
  vec3 fogCol = mix(uFogColor, uSunColor, sunHaze);
  float fogAmt = 1.0 - exp(-vCamDist * uFogDensity);
  if (uUnderwater > 0.01) {
    fogAmt = max(fogAmt, 1.0 - exp(-vCamDist * 0.018 * uUnderwater));
  }
  vec3 finalCol = mix(lit, fogCol, clamp(fogAmt, 0.0, 1.0));

  gl_FragColor = vec4(finalCol, 1.0);
}
`;

function buildChunkGeometry(segs) {
  // Grid vertices (segs+1)x(segs+1) + 4 downward edge skirts = (segs+1)^2 + 4*(segs+1)
  const stride = segs + 1;
  const gridCount = stride * stride;
  const skirtCount = stride * 4;
  const totalVerts = gridCount + skirtCount;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const climate = new Float32Array(totalVerts * 2);

  const gridIndices = segs * segs * 6;
  const skirtIndices = segs * 4 * 6;
  const indices = new Uint32Array(gridIndices + skirtIndices);

  let ptr = 0;
  for (let z = 0; z < segs; z++) {
    for (let x = 0; x < segs; x++) {
      const a = z * stride + x;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices[ptr++] = a; indices[ptr++] = c; indices[ptr++] = b;
      indices[ptr++] = b; indices[ptr++] = c; indices[ptr++] = d;
    }
  }

  // Skirts along Top(z=0), Bottom(z=segs), Left(x=0), Right(x=segs)
  const skirtOffsets = [
    gridCount,
    gridCount + stride,
    gridCount + stride * 2,
    gridCount + stride * 3,
  ];

  // Top edge (z=0, x: 0..segs)
  for (let x = 0; x < segs; x++) {
    const t0 = x;
    const t1 = x + 1;
    const s0 = skirtOffsets[0] + x;
    const s1 = s0 + 1;
    indices[ptr++] = t0; indices[ptr++] = t1; indices[ptr++] = s0;
    indices[ptr++] = t1; indices[ptr++] = s1; indices[ptr++] = s0;
  }
  // Bottom edge (z=segs, x: 0..segs)
  for (let x = 0; x < segs; x++) {
    const t0 = segs * stride + x;
    const t1 = t0 + 1;
    const s0 = skirtOffsets[1] + x;
    const s1 = s0 + 1;
    indices[ptr++] = t0; indices[ptr++] = s0; indices[ptr++] = t1;
    indices[ptr++] = t1; indices[ptr++] = s0; indices[ptr++] = s1;
  }
  // Left edge (x=0, z: 0..segs)
  for (let z = 0; z < segs; z++) {
    const t0 = z * stride;
    const t1 = (z + 1) * stride;
    const s0 = skirtOffsets[2] + z;
    const s1 = s0 + 1;
    indices[ptr++] = t0; indices[ptr++] = s0; indices[ptr++] = t1;
    indices[ptr++] = t1; indices[ptr++] = s0; indices[ptr++] = s1;
  }
  // Right edge (x=segs, z: 0..segs)
  for (let z = 0; z < segs; z++) {
    const t0 = z * stride + segs;
    const t1 = (z + 1) * stride + segs;
    const s0 = skirtOffsets[3] + z;
    const s1 = s0 + 1;
    indices[ptr++] = t0; indices[ptr++] = t1; indices[ptr++] = s0;
    indices[ptr++] = t1; indices[ptr++] = s1; indices[ptr++] = s0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('aClimate', new THREE.BufferAttribute(climate, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

export function createTerrainSystem(world, worldRoot, skyUniforms) {
  const { genome } = world;
  const p = genome.palette;

  const uniforms = {
    uOrigin: { value: new THREE.Vector3(0, 0, 0) },
    uSunDir: skyUniforms.uSunDir,
    uSunColor: skyUniforms.uSunColor,
    uFogColor: skyUniforms.uFogColor,
    uTime: skyUniforms.uTime,
    uUnderwater: skyUniforms.uUnderwater,
    uDayFactor: { value: 1.0 },
    uFogDensity: { value: 0.00028 },
    uSandColor: { value: new THREE.Color(...p.sandColor) },
    uGrassColor: { value: new THREE.Color(...p.grassColor) },
    uMeadowColor: { value: new THREE.Color(...p.meadowColor) },
    uRockColor: { value: new THREE.Color(...p.rockColor) },
    uSnowColor: { value: new THREE.Color(...p.snowColor) },
    uSnowLine: { value: genome.snowLine },
    uBeachWidth: { value: genome.beachWidth },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
    uniforms,
  });

  const RINGS = [
    { level: 0, size: 60, segs: 22, skirtDepth: 14, count: 81 },
    { level: 1, size: 180, segs: 18, skirtDepth: 32, count: 72 },
    { level: 2, size: 540, segs: 16, skirtDepth: 75, count: 72 },
  ];

  const pool = [[], [], []];
  const activeMaps = [new Map(), new Map(), new Map()];
  const pendingJobs = [];
  const normTmp = { x: 0, y: 1, z: 0 };

  for (let r = 0; r < RINGS.length; r++) {
    const cfg = RINGS[r];
    for (let i = 0; i < cfg.count + 6; i++) {
      const geo = buildChunkGeometry(cfg.segs);
      const mesh = new THREE.Mesh(geo, material);
      mesh.visible = false;
      mesh.frustumCulled = true;
      worldRoot.add(mesh);
      pool[r].push({
        mesh,
        geo,
        level: r,
        size: cfg.size,
        segs: cfg.segs,
        skirtDepth: cfg.skirtDepth,
        cx: 0,
        cz: 0,
        key: null,
        minY: 0,
        maxY: 0,
      });
    }
  }

  function populateChunk(slot, cx, cz) {
    const { size, segs, skirtDepth, geo } = slot;
    const stride = segs + 1;
    const step = size / segs;
    const baseX = cx * size;
    const baseZ = cz * size;

    const posAttr = geo.getAttribute('position');
    const normAttr = geo.getAttribute('normal');
    const climAttr = geo.getAttribute('aClimate');
    const posArr = posAttr.array;
    const normArr = normAttr.array;
    const climArr = climAttr.array;

    let minY = Infinity;
    let maxY = -Infinity;

    for (let iz = 0; iz <= segs; iz++) {
      const lz = iz * step;
      const wz = baseZ + lz;
      for (let ix = 0; ix <= segs; ix++) {
        const lx = ix * step;
        const wx = baseX + lx;
        const y = world.getTerrainHeight(wx, wz);
        const n = world.getTerrainNormal(wx, wz, Math.max(0.9, step * 0.35), normTmp);
        const clim = world.getClimate(wx, wz);

        const idx = iz * stride + ix;
        posArr[idx * 3] = lx;
        posArr[idx * 3 + 1] = y;
        posArr[idx * 3 + 2] = lz;

        normArr[idx * 3] = n.x;
        normArr[idx * 3 + 1] = n.y;
        normArr[idx * 3 + 2] = n.z;

        climArr[idx * 2] = clim.moisture;
        climArr[idx * 2 + 1] = clim.temperature;

        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }

    const gridCount = stride * stride;
    const copyEdgeVert = (srcIdx, dstIdx) => {
      posArr[dstIdx * 3] = posArr[srcIdx * 3];
      posArr[dstIdx * 3 + 1] = posArr[srcIdx * 3 + 1] - skirtDepth;
      posArr[dstIdx * 3 + 2] = posArr[srcIdx * 3 + 2];
      normArr[dstIdx * 3] = normArr[srcIdx * 3];
      normArr[dstIdx * 3 + 1] = normArr[srcIdx * 3 + 1];
      normArr[dstIdx * 3 + 2] = normArr[srcIdx * 3 + 2];
      climArr[dstIdx * 2] = climArr[srcIdx * 2];
      climArr[dstIdx * 2 + 1] = climArr[srcIdx * 2 + 1];
    };

    for (let x = 0; x < stride; x++) {
      copyEdgeVert(x, gridCount + x);
      copyEdgeVert(segs * stride + x, gridCount + stride + x);
    }
    for (let z = 0; z < stride; z++) {
      copyEdgeVert(z * stride, gridCount + stride * 2 + z);
      copyEdgeVert(z * stride + segs, gridCount + stride * 3 + z);
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    climAttr.needsUpdate = true;
    geo.computeBoundingSphere();

    slot.cx = cx;
    slot.cz = cz;
    slot.minY = minY;
    slot.maxY = maxY;
  }

  let lastC1x = null;
  let lastC1z = null;
  let lastC2x = null;
  let lastC2z = null;

  function planRingTargets(playerX, playerZ) {
    const c1x = Math.floor(playerX / 180);
    const c1z = Math.floor(playerZ / 180);
    const c2x = Math.floor(playerX / 540);
    const c2z = Math.floor(playerZ / 540);

    if (c1x === lastC1x && c1z === lastC1z && c2x === lastC2x && c2z === lastC2z) {
      return;
    }
    lastC1x = c1x;
    lastC1z = c1z;
    lastC2x = c2x;
    lastC2z = c2z;

    const desired = [new Set(), new Set(), new Set()];

    // Ring 0: 9x9 of 60m chunks covering 3x3 of 180m chunks around player
    for (let iz = c1z * 3 - 3; iz <= c1z * 3 + 5; iz++) {
      for (let ix = c1x * 3 - 3; ix <= c1x * 3 + 5; ix++) {
        desired[0].add(`${ix},${iz}`);
      }
    }

    // Ring 1: 9x9 of 180m chunks covering 3x3 of 540m chunks, skipping Ring 0's 3x3 hole
    for (let iz = c2z * 3 - 3; iz <= c2z * 3 + 5; iz++) {
      for (let ix = c2x * 3 - 3; ix <= c2x * 3 + 5; ix++) {
        if (Math.abs(ix - c1x) <= 1 && Math.abs(iz - c1z) <= 1) continue;
        desired[1].add(`${ix},${iz}`);
      }
    }

    // Ring 2: 9x9 of 540m chunks spanning 4.86km x 4.86km, skipping Ring 1's 3x3 hole
    for (let iz = c2z - 4; iz <= c2z + 4; iz++) {
      for (let ix = c2x - 4; ix <= c2x + 4; ix++) {
        if (Math.abs(ix - c2x) <= 1 && Math.abs(iz - c2z) <= 1) continue;
        desired[2].add(`${ix},${iz}`);
      }
    }

    pendingJobs.length = 0;

    for (let r = 0; r < 3; r++) {
      const map = activeMaps[r];
      const want = desired[r];

      // Release obsolete chunks back to pool
      for (const [key, slot] of map.entries()) {
        if (!want.has(key)) {
          slot.mesh.visible = false;
          slot.key = null;
          map.delete(key);
        }
      }

      // Queue missing chunks sorted nearest-first
      const size = RINGS[r].size;
      for (const key of want) {
        if (!map.has(key)) {
          const [ix, iz] = key.split(',').map(Number);
          const wx = (ix + 0.5) * size;
          const wz = (iz + 0.5) * size;
          const dist2 = (wx - playerX) ** 2 + (wz - playerZ) ** 2;
          pendingJobs.push({ r, ix, iz, key, dist2 });
        }
      }
    }

    pendingJobs.sort((a, b) => a.dist2 - b.dist2);
  }

  function processJobs(maxBudget) {
    let done = 0;
    while (pendingJobs.length > 0 && done < maxBudget) {
      const job = pendingJobs.shift();
      const map = activeMaps[job.r];
      if (map.has(job.key)) continue;

      const freeSlot = pool[job.r].find((s) => s.key === null);
      if (!freeSlot) continue;

      populateChunk(freeSlot, job.ix, job.iz);
      freeSlot.key = job.key;
      freeSlot.mesh.visible = true;
      map.set(job.key, freeSlot);
      done++;
    }
  }

  function update(playerX, playerZ, originX, originZ, skyInfo, speed = 0, prewarm = false) {
    uniforms.uOrigin.value.set(originX, 0, originZ);
    uniforms.uDayFactor.value = skyInfo.dayFactor;
    uniforms.uFogDensity.value = 0.00024 + (1.0 - skyInfo.dayFactor) * 0.00009;

    planRingTargets(playerX, playerZ);
    const budget = prewarm ? 9999 : speed > 140 ? 22 : 10;
    processJobs(budget);

    // Sync active chunk render positions relative to floating origin
    for (let r = 0; r < 3; r++) {
      const size = RINGS[r].size;
      for (const slot of activeMaps[r].values()) {
        slot.mesh.position.set(
          slot.cx * size - originX,
          0,
          slot.cz * size - originZ
        );
      }
    }
  }

  function getActiveRing0Keys() {
    return Array.from(activeMaps[0].keys());
  }

  function dispose() {
    for (const ringPool of pool) {
      for (const slot of ringPool) {
        worldRoot.remove(slot.mesh);
        slot.geo.dispose();
      }
    }
    material.dispose();
  }

  return {
    update,
    getActiveRing0Keys,
    dispose,
  };
}
