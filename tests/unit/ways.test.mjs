// The ways in (multiplayer step 2): addresses on this computer, the router's port mapping (a fake
// router answering SSDP and SOAP on localhost) and wifi announcements.
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import http from 'node:http';
import { addresses, openPort, announce, listen, inviteAddresses } from '../../src/server/ways.js';

const IFACES = {
  lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
  eth0: [{ family: 'IPv4', address: '192.168.1.20', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
  tailscale0: [{ family: 'IPv4', address: '100.101.102.103', internal: false }],
  docker0: [{ family: 'IPv4', address: '8.8.4.4', internal: false }],
};

test('a Tailscale address is listed as tailscale, home addresses as wifi', () => {
  assert.deepEqual(addresses({ interfaces: IFACES }), [
    { kind: 'wifi', host: '192.168.1.20', label: '192.168.1.20' },
    { kind: 'tailscale', host: '100.101.102.103', label: '100.101.102.103' },
  ]);
  const named = addresses({ interfaces: IFACES, tailscaleName: 'crew-pc' });
  assert.deepEqual(named[1], { kind: 'tailscale', host: '100.101.102.103', label: 'crew-pc' });
  assert.deepEqual(inviteAddresses(named, 47474, '81.2.3.4'), ['192.168.1.20:47474', '100.101.102.103:47474', '81.2.3.4:47474']);
});

// A router on localhost: SSDP on a UDP port, its description and control on HTTP.
async function fakeRouter({ answer = true } = {}) {
  const calls = [];
  const web = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      if (req.url === '/desc.xml') {
        res.end(`<?xml version="1.0"?><root><device><deviceList><device><deviceList><device><serviceList><service>
          <serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl/IPConn</controlURL>
          </service></serviceList></device></deviceList></device></deviceList></device></root>`);
        return;
      }
      const action = /#(\w+)"?$/.exec(req.headers.soapaction || '')?.[1];
      calls.push({ action, body });
      const out = action === 'GetExternalIPAddress' ? '<NewExternalIPAddress>81.2.3.4</NewExternalIPAddress>' : '';
      res.setHeader('Content-Type', 'text/xml');
      res.end(`<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:${action}Response xmlns:u="urn:schemas-upnp-org:service:WANIPConnection:1">${out}</u:${action}Response></s:Body></s:Envelope>`);
    });
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const udp = dgram.createSocket('udp4');
  udp.on('message', (msg, rinfo) => {
    if (!answer || !/M-SEARCH/.test(String(msg))) return;
    const reply = `HTTP/1.1 200 OK\r\nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\nLOCATION: http://127.0.0.1:${web.address().port}/desc.xml\r\n\r\n`;
    udp.send(reply, rinfo.port, rinfo.address);
  });
  await new Promise((r) => udp.bind(0, '127.0.0.1', r));
  return { calls, port: udp.address().port, close: () => { web.close(); udp.close(); } };
}

test('a fake router maps the port and gives the public address', async () => {
  const router = await fakeRouter();
  const mapped = await openPort(47474, { ssdpAddress: '127.0.0.1', ssdpPort: router.port, timeoutMs: 2000 });
  assert.equal(mapped.ok, true);
  assert.equal(mapped.external, '81.2.3.4');
  const add = router.calls.find((c) => c.action === 'AddPortMapping');
  assert.ok(add, 'asked for a mapping');
  assert.match(add.body, /<NewExternalPort>47474<\/NewExternalPort>/);
  assert.match(add.body, /<NewInternalPort>47474<\/NewInternalPort>/);
  assert.match(add.body, /<NewProtocol>TCP<\/NewProtocol>/);
  assert.match(add.body, /<NewInternalClient>127\.0\.0\.1<\/NewInternalClient>/);
  await mapped.close();
  assert.ok(router.calls.some((c) => c.action === 'DeletePortMapping'), 'the mapping is taken away on close');
  router.close();
});

test('no router answers within the timeout', async () => {
  const router = await fakeRouter({ answer: false });
  const t0 = Date.now();
  const mapped = await openPort(47474, { ssdpAddress: '127.0.0.1', ssdpPort: router.port, timeoutMs: 300 });
  assert.equal(mapped.ok, false);
  assert.equal(mapped.external, null);
  assert.ok(Date.now() - t0 < 1500);
  await mapped.close();
  router.close();
});

test('an announcement is heard', async () => {
  const heard = [];
  const ear = await listen((s) => heard.push(s), { group: '127.0.0.1', port: 0 });
  const mouth = announce({ name: 'Crew world', port: 47474, fingerprint: 'bh-abc', version: '2.6.0' }, { group: '127.0.0.1', port: ear.port, every: 50 });
  const end = Date.now() + 2000;
  while (!heard.length && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  mouth.stop();
  ear.stop();
  assert.ok(heard.length > 0);
  assert.deepEqual(heard[0], { name: 'Crew world', address: '127.0.0.1:47474', fingerprint: 'bh-abc', version: '2.6.0' });
});
