// Shared world dimensions.
export const CS = 16;          // chunk size (x/z)
export const WH = 512;         // world height
export const SEA = 192;        // sea level
export const SH = 16;          // section height
export const SECTION_LEN = CS * CS * SH; // cells per section (4096)
export const NS = WH / SH;     // sections per column
export const ALL_SECTIONS = 2 ** NS - 1; // every bit of a chunk's dirty-section mask
export const idx = (x, y, z) => (y * CS + z) * CS + x;
export const ckey = (cx, cz) => (cx + 0x8000) * 0x10000 + (cz + 0x8000);

// Chunk pipeline states
export const GENERATED = 0, POPULATED = 1, LIT = 2;
