const PREFIXES = [
  'HALCYON',
  'SOLARIS',
  'ZEPHYR',
  'VERIDIA',
  'AURELIA',
  'SYLVAN',
  'CELESTIA',
  'THALASSA',
  'ELYSIAN',
  'SERENIS',
  'ALCYONE',
  'BOREAL',
  'VESPERA',
  'ARCADIA',
  'PELAGIC',
  'HORIZON',
];

export function hashSeed(input) {
  const str = String(input || 'HALCYON-1000').trim().toUpperCase();
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) || 1;
}

export function createPRNG(seedInput) {
  let state = typeof seedInput === 'number'
    ? ((seedInput >>> 0) || 1)
    : hashSeed(seedInput);

  function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function range(min, max) {
    return min + (max - min) * next();
  }

  function int(min, maxInclusive) {
    return Math.floor(min + (maxInclusive - min + 1) * next());
  }

  function pick(array) {
    return array[Math.floor(next() * array.length)];
  }

  function chance(probability) {
    return next() < probability;
  }

  function gaussian(mean = 0, std = 1) {
    const u1 = Math.max(1e-7, next());
    const u2 = next();
    const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + z0 * std;
  }

  return {
    next,
    range,
    int,
    pick,
    chance,
    gaussian,
    getState: () => state >>> 0,
  };
}

export function generateWorldCode(entropy = Math.random()) {
  const mixed = ((Math.floor(entropy * 0xffffffff) ^ (Date.now() & 0xffffffff)) >>> 0) || 4829;
  const rng = createPRNG(mixed);
  const prefix = rng.pick(PREFIXES);
  const num = rng.int(1000, 9999);
  return `${prefix}-${num}`;
}
