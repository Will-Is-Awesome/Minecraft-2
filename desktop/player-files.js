// The player's own small files for playing on servers (multiplayer step 2): their identity key
// (identity.json) and the servers they joined (servers.json). Plain Node, no Electron, so it can be
// tested on its own.
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 262144;

/**
 * Where the identity key lives: in the launcher's data folder when the launcher says where it is
 * (one key for every installation of that launcher), else in the game's data folder.
 */
function identityPath(launcherDir, userData) {
  return path.join(launcherDir || userData, 'identity.json');
}

/** A small text file's text, or null when it is missing, unreadable or too big. */
function readSmall(file) {
  try {
    if (fs.statSync(file).size > MAX_BYTES) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Write a small JSON text file whole (a new file, then renamed over the old one), readable only by
 * this user where the system allows. null when it worked, else an error message.
 */
function writeSmall(file, text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) return 'Too big';
  try { JSON.parse(text); } catch { return 'Not JSON'; }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, text, { mode: 0o600 });
    fs.renameSync(tmp, file);
    return null;
  } catch (e) {
    return e.message;
  }
}

module.exports = { identityPath, readSmall, writeSmall };
