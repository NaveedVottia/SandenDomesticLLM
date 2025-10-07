import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import http from 'http';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Enable CORS
app.use(cors({
  origin: '*',
  credentials: false,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
}));

// Log all requests
app.use((req, res, next) => {
  console.log(`📨 [REQUEST] ${req.method} ${req.url}`);
  next();
});

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true}));

// Health endpoint
app.get('/health', (req, res) => {
  console.log('🏥 Health check');
  res.json({ status: 'healthy', timestamp: new Date().toISOString() });
});

// API proxy
app.use('/api/test/stream', createProxyMiddleware({
  target: 'http://localhost:3000',
  changeOrigin: true,
  selfHandleResponse: false,
  timeout: 120000,
  proxyTimeout: 120000,
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🔄 [API PROXY] ${req.method} ${req.url}`);
  },
  onProxyRes: (proxyRes, req, res) => {
    console.log(`✅ [API PROXY] Status: ${proxyRes.statusCode}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Credentials', 'false');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  },
  onError: (err, req, res) => {
    console.error('❌ [API PROXY] Error:', err.message);
    res.status(500).json({ error: 'API proxy error' });
  }
}));

const PORT = 80;
app.listen(PORT, () => {
  console.log(`🚀 Reverse proxy server running on port ${PORT}`);
  console.log(`🌐 UI: http://localhost:${PORT} -> demo.dev-maestra.vottia.me`);
  console.log(`🔄 API calls: http://localhost:${PORT}/api/* -> localhost:3000 (Mastra server)`);
  console.log(`🎯 UI loads from remote, API calls go to local Mastra backend on port 3000!`);
});
