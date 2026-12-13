// A WebSocket (the page's, Node's, or the server's `ws`) as the connection the secure channel takes:
// { send, onMessage, onClose, close }. Node and page.

/** Wrap an open WebSocket. */
export function socketConn(ws) {
  ws.binaryType = 'arraybuffer';
  const closeCbs = [];
  let closed = false;
  const ended = () => {
    if (closed) return;
    closed = true;
    for (const cb of closeCbs.splice(0)) cb();
  };
  ws.addEventListener('close', ended);
  ws.addEventListener('error', ended);
  return {
    send(data) { if (!closed && ws.readyState === 1) ws.send(data); },
    onMessage(cb) { ws.addEventListener('message', (e) => cb(e.data)); },
    onClose(cb) { if (closed) cb(); else closeCbs.push(cb); },
    close() { try { ws.close(); } catch { /* gone */ } ended(); },
  };
}

/** Open a WebSocket to url and wrap it; rejects when it can't connect within `timeout` ms. */
export function openSocket(url, { timeout = 8000, WebSocketClass = globalThis.WebSocket } = {}) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WebSocketClass(url); } catch (err) { reject(err); return; }
    const timer = setTimeout(() => { try { ws.close(); } catch { /* gone */ } reject(new Error('The server did not answer')); }, timeout);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(socketConn(ws)); });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Could not reach the server')); });
  });
}
