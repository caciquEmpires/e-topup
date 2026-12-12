// Test-only transport for Express suites on hosts without TCP loopback.
// Keep the real server, middleware, raw webhook bytes and client HTTP parser.
const { Server, request } = require('node:http');
const { Duplex } = require('node:stream');
const { once } = require('node:events');
const servers = new Map();
let port = 41000;
function endpoint() {
  const stream = new Duplex({
    read() {},
    write(chunk, _enc, done) { this.peer.push(Buffer.from(chunk)); done(); },
    final(done) { this.peer.push(null); done(); }
  });
  stream.setTimeout = stream.setNoDelay = stream.setKeepAlive = () => stream;
  stream.remoteAddress = '127.0.0.1';
  return stream;
}
Server.prototype.listen = function (number, host, ready) {
  if (number !== 0 || host !== '127.0.0.1' || typeof ready !== 'function') throw Error('Test listener only');
  const id = port++;
  servers.set(id, this);
  this.address = () => ({ address: host, family: 'IPv4', port: id });
  this.close = callback => { servers.delete(id); queueMicrotask(callback); return this; };
  queueMicrotask(ready);
  return this;
};
globalThis.fetch = async (url, init = {}) => {
  const target = new URL(url);
  const server = servers.get(Number(target.port));
  if (!server || target.hostname !== '127.0.0.1' || target.protocol !== 'http:') throw Error('Non-local request');
  const body = Buffer.from(init.body ?? '');
  const client = endpoint(), incoming = endpoint();
  client.peer = incoming;
  incoming.peer = client;
  server.emit('connection', incoming);
  const req = request(target, {
    method: init.method ?? 'GET',
    headers: { ...init.headers, 'content-length': body.length, connection: 'close' },
    createConnection: () => client
  });
  const response = once(req, 'response');
  req.end(body);
  const [res] = await response;
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  return new Response([204, 205, 304].includes(res.statusCode) ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers });
};
