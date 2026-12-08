import { createPRNG, hashSeed } from './prng.js';

const CELL_SIZE = 640;

const POETIC_TITLES = [
  'Whispering Cairn',
  'Horizon Spire',
  'Tidal Sanctuary',
  'Zephyr Arch',
  'Cloudrest Beacon',
  'Azure Basin',
  'Solstice Stone',
  'Misty Overlook',
  'Singing Reef',
  'Windward Monolith',
  'Aether Pillar',
  'Verdant Shrine',
];

export function createLandmarkSystem(world) {
  const { seed } = world.genome;
  const cellCache = new Map();
  const discovered = new Set();

  function getCellFeatures(cx, cz) {
    const key = `${cx},${cz}`;
    const existing = cellCache.get(key);
    if (existing) return existing;

    const cellSeed = hashSeed(`${seed}:${cx}:${cz}`);
    const rng = createPRNG(cellSeed);

    const features = {
      beacon: null,
      thermals: [],
    };

    // Every cell has an ~82% chance of hosting a serene Resonance Beacon
    if (rng.chance(0.84)) {
      const bx = (cx + rng.range(0.18, 0.82)) * CELL_SIZE;
      const bz = (cz + rng.range(0.18, 0.82)) * CELL_SIZE;
      const groundY = world.getTerrainHeight(bx, bz);
      const kindRoll = rng.next();
      let altitudeOffset = 2.0;
      let category = 'earth';
      if (groundY < -2.0) {
        category = 'sea';
        altitudeOffset = kindRoll < 0.55 ? 2.4 : Math.max(1.5, -groundY + 1.5);
      } else if (kindRoll > 0.72) {
        category = 'sky';
        altitudeOffset = rng.range(85, 210);
      }
      const by = groundY + altitudeOffset;
      const title = rng.pick(POETIC_TITLES);
      const noteIndex = rng.int(0, world.genome.scale.intervals.length - 1);
      features.beacon = {
        id: `B_${cx}_${cz}`,
        x: bx,
        y: by,
        z: bz,
        groundY,
        category,
        title,
        noteIndex,
        radius: 16,
      };
    }

    // 1-2 atmospheric thermal columns per cell
    const thermalCount = rng.chance(0.55 * world.genome.thermalDensity) ? 2 : 1;
    for (let i = 0; i < thermalCount; i++) {
      const tx = (cx + rng.range(0.12, 0.88)) * CELL_SIZE;
      const tz = (cz + rng.range(0.12, 0.88)) * CELL_SIZE;
      const groundY = world.getTerrainHeight(tx, tz);
      if (groundY > -15) {
        features.thermals.push({
          id: `T_${cx}_${cz}_${i}`,
          x: tx,
          z: tz,
          baseY: Math.max(2, groundY),
          topY: Math.max(280, groundY + rng.range(260, 540)),
          radius: rng.range(38, 68),
          strength: rng.range(6.5, 13.5),
          spin: rng.chance(0.5) ? 1 : -1,
        });
      }
    }

    if (cellCache.size > 400) {
      const firstKey = cellCache.keys().next().value;
      cellCache.delete(firstKey);
    }
    cellCache.set(key, features);
    return features;
  }

  function queryNearby(x, z, radius = 900) {
    const minCx = Math.floor((x - radius) / CELL_SIZE);
    const maxCx = Math.floor((x + radius) / CELL_SIZE);
    const minCz = Math.floor((z - radius) / CELL_SIZE);
    const maxCz = Math.floor((z + radius) / CELL_SIZE);

    const beacons = [];
    const thermals = [];
    const r2 = radius * radius;

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const cell = getCellFeatures(cx, cz);
        if (cell.beacon) {
          const dx = cell.beacon.x - x;
          const dz = cell.beacon.z - z;
          if (dx * dx + dz * dz <= r2) {
            beacons.push({
              ...cell.beacon,
              discovered: discovered.has(cell.beacon.id),
            });
          }
        }
        for (const t of cell.thermals) {
          const dx = t.x - x;
          const dz = t.z - z;
          if (dx * dx + dz * dz <= r2) {
            thermals.push(t);
          }
        }
      }
    }

    return { beacons, thermals };
  }

  function getThermalBoost(x, y, z) {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    let boostY = 0;
    let swirl = 0;
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const cell = getCellFeatures(ix, iz);
        for (const t of cell.thermals) {
          if (y < t.baseY - 10 || y > t.topY) continue;
          const dx = x - t.x;
          const dz = z - t.z;
          const d2 = dx * dx + dz * dz;
          if (d2 < t.radius * t.radius) {
            const radial = 1.0 - Math.sqrt(d2) / t.radius;
            const heightFade = Math.min(1.0, (t.topY - y) / 70.0);
            boostY += t.strength * radial * radial * heightFade;
            swirl += t.spin * radial * 0.45;
          }
        }
      }
    }
    return { boostY, swirl };
  }

  function checkBeaconDiscovery(x, y, z) {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    for (let ix = cx - 1; ix <= cx + 1; ix++) {
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const b = getCellFeatures(ix, iz).beacon;
        if (!b || discovered.has(b.id)) continue;
        const dx = b.x - x;
        const dy = b.y - y;
        const dz = b.z - z;
        if (dx * dx + dy * dy + dz * dz <= b.radius * b.radius) {
          discovered.add(b.id);
          return b;
        }
      }
    }
    return null;
  }

  return {
    queryNearby,
    getThermalBoost,
    checkBeaconDiscovery,
    getDiscoveredCount: () => discovered.size,
  };
}

export function findScenicSpawn(world) {
  let best = null;
  let bestScore = -Infinity;

  // Deterministic golden-angle spiral scan around origin up to 2.2 km
  const goldenAngle = 2.399963229728653;
  for (let i = 0; i < 320; i++) {
    const r = 18 + Math.sqrt(i) * 120;
    const theta = i * goldenAngle;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    const y = world.getTerrainHeight(x, z);
    if (y < 3.5 || y > 72) continue;

    const n = world.getTerrainNormal(x, z);
    if (n.y < 0.86) continue;

    // Score points that look out toward coastal water or majestic peaks
    let waterBonus = 0;
    let peakBonus = 0;
    let bestDirYaw = 0;
    let bestDirScore = -Infinity;

    for (let dir = 0; dir < 8; dir++) {
      const yaw = (dir / 8) * Math.PI * 2;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const hNear = world.getTerrainHeight(x + fx * 65, z + fz * 65);
      const hMid = world.getTerrainHeight(x + fx * 180, z + fz * 180);
      const hFar = world.getTerrainHeight(x + fx * 420, z + fz * 420);

      let dirScore = 0;
      if (hNear < y && hMid < 2.0) dirScore += 42; // Open ocean/lake view!
      if (hFar > y + 25) dirScore += 28; // Distant mountain silhouette!
      if (hNear > y + 10) dirScore -= 25; // Avoid facing directly into a wall
      dirScore += Math.min(20, Math.abs(hFar - y) * 0.15);

      if (dirScore > bestDirScore) {
        bestDirScore = dirScore;
        bestDirYaw = yaw;
      }
      if (hMid < 0) waterBonus = 20;
      if (hFar > 60) peakBonus = 15;
    }

    const flatness = (n.y - 0.86) * 80;
    const elevSweetSpot = 18 - Math.abs(y - 18) * 0.4;
    const score = flatness + elevSweetSpot + waterBonus + peakBonus + bestDirScore;

    if (score > bestScore) {
      bestScore = score;
      best = {
        x,
        y,
        z,
        yaw: bestDirYaw,
        pitch: -0.05,
      };
    }
  }

  if (best) return best;

  // Fallback safe point guaranteed dry
  const y0 = Math.max(4, world.getTerrainHeight(0, 0));
  return { x: 0, y: y0, z: 0, yaw: 0, pitch: -0.04 };
}
