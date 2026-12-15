// What the engine tells a player's game: sounds to play, toasts, screens it opened or closed, and
// that the player's own state changed. Sent through the engine's sink, (playerId, type, data).
export const EV = Object.freeze({
  SOUND: 'sound',             // { name, opts }: opts as the game's audio takes them, with pos when placed in the world
  PARTICLES: 'particles',     // { block, x, y, z, n }
  TOAST: 'toast',             // { text }
  ACHIEVEMENT: 'achievement', // { id }
  INVENTORY: 'inventory',     // {}: the player's inventory, armor, cursor, grids or selection changed
  SCREEN: 'screen',           // { kind, pos } | { kind: null }: a screen the engine opened or closed
  HURT: 'hurt',               // { knock? }: knock, the push of a hit ([x, y, z], times 6 as Player.damage applies it)
  ARMOR_BROKE: 'armorBroke',  // { stacks }
  DEATH: 'death',             // { cause, by? }: by, the name of the player whose hit it was (cause 'player')
  RESPAWN: 'respawn',         // {}
  LAND: 'land',               // { fall }
});
