import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import morgan from 'morgan';

const app = express();
app.use(morgan('dev'));

// Proxy the UI: allow both /chat and /sanden-dev paths
app.use('/chat', createProxyMiddleware({
  target: 'https://demo.dev-maestra.vottia.me',
  changeOrigin: true,
  pathRewrite: { '^/chat': '/sanden-dev' },
  onProxyReq: (proxyReq, req, res) => {
    console.log(`[UI] ${req.method} ${req.url} -> ${proxyReq.protocol}//${proxyReq.host}${proxyReq.path}`);
  },
}));

app.use('/sanden-dev', createProxyMiddleware({
  target: 'https://demo.dev-maestra.vottia.me',
  changeOrigin: true,
}));

// Proxy API to local backend on port 80
app.use(['/api', '/chat/api', '/sanden-dev/api'], createProxyMiddleware({
  target: 'http://127.0.0.1:80',
  changeOrigin: true,
  xfwd: true,
}));

// Simple health endpoint
app.get('/healthz', (req, res) => res.json({ ok: true }));

const PORT = 8080;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Proxy server running: http://0.0.0.0:${PORT}/chat`);
});
