// Simple streaming proxy: port 80 -> port 3000
import http from 'http';
import httpProxy from 'http-proxy';

const proxy = httpProxy.createProxyServer({
  target: 'http://127.0.0.1:3000',
  ws: true,
  timeout: 60000,
  proxyTimeout: 60000
});

proxy.on('error', (err, req, res) => {
  console.error('Proxy error:', err);
  if (res && !res.headersSent) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Proxy error' }));
  }
});

proxy.on('proxyReq', (proxyReq, req, res, options) => {
  // Remove accept-encoding to avoid compression issues
  proxyReq.removeHeader('accept-encoding');
  console.log(`🌐 Proxying ${req.method} ${req.url}`);
});

proxy.on('proxyRes', (proxyRes, req, res) => {
  console.log(`✅ Proxied ${req.method} ${req.url} -> ${proxyRes.statusCode}`);
});

const server = http.createServer((req, res) => {
  proxy.web(req, res);
});

server.listen(80, '0.0.0.0', () => {
  console.log('🚀 Simple streaming proxy: 80 -> 3000');
});

process.on('SIGINT', () => {
  server.close();
  process.exit(0);
});

process.on('SIGTERM', () => {
  server.close();
  process.exit(0);
});
