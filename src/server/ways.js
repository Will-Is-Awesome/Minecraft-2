// The ways in to a server (multiplayer step 2): this computer's addresses on the home wifi and on
// Tailscale, the router's port mapping (UPnP) for friends outside the home, and announcements on
// the home wifi so games there list the server by themselves. No outside service is asked
// anything: the public address comes from the router, or is unknown. Node only.
import os from 'node:os';
import dgram from 'node:dgram';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { Buffer } from 'node:buffer';

export const ANNOUNCE_GROUP = '239.255.47.47';
export const ANNOUNCE_PORT = 47475;
/** Said when the router would not open the port. */
export const OUTSIDE_NOTE = 'Friends outside your home can join only if the router lets them in.';

const ip4 = (a) => a.split('.').map(Number);
const isPrivate = (a) => { const [x, y] = ip4(a); return x === 10 || (x === 172 && y >= 16 && y < 32) || (x === 192 && y === 168); };
const isTailscale = (a) => { const [x, y] = ip4(a); return x === 100 && y >= 64 && y < 128; }; // 100.64.0.0/10
const isMulticast = (a) => { const [x] = ip4(a); return x >= 224 && x < 240; };

/**
 * This computer's addresses friends can use: [{ kind: 'wifi' | 'tailscale', host, label }], home
 * wifi first. label: the Tailscale machine name when known, else the address.
 */
export function addresses({ interfaces = os.networkInterfaces(), tailscaleName = null } = {}) {
  const wifi = [], ts = [];
  for (const list of Object.values(interfaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal) continue;
      if (isTailscale(a.address)) ts.push({ kind: 'tailscale', host: a.address, label: tailscaleName || a.address });
      else if (isPrivate(a.address)) wifi.push({ kind: 'wifi', host: a.address, label: a.address });
    }
  }
  return [...wifi, ...ts];
}

/** The machine's name on Tailscale (from `tailscale status --json`), or null. */
export function tailscaleName({ timeoutMs = 2000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFile('tailscale', ['status', '--json'], { timeout: timeoutMs, windowsHide: true }, (err, out) => {
        if (err) { resolve(null); return; }
        try {
          const self = JSON.parse(out).Self;
          const name = self?.HostName || String(self?.DNSName || '').split('.')[0];
          resolve(name ? String(name).slice(0, 63) : null);
        } catch { resolve(null); }
      });
    } catch { resolve(null); }
  });
}

/** What goes in an invite, in order: wifi, Tailscale, the internet (when the router said). */
export function inviteAddresses(list, port, external = null) {
  const out = list.map((a) => `${a.host}:${port}`);
  if (external) out.push(`${external}:${port}`);
  return out.slice(0, 8);
}

// ---------- The router (UPnP Internet Gateway Device) ----------
const SERVICES = ['WANIPConnection:2', 'WANIPConnection:1', 'WANPPPConnection:1'].map((s) => `urn:schemas-upnp-org:service:${s}`);

function request(url, { method = 'GET', headers = {}, body = null, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers, timeout: timeoutMs }, (res) => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { text += d; if (text.length > 1 << 20) req.destroy(new Error('too big')); });
      res.on('end', () => resolve({ status: res.statusCode, text, local: req.socket?.localAddress }));
    });
    req.on('timeout', () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const tag = (xml, name) => new RegExp(`<(?:\\w+:)?${name}>([^<]*)</(?:\\w+:)?${name}>`).exec(xml)?.[1] ?? null;

/** Find the router on the network: the URL of its description, or null within timeoutMs. */
function discover({ ssdpAddress, ssdpPort, timeoutMs }) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    const done = (v) => { clearTimeout(timer); try { sock.close(); } catch { /* closed */ } resolve(v); };
    const timer = setTimeout(() => done(null), timeoutMs);
    sock.on('error', () => done(null));
    sock.on('message', (msg) => {
      const loc = /^location:\s*(\S+)/im.exec(String(msg))?.[1];
      if (loc && /^http:\/\//.test(loc)) done(loc);
    });
    sock.bind(0, () => {
      for (const st of ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:service:WANIPConnection:1']) {
        const m = `M-SEARCH * HTTP/1.1\r\nHOST: ${ssdpAddress}:${ssdpPort}\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ${st}\r\n\r\n`;
        sock.send(m, ssdpPort, ssdpAddress, () => {});
      }
    });
  });
}

async function soap(control, service, action, args, timeoutMs) {
  const inner = Object.entries(args).map(([k, v]) => `<${k}>${v}</${k}>`).join('');
  const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:${action} xmlns:u="${service}">${inner}</u:${action}></s:Body></s:Envelope>`;
  const res = await request(control, {
    method: 'POST', timeoutMs, body,
    headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${service}#${action}"`, 'Content-Length': Buffer.byteLength(body) },
  });
  if (res.status !== 200) throw new Error(`${action}: ${tag(res.text, 'errorDescription') || res.status}`);
  return res;
}

/**
 * Ask the router to pass TCP `port` to this computer, and for its public address. Resolves within
 * about timeoutMs to { ok, external: 'a.b.c.d' | null, close() } (close takes the mapping away).
 */
export async function openPort(port, { timeoutMs = 3000, ssdpAddress = '239.255.255.250', ssdpPort = 1900 } = {}) {
  const none = { ok: false, external: null, close: async () => {} };
  const deadline = Date.now() + timeoutMs;
  const left = () => Math.max(100, deadline - Date.now());
  try {
    const loc = await discover({ ssdpAddress, ssdpPort, timeoutMs });
    if (!loc) return none;
    const desc = await request(loc, { timeoutMs: left() });
    let service = null, control = null;
    for (const block of desc.text.split(/<service>/i).slice(1)) {
      const type = tag(block, 'serviceType');
      if (SERVICES.includes(type)) { service = type; control = tag(block, 'controlURL'); break; }
    }
    if (!service || !control) return none;
    const controlUrl = new URL(control, tag(desc.text, 'URLBase') || loc).href;
    const internal = desc.local?.replace(/^::ffff:/, '');
    if (!internal) return none;
    const mapping = { NewRemoteHost: '', NewExternalPort: port, NewProtocol: 'TCP' };
    await soap(controlUrl, service, 'AddPortMapping', {
      ...mapping, NewInternalPort: port, NewInternalClient: internal, NewEnabled: 1,
      NewPortMappingDescription: 'Blockhaven', NewLeaseDuration: 0,
    }, left());
    let external = null;
    try {
      const ip = tag((await soap(controlUrl, service, 'GetExternalIPAddress', {}, left())).text, 'NewExternalIPAddress');
      if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip) && !isPrivate(ip)) external = ip;
    } catch { /* mapped, address unknown */ }
    return {
      ok: true, external,
      close: async () => { try { await soap(controlUrl, service, 'DeletePortMapping', mapping, 2000); } catch { /* the router forgets it */ } },
    };
  } catch {
    return none;
  }
}

// ---------- Announcements on the home wifi ----------
/**
 * Say on the home wifi, every `every` ms, that a server is here: { name, port, fingerprint,
 * version }. Returns { stop() }.
 */
export function announce({ name, port, fingerprint, version }, { group = ANNOUNCE_GROUP, port: to = ANNOUNCE_PORT, every = 2000 } = {}) {
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const msg = Buffer.from(JSON.stringify({ bh: 1, name: String(name).slice(0, 100), port, fingerprint, version }));
  let timer = null, stopped = false;
  const send = () => { if (!stopped) sock.send(msg, to, group, () => {}); };
  sock.on('error', () => {});
  sock.bind(0, () => {
    if (stopped) return;
    if (isMulticast(group)) { try { sock.setMulticastTTL(1); } catch { /* default */ } }
    send();
    timer = setInterval(send, every);
  });
  return { stop() { stopped = true; clearInterval(timer); try { sock.close(); } catch { /* closed */ } } };
}

/**
 * Hear servers on the home wifi: cb({ name, address: 'host:port', fingerprint, version }) for each
 * announcement. Resolves to { port, stop() } once listening (port: where, for tests).
 */
export function listen(cb, { group = ANNOUNCE_GROUP, port = ANNOUNCE_PORT } = {}) {
  return new Promise((resolve) => {
    const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const stop = () => { try { sock.close(); } catch { /* closed */ } };
    sock.on('error', () => { stop(); resolve({ port: 0, stop }); });
    sock.on('message', (buf, rinfo) => {
      if (buf.length > 2048) return;
      let m;
      try { m = JSON.parse(String(buf)); } catch { return; }
      if (!m || m.bh !== 1 || typeof m.name !== 'string' || !Number.isInteger(m.port) || m.port < 1 || m.port > 65535) return;
      if (typeof m.fingerprint !== 'string' || !/^bh-[a-z2-7]{1,40}$/.test(m.fingerprint)) return;
      cb({ name: m.name.slice(0, 100), address: `${rinfo.address}:${m.port}`, fingerprint: m.fingerprint, version: String(m.version ?? '').slice(0, 40) });
    });
    sock.bind(port, () => {
      if (isMulticast(group)) { try { sock.addMembership(group); } catch { /* no multicast here */ } }
      resolve({ port: sock.address().port, stop });
    });
  });
}
