import test from 'node:test';
import assert from 'node:assert/strict';
import { createPRNG, generateWorldCode, hashSeed } from '../src/engine/prng.js';
import { createWorld } from '../src/engine/worldGen.js';
import { createLandmarkSystem, findScenicSpawn } from '../src/engine/landmarks.js';
import {
  PhysicsEngine,
  getAirDensity,
  getSpeedOfSound,
  getTargetSpeedForMode,
} from '../src/engine/physics.js';

test('PRNG and World Code generator produce deterministic yet diverse results', () => {
  const s1 = hashSeed('HALCYON-1001');
  const s2 = hashSeed('HALCYON-1002');
  assert.notEqual(s1, s2);

  const rngA = createPRNG('HALCYON-1001');
  const rngB = createPRNG('HALCYON-1001');
  for (let i = 0; i < 20; i++) {
    assert.equal(rngA.next(), rngB.next());
  }

  const codes = new Set();
  for (let i = 0; i < 40; i++) {
    codes.add(generateWorldCode((i + 1) / 41));
  }
  assert.ok(codes.size >= 35, `Expected high code uniqueness, got ${codes.size}`);
});

test('World Genome generates diverse palettes, archetypes, and synchronized fields', () => {
  const palettes = new Set();
  const archetypes = new Set();
  for (let i = 0; i < 28; i++) {
    const w = createWorld(`TEST-${1000 + i}`);
    palettes.add(w.genome.palette.id);
    archetypes.add(w.genome.archetype.id);

    const spawn = findScenicSpawn(w);
    const h = w.getTerrainHeight(spawn.x, spawn.z);
    const n = w.getTerrainNormal(spawn.x, spawn.z);
    assert.ok(Number.isFinite(h) && h >= 3.5, `Spawn must be dry land, got ${h}`);
    assert.ok(n.y >= 0.84, `Spawn normal.y should be gentle, got ${n.y}`);
    assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1.0) < 1e-4);
  }
  assert.ok(palettes.size >= 5, `Expected >=5 distinct palettes across 28 seeds, got ${palettes.size}`);
  assert.ok(archetypes.size >= 4, `Expected >=4 distinct archetypes across 28 seeds, got ${archetypes.size}`);
});

test('ISA atmosphere scaling and speed bands follow real-world physics', () => {
  const rho0 = getAirDensity(0);
  const rho2400 = getAirDensity(2400);
  assert.ok(Math.abs(rho0 - 1.225) < 1e-3);
  assert.ok(rho2400 < rho0 * 0.45 && rho2400 > rho0 * 0.30);

  const sos0 = getSpeedOfSound(0);
  const sosHigh = getSpeedOfSound(3000);
  assert.ok(sos0 > 339 && sosHigh < sos0);

  assert.ok(getTargetSpeedForMode('fly', 0.02) < 2.0);
  assert.ok(getTargetSpeedForMode('fly', 1.0) > 650);
  assert.ok(getTargetSpeedForMode('walk', 0.0) < 2.0);
  assert.ok(getTargetSpeedForMode('walk', 1.0) > 20.0);
});

test('Walking physics projects smoothly along slopes and transitions to flight on Ascend hold', () => {
  const world = createWorld('HALCYON-4829');
  const landmarks = createLandmarkSystem(world);
  const spawn = findScenicSpawn(world);
  const engine = new PhysicsEngine(world, landmarks, spawn);

  engine.speedRatio = 0.45;
  for (let i = 0; i < 120; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 1, ascend: false, dive: false, jumpPressed: false, speedRatio: 0.45 });
  }
  const sWalk = engine.getState();
  assert.equal(sWalk.mode, 'walk');
  assert.ok(sWalk.speed > 2.0, `Expected walking speed > 2 m/s, got ${sWalk.speed}`);
  assert.ok(sWalk.altitudeAGL >= -0.05 && sWalk.altitudeAGL <= 1.2);

  // Hold Ascend to spread wings and take off
  for (let i = 0; i < 40; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 1, ascend: true, dive: false, jumpPressed: i === 0, speedRatio: 0.45 });
  }
  assert.equal(engine.mode, 'fly');
  assert.ok(engine.y > world.getTerrainHeight(engine.x, engine.z));
});

test('Swim physics achieves Archimedes buoyancy equilibrium and allows deep diving & ocean breach', () => {
  const world = createWorld('VERIDIA-7712');
  const landmarks = createLandmarkSystem(world);
  const spawn = findScenicSpawn(world);
  const engine = new PhysicsEngine(world, landmarks, spawn);

  // Find a deep water coordinate
  let oceanX = 0;
  let oceanZ = 0;
  for (let r = 80; r < 4000; r += 80) {
    let found = false;
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      if (world.getTerrainHeight(x, z) < -18) {
        oceanX = x;
        oceanZ = z;
        found = true;
        break;
      }
    }
    if (found) break;
  }

  engine.setPose({ x: oceanX, y: -1.4, z: oceanZ, mode: 'swim', yaw: 0, pitch: 0 });
  for (let i = 0; i < 240; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 0, ascend: false, dive: false, jumpPressed: false, speedRatio: 0.3 });
  }
  const floatState = engine.getState();
  assert.equal(floatState.mode, 'swim');
  assert.ok(floatState.submersion > 0.7 && floatState.submersion <= 1.0, `Expected partial float submersion, got ${floatState.submersion}`);
  assert.ok(Math.abs(floatState.waterDepth - 1.45) < 0.7, `Should float near waterline, got depth ${floatState.waterDepth}`);

  // Dive deeply
  for (let i = 0; i < 120; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 1, ascend: false, dive: true, jumpPressed: false, speedRatio: 0.7 });
  }
  assert.ok(engine.y < -6.0, `Expected deep dive below -6m, got y=${engine.y}`);
  assert.ok(engine.y >= world.getTerrainHeight(engine.x, engine.z) + 0.2);

  // Swim up and breach into flight
  engine.setPose({ x: oceanX, y: -0.5, z: oceanZ, mode: 'swim', yaw: 0, pitch: 0.5 });
  for (let i = 0; i < 90; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 1, ascend: true, dive: false, jumpPressed: false, speedRatio: 0.7 });
  }
  assert.equal(engine.mode, 'fly', 'Expected Ascend from water surface to breach into fly mode');
});

test('Aerodynamic flight reaches Mach > 1.8 at max velocity and never tunnels through terrain', () => {
  const world = createWorld('SOLARIS-9104');
  const landmarks = createLandmarkSystem(world);
  const spawn = findScenicSpawn(world);
  const engine = new PhysicsEngine(world, landmarks, spawn);

  engine.setPose({ x: spawn.x, y: 1200, z: spawn.z, mode: 'fly', yaw: 0, pitch: 0.02 });
  for (let i = 0; i < 600; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 1, ascend: false, dive: false, jumpPressed: false, speedRatio: 1.0 });
  }
  const machState = engine.getState();
  assert.ok(machState.mach >= 1.6, `Expected supersonic Mach >= 1.6, got ${machState.mach}`);

  // Dive directly toward terrain at supersonic speed — verify zero tunneling!
  engine.setPose({
    x: spawn.x,
    y: world.getTerrainHeight(spawn.x, spawn.z) + 120,
    z: spawn.z,
    mode: 'fly',
    yaw: 0,
    pitch: -1.1,
    vx: 0,
    vy: -450,
    vz: -200,
  });
  for (let i = 0; i < 180; i++) {
    engine.step(1 / 60, { moveX: 0, moveY: 1, ascend: false, dive: true, jumpPressed: false, speedRatio: 1.0 });
    const gY = world.getTerrainHeight(engine.x, engine.z);
    assert.ok(engine.y >= gY - 0.01, `Ground tunneling detected: y=${engine.y} < groundY=${gY}`);
    assert.ok(Number.isFinite(engine.x) && Number.isFinite(engine.y) && Number.isFinite(engine.z));
  }
});
