import * as THREE from 'three';
import { createPRNG } from '../engine/prng.js';

const SKY_VERT = /* glsl */ `
precision highp float;
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const SKY_FRAG = /* glsl */ `
precision highp float;

varying vec3 vWorldDir;

uniform vec3 uSunDir;
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uTime;
uniform float uSunElevation;
uniform float uAuroraStrength;
uniform float uCloudCoverage;
uniform float uCameraAlt;
uniform float uUnderwater;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.03 + vec2(11.3, 7.7);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float y = clamp(dir.y, -1.0, 1.0);

  // Day/golden/night blend factors from sun elevation
  float dayFactor = smoothstep(-0.08, 0.28, uSunElevation);
  float goldenFactor = exp(-pow((uSunElevation - 0.06) / 0.14, 2.0));
  float nightFactor = 1.0 - smoothstep(-0.18, 0.10, uSunElevation);
  float stratoFactor = smoothstep(700.0, 3800.0, uCameraAlt);

  vec3 zenithCol = mix(vec3(0.015, 0.03, 0.08), uSkyZenith, dayFactor);
  zenithCol = mix(zenithCol, vec3(0.01, 0.02, 0.06), stratoFactor * 0.78);

  vec3 horizonCol = mix(vec3(0.04, 0.08, 0.16), uSkyHorizon, dayFactor);
  horizonCol = mix(horizonCol, vec3(0.98, 0.56, 0.34), goldenFactor * 0.48);

  float hMix = pow(1.0 - clamp(max(y, 0.0), 0.0, 1.0), 2.3);
  vec3 col = mix(zenithCol, horizonCol, hMix);

  // Below horizon subtle reflection gradient
  if (y < 0.0) {
    col = mix(horizonCol, horizonCol * 0.55, clamp(-y * 3.0, 0.0, 1.0));
  }

  // Sun disc + warm Mie scattering halo
  float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
  float sunVisible = smoothstep(-0.12, 0.02, uSunDir.y);
  float mieGlow = pow(sunCos, 6.0) * 0.35 + pow(sunCos, 42.0) * 0.55;
  float sunDisc = smoothstep(0.99935, 0.99978, sunCos) * 2.2;
  vec3 sunTint = mix(uSunColor, vec3(1.0, 0.58, 0.28), goldenFactor * 0.65);
  col += sunTint * (mieGlow + sunDisc) * sunVisible;

  // Crisp twilight / stratosphere stars (strictly suppressed in sunlit daytime sky)
  float starMask = clamp(nightFactor * 0.95 + stratoFactor * 0.80, 0.0, 1.0) * smoothstep(0.04, 0.32, y);
  if ((nightFactor > 0.05 || stratoFactor > 0.05) && starMask > 0.02) {
    vec2 starUv = dir.xz / (abs(dir.y) + 0.35) * 190.0;
    vec2 cell = floor(starUv);
    vec2 f = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.965) {
      float d = length(f);
      float twinkle = 0.7 + 0.3 * sin(uTime * (2.0 + rnd * 5.0) + rnd * 40.0);
      float star = (1.0 - smoothstep(0.02, 0.22, d)) * twinkle * (rnd - 0.965) * 28.0;
      col += vec3(0.86, 0.93, 1.0) * star * starMask;
    }
  }

  // Shimmering Aurora curtains at dusk/night or aurora worlds
  float auroraVis = clamp(uAuroraStrength * (0.22 + nightFactor * 0.95), 0.0, 1.1)
    * smoothstep(0.03, 0.22, y)
    * (1.0 - smoothstep(0.22, 0.85, y));
  if (auroraVis > 0.01) {
    vec2 aUv = dir.xz / (y + 0.24) * 1.4;
    float wave = fbm(aUv + vec2(uTime * 0.018, -uTime * 0.012));
    float curtain = smoothstep(0.46, 0.78, wave);
    float band = sin(aUv.x * 4.5 + uTime * 0.18 + wave * 4.0) * 0.5 + 0.5;
    vec3 aCol = mix(vec3(0.12, 0.92, 0.66), vec3(0.26, 0.65, 0.98), band);
    col += aCol * curtain * auroraVis * 0.72;
  }

  // Sunlit upper cumulus cloud deck with silver-lining backlit rim
  if (y > 0.015) {
    vec2 cloudUv = dir.xz / (y + 0.14) * 1.85 + vec2(uTime * 0.008, uTime * 0.004);
    float cNoise = fbm(cloudUv);
    float cDetail = fbm(cloudUv * 2.6 - vec2(uTime * 0.011, 0.0));
    float cDensity = smoothstep(1.0 - uCloudCoverage * 0.75, 0.88, cNoise * 0.78 + cDetail * 0.28);
    float horizonFade = smoothstep(0.015, 0.20, y);
    float silverLining = pow(sunCos, 4.0) * (1.0 - cDensity * 0.5) * 0.45 * sunVisible;
    float cloudLit = 0.62 + 0.38 * pow(sunCos, 2.0);
    vec3 cloudBase = mix(vec3(0.18, 0.24, 0.34), vec3(1.0, 0.99, 0.97), dayFactor);
    cloudBase = mix(cloudBase, vec3(1.0, 0.78, 0.58), goldenFactor * 0.52);
    col = mix(col, cloudBase * cloudLit + sunTint * silverLining, cDensity * horizonFade * 0.80);
  }

  // Smooth underwater immersion tint when submerged
  if (uUnderwater > 0.001) {
    vec3 uwCol = mix(vec3(0.02, 0.18, 0.28), vec3(0.08, 0.46, 0.54), smoothstep(-0.3, 0.9, y));
    col = mix(col, uwCol, clamp(uUnderwater, 0.0, 0.94));
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createSkySystem(world, scene) {
  const { genome } = world;
  const p = genome.palette;

  const uniforms = {
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.7).normalize() },
    uSkyZenith: { value: new THREE.Color(...p.skyZenith) },
    uSkyHorizon: { value: new THREE.Color(...p.skyHorizon) },
    uSunColor: { value: new THREE.Color(...p.sunColor) },
    uFogColor: { value: new THREE.Color(...p.fogColor) },
    uTime: { value: 0 },
    uSunElevation: { value: 0.4 },
    uAuroraStrength: { value: p.auroraStrength },
    uCloudCoverage: { value: genome.cloudCoverage },
    uCameraAlt: { value: 20 },
    uUnderwater: { value: 0 },
  };

  const skyGeo = new THREE.SphereGeometry(12500, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.renderOrder = -10;
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Passable 3D Cloud Puffs in the sky deck
  const CLOUD_COUNT = 120;
  const puffGeo = new THREE.IcosahedronGeometry(1.0, 2);
  const puffMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      uniform vec3 uSunDir;
      varying float vFade;
      varying float vLit;
      varying float vEdge;
      void main() {
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        float dist = length(mvPos.xyz);
        vFade = smoothstep(18.0, 90.0, dist) * (1.0 - smoothstep(1600.0, 3200.0, dist));
        vec3 nWorld = normalize(mat3(instanceMatrix) * normal);
        vec3 nView = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vec3 viewDir = normalize(-mvPos.xyz);
        vEdge = pow(clamp(abs(dot(nView, viewDir)), 0.0, 1.0), 1.75);
        vLit = 0.72 + 0.28 * clamp(dot(nWorld, normalize(uSunDir)) * 0.5 + 0.5, 0.0, 1.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uCloudTint;
      varying float vFade;
      varying float vLit;
      varying float vEdge;
      void main() {
        float alpha = vFade * vEdge * 0.52;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uCloudTint * vLit, alpha);
      }
    `,
    uniforms: {
      uTime: uniforms.uTime,
      uSunDir: uniforms.uSunDir,
      uCloudTint: { value: new THREE.Color(1, 1, 1) },
    },
    transparent: true,
    depthWrite: false,
  });

  const clouds = new THREE.InstancedMesh(puffGeo, puffMat, CLOUD_COUNT);
  clouds.frustumCulled = false;
  scene.add(clouds);

  const rng = createPRNG(genome.seed ^ 0x55aaff11);
  const cloudSeeds = [];
  const clusterCount = Math.floor(CLOUD_COUNT / 3);
  for (let c = 0; c < clusterCount; c++) {
    const cx = rng.range(-2600, 2600);
    const cz = rng.range(-2600, 2600);
    const cy = genome.cloudAltitude + rng.range(-45, 95);
    const baseScale = rng.range(36, 95);
    for (let k = 0; k < 3; k++) {
      cloudSeeds.push({
        x: cx + rng.range(-baseScale * 0.7, baseScale * 0.7),
        y: cy + rng.range(-10, 16),
        z: cz + rng.range(-baseScale * 0.7, baseScale * 0.7),
        sx: baseScale * rng.range(0.85, 1.4),
        sy: baseScale * rng.range(0.32, 0.52),
        sz: baseScale * rng.range(0.75, 1.25),
        rotY: rng.range(0, Math.PI * 2),
      });
    }
  }

  let sunPhase = genome.initialSunPhase; // 0 = sunrise, 0.25 = noon, 0.5 = sunset, 0.75 = midnight
  const dummy = new THREE.Object3D();
  const dynamicFogColor = new THREE.Color();

  function cycleTimeOfDay() {
    sunPhase = (sunPhase + 0.17) % 1.0;
  }

  function setSunPhase(phase) {
    sunPhase = ((phase % 1.0) + 1.0) % 1.0;
  }

  function update(time, cameraWorldPos, originX, originZ, underwaterAmount, autoDriftDt = 0) {
    // Gentle celestial progression (~22 minutes full day-night arc)
    sunPhase = (sunPhase + autoDriftDt / 1320.0) % 1.0;

    const elevAngle = Math.sin(sunPhase * Math.PI * 2.0) * 0.92; // -0.92..+0.92 rad
    const az = genome.sunAzimuth + sunPhase * 0.6;
    const cosE = Math.cos(elevAngle);
    const sunX = Math.cos(az) * cosE;
    const sunY = Math.sin(elevAngle);
    const sunZ = Math.sin(az) * cosE;

    uniforms.uSunDir.value.set(sunX, sunY, sunZ).normalize();
    uniforms.uSunElevation.value = sunY;
    uniforms.uTime.value = time;
    uniforms.uCameraAlt.value = cameraWorldPos.y;
    uniforms.uUnderwater.value = underwaterAmount;

    // Keep sky dome centered on camera in render-space
    skyMesh.position.set(
      cameraWorldPos.x - originX,
      cameraWorldPos.y,
      cameraWorldPos.z - originZ
    );

    const dayFactor = THREE.MathUtils.smoothstep(sunY, -0.08, 0.28);
    const goldenFactor = Math.exp(-Math.pow((sunY - 0.06) / 0.14, 2.0));

    dynamicFogColor.setRGB(p.fogColor[0], p.fogColor[1], p.fogColor[2]);
    const nightFog = new THREE.Color(0.03, 0.07, 0.14);
    const goldFog = new THREE.Color(0.95, 0.66, 0.45);
    dynamicFogColor.lerp(nightFog, 1.0 - dayFactor);
    dynamicFogColor.lerp(goldFog, goldenFactor * 0.42);
    if (underwaterAmount > 0.01) {
      dynamicFogColor.lerp(new THREE.Color(0.04, 0.28, 0.38), underwaterAmount * 0.9);
    }
    uniforms.uFogColor.value.copy(dynamicFogColor);

    puffMat.uniforms.uCloudTint.value
      .setRGB(0.20, 0.26, 0.36)
      .lerp(new THREE.Color(1.0, 0.98, 0.96), dayFactor)
      .lerp(new THREE.Color(1.0, 0.78, 0.56), goldenFactor * 0.5);

    // Wrap 3D cloud puffs seamlessly around player in 5.2km torus
    const span = 5200;
    const half = span * 0.5;
    const driftX = time * genome.windDirX * genome.windBaseSpeed * 0.45;
    const driftZ = time * genome.windDirZ * genome.windBaseSpeed * 0.45;

    for (let i = 0; i < cloudSeeds.length; i++) {
      const c = cloudSeeds[i];
      let wx = c.x + driftX;
      let wz = c.z + driftZ;
      wx = cameraWorldPos.x + ((((wx - cameraWorldPos.x + half) % span) + span) % span) - half;
      wz = cameraWorldPos.z + ((((wz - cameraWorldPos.z + half) % span) + span) % span) - half;

      dummy.position.set(wx - originX, c.y, wz - originZ);
      dummy.rotation.set(0, c.rotY, 0);
      dummy.scale.set(c.sx, c.sy, c.sz);
      dummy.updateMatrix();
      clouds.setMatrixAt(i, dummy.matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;

    return {
      sunDir: uniforms.uSunDir.value,
      sunElevation: sunY,
      sunPhase,
      fogColor: dynamicFogColor,
      dayFactor,
      goldenFactor,
    };
  }

  function getSunPhaseLabel() {
    if (sunPhase < 0.08 || sunPhase > 0.92) return 'Dawn';
    if (sunPhase < 0.38) return 'Daylight';
    if (sunPhase < 0.54) return 'Golden';
    if (sunPhase < 0.66) return 'Twilight';
    return 'Aurora';
  }

  function dispose() {
    skyGeo.dispose();
    skyMat.dispose();
    puffGeo.dispose();
    puffMat.dispose();
  }

  return {
    uniforms,
    update,
    cycleTimeOfDay,
    setSunPhase,
    getSunPhaseLabel,
    dispose,
  };
}
