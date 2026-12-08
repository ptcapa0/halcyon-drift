import * as THREE from 'three';
import { createPRNG } from '../engine/prng.js';

function buildBirdGeometry() {
  // Sleek gull/eagle silhouette oriented with forward -Z, wings along X
  const vertices = new Float32Array([
    // Body center diamond
    0.0, 0.04, -0.55,   -0.12, 0.0, 0.0,   0.12, 0.0, 0.0,
    0.12, 0.0, 0.0,    -0.12, 0.0, 0.0,    0.0, 0.02, 0.55,
    // Left inner wing
    -0.12, 0.0, -0.15,  -0.75, 0.06, -0.05, -0.12, 0.0, 0.25,
    // Left outer wing
    -0.75, 0.06, -0.05, -1.45, 0.10, 0.22,  -0.12, 0.0, 0.25,
    // Right inner wing
    0.12, 0.0, -0.15,   0.12, 0.0, 0.25,    0.75, 0.06, -0.05,
    // Right outer wing
    0.75, 0.06, -0.05,  0.12, 0.0, 0.25,    1.45, 0.10, 0.22,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildFishGeometry() {
  const vertices = new Float32Array([
    // Streamlined diamond fish body + tail fin
    0.0, 0.0, -0.35,   0.0, 0.11, 0.0,    0.06, 0.0, 0.0,
    0.0, 0.0, -0.35,  -0.06, 0.0, 0.0,    0.0, 0.11, 0.0,
    0.0, 0.0, -0.35,   0.06, 0.0, 0.0,    0.0, -0.11, 0.0,
    0.0, 0.0, -0.35,   0.0, -0.11, 0.0,  -0.06, 0.0, 0.0,
    0.0, 0.11, 0.0,    0.0, 0.0, 0.35,    0.06, 0.0, 0.0,
    0.0, 0.11, 0.0,   -0.06, 0.0, 0.0,    0.0, 0.0, 0.35,
    0.0, -0.11, 0.0,   0.06, 0.0, 0.0,    0.0, 0.0, 0.35,
    0.0, -0.11, 0.0,   0.0, 0.0, 0.35,   -0.06, 0.0, 0.0,
    // Tail fin
    0.0, 0.0, 0.32,    0.0, 0.14, 0.52,   0.0, -0.14, 0.52,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

export function createWildlifeSystem(world, landmarks, worldRoot, skyUniforms) {
  const { genome } = world;
  const rng = createPRNG(genome.seed ^ 0x11aa33cc);

  // 1. Soaring bird flocks
  const BIRD_COUNT = 48;
  const birdGeo = buildBirdGeometry();
  const birdMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying float vCamDist;
      varying float vShade;
      void main() {
        vec3 instPos = instanceMatrix[3].xyz;
        float phase = fract(sin(dot(instPos.xz, vec2(12.98, 78.23))) * 43758.5) * 6.2831;
        vec3 p = position;
        float wingSpan = abs(p.x);
        float flap = sin(uTime * 5.2 + phase) * 0.32 * smoothstep(0.15, 1.3, wingSpan);
        p.y += flap;

        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vec4 mv = viewMatrix * wp;
        vCamDist = length(mv.xyz);
        vShade = 0.72 + 0.28 * clamp(p.y + 0.5, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uFogColor;
      uniform float uDayFactor;
      varying float vCamDist;
      varying float vShade;
      void main() {
        vec3 col = mix(vec3(0.18, 0.22, 0.28), vec3(0.96, 0.96, 0.94), uDayFactor) * vShade;
        float fogAmt = 1.0 - exp(-vCamDist * 0.0003);
        gl_FragColor = vec4(mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0)), 1.0);
      }
    `,
    uniforms: {
      uTime: skyUniforms.uTime,
      uFogColor: skyUniforms.uFogColor,
      uDayFactor: { value: 1.0 },
    },
    side: THREE.DoubleSide,
  });

  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
  birdMesh.frustumCulled = false;
  worldRoot.add(birdMesh);

  const birds = [];
  for (let i = 0; i < BIRD_COUNT; i++) {
    birds.push({
      flock: Math.floor(i / 8),
      offsetX: rng.range(-180, 180),
      offsetZ: rng.range(-180, 180),
      altOffset: rng.range(35, 145),
      orbitR: rng.range(45, 160),
      speed: rng.range(0.18, 0.34),
      phase: rng.range(0, Math.PI * 2),
      scale: rng.range(0.85, 1.45),
    });
  }

  // 2. Iridescent underwater fish schools
  const FISH_COUNT = 84;
  const fishGeo = buildFishGeometry();
  const fishMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      varying float vCamDist;
      varying float vTint;
      void main() {
        vec3 instPos = instanceMatrix[3].xyz;
        float phase = instPos.x * 0.4 + instPos.z * 0.3;
        vec3 p = position;
        p.x += sin(uTime * 8.5 + phase + p.z * 4.0) * 0.05 * smoothstep(-0.2, 0.45, p.z);
        vec4 mv = viewMatrix * modelMatrix * instanceMatrix * vec4(p, 1.0);
        vCamDist = length(mv.xyz);
        vTint = fract(sin(dot(instPos.xz, vec2(45.1, 91.7))) * 4375.5);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uFogColor;
      varying float vCamDist;
      varying float vTint;
      void main() {
        vec3 col = mix(vec3(0.24, 0.88, 0.86), vec3(0.98, 0.72, 0.36), vTint);
        float fogAmt = 1.0 - exp(-vCamDist * 0.022);
        gl_FragColor = vec4(mix(col, uFogColor, clamp(fogAmt, 0.0, 1.0)), 1.0);
      }
    `,
    uniforms: {
      uTime: skyUniforms.uTime,
      uFogColor: skyUniforms.uFogColor,
    },
    side: THREE.DoubleSide,
  });
  const fishMesh = new THREE.InstancedMesh(fishGeo, fishMat, FISH_COUNT);
  fishMesh.frustumCulled = false;
  worldRoot.add(fishMesh);

  const fishes = [];
  for (let i = 0; i < FISH_COUNT; i++) {
    fishes.push({
      school: Math.floor(i / 14),
      offsetX: rng.range(-70, 70),
      offsetZ: rng.range(-70, 70),
      depth: rng.range(1.6, 8.5),
      orbitR: rng.range(6, 20),
      speed: rng.range(0.55, 1.15),
      phase: rng.range(0, Math.PI * 2),
      scale: rng.range(0.75, 1.35),
    });
  }

  // 3. Serene floating pollen / blossom petals / twilight fireflies
  const MOTE_COUNT = 220;
  const motePositions = new Float32Array(MOTE_COUNT * 3);
  const moteSeeds = new Float32Array(MOTE_COUNT);
  for (let i = 0; i < MOTE_COUNT; i++) {
    motePositions[i * 3] = rng.range(-38, 38);
    motePositions[i * 3 + 1] = rng.range(-4, 16);
    motePositions[i * 3 + 2] = rng.range(-38, 38);
    moteSeeds[i] = rng.next();
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(moteSeeds, 1));
  const moteMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      attribute float aSeed;
      uniform float uTime;
      uniform float uAlpha;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        vec3 p = position;
        p.x = mod(p.x + uTime * (0.4 + aSeed * 0.6) + 38.0, 76.0) - 38.0;
        p.y += sin(uTime * 0.85 + aSeed * 19.0) * 1.6;
        p.z = mod(p.z + cos(uTime * 0.35 + aSeed * 11.0) * 2.5 + 38.0, 76.0) - 38.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp((2.5 + aSeed * 3.5) * (14.0 / max(1.0, -mv.z)), 1.5, 9.0);
        vAlpha = uAlpha * (0.45 + 0.55 * sin(uTime * 2.2 + aSeed * 31.0)) * (1.0 - smoothstep(8.0, 38.0, length(p)));
        vSeed = aSeed;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform vec3 uMoteColor;
      varying float vAlpha;
      varying float vSeed;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5 || vAlpha < 0.01) discard;
        float glow = 1.0 - smoothstep(0.05, 0.5, d);
        gl_FragColor = vec4(uMoteColor, glow * vAlpha * 0.85);
      }
    `,
    uniforms: {
      uTime: skyUniforms.uTime,
      uAlpha: { value: 1.0 },
      uMoteColor: { value: new THREE.Color(...genome.palette.blossomTint) },
    },
    transparent: true,
    depthWrite: false,
  });
  const motes = new THREE.Points(moteGeo, moteMat);
  motes.frustumCulled = false;
  worldRoot.add(motes);

  // 4. Translucent thermal updraft ribbons so pilots can spot and ride thermals
  const THERMAL_PARTICLES = 180;
  const tPos = new Float32Array(THERMAL_PARTICLES * 3);
  const tSeed = new Float32Array(THERMAL_PARTICLES);
  for (let i = 0; i < THERMAL_PARTICLES; i++) {
    tSeed[i] = i / THERMAL_PARTICLES;
  }
  const thermalGeo = new THREE.BufferGeometry();
  thermalGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3));
  thermalGeo.setAttribute('aSeed', new THREE.BufferAttribute(tSeed, 1));
  const thermalMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      precision highp float;
      attribute float aSeed;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float d = length(mv.xyz);
        gl_PointSize = clamp(6.0 * (40.0 / max(8.0, d)), 2.0, 10.0);
        vAlpha = smoothstep(14.0, 45.0, d) * (1.0 - smoothstep(450.0, 950.0, d)) * 0.45;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5 || vAlpha < 0.01) discard;
        gl_FragColor = vec4(0.92, 0.98, 1.0, (1.0 - smoothstep(0.1, 0.5, d)) * vAlpha);
      }
    `,
    uniforms: { uTime: skyUniforms.uTime },
    transparent: true,
    depthWrite: false,
  });
  const thermalPoints = new THREE.Points(thermalGeo, thermalMat);
  thermalPoints.frustumCulled = false;
  worldRoot.add(thermalPoints);

  // 5. High-velocity wind streaks + subtle Mach vapor ring around camera
  const STREAK_COUNT = 110;
  const streakGeo = new THREE.BufferGeometry();
  const streakPos = new Float32Array(STREAK_COUNT * 6); // 2 vertices per line
  const streakSeeds = [];
  for (let i = 0; i < STREAK_COUNT; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const radius = rng.range(2.8, 9.5);
    streakSeeds.push({
      rx: Math.cos(angle) * radius,
      ry: Math.sin(angle) * radius,
      z: rng.range(-26, 2),
      speedMul: rng.range(0.85, 1.25),
    });
  }
  streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPos, 3));
  const streakMat = new THREE.LineBasicMaterial({
    color: 0xeaf8ff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const windStreaks = new THREE.LineSegments(streakGeo, streakMat);
  windStreaks.frustumCulled = false;
  worldRoot.add(windStreaks);

  const dummy = new THREE.Object3D();

  function update(time, state, originX, originZ, skyInfo, camera) {
    birdMat.uniforms.uDayFactor.value = skyInfo.dayFactor;

    // Update birds orbiting near player
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i];
      const ang = time * b.speed + b.phase;
      const cx = state.x + b.offsetX;
      const cz = state.z + b.offsetZ;
      const wx = cx + Math.cos(ang) * b.orbitR;
      const wz = cz + Math.sin(ang) * b.orbitR;
      const groundY = Math.max(0, world.getTerrainHeight(wx, wz));
      const wy = groundY + b.altOffset + Math.sin(ang * 2.0) * 6.0;

      dummy.position.set(wx - originX, wy, wz - originZ);
      // Tangent heading along orbit (-sin, cos)
      const yaw = Math.atan2(Math.sin(ang), -Math.cos(ang));
      dummy.rotation.set(0, yaw, 0.18);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      birdMesh.setMatrixAt(i, dummy.matrix);
    }
    birdMesh.instanceMatrix.needsUpdate = true;

    // Update fish schooling underwater near player
    let visibleFish = 0;
    const isNearWater = state.y < 32;
    fishMesh.visible = isNearWater;
    if (isNearWater) {
      for (let i = 0; i < fishes.length; i++) {
        const f = fishes[i];
        const ang = time * f.speed + f.phase;
        const wx = state.x + f.offsetX + Math.cos(ang) * f.orbitR;
        const wz = state.z + f.offsetZ + Math.sin(ang) * f.orbitR;
        const gY = world.getTerrainHeight(wx, wz);
        if (gY > -1.5) continue;

        const wy = Math.max(gY + 0.7, -f.depth + Math.sin(ang * 3.0) * 0.4);
        if (wy > -0.6) continue;

        dummy.position.set(wx - originX, wy, wz - originZ);
        dummy.rotation.set(0, Math.atan2(Math.sin(ang), -Math.cos(ang)), 0);
        dummy.scale.setScalar(f.scale);
        dummy.updateMatrix();
        fishMesh.setMatrixAt(visibleFish++, dummy.matrix);
      }
      fishMesh.count = visibleFish;
      fishMesh.instanceMatrix.needsUpdate = true;
    }

    // Pollen & fireflies near land
    const aboveGround = state.y - world.getTerrainHeight(state.x, state.z);
    const moteAlpha = state.y > 0 && aboveGround < 40 ? Math.max(0, 1 - aboveGround / 40) : 0;
    motes.visible = moteAlpha > 0.02;
    if (motes.visible) {
      motes.position.set(state.x - originX, Math.max(1.5, state.y), state.z - originZ);
      moteMat.uniforms.uAlpha.value = moteAlpha;
    }

    // Thermal updraft swirling particles
    const nearby = landmarks.queryNearby(state.x, state.z, 900);
    const thermals = nearby.thermals;
    if (thermals.length > 0 && state.y > -5) {
      thermalPoints.visible = true;
      const arr = thermalGeo.getAttribute('position').array;
      const perThermal = Math.max(1, Math.floor(THERMAL_PARTICLES / thermals.length));
      let ptr = 0;
      for (let tIdx = 0; tIdx < thermals.length && ptr < THERMAL_PARTICLES; tIdx++) {
        const t = thermals[tIdx];
        const spanY = Math.max(60, t.topY - t.baseY);
        for (let k = 0; k < perThermal && ptr < THERMAL_PARTICLES; k++) {
          const frac = ((k / perThermal) + time * 0.045) % 1.0;
          const py = t.baseY + frac * spanY;
          const ang = frac * 18.0 * t.spin + time * 1.3 * t.spin + k * 0.7;
          const rad = t.radius * (0.45 + 0.45 * Math.sin(frac * Math.PI));
          arr[ptr * 3] = t.x + Math.cos(ang) * rad - originX;
          arr[ptr * 3 + 1] = py;
          arr[ptr * 3 + 2] = t.z + Math.sin(ang) * rad - originZ;
          ptr++;
        }
      }
      for (; ptr < THERMAL_PARTICLES; ptr++) {
        arr[ptr * 3 + 1] = -9999;
      }
      thermalGeo.getAttribute('position').needsUpdate = true;
    } else {
      thermalPoints.visible = false;
    }

    // High-speed POV slipstream streaks (> 55 m/s)
    const speedRatioVis = Math.max(0, Math.min(1, (state.speed - 50) / 350));
    if (speedRatioVis > 0.02 && state.mode === 'fly') {
      windStreaks.visible = true;
      streakMat.opacity = speedRatioVis * 0.45;
      windStreaks.position.copy(camera.position);
      windStreaks.quaternion.copy(camera.quaternion);
      const arr = streakGeo.getAttribute('position').array;
      const streakLen = 1.8 + speedRatioVis * 7.5;
      for (let i = 0; i < STREAK_COUNT; i++) {
        const s = streakSeeds[i];
        const z = ((s.z + time * (24 + speedRatioVis * 70) * s.speedMul) % 28) - 28;
        arr[i * 6] = s.rx;
        arr[i * 6 + 1] = s.ry;
        arr[i * 6 + 2] = z;
        arr[i * 6 + 3] = s.rx;
        arr[i * 6 + 4] = s.ry;
        arr[i * 6 + 5] = z - streakLen;
      }
      streakGeo.getAttribute('position').needsUpdate = true;
    } else {
      windStreaks.visible = false;
    }
  }

  function dispose() {
    worldRoot.remove(birdMesh);
    worldRoot.remove(fishMesh);
    worldRoot.remove(motes);
    worldRoot.remove(thermalPoints);
    worldRoot.remove(windStreaks);
    birdGeo.dispose(); birdMat.dispose();
    fishGeo.dispose(); fishMat.dispose();
    moteGeo.dispose(); moteMat.dispose();
    thermalGeo.dispose(); thermalMat.dispose();
    streakGeo.dispose(); streakMat.dispose();
  }

  return { update, dispose };
}
