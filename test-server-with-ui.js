import express from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';
import cors from 'cors';

const app = express();

// Enable CORS for all requests
app.use(cors({
  origin: true, // Allow all origins
  credentials: true,
}));

// Parse JSON bodies for all requests
app.use(express.json());

// Debug middleware to log all requests
app.use((req, res, next) => {
  console.log(`📨 ${req.method} ${req.url} - ${req.path}`);
  next();
});

// Health check endpoint
app.get("/health", (req, res) => {
  res.json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    message: "Test server with UI and API",
    endpoints: {
      ui: "/",
      api: "/api/test/stream",
      streamVNext: "/api/stream/test"
    }
  });
});

// Test simple API endpoint
app.post("/test", (req, res) => {
  console.log(`🎯 POST /test route hit!`);
  res.json({ message: "Test endpoint working", body: req.body });
});

// Test API endpoint that actually works (f0ed format)
app.post("/api/test/stream", async (req, res) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const prompt = req.body?.prompt;

    console.log(`🔍 Test stream request received`);
    console.log(`🔍 Messages:`, messages);
    console.log(`🔍 Prompt:`, prompt);

    // Set streaming headers for f0ed protocol
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate message ID
    const messageId = `test-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    // Stream test response in f0ed format
    const testResponse = "これはテストストリーミングレスポンスです。Mastra f0edプロトコルでストリーミングしています。";
    let totalLength = 0;

    for (const char of testResponse) {
      totalLength += char.length;
      res.write(`0:"${char}"\n`);
      await new Promise(resolve => setTimeout(resolve, 50)); // Simulate streaming delay
    }

    // Write finish metadata
    res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
    res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

    console.log(`✅ Test stream complete, length: ${totalLength} characters`);
    res.end();
  } catch (error) {
    console.error("❌ Test stream error:", error);
    res.status(500).json({ error: error.message });
  }
});

// CORS preflight handled by global middleware

// AI SDK v5 compatible streamVNext endpoint
app.post("/api/stream/test", (req, res, next) => {
  console.log(`🎯 POST /api/stream/test route hit!`);
  console.log(`🎯 Request body:`, JSON.stringify(req.body, null, 2));
  console.log(`🎯 Request headers:`, req.headers);
  next();
}, async (req, res) => {

  try {
    // Handle the UI's message format: messages[].parts[].text
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const prompt = req.body?.prompt;

    // Extract text content from the UI's message format
    const processedMessages = messages.map(msg => ({
      role: msg.role,
      content: msg.parts ? msg.parts.map(part => part.text).join(' ') : msg.content || ''
    }));

    console.log(`🔍 AI SDK v5 streamVNext request received`);
    console.log(`🔍 Original messages:`, messages);
    console.log(`🔍 Processed messages:`, processedMessages);
    console.log(`🔍 Prompt:`, prompt);

    // Set headers for AI SDK v5 streaming with CORS
    res.setHeader('Access-Control-Allow-Origin', 'https://demo.dev-maestra.vottia.me');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    // Generate message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // AI SDK v5 format - start with message ID and role
    res.write(`data: {"id":"${messageId}","role":"assistant","content":"","createdAt":"${new Date().toISOString()}"}\n\n`);

    // Stream the response content character by character
    const testResponse = "こんにちは！修理サービスについて何かお手伝いできることはありますか？具体的なご要望やご質問がありましたら、お聞かせください。";
    let content = "";

    for (const char of testResponse) {
      content += char;
      // AI SDK v5 format - update content
      res.write(`data: {"id":"${messageId}","role":"assistant","content":"${content}","createdAt":"${new Date().toISOString()}"}\n\n`);
      await new Promise(resolve => setTimeout(resolve, 30)); // Simulate streaming delay
    }

    // Send finish message
    res.write(`data: {"id":"${messageId}","role":"assistant","content":"${content}","finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${content.length}},"createdAt":"${new Date().toISOString()}"}\n\n`);

    // End with [DONE]
    res.write(`data: [DONE]\n\n`);

    console.log(`✅ AI SDK v5 streamVNext complete, length: ${content.length} characters`);
    res.end();
  } catch (error) {
    console.error("❌ AI SDK v5 streamVNext error:", error);
    res.status(500).json({ error: error.message });
  }
});

// TEMPORARILY DISABLED: Root route for debugging
// app.get('/', (req, res) => {
//   res.send('API Server - UI proxy disabled for debugging');
// });

const PORT = 80; // Run on port 80 for direct access

console.log(`🔄 Attempting to bind to port ${PORT}...`);

const server = app.listen(PORT);

server.on('listening', () => {
  console.log(`✅ Successfully bound to port ${PORT}`);
  console.log(`🚀 Test server with UI and API running on port ${PORT}`);
  console.log(`🔗 UI: http://localhost:${PORT} -> https://demo.dev-maestra.vottia.me/sanden-dev`);
  console.log(`🔗 API: http://localhost:${PORT}/api/test/stream (f0ed streaming)`);
  console.log(`🔗 AI SDK v5: http://localhost:${PORT}/api/stream/test`);
  console.log(`🔗 Health: http://localhost:${PORT}/health`);
  console.log(`🔗 Remote UI can connect to: http://localhost:${PORT}/api/stream/test`);
});

server.on('error', (err) => {
  console.error(`❌ Failed to bind to port ${PORT}:`, err.message);
  console.log(`🔄 Falling back to port 3000...`);

  // Close the failed server
  server.close();

  // Fallback to port 3000
  const fallbackServer = app.listen(3000, () => {
    console.log(`🚀 Test server with UI and API running on port 3000 (fallback)`);
    console.log(`🔗 UI: http://localhost:3000 -> https://demo.dev-maestra.vottia.me/sanden-dev`);
    console.log(`🔗 API: http://localhost:3000/api/test/stream (f0ed streaming)`);
    console.log(`🔗 AI SDK v5: http://localhost:3000/api/stream/test`);
    console.log(`🔗 Health: http://localhost:3000/health`);
    console.log(`🔗 Remote UI can connect to: http://localhost:3000/api/stream/test`);
  });
});

// Serve the static UI from the remote URL (only for non-API routes)
app.use('/', createProxyMiddleware({
  target: 'https://demo.dev-maestra.vottia.me/', // Target the base domain
  changeOrigin: true,
  pathRewrite: {
    '^/': '/sanden-dev/', // Rewrite root to /sanden-dev
  },
  filter: (pathname, req) => {
    // Don't proxy API routes - let them be handled by the API endpoints
    return !pathname.startsWith('/api/') && !pathname.startsWith('/health');
  },
  onProxyReq: (proxyReq, req, res) => {
    console.log(`🌐 Proxying UI ${req.method} ${req.url} to ${proxyReq.protocol}//${proxyReq.host}${proxyReq.path}`);
  },
  onProxyRes: (proxyRes, req, res) => {
    console.log(`✅ UI Response: ${proxyRes.statusCode} for ${req.url}`);
  },
  onError: (err, req, res) => {
    console.error('❌ UI Proxy error:', err);
    res.status(500).send('UI Proxy error');
  }
}));

