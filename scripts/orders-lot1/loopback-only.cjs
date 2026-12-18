const net = require('node:net');
const connect = net.Socket.prototype.connect;

net.Socket.prototype.connect = function (...args) {
  const target = Array.isArray(args[0]) ? args[0][0] : args[0];
  const path = typeof target === 'string' ? target : target?.path;
  // tsx utilise un canal IPC local pour son lanceur de tests.
  const tsxLocalPipe = typeof path === 'string' &&
    /^(?:\\\\[.?]\\pipe\\.+\.pipe|\/[^\0]*\/tsx-\d+\/[\w.-]+\.pipe)$/.test(path);
  const host = typeof target === 'number' ? args[1] : target?.host;
  if (!tsxLocalPipe && !['127.0.0.1', '::1', 'localhost'].includes(host)) {
    throw new Error('Les tests Commandes autorisent uniquement les connexions locales');
  }
  return connect.apply(this, args);
};
