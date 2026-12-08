import { createPRNG, hashSeed } from './prng.js';
import { createNoiseField } from './noise.js';

export const WATER_LEVEL = 0.0;

export const PALETTES = [
  {
    id: 'halcyon-azure',
    name: 'Halcyon Azure',
    skyZenith: [0.10, 0.34, 0.64],
    skyHorizon: [0.66, 0.86, 0.94],
    sunColor: [1.0, 0.96, 0.84],
    fogColor: [0.68, 0.86, 0.93],
    waterShallow: [0.16, 0.78, 0.76],
    waterDeep: [0.03, 0.22, 0.34],
    sandColor: [0.89, 0.82, 0.66],
    grassColor: [0.24, 0.56, 0.31],
    meadowColor: [0.42, 0.66, 0.32],
    rockColor: [0.44, 0.43, 0.41],
    snowColor: [0.95, 0.97, 0.99],
    foliageTint: [0.22, 0.54, 0.30],
    blossomTint: [0.95, 0.88, 0.72],
    auroraStrength: 0.12,
  },
  {
    id: 'solstice-gold',
    name: 'Solstice Gold',
    skyZenith: [0.16, 0.30, 0.54],
    skyHorizon: [0.97, 0.75, 0.52],
    sunColor: [1.0, 0.84, 0.54],
    fogColor: [0.92, 0.76, 0.60],
    waterShallow: [0.18, 0.68, 0.64],
    waterDeep: [0.05, 0.20, 0.30],
    sandColor: [0.90, 0.78, 0.58],
    grassColor: [0.36, 0.55, 0.24],
    meadowColor: [0.64, 0.62, 0.28],
    rockColor: [0.52, 0.42, 0.35],
    snowColor: [0.98, 0.94, 0.89],
    foliageTint: [0.36, 0.52, 0.22],
    blossomTint: [0.98, 0.79, 0.45],
    auroraStrength: 0.10,
  },
  {
    id: 'sakura-dawn',
    name: 'Sakura Dawn',
    skyZenith: [0.22, 0.32, 0.58],
    skyHorizon: [0.96, 0.80, 0.84],
    sunColor: [1.0, 0.90, 0.86],
    fogColor: [0.89, 0.81, 0.86],
    waterShallow: [0.22, 0.72, 0.74],
    waterDeep: [0.07, 0.21, 0.34],
    sandColor: [0.88, 0.82, 0.75],
    grassColor: [0.26, 0.54, 0.36],
    meadowColor: [0.46, 0.62, 0.42],
    rockColor: [0.45, 0.43, 0.48],
    snowColor: [0.97, 0.95, 0.98],
    foliageTint: [0.26, 0.50, 0.36],
    blossomTint: [0.97, 0.68, 0.78],
    auroraStrength: 0.18,
  },
  {
    id: 'fjord-mist',
    name: 'Fjord Mist',
    skyZenith: [0.14, 0.28, 0.46],
    skyHorizon: [0.74, 0.85, 0.90],
    sunColor: [0.98, 0.96, 0.90],
    fogColor: [0.73, 0.83, 0.88],
    waterShallow: [0.14, 0.58, 0.60],
    waterDeep: [0.03, 0.15, 0.24],
    sandColor: [0.68, 0.67, 0.61],
    grassColor: [0.19, 0.44, 0.29],
    meadowColor: [0.30, 0.50, 0.31],
    rockColor: [0.36, 0.39, 0.42],
    snowColor: [0.94, 0.97, 1.00],
    foliageTint: [0.14, 0.38, 0.26],
    blossomTint: [0.80, 0.88, 0.86],
    auroraStrength: 0.35,
  },
  {
    id: 'veridian-atoll',
    name: 'Veridian Atoll',
    skyZenith: [0.07, 0.40, 0.70],
    skyHorizon: [0.68, 0.92, 0.95],
    sunColor: [1.0, 0.98, 0.88],
    fogColor: [0.69, 0.90, 0.93],
    waterShallow: [0.14, 0.88, 0.80],
    waterDeep: [0.02, 0.26, 0.40],
    sandColor: [0.95, 0.90, 0.74],
    grassColor: [0.20, 0.60, 0.30],
    meadowColor: [0.34, 0.68, 0.32],
    rockColor: [0.46, 0.44, 0.40],
    snowColor: [0.95, 0.97, 0.98],
    foliageTint: [0.18, 0.58, 0.27],
    blossomTint: [0.98, 0.66, 0.54],
    auroraStrength: 0.08,
  },
  {
    id: 'canyon-amber',
    name: 'Canyon Amber',
    skyZenith: [0.14, 0.32, 0.56],
    skyHorizon: [0.93, 0.79, 0.62],
    sunColor: [1.0, 0.90, 0.68],
    fogColor: [0.88, 0.77, 0.64],
    waterShallow: [0.17, 0.68, 0.64],
    waterDeep: [0.04, 0.21, 0.28],
    sandColor: [0.87, 0.68, 0.46],
    grassColor: [0.44, 0.55, 0.28],
    meadowColor: [0.68, 0.56, 0.32],
    rockColor: [0.66, 0.40, 0.28],
    snowColor: [0.96, 0.93, 0.89],
    foliageTint: [0.36, 0.50, 0.24],
    blossomTint: [0.96, 0.74, 0.44],
    auroraStrength: 0.14,
  },
  {
    id: 'aurora-dusk',
    name: 'Aurora Dusk',
    skyZenith: [0.04, 0.11, 0.24],
    skyHorizon: [0.24, 0.44, 0.58],
    sunColor: [0.96, 0.74, 0.58],
    fogColor: [0.20, 0.36, 0.49],
    waterShallow: [0.10, 0.56, 0.62],
    waterDeep: [0.02, 0.10, 0.20],
    sandColor: [0.62, 0.62, 0.60],
    grassColor: [0.14, 0.40, 0.32],
    meadowColor: [0.20, 0.46, 0.38],
    rockColor: [0.28, 0.32, 0.38],
    snowColor: [0.84, 0.92, 0.98],
    foliageTint: [0.12, 0.36, 0.30],
    blossomTint: [0.42, 0.92, 0.84],
    auroraStrength: 0.95,
  },
];

export const ARCHETYPES = [
  {
    id: 'alpine-fjords',
    name: 'Alpine Fjords',
    maxHeight: 330,
    ridgeWeight: 0.68,
    seaBias: -0.06,
    terraceStrength: 0.08,
    islandFrequency: 0.00048,
    detailScale: 0.0024,
  },
  {
    id: 'emerald-archipelago',
    name: 'Emerald Archipelago',
    maxHeight: 165,
    ridgeWeight: 0.26,
    seaBias: -0.17,
    terraceStrength: 0.05,
    islandFrequency: 0.00072,
    detailScale: 0.0032,
  },
  {
    id: 'highland-valleys',
    name: 'Highland Valleys',
    maxHeight: 225,
    ridgeWeight: 0.34,
    seaBias: 0.05,
    terraceStrength: 0.06,
    islandFrequency: 0.00040,
    detailScale: 0.0020,
  },
  {
    id: 'mesa-canyons',
    name: 'Mesa Canyons',
    maxHeight: 250,
    ridgeWeight: 0.22,
    seaBias: 0.02,
    terraceStrength: 0.58,
    islandFrequency: 0.00045,
    detailScale: 0.0026,
  },
  {
    id: 'glacial-mirrors',
    name: 'Glacial Mirrors',
    maxHeight: 410,
    ridgeWeight: 0.80,
    seaBias: -0.04,
    terraceStrength: 0.12,
    islandFrequency: 0.00042,
    detailScale: 0.0023,
  },
  {
    id: 'cloud-spires',
    name: 'Cloud-Spire Sanctuary',
    maxHeight: 370,
    ridgeWeight: 0.60,
    seaBias: -0.10,
    terraceStrength: 0.18,
    islandFrequency: 0.00056,
    detailScale: 0.0028,
  },
];

export const MUSICAL_SCALES = [
  { name: 'Lydian', intervals: [0, 2, 4, 6, 7, 9, 11] },
  { name: 'Major Pentatonic', intervals: [0, 2, 4, 7, 9] },
  { name: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { name: 'Mixolydian', intervals: [0, 2, 4, 5, 7, 9, 10] },
  { name: 'Hirajoshi', intervals: [0, 2, 3, 7, 8] },
];

export const WAVE_BASE = [
  { angleOffset: 0.0, ampScale: 1.00, freq: 0.042, speed: 1.05 },
  { angleOffset: 0.78, ampScale: 0.56, freq: 0.078, speed: 1.42 },
  { angleOffset: -0.62, ampScale: 0.34, freq: 0.135, speed: 1.85 },
  { angleOffset: 1.45, ampScale: 0.18, freq: 0.240, speed: 2.35 },
];

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function createWorld(seedCode = 'HALCYON-4829') {
  const normalizedCode = String(seedCode).trim().toUpperCase() || 'HALCYON-4829';
  const seed = hashSeed(normalizedCode);
  const rng = createPRNG(seed);

  const noiseA = createNoiseField(seed ^ 0x9e3779b9);
  const noiseB = createNoiseField(seed ^ 0x85ebca6b);
  const windNoise = createNoiseField(seed ^ 0xc2b2ae35);

  const palette = rng.pick(PALETTES);
  const archetype = rng.pick(ARCHETYPES);
  const scale = rng.pick(MUSICAL_SCALES);

  const reliefScale = rng.range(0.84, 1.24);
  const domainWarp = rng.range(85, 230);
  const beachWidth = rng.range(2.2, 4.8);
  const floraDensity = rng.range(0.75, 1.35);
  const snowLine = archetype.id === 'glacial-mirrors'
    ? rng.range(125, 175)
    : archetype.id === 'mesa-canyons'
      ? rng.range(235, 310)
      : rng.range(175, 250);

  const windAngle = rng.range(0, Math.PI * 2);
  const windBaseSpeed = rng.range(3.5, 12.5);
  const windDirX = Math.cos(windAngle);
  const windDirZ = Math.sin(windAngle);

  const waveBaseAmp = rng.range(0.22, 0.72);
  const waveBaseAngle = windAngle + rng.range(-0.35, 0.35);
  const waves = WAVE_BASE.map((w) => {
    const a = waveBaseAngle + w.angleOffset;
    return {
      dx: Math.cos(a),
      dz: Math.sin(a),
      amp: waveBaseAmp * w.ampScale,
      freq: w.freq,
      speed: w.speed,
    };
  });

  // Initial time-of-day: Aurora Dusk prefers twilight, Solstice prefers golden hour, others sunny daylight
  let initialSunPhase = rng.range(0.18, 0.42); // 0=dawn, 0.25=noon, 0.5=sunset, 0.75=midnight
  if (palette.id === 'aurora-dusk') initialSunPhase = rng.range(0.56, 0.68);
  else if (palette.id === 'solstice-gold') initialSunPhase = rng.range(0.42, 0.49);
  else if (palette.id === 'sakura-dawn') initialSunPhase = rng.range(0.05, 0.14);

  const genome = {
    seedCode: normalizedCode,
    seed,
    palette,
    archetype,
    scale,
    rootHz: rng.pick([196.0, 220.0, 246.94, 261.63, 293.66]),
    gravity: rng.range(9.65, 9.95),
    reliefScale,
    domainWarp,
    beachWidth,
    floraDensity,
    snowLine,
    cloudAltitude: rng.range(270, 480),
    cloudCoverage: rng.range(0.28, 0.66),
    thermalDensity: rng.range(0.7, 1.45),
    windDirX,
    windDirZ,
    windBaseSpeed,
    waves,
    initialSunPhase,
    sunAzimuth: rng.range(0.2, Math.PI * 1.8),
    offsetX: rng.range(-4000, 4000),
    offsetZ: rng.range(-4000, 4000),
  };

  const seaFreq = archetype.islandFrequency;
  const detFreq = archetype.detailScale;
  const maxH = archetype.maxHeight * reliefScale;
  const ridgeW = archetype.ridgeWeight;
  const terraceW = archetype.terraceStrength;
  const seaBias = archetype.seaBias;
  const ox = genome.offsetX;
  const oz = genome.offsetZ;

  function getTerrainHeight(x, z) {
    const px = x + ox;
    const pz = z + oz;

    // Gentle large-scale domain warp for organic coastlines & valleys
    const wx = px + noiseA.simplex2(px * 0.00055, pz * 0.00055) * domainWarp;
    const wz = pz + noiseB.simplex2(px * 0.00055 + 17.3, pz * 0.00055 - 9.1) * domainWarp;

    // Continent / archipelago mask in [-1, 1]
    const continent = noiseA.fbm2(wx * seaFreq, wz * seaFreq, 3, 2.05, 0.52) + seaBias;

    // Smooth land & ocean basin transition
    const landMask = smoothstep(-0.14, 0.34, continent);
    const oceanDepthFactor = smoothstep(0.08, -0.58, continent);

    // Mountain / valley relief
    const rolling = noiseA.fbm2(wx * detFreq, wz * detFreq, 4, 2.04, 0.5) * 0.5 + 0.5;
    const ridged = Math.max(0, noiseB.ridgedFbm2(wx * detFreq * 0.85, wz * detFreq * 0.85, 4, 2.08, 0.52) * 0.5 + 0.5);
    let relief = rolling * (1.0 - ridgeW) + Math.pow(ridged, 1.35) * ridgeW;

    // Optional sandstone mesa / glacial terracing
    if (terraceW > 0.01) {
      const steps = 6.5;
      const stepped = Math.floor(relief * steps) / steps + Math.pow((relief * steps) % 1, 3.0) / steps;
      relief = relief * (1.0 - terraceW) + stepped * terraceW;
    }

    // Coastal shelf and gentle beaches near sea level
    const coastalShelf = smoothstep(-0.08, 0.14, continent) * 14.0;
    const upland = Math.pow(landMask, 1.28) * Math.pow(relief, 1.18) * maxH;

    // Seabed bathymetry: gentle coral reefs near shore, deeper abyssal trenches offshore
    const reefNoise = noiseB.fbm2(wx * 0.0035, wz * 0.0035, 3, 2.0, 0.5) * 5.0;
    const seabed = -(oceanDepthFactor * (14.0 + 48.0 * oceanDepthFactor) - reefNoise * (1.0 - oceanDepthFactor * 0.5));

    // Blend around shoreline
    const height = landMask > 0.001
      ? (coastalShelf * (1.0 - landMask * 0.45) + upland) * landMask + seabed * (1.0 - landMask)
      : seabed;

    // Micro undulation so flat areas still feel alive
    const micro = noiseA.simplex2(px * 0.018, pz * 0.018) * 0.45;
    return height + micro;
  }

  function getTerrainNormal(x, z, eps = 0.85, out = { x: 0, y: 1, z: 0 }) {
    const hL = getTerrainHeight(x - eps, z);
    const hR = getTerrainHeight(x + eps, z);
    const hD = getTerrainHeight(x, z - eps);
    const hU = getTerrainHeight(x, z + eps);
    const nx = hL - hR;
    const ny = 2.0 * eps;
    const nz = hD - hU;
    const invLen = 1.0 / Math.hypot(nx, ny, nz);
    out.x = nx * invLen;
    out.y = ny * invLen;
    out.z = nz * invLen;
    return out;
  }

  function getClimate(x, z) {
    const px = x + ox;
    const pz = z + oz;
    const moisture = Math.min(1, Math.max(0, noiseB.fbm2(px * 0.00075 + 41.2, pz * 0.00075 - 23.8, 3, 2.0, 0.5) * 0.5 + 0.5));
    const temperature = Math.min(1, Math.max(0, noiseA.fbm2(px * 0.00055 - 19.4, pz * 0.00055 + 64.1, 2, 2.0, 0.5) * 0.5 + 0.55));
    return { moisture, temperature };
  }

  function getBiomeSample(x, z) {
    const height = getTerrainHeight(x, z);
    const normal = getTerrainNormal(x, z);
    const slope = 1.0 - normal.y;
    const { moisture, temperature } = getClimate(x, z);

    let biomeId = 'meadow';
    let biomeName = 'Sunlit Meadow';
    let surfaceType = 'grass';
    let friction = 0.86;

    if (height < -14) {
      biomeId = 'abyss';
      biomeName = 'Deep Pelagic';
      surfaceType = 'sand';
      friction = 0.72;
    } else if (height < -0.6) {
      biomeId = 'reef';
      biomeName = 'Coral Shallows';
      surfaceType = 'sand';
      friction = 0.74;
    } else if (height < beachWidth) {
      biomeId = 'shore';
      biomeName = 'Luminous Shore';
      surfaceType = 'sand';
      friction = 0.76;
    } else if (slope > 0.34) {
      biomeId = 'cliff';
      biomeName = 'Wind-Carved Cliffs';
      surfaceType = 'stone';
      friction = 0.70;
    } else if (height > snowLine) {
      biomeId = 'alpine';
      biomeName = 'Alpine Summit';
      surfaceType = 'snow';
      friction = 0.62;
    } else if (height > snowLine * 0.68) {
      biomeId = 'highland';
      biomeName = 'Cloud Highlands';
      surfaceType = 'stone';
      friction = 0.80;
    } else if (moisture > 0.54) {
      biomeId = 'grove';
      biomeName = palette.id === 'sakura-dawn' ? 'Sakura Grove' : 'Emerald Grove';
      surfaceType = 'grass';
      friction = 0.88;
    } else if (temperature > 0.68 && palette.id === 'canyon-amber') {
      biomeId = 'plateau';
      biomeName = 'Sunstone Plateau';
      surfaceType = 'sand';
      friction = 0.82;
    }

    return {
      height,
      normal,
      slope,
      moisture,
      temperature,
      biomeId,
      biomeName,
      surfaceType,
      friction,
    };
  }

  function getWaterHeight(x, z, time = 0) {
    let h = WATER_LEVEL;
    for (let i = 0; i < 4; i++) {
      const w = waves[i];
      const phase = (x * w.dx + z * w.dz) * w.freq + time * w.speed;
      h += Math.sin(phase) * w.amp;
    }
    return h;
  }

  const _curlOut = { x: 0, y: 0, z: 0 };
  function getWindVector(x, y, z, time = 0, out = { x: 0, y: 0, z: 0, thermalStrength: 0 }) {
    const altFactor = 0.65 + 0.85 * Math.min(1.5, Math.max(0, y / 220.0));
    const tShift = time * 0.12;
    windNoise.curlWind3((x + ox) * 0.0022 + tShift, y * 0.0028, (z + oz) * 0.0022 - tShift, _curlOut);

    // Orographic ridge lift: wind blowing up a terrain slope creates smooth updrafts
    const groundY = getTerrainHeight(x, z);
    let ridgeLift = 0;
    if (y > groundY && y - groundY < 160) {
      const n = getTerrainNormal(x, z, 2.0);
      const slopeAlongWind = -(n.x * windDirX + n.z * windDirZ);
      const prox = 1.0 - (y - groundY) / 160.0;
      ridgeLift = Math.max(0, slopeAlongWind) * windBaseSpeed * 0.55 * prox;
    }

    // Slow regional thermal waves
    const thermalField = windNoise.simplex2((x + ox) * 0.0018 + time * 0.008, (z + oz) * 0.0018);
    const regionalThermal = Math.max(0, thermalField - 0.35) * 4.5 * genome.thermalDensity;

    out.x = windDirX * windBaseSpeed * altFactor + _curlOut.x * 2.4;
    out.y = ridgeLift + regionalThermal + _curlOut.y * 1.1;
    out.z = windDirZ * windBaseSpeed * altFactor + _curlOut.z * 2.4;
    out.thermalStrength = regionalThermal + ridgeLift;
    return out;
  }

  return {
    genome,
    getTerrainHeight,
    getTerrainNormal,
    getClimate,
    getBiomeSample,
    getWaterHeight,
    getWindVector,
  };
}
