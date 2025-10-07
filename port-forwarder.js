// Simple port forwarder: 80 -> 3000
const net = require('net');

const server = net.createServer((clientSocket) => {
  const serverSocket = net.connect(3000, '127.0.0.1', () => {
    clientSocket.pipe(serverSocket);
    serverSocket.pipe(clientSocket);
  });

  clientSocket.on('error', () => {});
  serverSocket.on('error', () => {});
});

server.listen(80, '0.0.0.0', () => {
  console.log('🚀 Port forwarder: 80 -> 3000');
});

process.on('SIGINT', () => {
  server.close();
  process.exit(0);
});

process.on('SIGTERM', () => {
  server.close();
  process.exit(0);
});
