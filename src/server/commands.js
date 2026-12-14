// Admin commands typed in chat on a server (multiplayer step 2), e.g. `/mode Sam creative`. Only the
// host and admins may use them; everyone else is told "Only admins can do that." Names are matched
// without case, and may have spaces: the longest name the words start with wins.
import { cleanName } from './host.js';
import { HOST } from '../save/format3.js';

export const HELP = [
  'Commands for admins:',
  '/mode <name> survival|creative: change a player\'s game mode',
  '/tp <name>: go to a player. /tp <name> <name>: send the first to the second',
  '/time day|night|<0-1>: set the time of day',
  '/weather clear|rain|storm: set the weather',
  '/kick <name>: remove a player until they join again',
  '/admin <name>: make a player an admin',
  '/rename <name> <new name>: give a player a new name',
  '/save: save the world now',
  '/help: this list',
];

const TIMES = { day: 0.05, noon: 0.25, night: 0.6, midnight: 0.75 };
const WEATHERS = new Set(['clear', 'rain', 'storm']);
const NOT_ADMIN = 'Only admins can do that.';

/**
 * Split `rest` into a player's name (one of `names`, matched without case) and what follows it.
 * Returns [name, after] or null.
 */
function nameAt(rest, names) {
  const low = rest.toLowerCase();
  let best = null;
  for (const n of names) {
    const l = n.toLowerCase();
    if (low.startsWith(l) && (low.length === l.length || low[l.length] === ' ') && (!best || n.length > best.length)) best = n;
  }
  return best ? [best, rest.slice(best.length).trim()] : null;
}

/**
 * Run a command for `by` ({ id, name, admin }; id null for the server's console). Returns the lines
 * to answer them with.
 */
export function runCommand(host, by, text) {
  const words = String(text).trim().slice(1);
  const verb = (words.split(' ')[0] || '').toLowerCase();
  const rest = words.slice(verb.length).trim();
  if (!by.admin) return [NOT_ADMIN];
  const online = () => [...host.sessions.values()];
  const onlineNames = () => online().map((s) => s.name);
  const sessionOf = (name) => online().find((s) => s.name === name);
  // The player named at the start of `r`: [session, after] or an answer.
  const player = (r) => {
    const hit = nameAt(r, onlineNames());
    if (hit) return [sessionOf(hit[0]), hit[1]];
    return `Nobody called ${r.split(' ')[0] || '(no name)'} is playing.`;
  };
  const e = host.engine;
  switch (verb) {
    case 'help': return HELP;
    case 'mode': {
      const p = player(rest);
      if (typeof p === 'string') return [p];
      const [s, mode] = p;
      if (mode !== 'survival' && mode !== 'creative') return ['Say survival or creative, e.g. /mode Sam creative.'];
      e.act(s.id, { t: 'mode', mode });
      host.tell(s, `Your game mode is now ${mode}.`);
      return s.id === by.id ? [] : [`${s.name} now plays in ${mode}.`];
    }
    case 'tp': {
      const p = player(rest);
      if (typeof p === 'string') return [p];
      let [who, after] = p, to = null;
      if (after) {
        const q = player(after);
        if (typeof q === 'string') return [q];
        to = q[0];
      } else {
        to = who;
        who = by.id ? host.sessions.get(by.id) : null;
        if (!who) return ['Say who goes where: /tp <name> <name>.'];
      }
      if (who === to) return [];
      host.teleport(who.id, e.players.get(to.id).body.pos);
      if (who.id !== by.id) host.tell(who, `${by.name} sent you to ${to.name}.`);
      return [`${who.id === by.id ? 'You went' : `${who.name} went`} to ${to.name}.`];
    }
    case 'time': {
      const arg = rest.toLowerCase();
      const n = TIMES[arg] ?? (arg !== '' && Number.isFinite(Number(arg)) ? Number(arg) : NaN);
      if (!(n >= 0 && n <= 1)) return ['Say day, night or a number from 0 to 1, e.g. /time day.'];
      e.time = n % 1;
      host.sendWorld();
      return [`The time is now ${arg}.`];
    }
    case 'weather': {
      const arg = rest.toLowerCase();
      if (!WEATHERS.has(arg)) return ['Say clear, rain or storm, e.g. /weather clear.'];
      e.weather.type = arg;
      e.weather.timer = arg === 'clear' ? 300 + Math.random() * 300 : 120 + Math.random() * 120;
      host.sendWorld();
      return [`The weather is now ${arg}.`];
    }
    case 'kick': {
      const p = player(rest);
      if (typeof p === 'string') return [p];
      const [s] = p;
      if (s.id === by.id) return ['You can\'t remove yourself.'];
      // The host's own game ends their server if it leaves; nobody else decides that.
      if (s.id === HOST) return ['You can\'t remove the host.'];
      host.kick(s, by.name);
      return [];
    }
    case 'admin': {
      const p = player(rest);
      if (typeof p === 'string') return [p];
      const [s] = p;
      const rec = host.server.players[s.id];
      if (rec.admin) return [`${s.name} is an admin already.`];
      rec.admin = true;
      host.playerChanged(s.id);
      host.say(`${s.name} is now an admin.`);
      return [];
    }
    case 'rename': {
      const known = Object.values(host.server.players).map((r) => r.name);
      const hit = nameAt(rest, known);
      if (!hit) return [`Nobody called ${rest.split(' ')[0] || '(no name)'} has played here.`];
      const [old, wanted] = hit;
      const name = cleanName(wanted);
      if (!name) return ['Say the new name too, e.g. /rename Sam Samira.'];
      const id = Object.keys(host.server.players).find((k) => host.server.players[k].name === old);
      const taken = Object.entries(host.server.players).some(([k, r]) => k !== id && r.name.toLowerCase() === name.toLowerCase());
      if (taken) return [`The name ${name} is taken on this server.`];
      host.server.players[id].name = name;
      const s = host.sessions.get(id);
      if (s) s.name = name;
      const ps = host.engine.players.get(id);
      if (ps) ps.name = name;
      host.playerChanged(id);
      host.say(`${old} is now called ${name}.`);
      return [];
    }
    case 'save':
      try { host.save(); } catch (err) { return [`Saving failed: ${err.message}`]; }
      return ['Saved the world.'];
    default:
      return [`Unknown command /${verb}.`, ...HELP];
  }
}
