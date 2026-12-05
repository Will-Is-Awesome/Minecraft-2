// World types and generation settings. Pure data and maths: no imports, so it runs in a
// worker and under Node. A world's settings are normalised once at creation and saved.

export const WORLD_TYPES = [
  { key: 'standard', label: 'Standard', hint: 'The full world: every biome, caves and mountains.' },
  { key: 'large_biomes', label: 'Large Biomes', hint: 'Each biome covers four times the area.' },
  { key: 'towering', label: 'Towering', hint: 'Much taller, steeper land that uses the whole height.' },
  { key: 'archipelago', label: 'Archipelago', hint: 'Mostly ocean, with many islands.' },
  { key: 'flat', label: 'Flat', hint: 'Flat grass at sea level, for building.' },
  { key: 'single_biome', label: 'Single Biome', hint: 'The whole world is one biome you choose.' },
  { key: 'custom', label: 'Custom', hint: 'Choose your own generation settings.' },
];

export const DEFAULT_GEN = Object.freeze({
  type: 'standard', sea: 192, heightScale: 1, roughness: 1, biomeSize: 1, tempBias: 0, humBias: 0,
  biomes: null, caveDensity: 1, oreRichness: 1, treeDensity: 1, structures: true, skyIslands: true,
  landBias: 0, flat: false,
});

export const GEN_RANGES = {
  sea: [64, 320], heightScale: [0.5, 2], roughness: [0.5, 2], biomeSize: [0.25, 4],
  tempBias: [-1, 1], humBias: [-1, 1], caveDensity: [0, 2], oreRichness: [0, 3],
  treeDensity: [0, 3], landBias: [-1, 1],
};

const PRESETS = {
  large_biomes: { biomeSize: 2 },
  towering: { heightScale: 1.8, roughness: 1.6 },
  archipelago: { landBias: -0.55 },
  flat: { flat: true, structures: false, skyIslands: false, treeDensity: 0, caveDensity: 0 },
};
const CUSTOM_NUMBERS = Object.keys(GEN_RANGES).filter((k) => k !== 'landBias');
const CUSTOM_BOOLS = ['structures', 'skyIslands'];

function num(v, key) {
  const [lo, hi] = GEN_RANGES[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) return DEFAULT_GEN[key];
  const c = Math.min(hi, Math.max(lo, v));
  return key === 'sea' ? Math.round(c) : c;
}

/** A complete, frozen settings object from anything. biomeKeys: the valid surface biome keys. */
export function normalizeGen(input, biomeKeys = []) {
  const src = input && typeof input === 'object' ? input : {};
  const type = WORLD_TYPES.some((t) => t.key === src.type) ? src.type : 'standard';
  const out = { ...DEFAULT_GEN, type };
  const keys = Array.isArray(biomeKeys) ? biomeKeys : [];
  const known = (list) => (Array.isArray(list) ? list.filter((k, i) => keys.includes(k) && list.indexOf(k) === i) : []);
  if (PRESETS[type]) Object.assign(out, PRESETS[type]);
  else if (type === 'single_biome') out.biomes = [known(src.biomes)[0] ?? 'plains'];
  else if (type === 'custom') {
    for (const k of CUSTOM_NUMBERS) if (k in src) out[k] = num(src[k], k);
    for (const k of CUSTOM_BOOLS) if (typeof src[k] === 'boolean') out[k] = src[k];
    const b = known(src.biomes);
    out.biomes = b.length ? b : null;
  }
  if (out.biomes) Object.freeze(out.biomes);
  return Object.freeze(out);
}

/** Short description of a world's type for the Worlds list. */
export function genLabel(settings, biomeName) {
  const t = WORLD_TYPES.find((x) => x.key === settings?.type) || WORLD_TYPES[0];
  return t.key === 'single_biome' && biomeName ? `${t.label}: ${biomeName}` : t.label;
}
