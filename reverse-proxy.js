import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import cors from 'cors';

const app = express();

// Enable CORS for all requests with proper headers
app.use(cors({
  origin: ['https://demo.dev-maestra.vottia.me', 'https://dz5upvjnk4ew0.cloudfront.net'],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
}));

// CORS middleware handles OPTIONS requests automatically

// Body parsing middleware for POST requests
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Proxy ALL API calls to your deployed server
app.use('/api', createProxyMiddleware({
  target: 'http://127.0.0.1:3000',
  changeOrigin: true,
  logLevel: 'debug',
  // Skip OPTIONS requests - let CORS middleware handle them
  filter: (pathname, req) => req.method !== 'OPTIONS',
  // Extended timeouts for Zapier calls (20-30 seconds)
  timeout: 60000,        // 60 second socket timeout
  proxyTimeout: 60000,   // 60 second proxy timeout
  // Preserve the full path including /api prefix
  pathRewrite: (path) => path,
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🔄 Proxying ${req.method} ${req.url} to http://127.0.0.1:3000${req.url}`);
  },
  onProxyRes: (proxyRes, req, res) => {
    console.log(`✅ Proxied ${req.method} ${req.url} -> ${proxyRes.statusCode}`);

    // Ensure CORS headers are forwarded
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || 'https://demo.dev-maestra.vottia.me');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  },
  onError: (err, req, res) => {
    console.error('❌ Proxy error:', err);
    res.status(500).json({ error: 'Proxy error' });
  }
}));

app.use('/sanden-dev/api', createProxyMiddleware({
  target: 'http://localhost:3000/sanden-dev/api',
  changeOrigin: true,
  pathRewrite: { '^/sanden-dev/api': '' },
  // Extended timeouts for Zapier calls
  timeout: 60000,
  proxyTimeout: 60000,
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🔄 Proxying ${req.method} ${req.url} to http://localhost:3000/sanden-dev/api${req.url}`);
  },
  onProxyRes: (proxyRes, req, res) => {
    // Ensure CORS headers are forwarded
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || 'https://demo.dev-maestra.vottia.me');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  },
  onError: (err, req, res) => {
    console.error('❌ Proxy error:', err);
    res.status(500).json({ error: 'Proxy error' });
  }
}));

// UI routes proxy to the remote demo site
app.use('/', createProxyMiddleware({
  target: 'https://demo.dev-maestra.vottia.me',
  changeOrigin: true,
  // Extended timeout for long-running streaming responses
  timeout: 90000,        // 90 second socket timeout
  proxyTimeout: 90000,   // 90 second proxy timeout
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🌐 UI: ${req.method} ${req.url} -> demo.dev-maestra.vottia.me`);
  },
  onProxyRes: (proxyRes, req, res) => {
    console.log(`✅ UI: ${req.method} ${req.url} -> ${proxyRes.statusCode}`);
  },
  onError: (err, req, res) => {
    console.error('❌ UI Proxy error:', err);
    res.status(500).json({ error: 'UI proxy error' });
  }
}));

const PORT = 80;
app.listen(PORT, () => {
  console.log(`🚀 Reverse proxy server running on port ${PORT}`);
  console.log(`🌐 UI: http://localhost:${PORT} -> demo.dev-maestra.vottia.me`);
  console.log(`🔄 API calls: http://localhost:${PORT}/api/* -> localhost:3000`);
  console.log(`🎯 UI loads from remote, API calls go to local backend!`);
});
