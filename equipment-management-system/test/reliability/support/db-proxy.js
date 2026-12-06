const net = require('net');

module.exports = function createDbProxy(resolveTarget) {
  const sockets = new Set();
  let listener = null;
  let port = 0;
  let blackhole = false;
  let delayMs = 0;

  const track = (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => socket.destroy());
  };

  const handle = (client) => {
    track(client);
    if (blackhole) return;
    const upstream = net.connect(resolveTarget());
    track(upstream);
    const forward = (from, to) => {
      from.on('data', (chunk) => {
        if (delayMs > 0) setTimeout(() => { if (!to.destroyed) to.write(chunk); }, delayMs);
        else to.write(chunk);
      });
      from.on('end', () => to.end());
    };
    forward(client, upstream);
    forward(upstream, client);
  };

  const listen = () => new Promise((resolve, reject) => {
    listener = net.createServer(handle);
    listener.once('error', reject);
    listener.listen(port, '127.0.0.1', () => {
      port = listener.address().port;
      resolve();
    });
  });

  const dropConnections = () => {
    for (const socket of sockets) socket.destroy();
    sockets.clear();
  };

  return {
    start: listen,
    get port() {
      return port;
    },
    stop: async () => {
      dropConnections();
      if (!listener) return;
      const closing = listener;
      listener = null;
      await new Promise((resolve) => closing.close(resolve));
    },
    resume: async () => {
      blackhole = false;
      if (!listener) await listen();
    },
    cutConnections: dropConnections,
    setBlackhole: (value) => {
      blackhole = value;
      if (!value) return;
      dropConnections();
    },
    setDelay: (ms) => {
      delayMs = ms;
    }
  };
};
