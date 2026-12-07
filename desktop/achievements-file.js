// The achievements record for the whole installation, as a file in the game's data folder
// (see src/achievement-record.js). Plain Node, no Electron, so it can be tested on its own.
const fs = require('fs');
const path = require('path');

const FILE = 'achievements.json';
const BAD_FILE = 'achievements.bad.json';
const MAX_BYTES = 1048576;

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

/** Writes the record; null when it worked, else an error message. */
function writeAchievements(dir, text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) return 'Bad achievements record';
  const file = path.join(dir, FILE);
  try {
    fs.mkdirSync(dir, { recursive: true });
    // A file that is not valid JSON is kept aside rather than lost.
    let old = null;
    try { old = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
    if (old !== null) {
      let valid = true;
      try { JSON.parse(old); } catch { valid = false; }
      if (!valid) fs.renameSync(file, path.join(dir, BAD_FILE));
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
