import * as THREE from 'three';
import { createPRNG, hashSeed } from '../engine/prng.js';

function mergeColoredParts(parts) {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    part.nonIdx = g;
    const count = g.getAttribute('position').count;
    totalVerts += count;
    totalIdx += count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const sway = new Float32Array(totalVerts);

  let vOffset = 0;
  for (const part of parts) {
    const g = part.nonIdx;
    const pAttr = g.getAttribute('position');
    const nAttr = g.getAttribute('normal');
    const c = part.color;
    const sAmt = part.sway || 0;
    const n = pAttr.count;

    for (let i = 0; i < n; i++) {
      const dst = vOffset + i;
      pos[dst * 3] = pAttr.getX(i);
      pos[dst * 3 + 1] = pAttr.getY(i);
      pos[dst * 3 + 2] = pAttr.getZ(i);

      norm[dst * 3] = nAttr.getX(i);
      norm[dst * 3 + 1] = nAttr.getY(i);
      norm[dst * 3 + 2] = nAttr.getZ(i);

      col[dst * 3] = c[0];
      col[dst * 3 + 1] = c[1];
      col[dst * 3 + 2] = c[2];

      sway[dst] = sAmt * Math.max(0, pAttr.getY(i));
    }
    vOffset += n;
    if (part.nonIdx !== part.geo) part.nonIdx.dispose();
    part.geo.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  out.setAttribute('aSway', new THREE.BufferAttribute(sway, 1));
  return out;
}

function createFloraMaterial(skyUniforms, windStrength = 0.08, maxViewDist = 360) {
  return new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      attribute vec3 aColor;
      attribute float aSway;

      uniform float uTime;
      uniform float uWindSpeed;
      uniform float uWindFactor;
      uniform float uMaxDist;

      varying vec3 vColor;
      varying vec3 vNormal;
      varying float vCamDist;
      varying float vWorldY;
      varying vec3 vViewRay;

      void main() {
        vec3 instPos = instanceMatrix[3].xyz;
        vec3 localPos = position;

        // Gentle organic wind sway proportional to height above base
        float phase = instPos.x * 0.17 + instPos.z * 0.23 + uTime * (1.2 + uWindSpeed * 0.14);
        float gust = sin(phase) * 0.65 + cos(phase * 1.7 + instPos.x * 0.07) * 0.35;
        localPos.x += gust * aSway * uWindFactor;
        localPos.z += cos(phase * 0.9) * aSway * uWindFactor * 0.7;

        vec4 wp = modelMatrix * instanceMatrix * vec4(localPos, 1.0);
        vWorldY = wp.y;
        vNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vViewRay = normalize(wp.xyz - cameraPosition);

        // Subtle per-instance warmth/coolness variation from position hash
        float tintHash = fract(sin(dot(instPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
        vColor = aColor * (0.86 + 0.28 * tintHash);

        vec4 mvPos = viewMatrix * wp;
        vCamDist = length(mvPos.xyz);

        // Graceful distance shrink so instances never pop sharply at chunk edge
        float distScale = 1.0 - smoothstep(uMaxDist * 0.78, uMaxDist, vCamDist);
        if (distScale <= 0.001) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          return;
        }
        vec4 scaledWp = modelMatrix * instanceMatrix * vec4(localPos * distScale, 1.0);
        gl_Position = projectionMatrix * viewMatrix * scaledWp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uDayFactor;
      uniform float uUnderwater;
      uniform float uFogDensity;

      varying vec3 vColor;
      varying vec3 vNormal;
      varying float vCamDist;
      varying float vWorldY;
      varying vec3 vViewRay;

      void main() {
        vec3 N = normalize(vNormal);
        vec3 L = normalize(uSunDir);
        float sunVis = smoothstep(-0.08, 0.14, L.y);
        float wrapNdotL = clamp((dot(N, L) + 0.38) / 1.38, 0.0, 1.0);
        vec3 amb = mix(vec3(0.09, 0.14, 0.24), vec3(0.36, 0.46, 0.54), uDayFactor);
        float sss = pow(max(dot(normalize(vViewRay), L), 0.0), 3.0) * 0.22 * sunVis;
        vec3 lit = vColor * (amb + uSunColor * (wrapNdotL * 0.92 * sunVis + sss));

        float fogAmt = 1.0 - exp(-vCamDist * uFogDensity);
        if (uUnderwater > 0.01 || vWorldY < 0.0) {
          fogAmt = max(fogAmt, (1.0 - exp(-vCamDist * 0.016)) * max(uUnderwater, step(vWorldY, -0.2) * 0.7));
        }
        vec3 finalCol = mix(lit, uFogColor, clamp(fogAmt, 0.0, 1.0));
        gl_FragColor = vec4(finalCol, 1.0);
      }
    `,
    uniforms: {
      uTime: skyUniforms.uTime,
      uSunDir: skyUniforms.uSunDir,
      uSunColor: skyUniforms.uSunColor,
      uFogColor: skyUniforms.uFogColor,
      uUnderwater: skyUniforms.uUnderwater,
      uWindSpeed: { value: 6.0 },
      uWindFactor: { value: windStrength },
      uMaxDist: { value: maxViewDist },
      uDayFactor: { value: 1.0 },
      uFogDensity: { value: 0.00024 },
    },
    side: THREE.DoubleSide,
  });
}

function buildConiferGeometry(foliageRgb) {
  const trunk = new THREE.CylinderGeometry(0.16, 0.30, 3.2, 6);
  trunk.translate(0, 1.6, 0);

  const c1 = new THREE.ConeGeometry(2.1, 4.2, 7);
  c1.translate(0, 4.2, 0);

  const c2 = new THREE.ConeGeometry(1.65, 3.6, 7);
  c2.translate(0, 6.2, 0);

  const c3 = new THREE.ConeGeometry(1.05, 2.8, 7);
  c3.translate(0, 8.0, 0);

  return mergeColoredParts([
    { geo: trunk, color: [0.34, 0.24, 0.16], sway: 0.02 },
    { geo: c1, color: [foliageRgb[0] * 0.85, foliageRgb[1] * 0.9, foliageRgb[2] * 0.85], sway: 0.06 },
    { geo: c2, color: foliageRgb, sway: 0.09 },
    { geo: c3, color: [foliageRgb[0] * 1.12, foliageRgb[1] * 1.15, foliageRgb[2] * 1.08], sway: 0.12 },
  ]);
}

function buildBroadleafGeometry(foliageRgb, blossomRgb, isBlossomPalette) {
  const trunk = new THREE.CylinderGeometry(0.18, 0.34, 3.4, 6);
  trunk.translate(0, 1.7, 0);

  const crownMain = new THREE.DodecahedronGeometry(2.05, 1);
  crownMain.scale(1.15, 0.85, 1.15);
  crownMain.translate(0, 4.5, 0);

  const crownLeft = new THREE.DodecahedronGeometry(1.45, 1);
  crownLeft.translate(-1.35, 3.9, 0.65);

  const crownRight = new THREE.DodecahedronGeometry(1.35, 1);
  crownRight.translate(1.25, 4.1, -0.75);

  const colA = isBlossomPalette ? blossomRgb : foliageRgb;
  const colB = isBlossomPalette
    ? [blossomRgb[0] * 0.92, blossomRgb[1] * 0.92, blossomRgb[2] * 0.96]
    : [foliageRgb[0] * 1.15, foliageRgb[1] * 1.12, foliageRgb[2] * 0.95];

  return mergeColoredParts([
    { geo: trunk, color: [0.36, 0.27, 0.20], sway: 0.02 },
    { geo: crownMain, color: colA, sway: 0.07 },
    { geo: crownLeft, color: colB, sway: 0.08 },
    { geo: crownRight, color: colA, sway: 0.08 },
  ]);
}

function buildRockGeometry(rockRgb) {
  const rock = new THREE.DodecahedronGeometry(1.0, 1);
  const pos = rock.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const bump = 0.84 + 0.28 * Math.sin(x * 3.1 + y * 2.7 + z * 4.3);
    pos.setXYZ(i, x * bump * 1.25, y * bump * 0.72, z * bump * 1.15);
  }
  rock.computeVertexNormals();
  return mergeColoredParts([{ geo: rock, color: rockRgb, sway: 0 }]);
}

function buildGrassGeometry(grassRgb, blossomRgb) {
  const b1 = new THREE.ConeGeometry(0.14, 0.85, 3);
  b1.translate(-0.14, 0.42, 0.05);
  b1.rotateZ(0.12);

  const b2 = new THREE.ConeGeometry(0.13, 0.95, 3);
  b2.translate(0.12, 0.46, -0.08);
  b2.rotateZ(-0.14);

  const b3 = new THREE.ConeGeometry(0.12, 0.72, 3);
  b3.translate(0.0, 0.36, 0.14);
  b3.rotateX(0.15);

  const flower = new THREE.OctahedronGeometry(0.11, 0);
  flower.translate(0.12, 0.88, -0.08);

  return mergeColoredParts([
    { geo: b1, color: grassRgb, sway: 0.45 },
    { geo: b2, color: [grassRgb[0] * 1.15, grassRgb[1] * 1.15, grassRgb[2] * 1.05], sway: 0.52 },
    { geo: b3, color: grassRgb, sway: 0.42 },
    { geo: flower, color: blossomRgb, sway: 0.58 },
  ]);
}

function buildCoralKelpGeometry(blossomRgb) {
  const stem1 = new THREE.CylinderGeometry(0.06, 0.12, 2.8, 5);
  stem1.translate(-0.2, 1.4, 0.1);
  const stem2 = new THREE.CylinderGeometry(0.05, 0.10, 2.1, 5);
  stem2.translate(0.25, 1.05, -0.15);
  const fan = new THREE.DodecahedronGeometry(0.65, 0);
  fan.scale(1.3, 0.55, 0.65);
  fan.translate(0.0, 0.55, 0.0);

  return mergeColoredParts([
    { geo: stem1, color: [0.14, 0.56, 0.36], sway: 0.32 },
    { geo: stem2, color: [0.18, 0.64, 0.42], sway: 0.36 },
    { geo: fan, color: [blossomRgb[0] * 0.95, blossomRgb[1] * 0.65, blossomRgb[2] * 0.72], sway: 0.06 },
  ]);
}

export function createFloraSystem(world, worldRoot, skyUniforms, spawn = { x: 0, z: 0 }) {
  const { genome } = world;
  const p = genome.palette;
  const isBlossom = p.id === 'sakura-dawn' || p.id === 'solstice-gold';

  const treeMat = createFloraMaterial(skyUniforms, 0.055, 360);
  const rockMat = createFloraMaterial(skyUniforms, 0.0, 360);
  const grassMat = createFloraMaterial(skyUniforms, 0.35, 145);
  const coralMat = createFloraMaterial(skyUniforms, 0.25, 220);

  const MAX_CONIFERS = 900;
  const MAX_BROADLEAF = 700;
  const MAX_ROCKS = 520;
  const MAX_GRASS = 2200;
  const MAX_CORAL = 650;

  const coniferGeo = buildConiferGeometry(p.foliageTint);
  const broadleafGeo = buildBroadleafGeometry(p.foliageTint, p.blossomTint, isBlossom);
  const rockGeo = buildRockGeometry(p.rockColor);
  const grassGeo = buildGrassGeometry(p.meadowColor, p.blossomTint);
  const coralGeo = buildCoralKelpGeometry(p.blossomTint);

  const coniferMesh = new THREE.InstancedMesh(coniferGeo, treeMat, MAX_CONIFERS);
  const broadleafMesh = new THREE.InstancedMesh(broadleafGeo, treeMat, MAX_BROADLEAF);
  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, MAX_ROCKS);
  const grassMesh = new THREE.InstancedMesh(grassGeo, grassMat, MAX_GRASS);
  const coralMesh = new THREE.InstancedMesh(coralGeo, coralMat, MAX_CORAL);

  for (const m of [coniferMesh, broadleafMesh, rockMesh, grassMesh, coralMesh]) {
    m.frustumCulled = false;
    m.count = 0;
    worldRoot.add(m);
  }

  const chunkFloraCache = new Map();
  const normTmp = { x: 0, y: 1, z: 0 };
  const dummy = new THREE.Object3D();

  function getChunkFlora(key) {
    const existing = chunkFloraCache.get(key);
    if (existing) return existing;

    const [cx, cz] = key.split(',').map(Number);
    const rng = createPRNG(hashSeed(`${genome.seed}:flora:${cx}:${cz}`));
    const baseX = cx * 60;
    const baseZ = cz * 60;

    const conifers = [];
    const broadleaf = [];
    const rocks = [];
    const grass = [];
    const coral = [];

    const treeAttempts = Math.round(14 * genome.floraDensity);
    for (let i = 0; i < treeAttempts; i++) {
      const wx = baseX + rng.range(2, 58);
      const wz = baseZ + rng.range(2, 58);
      if (Math.hypot(wx - spawn.x, wz - spawn.z) < 22) continue;
      const y = world.getTerrainHeight(wx, wz);
      const n = world.getTerrainNormal(wx, wz, 1.0, normTmp);
      if (y < genome.beachWidth + 0.8 || y > genome.snowLine * 0.88 || n.y < 0.78) continue;

      const scale = rng.range(0.75, 1.48);
      const rotY = rng.range(0, Math.PI * 2);
      const clim = world.getClimate(wx, wz);
      if (y > genome.snowLine * 0.45 || clim.temperature < 0.48 || rng.chance(0.55)) {
        conifers.push({ x: wx, y: y - 0.15, z: wz, s: scale, ry: rotY });
      } else {
        broadleaf.push({ x: wx, y: y - 0.15, z: wz, s: scale, ry: rotY });
      }
    }

    const rockAttempts = 7;
    for (let i = 0; i < rockAttempts; i++) {
      const wx = baseX + rng.range(2, 58);
      const wz = baseZ + rng.range(2, 58);
      if (Math.hypot(wx - spawn.x, wz - spawn.z) < 12) continue;
      const y = world.getTerrainHeight(wx, wz);
      if (y < -12 || y > genome.snowLine + 60) continue;
      rocks.push({
        x: wx,
        y: y - 0.25,
        z: wz,
        s: rng.range(0.7, 2.4),
        ry: rng.range(0, Math.PI * 2),
        rx: rng.range(-0.2, 0.2),
      });
    }

    const grassAttempts = Math.round(28 * genome.floraDensity);
    for (let i = 0; i < grassAttempts; i++) {
      const wx = baseX + rng.range(1, 59);
      const wz = baseZ + rng.range(1, 59);
      const y = world.getTerrainHeight(wx, wz);
      const n = world.getTerrainNormal(wx, wz, 1.0, normTmp);
      if (y < genome.beachWidth * 0.9 || y > genome.snowLine * 0.72 || n.y < 0.82) continue;
      grass.push({
        x: wx,
        y: y - 0.05,
        z: wz,
        s: rng.range(0.75, 1.45),
        ry: rng.range(0, Math.PI * 2),
      });
    }

    const coralAttempts = 9;
    for (let i = 0; i < coralAttempts; i++) {
      const wx = baseX + rng.range(2, 58);
      const wz = baseZ + rng.range(2, 58);
      const y = world.getTerrainHeight(wx, wz);
      if (y > -1.3 || y < -24.0) continue;
      coral.push({
        x: wx,
        y: y - 0.1,
        z: wz,
        s: rng.range(0.7, 1.4),
        ry: rng.range(0, Math.PI * 2),
      });
    }

    if (chunkFloraCache.size > 300) {
      const firstKey = chunkFloraCache.keys().next().value;
      chunkFloraCache.delete(firstKey);
    }
    const entry = { conifers, broadleaf, rocks, grass, coral };
    chunkFloraCache.set(key, entry);
    return entry;
  }

  let lastSignature = '';
  let lastOriginX = 0;
  let lastOriginZ = 0;

  function rebuildInstances(ring0Keys, originX, originZ) {
    let cIdx = 0;
    let bIdx = 0;
    let rIdx = 0;
    let gIdx = 0;
    let kIdx = 0;

    for (const key of ring0Keys) {
      const f = getChunkFlora(key);
      for (const item of f.conifers) {
        if (cIdx >= MAX_CONIFERS) break;
        dummy.position.set(item.x - originX, item.y, item.z - originZ);
        dummy.rotation.set(0, item.ry, 0);
        dummy.scale.setScalar(item.s);
        dummy.updateMatrix();
        coniferMesh.setMatrixAt(cIdx++, dummy.matrix);
      }
      for (const item of f.broadleaf) {
        if (bIdx >= MAX_BROADLEAF) break;
        dummy.position.set(item.x - originX, item.y, item.z - originZ);
        dummy.rotation.set(0, item.ry, 0);
        dummy.scale.setScalar(item.s);
        dummy.updateMatrix();
        broadleafMesh.setMatrixAt(bIdx++, dummy.matrix);
      }
      for (const item of f.rocks) {
        if (rIdx >= MAX_ROCKS) break;
        dummy.position.set(item.x - originX, item.y, item.z - originZ);
        dummy.rotation.set(item.rx, item.ry, 0);
        dummy.scale.setScalar(item.s);
        dummy.updateMatrix();
        rockMesh.setMatrixAt(rIdx++, dummy.matrix);
      }
      for (const item of f.grass) {
        if (gIdx >= MAX_GRASS) break;
        dummy.position.set(item.x - originX, item.y, item.z - originZ);
        dummy.rotation.set(0, item.ry, 0);
        dummy.scale.setScalar(item.s);
        dummy.updateMatrix();
        grassMesh.setMatrixAt(gIdx++, dummy.matrix);
      }
      for (const item of f.coral) {
        if (kIdx >= MAX_CORAL) break;
        dummy.position.set(item.x - originX, item.y, item.z - originZ);
        dummy.rotation.set(0, item.ry, 0);
        dummy.scale.setScalar(item.s);
        dummy.updateMatrix();
        coralMesh.setMatrixAt(kIdx++, dummy.matrix);
      }
    }

    coniferMesh.count = cIdx;
    broadleafMesh.count = bIdx;
    rockMesh.count = rIdx;
    grassMesh.count = gIdx;
    coralMesh.count = kIdx;

    coniferMesh.instanceMatrix.needsUpdate = true;
    broadleafMesh.instanceMatrix.needsUpdate = true;
    rockMesh.instanceMatrix.needsUpdate = true;
    grassMesh.instanceMatrix.needsUpdate = true;
    coralMesh.instanceMatrix.needsUpdate = true;
  }

  function update(ring0Keys, originX, originZ, skyInfo) {
    for (const m of [treeMat, rockMat, grassMat, coralMat]) {
      m.uniforms.uDayFactor.value = skyInfo.dayFactor;
      m.uniforms.uWindSpeed.value = genome.windBaseSpeed;
      m.uniforms.uFogDensity.value = 0.00024 + (1.0 - skyInfo.dayFactor) * 0.00009;
    }

    const sig = ring0Keys.join('|');
    if (sig !== lastSignature || originX !== lastOriginX || originZ !== lastOriginZ) {
      lastSignature = sig;
      lastOriginX = originX;
      lastOriginZ = originZ;
      rebuildInstances(ring0Keys, originX, originZ);
    }
  }

  function dispose() {
    for (const m of [coniferMesh, broadleafMesh, rockMesh, grassMesh, coralMesh]) {
      worldRoot.remove(m);
      m.geometry.dispose();
    }
    treeMat.dispose();
    rockMat.dispose();
    grassMat.dispose();
    coralMat.dispose();
  }

  return { update, dispose };
}
