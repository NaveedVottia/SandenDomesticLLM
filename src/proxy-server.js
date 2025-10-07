import express from 'express';
import cors from 'cors';
import { createProxyMiddleware } from 'http-proxy-middleware';

const app = express();
const PORT = 80;

// Middleware
app.use(cors());
app.use(express.json());

// Proxy configuration
const proxyOptions = {
  target: 'http://localhost:3000',
  changeOrigin: true,
  selfHandleResponse: false,
  timeout: 120000,
  proxyTimeout: 120000,
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🔄 [PROXY] ${req.method} ${req.url} -> http://54.150.157.91${req.url}`);
    proxyReq.removeHeader('accept-encoding');
  },
  onProxyRes: (proxyRes, req, res) => {
    console.log(`✅ [PROXY] ${req.method} ${req.url} -> ${proxyRes.statusCode}`);
    // Add CORS headers
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || 'https://demo.dev-maestra.vottia.me');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  },
  onError: (err, req, res) => {
    console.error('❌ [PROXY] Error:', err.message);
    res.status(500).json({ error: 'Proxy error', details: err.message });
  }
};

// Create proxy middleware
const proxy = createProxyMiddleware(proxyOptions);

// Proxy all requests to your local server
app.use('/api', proxy);

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'healthy',
    message: 'Proxy server running',
    target: 'http://localhost:3000'
  });
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🔄 Proxy server running on port ${PORT}`);
  console.log(`📡 Proxying to: http://localhost:3000`);
  console.log(`🔗 Health check: http://localhost:${PORT}/health`);
  console.log(`🎯 UI endpoint: https://demo.dev-maestra.vottia.me/sanden-dev`);
});

export default app;
