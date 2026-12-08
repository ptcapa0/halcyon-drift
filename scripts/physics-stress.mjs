import { createPRNG } from '../src/engine/prng.js';
import { createWorld } from '../src/engine/worldGen.js';
import { createLandmarkSystem, findScenicSpawn } from '../src/engine/landmarks.js';
import { PhysicsEngine } from '../src/engine/physics.js';

const args = process.argv.slice(2);
function getArg(name, fallback) {
  const idx = args.indexOf(`--${name}`);
  return idx >= 0 && args[idx + 1] ? Number(args[idx + 1]) : fallback;
}

const SEED = getArg('seed', 1337);
const CASES = getArg('cases', 5000);
const rng = createPRNG(SEED);

const WORLD_COUNT = 25;
const WORLDS = [];
for (let i = 0; i < WORLD_COUNT; i++) {
  const code = `STRESS-${SEED + i}`;
  const world = createWorld(code);
  const landmarks = createLandmarkSystem(world);
  const spawn = findScenicSpawn(world);
  WORLDS.push({ world, landmarks, spawn });
}

let failures = 0;
let maxSpeedObserved = 0;
let maxMachObserved = 0;
let modeCounts = { walk: 0, swim: 0, fly: 0 };

for (let c = 0; c < CASES; c++) {
  const { world, landmarks, spawn } = WORLDS[c % WORLD_COUNT];
  const engine = new PhysicsEngine(world, landmarks, spawn);

  // Randomize initial scenario: coastal walk, deep ocean, high stratosphere, extreme 40km outback, or steep dive
  const scenario = c % 5;
  const dist = scenario === 4 ? rng.range(12000, 50000) : rng.range(0, 2500);
  const ang = rng.range(0, Math.PI * 2);
  const x = spawn.x + Math.cos(ang) * dist;
  const z = spawn.z + Math.sin(ang) * dist;
  const gY = world.getTerrainHeight(x, z);

  if (scenario === 0) {
    engine.setPose({ x, y: gY, z, mode: 'walk', yaw: rng.range(-Math.PI, Math.PI), pitch: rng.range(-0.6, 0.6) });
  } else if (scenario === 1) {
    engine.setPose({ x, y: Math.min(-1.0, gY + 10), z, mode: 'swim', yaw: rng.range(-Math.PI, Math.PI), pitch: rng.range(-1.2, 0.8) });
  } else if (scenario === 2) {
    engine.setPose({
      x,
      y: Math.max(gY + 40, rng.range(50, 4200)),
      z,
      mode: 'fly',
      yaw: rng.range(-Math.PI, Math.PI),
      pitch: rng.range(-1.2, 1.0),
      vx: rng.range(-300, 300),
      vy: rng.range(-120, 80),
      vz: rng.range(-300, 300),
    });
  } else if (scenario === 3) {
    // Low-altitude supersonic terrain skimming
    engine.setPose({
      x,
      y: Math.max(2, gY) + rng.range(5, 40),
      z,
      mode: 'fly',
      yaw: rng.range(-Math.PI, Math.PI),
      pitch: rng.range(-0.9, 0.1),
      vx: rng.range(-400, 400),
      vy: rng.range(-250, 0),
      vz: rng.range(-400, 400),
    });
  } else {
    // Distant floating-origin extreme test
    engine.setPose({
      x,
      y: Math.max(gY + 80, 600),
      z,
      mode: 'fly',
      yaw: rng.range(-Math.PI, Math.PI),
      pitch: rng.range(-0.5, 0.5),
    });
  }

  const speedRatio = rng.next();
  const input = {
    moveX: rng.range(-1, 1),
    moveY: rng.range(-1, 1),
    lookDeltaYaw: rng.range(-0.08, 0.08),
    lookDeltaPitch: rng.range(-0.04, 0.04),
    ascend: rng.chance(0.25),
    dive: rng.chance(0.25),
    jumpPressed: rng.chance(0.1),
    speedRatio,
  };

  for (let step = 0; step < 12; step++) {
    engine.step(1 / 60, input);
    const s = engine.getState();
    const curGround = world.getTerrainHeight(s.x, s.z);

    if (
      !Number.isFinite(s.x) ||
      !Number.isFinite(s.y) ||
      !Number.isFinite(s.z) ||
      !Number.isFinite(s.speed) ||
      !Number.isFinite(s.mach)
    ) {
      console.error(`NaN failure on seed=${SEED} case=${c} step=${step}`, s);
      failures++;
      break;
    }

    if (s.y < curGround - 0.05) {
      console.error(`Terrain tunnel failure on seed=${SEED} case=${c} step=${step}: y=${s.y} < ground=${curGround}`);
      failures++;
      break;
    }

    if (s.speed > 850) {
      console.error(`Speed bound exceeded on seed=${SEED} case=${c} step=${step}: speed=${s.speed}`);
      failures++;
      break;
    }

    if (s.speed > maxSpeedObserved) maxSpeedObserved = s.speed;
    if (s.mach > maxMachObserved) maxMachObserved = s.mach;
    modeCounts[s.mode]++;
  }
}

console.log(JSON.stringify({
  seed: SEED,
  cases: CASES,
  failures,
  maxSpeedMs: Number(maxSpeedObserved.toFixed(2)),
  maxMach: Number(maxMachObserved.toFixed(2)),
  modeSteps: modeCounts,
}, null, 2));

if (failures > 0) {
  process.exit(1);
}
