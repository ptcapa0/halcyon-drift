import './style.css';
import * as THREE from 'three';
import { generateWorldCode } from './engine/prng.js';
import { createWorld } from './engine/worldGen.js';
import { createLandmarkSystem, findScenicSpawn } from './engine/landmarks.js';
import { PhysicsEngine } from './engine/physics.js';
import { WorldRenderer } from './world/renderer.js';
import { createSkySystem } from './world/sky.js';
import { createTerrainSystem } from './world/terrain.js';
import { createWaterSystem } from './world/water.js';
import { createFloraSystem } from './world/flora.js';
import { createWildlifeSystem } from './world/wildlife.js';
import { createBeaconSystem } from './world/beacons.js';
import { Soundscape } from './audio/soundscape.js';
import { createControls } from './ui/controls.js';
import { createHUD } from './ui/hud.js';

const canvas = document.getElementById('world-canvas');
const renderer = new WorldRenderer(canvas);
const hud = createHUD();

let activeSession = null;
let soundscape = null;
let wakeLock = null;
let enteredWorld = false;

async function requestWakeLock() {
  if (typeof navigator !== 'undefined' && 'wakeLock' in navigator && !wakeLock) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch {
      // Ignore unsupported environments
    }
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
  }
}

function buildWorldSession(seedCode) {
  if (activeSession) {
    activeSession.dispose();
  }

  const world = createWorld(seedCode);
  const landmarks = createLandmarkSystem(world);
  const spawn = findScenicSpawn(world);
  const physics = new PhysicsEngine(world, landmarks, spawn);

  // Align floating origin cleanly to spawn chunk
  renderer.originX = Math.round(spawn.x / 60) * 60;
  renderer.originZ = Math.round(spawn.z / 60) * 60;

  const sky = createSkySystem(world, renderer.scene);
  const terrain = createTerrainSystem(world, renderer.worldRoot, sky.uniforms);
  const water = createWaterSystem(world, renderer.worldRoot, sky.uniforms);
  const flora = createFloraSystem(world, renderer.worldRoot, sky.uniforms, spawn);
  const wildlife = createWildlifeSystem(world, landmarks, renderer.worldRoot, sky.uniforms);
  const beacons = createBeaconSystem(landmarks, renderer.worldRoot);

  if (!soundscape) {
    soundscape = new Soundscape(world);
  } else {
    soundscape.setWorld(world);
  }

  // Pre-warm all initial LOD terrain chunks & water heightmap before first frame
  const initialSky = sky.update(0, { x: spawn.x, y: spawn.y + 1.68, z: spawn.z }, renderer.originX, renderer.originZ, 0, 0);
  terrain.update(spawn.x, spawn.z, renderer.originX, renderer.originZ, initialSky, 0, true);
  water.update({ x: spawn.x, y: spawn.y + 1.68, z: spawn.z }, renderer.originX, renderer.originZ, initialSky, 0);
  flora.update(terrain.getActiveRing0Keys(), renderer.originX, renderer.originZ, initialSky);

  hud.setWorldInfo(world.genome);
  if (enteredWorld) {
    hud.showWhisper(`${world.genome.seedCode} · ${world.genome.palette.name} · ${world.genome.archetype.name}`, 3600);
  }

  activeSession = {
    world,
    landmarks,
    physics,
    sky,
    terrain,
    water,
    flora,
    wildlife,
    beacons,
    dispose() {
      sky.dispose();
      terrain.dispose();
      water.dispose();
      flora.dispose();
      wildlife.dispose();
      beacons.dispose();
    },
  };

  return activeSession;
}

const initialSeed = new URLSearchParams(window.location.search).get('seed') || generateWorldCode();
buildWorldSession(initialSeed);

function startNewRandomWorld() {
  const code = generateWorldCode();
  controls.setSpeedRatio(0.28, 'walk');
  buildWorldSession(code);
}

const controls = createControls({
  touchSurface: document.getElementById('touch-surface'),
  joystickRing: document.getElementById('joystick-ring'),
  joystickKnob: document.getElementById('joystick-knob'),
  speedRibbon: document.getElementById('speed-ribbon'),
  speedFill: document.getElementById('speed-fill'),
  speedThumb: document.getElementById('speed-thumb'),
  velocityBand: document.getElementById('velocity-band'),
  btnAscend: document.getElementById('btn-ascend'),
  btnDive: document.getElementById('btn-dive'),
  onFirstInteract: () => {
    soundscape?.unlock();
    requestWakeLock();
  },
  onNewWorld: startNewRandomWorld,
  onCycleTime: () => activeSession?.sky.cycleTimeOfDay(),
  onToggleZen: () => hud.toggleZen(),
  onToggleFly: () => {
    if (!activeSession) return;
    const p = activeSession.physics;
    p.setMode(p.mode === 'fly' ? 'walk' : 'fly');
  },
});

// UI Button wiring
document.getElementById('btn-enter').addEventListener('click', () => {
  enteredWorld = true;
  soundscape?.unlock();
  hud.setAudioMuted(soundscape?.muted || false);
  hud.hideWelcome();
  requestWakeLock();
  const g = activeSession.world.genome;
  hud.showWhisper(`${g.palette.name} · ${g.archetype.name}`, 3200);
});

document.getElementById('btn-reroll').addEventListener('click', () => {
  soundscape?.unlock();
  startNewRandomWorld();
});

document.getElementById('btn-new-world').addEventListener('click', () => {
  soundscape?.unlock();
  startNewRandomWorld();
});

document.getElementById('btn-time').addEventListener('click', () => {
  soundscape?.unlock();
  activeSession?.sky.cycleTimeOfDay();
});

document.getElementById('btn-gyro').addEventListener('click', async () => {
  soundscape?.unlock();
  const enabled = await controls.toggleGyro();
  hud.setGyroActive(enabled);
  hud.showWhisper(enabled ? 'Gyro Tilt Look Enabled' : 'Touch Look Active', 1800);
});

document.getElementById('btn-audio').addEventListener('click', () => {
  soundscape?.unlock();
  if (!soundscape) return;
  soundscape.setMuted(!soundscape.muted);
  hud.setAudioMuted(soundscape.muted);
});

document.getElementById('btn-zen').addEventListener('click', () => hud.setZenHidden(true));
document.getElementById('btn-zen-restore').addEventListener('click', () => hud.setZenHidden(false));

window.addEventListener('resize', () => renderer.resize());
window.addEventListener('orientationchange', () => setTimeout(() => renderer.resize(), 120));

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    soundscape?.suspend();
  } else {
    soundscape?.resume();
    requestWakeLock();
  }
});

let lastTime = performance.now();
const camWorldVec = new THREE.Vector3();

function animate(now) {
  requestAnimationFrame(animate);
  const frameDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  if (!activeSession) return;
  const { world, landmarks, physics, sky, terrain, water, flora, wildlife, beacons } = activeSession;

  renderer.updatePerformance(frameDt);

  const input = controls.sampleInput(frameDt, physics.mode);
  const events = physics.step(frameDt, input);
  const state = physics.getState();

  for (const ev of events) {
    if (ev.type === 'beaconChime') {
      hud.showWhisper(`✦ Resonance Found — ${ev.beacon.title}`, 3600);
    } else if (ev.type === 'sonicBloom') {
      hud.showWhisper(`Mach ${ev.mach.toFixed(2)} — Stratospheric Flow`, 2600);
    }
  }

  soundscape?.update(frameDt, state, events);
  renderer.rebaseIfNeeded(state.x, state.z);

  const waterAtCam = world.getWaterHeight(state.x, state.z, state.simTime);
  const underwaterAmount = THREE.MathUtils.clamp((waterAtCam - state.eyeY + 0.08) / 0.35, 0, 1);
  camWorldVec.set(state.x, state.eyeY, state.z);

  // Gentle idle camera orbit while welcome veil is visible
  const skyInfo = sky.update(
    state.simTime,
    camWorldVec,
    renderer.originX,
    renderer.originZ,
    underwaterAmount,
    frameDt
  );

  terrain.update(state.x, state.z, renderer.originX, renderer.originZ, skyInfo, state.speed, false);
  water.update(camWorldVec, renderer.originX, renderer.originZ, skyInfo, underwaterAmount);
  flora.update(terrain.getActiveRing0Keys(), renderer.originX, renderer.originZ, skyInfo);
  wildlife.update(state.simTime, state, renderer.originX, renderer.originZ, skyInfo, renderer.camera);
  beacons.update(state.simTime, state.x, state.z, renderer.originX, renderer.originZ);

  renderer.syncCamera(state, frameDt);
  renderer.render();

  hud.update(state, landmarks.getDiscoveredCount(), sky.getSunPhaseLabel());
}

// Deterministic verification & debug API
window.__HALCYON__ = {
  getState: () => activeSession ? {
    ...activeSession.physics.getState(),
    seedCode: activeSession.world.genome.seedCode,
    palette: activeSession.world.genome.palette.name,
    archetype: activeSession.world.genome.archetype.name,
    discovered: activeSession.landmarks.getDiscoveredCount(),
    dpr: renderer.currentDpr,
  } : null,
  newWorld: (seedCode) => {
    controls.setSpeedRatio(0.28, 'walk');
    return buildWorldSession(seedCode || generateWorldCode()).world.genome;
  },
  setMode: (mode) => activeSession?.physics.setMode(mode),
  setSpeedRatio: (r) => controls.setSpeedRatio(r, activeSession?.physics.mode || 'fly'),
  setSunPhase: (phase) => activeSession?.sky.setSunPhase(phase),
  setPose: (pose) => {
    if (!activeSession) return;
    activeSession.physics.setPose(pose);
    const s = activeSession.physics.getState();
    renderer.originX = Math.round(s.x / 60) * 60;
    renderer.originZ = Math.round(s.z / 60) * 60;
    const skyInfo = activeSession.sky.update(s.simTime, new THREE.Vector3(s.x, s.eyeY, s.z), renderer.originX, renderer.originZ, 0, 0);
    activeSession.terrain.update(s.x, s.z, renderer.originX, renderer.originZ, skyInfo, s.speed, true);
  },
  findOceanPoint: () => {
    if (!activeSession) return null;
    const w = activeSession.world;
    for (let r = 60; r <= 3000; r += 80) {
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const x = Math.cos(ang) * r;
        const z = Math.sin(ang) * r;
        const h = w.getTerrainHeight(x, z);
        if (h < -6.0 && h > -24.0) return { x, z, seabedY: h };
      }
    }
    return { x: 0, z: 0, seabedY: w.getTerrainHeight(0, 0) };
  },
};

registerServiceWorker();
requestAnimationFrame(animate);
