// Shared world dimensions.
export const CS = 16;          // chunk size (x/z)
export const WH = 128;         // world height
export const SEA = 48;         // sea level
export const SH = 16;          // section height
export const NS = WH / SH;     // sections per column
export const idx = (x, y, z) => (y * CS + z) * CS + x;
export const ckey = (cx, cz) => (cx + 0x8000) * 0x10000 + (cz + 0x8000);

// Chunk pipeline states
export const GENERATED = 0, POPULATED = 1, LIT = 2;
