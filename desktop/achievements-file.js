// The achievements record for the whole installation, as a file in the game's data folder
// (see src/achievement-record.js). Plain Node, no Electron, so it can be tested on its own.
const fs = require('fs');
const path = require('path');

const FILE = 'achievements.json';
const BAD_FILE = 'achievements.bad.json';
const MAX_BYTES = 1048576;
const VERSION = 1; // the record version this code writes (src/achievement-record.js)

/** The file's text, or null when it is missing, unreadable or larger than MAX_BYTES. */
function readAchievements(dir) {
  try {
    const file = path.join(dir, FILE);
    if (fs.statSync(file).size > MAX_BYTES) return null;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

// Whether text is a record this code writes: { version: 1, earned: { ... } }.
function isRecord(text) {
  let data;
  try { data = JSON.parse(text); } catch { return false; }
  return Boolean(data) && typeof data === 'object' && !Array.isArray(data) && data.version === VERSION
    && Boolean(data.earned) && typeof data.earned === 'object' && !Array.isArray(data.earned);
}

/**
 * Writes the record; null when it worked, else an error message. An existing record is never
 * silently replaced: a file that cannot be read is left alone (and nothing is written), and one
 * that is too big, not JSON, the wrong shape or of a newer version is first renamed
 * achievements.bad.json (replacing an older one).
 */
function writeAchievements(dir, text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) return 'Bad achievements record';
  const file = path.join(dir, FILE);
  try {
    fs.mkdirSync(dir, { recursive: true });
    let stat = null;
    try { stat = fs.statSync(file); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (stat) {
      let keep;
      if (stat.size > MAX_BYTES) keep = false;
      else keep = isRecord(fs.readFileSync(file, 'utf8')); // throws when it cannot be read
      if (!keep) fs.renameSync(file, path.join(dir, BAD_FILE));
    }
    // Write next to it, then swap, so a crash mid-write never leaves half a record.
    fs.writeFileSync(`${file}.tmp`, text);
    fs.renameSync(`${file}.tmp`, file);
    return null;
  } catch (e) {
    return `Could not save achievements: ${e.message}`;
  }
}

module.exports = { FILE, MAX_BYTES, readAchievements, writeAchievements };
