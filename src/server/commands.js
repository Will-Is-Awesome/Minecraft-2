// Admin commands typed in chat on a server (multiplayer step 2), e.g. `/mode Sam creative`. Only the
// host and admins may use them; everyone else is told "Only admins can do that." Names are matched
// without case, and may have spaces: the longest name the words start with wins.
import { cleanName } from './host.js';
import { HOST } from '../save/format3.js';
import { DIFFICULTIES } from '../engine/engine.js';

export const HELP = [
  'Commands for admins:',
  '/mode <name> survival|creative: change a player\'s game mode',
  '/tp <name>: go to a player. /tp <name> <name>: send the first to the second',
  '/time day|night|<0-1>: set the time of day',
  '/weather clear|rain|storm: set the weather',
  '/kick <name>: remove a player until they join again',
  '/admin <name>: make a player an admin. /unadmin <name>: take that away',
  '/remove <name>: take a player off the server (they need a new invite)',
  '/invites: the invites still waiting. /revoke <name>|all: drop them',
  '/list: who is playing',
  '/say <text>: tell everyone',
  '/difficulty peaceful|easy|normal|hard',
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
  // Someone who has played here, playing now or not: [id, record, after] or an answer.
  const known = (r) => {
    const recs = Object.entries(host.server.players);
    const hit = nameAt(r, recs.map(([, rec]) => rec.name));
    if (!hit) return `Nobody called ${r.split(' ')[0] || '(no name)'} has played here.`;
    const [id, rec] = recs.find(([, x]) => x.name === hit[0]);
    return [id, rec, hit[1]];
  };
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const waiting = () => host.server.invites.filter((i) => !i.used && !(i.expires && host.clock() > i.expires));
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
      const p = known(rest);
      if (typeof p === 'string') return [p];
      const [id, rec] = p;
      if (host.isAdmin(id)) return [`${rec.name} is an admin already.`];
      rec.admin = true;
      host.playerChanged(id);
      host.say(`${rec.name} is now an admin.`);
      return [];
    }
    case 'unadmin': {
      const p = known(rest);
      if (typeof p === 'string') return [p];
      const [id, rec] = p;
      if (id === HOST) return ['The host is always an admin.'];
      if (!rec.admin) return [`${rec.name} is not an admin.`];
      rec.admin = false;
      host.playerChanged(id);
      return [`${rec.name} is no longer an admin.`];
    }
    case 'remove': {
      const p = known(rest);
      if (typeof p === 'string') return [p];
      const [id, rec] = p;
      if (id === HOST) return ['You can\'t remove the host.'];
      if (id === by.id) return ['You can\'t remove yourself.'];
      const s = host.sessions.get(id);
      if (s) host.kick(s, by.name);
      // Their key is forgotten, so the name is free; what they carried stays in the world's files.
      delete host.server.players[id];
      host.playersChanged();
      return [`${rec.name} was taken off the server. They need a new invite to come back.`];
    }
    case 'invites': {
      const list = waiting();
      if (!list.length) return ['No invites are waiting.'];
      const days = (i) => (i.expires ? `${plural(Math.max(1, Math.ceil((i.expires - host.clock()) / 86400000)), 'day')} left` : 'no end');
      return ['Invites waiting:', ...list.map((i) => `${i.name || '(any name)'}: ${days(i)}`)];
    }
    case 'revoke': {
      if (!rest) return ['Say whose invite, e.g. /revoke Sam, or /revoke all.'];
      const all = rest.toLowerCase() === 'all';
      const drop = new Set(waiting().filter((i) => all || (i.name || '').toLowerCase() === rest.toLowerCase()));
      if (!drop.size) return [all ? 'No invites are waiting.' : `No invite is waiting for ${rest}.`];
      const name = [...drop][0].name;
      host.server.invites = host.server.invites.filter((i) => !drop.has(i));
      host.playersChanged();
      return [`Dropped ${plural(drop.size, 'invite')}${all ? '' : ` for ${name}`}.`];
    }
    case 'list': {
      const on = host.online();
      const max = host.settings.maxPlayers;
      return [on.length ? `${on.length} of ${max} playing: ${on.map((p) => (p.admin ? `${p.name} (admin)` : p.name)).join(', ')}` : `0 of ${max} playing.`];
    }
    case 'say':
      if (!rest) return ['Say what to tell everyone, e.g. /say Back soon.'];
      host.say(rest);
      return [];
    case 'difficulty': {
      const level = rest.toLowerCase();
      if (!Object.hasOwn(DIFFICULTIES, level)) return ['Say peaceful, easy, normal or hard, e.g. /difficulty easy.'];
      e.difficulty = level;
      // A difficulty the settings name follows, so starting the server again does not put the old one back.
      if (host.settings.difficulty) host.settings = { ...host.settings, difficulty: level };
      host.sendWorld();
      return [`The difficulty is now ${level}.`];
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
