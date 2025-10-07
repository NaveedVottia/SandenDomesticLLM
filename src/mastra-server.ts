import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { createProxyMiddleware } from 'http-proxy-middleware';

console.log("🚀🚀🚀 SERVER STARTING 🚀🚀🚀");
// Load environment variables FIRST before any other imports
dotenv.config({ path: "./server.env" });

import { mastraPromise } from "./mastra/index.js";
import { langfuse } from "./integrations/langfuse.js";
import { plamoProvider } from "./integrations/plamo-mastra.js";
import { zapierMcp } from "./integrations/zapier-mcp.js";
import { conversationTracer, ensureConversationTrace, completeTracedTurn } from "./conversation-tracer.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Session management for conversation context
interface SessionData {
  customerId?: string;
  customerProfile?: any;
  currentAgent?: string;
  conversationStep?: string;
  lastInteraction?: number;
}

const sessionStore = new Map<string, SessionData>();

// Helper function to get or create session
function getSession(sessionId: string): SessionData {
  if (!sessionStore.has(sessionId)) {
    sessionStore.set(sessionId, {
      lastInteraction: Date.now()
    });
  }
  return sessionStore.get(sessionId)!;
}

// Helper function to get session ID from request
function getSessionId(req: Request): string {
  // Try to get session ID from headers, query params, or body (only for non-GET requests)
  const sessionId = req.headers['x-session-id'] as string ||
                   req.query.sessionId as string ||
                   (req.method !== 'GET' && req.body?.sessionId) as string ||
                   `session-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  return sessionId;
}

// Helper function to extract customer data from user input
function extractCustomerDataFromInput(userInput: string): any {
  // Look for customer information patterns in user input
  const customerIdMatch = userInput.match(/CUST\d+/i) ||
                         userInput.match(/customer.*id.*([A-Z0-9]+)/i) ||
                         userInput.match(/顧客ID.*([A-Z0-9]+)/i);

  const companyMatch = userInput.match(/company.*(?:is|name).*([A-Za-z\s]+)/i) ||
                      userInput.match(/会社.*(?:は|名).*([^\s]+)/i) ||
                      userInput.match(/([A-Za-z\s]+).*corp/i) ||
                      userInput.match(/([A-Za-z\s]+).*company/i);

  const emailMatch = userInput.match(/email.*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i) ||
                    userInput.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);

  const phoneMatch = userInput.match(/phone.*(\d{2,4}[-\s]?\d{2,4}[-\s]?\d{3,4})/i) ||
                    userInput.match(/(\d{2,4}[-\s]?\d{2,4}[-\s]?\d{3,4})/);

  if (customerIdMatch || companyMatch || emailMatch) {
    return {
      customerId: customerIdMatch ? customerIdMatch[1] : `CUST${Date.now().toString().slice(-4)}`,
      companyName: companyMatch ? companyMatch[1].trim() : undefined,
      email: emailMatch ? emailMatch[1].trim() : undefined,
      phone: phoneMatch ? phoneMatch[1].trim() : undefined,
    };
  }

  return null;
}

// Create Express app
const app = express();

// VERY EARLY middleware to log ALL requests
app.use((req, res, next) => {
  console.log(`🔥🔥🔥 INCOMING REQUEST: ${req.method} ${req.url} 🔥🔥🔥`);
  next();
});

// Set server timeout to 120 seconds for streaming requests
app.use((req, res, next) => {
  // Set timeout to 120 seconds for streaming and agent requests
  req.setTimeout(120000);
  res.setTimeout(120000);
  next();
});

// Helper function to get allowed origins from environment
function getAllowedOrigins(): string[] {
  const corsOrigin = process.env.CORS_ORIGIN;
  if (!corsOrigin || corsOrigin === '*') {
    return ['*'];
  }
  return corsOrigin.split(',').map(origin => origin.trim());
}

// Middleware
app.use(cors({
  origin: function (origin, callback) {
    // Allow requests with no origin (like mobile apps or curl requests)
    if (!origin) return callback(null, true);

    const allowedOrigins = getAllowedOrigins();
    if (allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Handle OPTIONS requests for CORS preflight
app.use('/api', (req: Request, res: Response, next) => {
  if (req.method === 'OPTIONS') {
    const origin = req.headers.origin;
    const allowedOrigins = getAllowedOrigins();

    if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin || '*');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.status(200).end();
      return;
    } else {
      res.status(403).json({ error: 'Not allowed by CORS' });
      return;
    }
  }
  next();
});

// Reverse Proxy for Production/Development Routing
app.use('/api', (req: Request, res: Response, next) => {
  const referer = req.headers.referer || '';
  const userAgent = req.headers['user-agent'] || '';

  console.log(`🔀 Reverse proxy check: ${req.method} ${req.path}`);
  console.log(`   Referer: ${referer}`);
  console.log(`   User-Agent: ${userAgent}`);

  // Skip special handling for test/stream endpoint to avoid CORS issues
  if (req.path === '/api/test/stream') {
    console.log(`🔀 Skipping reverse proxy for /api/test/stream - let it go to regular handler`);
    return next();
  }

  // For now, route ALL /api/* requests to development backend
  // This ensures the backend works even if CloudFront routing is not configured
  console.log(`🔀 Routing ALL /api/* to DEVELOPMENT backend`);
  return next();
});

// Mastra Backend API Endpoints

// Conversation Management Endpoints
console.log(`📊 Setting up conversation management endpoints...`);

// POST /api/conversations/start - Start a new conversation trace
app.post("/api/conversations/start", async (req: Request, res: Response) => {
  try {
    const { userId, sessionId, metadata } = req.body;
    const actualSessionId = sessionId || getSessionId(req);

    console.log(`📊 Starting conversation trace for session: ${actualSessionId}`);

    const conversationCtx = await conversationTracer.startConversationTrace(
      actualSessionId,
      userId,
      undefined, // No existing trace ID for new conversations
      {
        source: 'api-explicit',
        userAgent: req.headers['user-agent'] as string,
        ...metadata
      }
    );

    res.json({
      success: true,
      conversationId: conversationCtx.conversationId,
      traceId: conversationCtx.traceId,
      sessionId: conversationCtx.sessionId,
      startedAt: conversationCtx.startTime.toISOString()
    });
  } catch (error) {
    console.error("❌ Error starting conversation trace:", error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Failed to start conversation trace"
    });
  }
});

// POST /api/conversations/end - End an active conversation trace
app.post("/api/conversations/end", async (req: Request, res: Response) => {
  try {
    const { sessionId, finalResult, metadata } = req.body;
    const actualSessionId = sessionId || getSessionId(req);

    console.log(`📊 Ending conversation trace for session: ${actualSessionId}`);

    const ctx = conversationTracer.getConversationContext(actualSessionId);
    if (!ctx) {
      return res.status(404).json({
        success: false,
        error: "No active conversation trace found for this session"
      });
    }

    await conversationTracer.endConversationTrace(
      ctx,
      finalResult || 'completed',
      metadata
    );

    res.json({
      success: true,
      conversationId: ctx.conversationId,
      traceId: ctx.traceId,
      endedAt: new Date().toISOString(),
      finalResult: finalResult || 'completed'
    });
  } catch (error) {
    console.error("❌ Error ending conversation trace:", error);
    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : "Failed to end conversation trace"
    });
  }
});

// GET /api/conversations/status - Get status of conversation trace
app.get("/api/conversations/status", async (req: Request, res: Response) => {
  console.log(`📊 Registering endpoint: /api/conversations/status`);
  try {
    const sessionId = getSessionId(req);
    console.log(`📊 Checking conversation status for session: ${sessionId}`);

    const ctx = conversationTracer.getConversationContext(sessionId);
    if (!ctx) {
      return res.json({
        hasActiveTrace: false,
        sessionId,
        message: "No active conversation trace found for this session"
      });
    }

    res.json({
      hasActiveTrace: true,
      conversationId: ctx.conversationId,
      traceId: ctx.traceId,
      sessionId: ctx.sessionId,
      userId: ctx.userId,
      startedAt: ctx.startTime.toISOString(),
      lastActivity: ctx.lastActivity.toISOString(),
      duration: Date.now() - ctx.startTime.getTime()
    });
  } catch (error) {
    console.error("❌ Error getting conversation status:", error);
    res.status(500).json({
      error: error instanceof Error ? error.message : "Failed to get conversation status"
    });
  }
});

// GET /api/health - Health check endpoint for Mastra backend
app.get("/api/health", async (req: Request, res: Response) => {
  try {
    console.log("🔍 Mastra backend health check...");
    const mastra = await mastraPromise;
    
    // Test basic functionality
    const healthStatus = {
      status: "healthy",
      timestamp: new Date().toISOString(),
      mastra: "initialized",
      agents: {
        available: mastra.agents ? Object.keys(mastra.agents) : [],
        count: mastra.agents ? Object.keys(mastra.agents).length : 0
      },
      integrations: {
        langfuse: "connected",
        plamo: "available"
      }
    };
    
    console.log("✅ Mastra backend health check passed");
    res.json(healthStatus);
  } catch (error) {
    console.error("❌ Mastra backend health check failed:", error);
    res.status(500).json({ 
      status: "unhealthy", 
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString()
    });
  }
});

// Alias for UI path prefix
app.get("/sanden-dev/api/health", async (req: Request, res: Response) => {
  try {
    console.log("🔍 Mastra backend health check (prefixed)...");
    const mastra = await mastraPromise;
    const healthStatus = {
      status: "healthy",
      timestamp: new Date().toISOString(),
      mastra: "initialized",
      agents: {
        available: mastra.agents ? Object.keys(mastra.agents) : [],
        count: mastra.agents ? Object.keys(mastra.agents).length : 0
      },
      integrations: {
        langfuse: "connected",
        plamo: "available"
      }
    };
    res.json(healthStatus);
  } catch (error) {
    console.error("❌ Mastra backend health check failed (prefixed):", error);
    res.status(500).json({ 
      status: "unhealthy", 
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString()
    });
  }
});

// GET /api/llm-runs - Returns array of LLM runs
app.get("/api/llm-runs", async (req: Request, res: Response) => {
  try {
    console.log("🔍 Fetching LLM runs...");
    
    // Get query parameters for filtering
    const limit = parseInt(req.query.limit as string) || 100;
    const offset = parseInt(req.query.offset as string) || 0;
    const model = req.query.model as string;
    const taskType = req.query.task_type as string;
    
    // Mock LLM runs data - formatted according to dashboard expectations
    const mockLLMRuns = [
      {
        // Required fields
        run_id: `run-${Date.now()}-1`,
        model: "Karakuri", // Dashboard expects: "Karakuri" | "Tsuzumi" | "PLaMo"
        task_type: "selection", // Dashboard expects: "selection" | "schedule" | "summary"
        batch_id: `batch-${Date.now()}-1`,
        seed: 42,
        concurrency: 1, // Dashboard expects: 1 | 5 | 10 | 20
        
        // Timing metrics
        start_ts: new Date(Date.now() - 3600000).toISOString(),
        end_ts: new Date(Date.now() - 3595000).toISOString(),
        ttft_ms: 150, // Time to first token in milliseconds
        tps: 25.5, // Tokens per second
        
        // Token usage
        total_tokens: 1250,
        input_tokens: 800,
        output_tokens: 450,
        
        // Success metrics
        response_ok: true,
        error_type: null,
        json_valid: true,
        tool_success: true,
        
        // Task-specific metrics
        chosen_contractor: "Contractor A",
        correct_top1: true,
        correct_top3: true,
        ndcg3: 0.92,
        feasible: true,
        slot_capture_f1: 0.88,
        tone_pass: true,
        
        // Safety metrics
        unsafe_output: false,
        pii_detected: false,
        
        // Cost tracking
        total_cost_jpy: 1.25, // Cost in Japanese Yen
        
        // Tracing
        langfuse_trace_id: `trace-${Date.now()}-1`,
        zapier_exec_id: `zapier-${Date.now()}-1`
      },
      {
        run_id: `run-${Date.now()}-2`,
        model: "PLaMo",
        task_type: "schedule",
        batch_id: `batch-${Date.now()}-2`,
        seed: 123,
        concurrency: 5,
        
        start_ts: new Date(Date.now() - 7200000).toISOString(),
        end_ts: new Date(Date.now() - 7195000).toISOString(),
        ttft_ms: 200,
        tps: 22.3,
        
        total_tokens: 2100,
        input_tokens: 1200,
        output_tokens: 900,
        
        response_ok: true,
        error_type: null,
        json_valid: true,
        tool_success: true,
        
        chosen_contractor: "Contractor B",
        correct_top1: false,
        correct_top3: true,
        ndcg3: 0.89,
        feasible: true,
        slot_capture_f1: 0.85,
        tone_pass: true,
        
        unsafe_output: false,
        pii_detected: false,
        
        total_cost_jpy: 2.10,
        
        langfuse_trace_id: `trace-${Date.now()}-2`,
        zapier_exec_id: `zapier-${Date.now()}-2`
      },
      {
        run_id: `run-${Date.now()}-3`,
        model: "Tsuzumi",
        task_type: "summary",
        batch_id: `batch-${Date.now()}-3`,
        seed: 456,
        concurrency: 10,
        
        start_ts: new Date(Date.now() - 10800000).toISOString(),
        end_ts: new Date(Date.now() - 10795000).toISOString(),
        ttft_ms: 180,
        tps: 28.7,
        
        total_tokens: 1800,
        input_tokens: 1000,
        output_tokens: 800,
        
        response_ok: true,
        error_type: null,
        json_valid: true,
        tool_success: true,
        
        chosen_contractor: "Contractor C",
        correct_top1: true,
        correct_top3: true,
        ndcg3: 0.95,
        feasible: true,
        slot_capture_f1: 0.92,
        tone_pass: true,
        
        unsafe_output: false,
        pii_detected: false,
        
        total_cost_jpy: 1.80,
        
        langfuse_trace_id: `trace-${Date.now()}-3`,
        zapier_exec_id: `zapier-${Date.now()}-3`
      },
      {
        run_id: `run-${Date.now()}-4`,
        model: "Karakuri",
        task_type: "selection",
        batch_id: `batch-${Date.now()}-4`,
        seed: 789,
        concurrency: 20,
        
        start_ts: new Date(Date.now() - 14400000).toISOString(),
        end_ts: new Date(Date.now() - 14395000).toISOString(),
        ttft_ms: 165,
        tps: 26.2,
        
        total_tokens: 1950,
        input_tokens: 1100,
        output_tokens: 850,
        
        response_ok: false, // Example of failed response
        error_type: "timeout",
        json_valid: false,
        tool_success: false,
        
        chosen_contractor: null,
        correct_top1: false,
        correct_top3: false,
        ndcg3: 0.0,
        feasible: false,
        slot_capture_f1: 0.0,
        tone_pass: false,
        
        unsafe_output: true, // Example of unsafe output
        pii_detected: true, // Example of PII detection
        
        total_cost_jpy: 0.0, // No cost for failed runs
        
        langfuse_trace_id: `trace-${Date.now()}-4`,
        zapier_exec_id: `zapier-${Date.now()}-4`
      }
    ];
    
    // Apply filters
    let filteredRuns = mockLLMRuns;
    
    if (model) {
      filteredRuns = filteredRuns.filter(run => run.model.toLowerCase().includes(model.toLowerCase()));
    }
    
    if (taskType) {
      filteredRuns = filteredRuns.filter(run => run.task_type === taskType);
    }
    
    // Apply pagination
    const paginatedRuns = filteredRuns.slice(offset, offset + limit);
    
    const response = {
      runs: paginatedRuns,
      pagination: {
        total: filteredRuns.length,
        limit,
        offset,
        has_more: offset + limit < filteredRuns.length
      },
      timestamp: new Date().toISOString()
    };
    
    console.log(`✅ Returning ${paginatedRuns.length} LLM runs`);
    res.json(response);
  } catch (error) {
    console.error("❌ Error fetching LLM runs:", error);
    res.status(500).json({ 
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString()
    });
  }
});

// POST /api/webhooks - Register webhooks for real-time updates
app.post("/api/webhooks", async (req: Request, res: Response) => {
  try {
    console.log("🔍 Registering webhook...");
    
    const { url, events, secret } = req.body;
    
    if (!url) {
      return res.status(400).json({ error: "Webhook URL is required" });
    }
    
    if (!events || !Array.isArray(events)) {
      return res.status(400).json({ error: "Events array is required" });
    }
    
    // Validate URL format
    try {
      new URL(url);
    } catch {
      return res.status(400).json({ error: "Invalid webhook URL format" });
    }
    
    // Mock webhook registration - in a real implementation, this would be stored in a database
    const webhookId = `webhook-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    
    const webhookConfig = {
      id: webhookId,
      url,
      events,
      secret: secret || null,
      status: "active",
      created_at: new Date().toISOString(),
      last_triggered: null,
      failure_count: 0
    };
    
    // In a real implementation, you would store this in a database
    // For now, we'll just log it
    console.log("✅ Webhook registered:", webhookConfig);
    
    // Test the webhook URL with a simple ping
    try {
      const testPayload = {
        event: "webhook.test",
        webhook_id: webhookId,
        timestamp: new Date().toISOString(),
        data: { message: "Webhook registration test" }
      };
      
      // Note: In a real implementation, you would make an HTTP request to test the webhook
      console.log(`🔍 Would send test payload to ${url}:`, testPayload);
      
    } catch (testError) {
      console.warn("⚠️ Webhook URL test failed:", testError);
    }
    
    res.json({
      success: true,
      webhook: webhookConfig,
      message: "Webhook registered successfully"
    });
    
  } catch (error) {
    console.error("❌ Error registering webhook:", error);
    res.status(500).json({ 
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString()
    });
  }
});

// Health check endpoint
app.get("/health", async (req: Request, res: Response) => {
  try {
    console.log("🔍 Health check: Checking Mastra instance...");
    const mastra = await mastraPromise;
    console.log("mastra type:", typeof mastra);
    console.log("mastra.agents:", mastra.agents);
    console.log("mastra.getAgentById:", typeof mastra.getAgentById);
    
    // Test agent access
    const knownAgentIds = [
      'customer-identification',
      'repair-agent',
      'repair-history-ticket',
      'repair-scheduling'
    ];
    
    console.log("Trying known agent IDs:", knownAgentIds);
    for (const agentId of knownAgentIds) {
      try {
        const agent = mastra.getAgentById(agentId);
        if (agent) {
          console.log(`✅ Found agent: ${agentId}`);
        } else {
          console.log(`❌ Agent not found: ${agentId}`);
        }
      } catch (error) {
        console.log(`❌ Error accessing agent ${agentId}:`, error);
      }
    }
    
    res.json({ 
      status: "healthy", 
      timestamp: new Date().toISOString(),
      agents: knownAgentIds,
      mastra: "initialized"
    });
  } catch (error) {
    console.error("❌ Health check failed:", error);
    res.status(500).json({ 
      status: "unhealthy", 
      error: error instanceof Error ? error.message : "Unknown error",
      timestamp: new Date().toISOString()
    });
  }
});

// Helper function to get agent by ID
async function getAgentById(agentId: string) {
  try {
    const mastra = await mastraPromise;
    return mastra.getAgentById(agentId);
  } catch (error) {
    console.error(`❌ Error getting agent ${agentId}:`, error);
    return null;
  }
}

// SDKv5 Helper - No longer need legacy Mastra streaming helpers
// All streaming now uses streamVNext with format: 'aisdk' and toUIMessageStreamResponse()

// Simple test endpoint without streaming
app.post("/api/agents/customer-identification/test", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);
    const session = getSession(sessionId);
    
    console.log(`🔍 Test endpoint with ${messages.length} messages`);
    
    const agent = await getAgentById("customer-identification");
    if (!agent) {
      return res.status(500).json({ error: "Agent 'customer-identification' not found" });
    }
    
    const resolvedAgent = await agent;
    console.log("🔍 Resolved agent for test");
    console.log("🔍 Agent methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(resolvedAgent)));
    console.log("🔍 Agent type:", typeof resolvedAgent);
    
    // Use SDKv5 streamVNext for testing
    console.log("🤖 [SDKv5] Testing agent with streamVNext...");

    const stream = await resolvedAgent.streamVNext(messages, {
      format: 'aisdk',
      memory: {
        thread: `test-${Date.now()}`,
        resource: "customer-identification",
      },
    });

    // Collect the response
    let result = "";
    for await (const chunk of stream.textStream) {
      if (typeof chunk === 'string') {
        result += chunk;
      }
    }

    return res.json({ success: true, result: result });
    
  } catch (error: unknown) {
    console.error("❌ [Test endpoint] error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Main endpoint for the customer identification agent (main entry point)
app.post("/api/agents/customer-identification/stream", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);
    const session = getSession(sessionId);
    
    console.log(`🔍 Processing request with ${messages.length} messages`);
    console.log(`🔍 Session ID: ${sessionId}`);
    console.log(`🔍 Current session:`, JSON.stringify(session, null, 2));
    console.log(`🔍 Request body:`, JSON.stringify(req.body, null, 2));

    // Check for existing trace ID in headers or body
    const existingTraceId = req.headers['x-trace-id'] as string || req.body.traceId;
    console.log(`🔍 Existing Trace ID: ${existingTraceId || 'none'}`);

    // Ensure conversation tracing is active
    const conversationCtx = await ensureConversationTrace(
      sessionId,
      session.customerId || undefined,
      existingTraceId,
      {
        agentType: 'customer-identification',
        userAgent: req.headers['user-agent'] as string,
        source: 'api-stream'
      }
    );

    // Normalize messages to handle complex UI format
    const normalizedMessages = messages.map((msg: any) => {
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        // Extract text from content array format
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'user', content: textContent };
      } else if (msg.role === 'assistant' && Array.isArray(msg.content)) {
        // Extract text from assistant content array format
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'assistant', content: textContent };
      }
      return msg;
    });

    // Inject session context into the first system message or add one
    const sessionContext = `SESSION_CONTEXT: sessionId=${sessionId}, customerId=${session.customerId || 'none'}, conversationStep=${session.conversationStep || 'initial'}`;
    if (normalizedMessages.length > 0 && normalizedMessages[0].role === 'system') {
      // Append to existing system message
      normalizedMessages[0].content += '\n\n' + sessionContext;
    } else {
      // Add new system message at the beginning
      normalizedMessages.unshift({
        role: 'system',
        content: sessionContext
      });
    }

    console.log(`🔍 Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));
    
    // Determine which agent to use based on session state and user input
    let targetAgentId = "customer-identification";
    const userInput = normalizedMessages[normalizedMessages.length - 1]?.content || "";

    // Extract customer data from user input for customer-identification agent
    if (!session.customerId) {
      const customerData = extractCustomerDataFromInput(userInput);
      if (customerData) {
        console.log(`🔍 [CUSTOMER] Extracted customer data from input:`, customerData);
        session.customerId = customerData.customerId;
        session.customerProfile = customerData;
        console.log(`🔍 [CUSTOMER] Customer ID stored in session: ${session.customerId}`);
        console.log(`🔍 [CUSTOMER] Full session data:`, JSON.stringify(session, null, 2));
      }

      // Also check for direct customer ID mentions (like CUST007)
      const directCustMatch = userInput.match(/CUST\d+/i) || userInput.match(/顧客ID:?\s*([A-Z0-9]+)/i);
      if (directCustMatch && !session.customerId) {
        session.customerId = directCustMatch[1] || directCustMatch[0];
        console.log(`🔍 [CUSTOMER] Direct customer ID detected: ${session.customerId}`);
      }
    }

    // FIRST: Check for repair scheduling intent - route directly to repair-scheduling agent
    const repairKeywords = [
      '修理予約', 'schedule a repair', 'make an appointment', 'book a repair', 'repair request',
      'fix my machine', '機械の修理', '自動販売機', '冷えない', '壊れた', 'repair', 'broken machine',
      'machine not working', 'maintenance needed', 'schedule repair', 'repair scheduling'
    ];

    const hasRepairIntent = repairKeywords.some(keyword =>
      userInput.toLowerCase().includes(keyword.toLowerCase())
    );

    if (hasRepairIntent) {
      console.log(`🔄 Detected repair scheduling intent: "${userInput}"`);
      console.log(`🔄 Routing directly to repair-scheduling agent`);
      targetAgentId = "repair-scheduling";

      // Add delegation context to the message
      const delegationMessage = {
        role: "user",
        content: `DELEGATION: Customer needs repair scheduling assistance. User said: "${userInput}". Start the repair scheduling process immediately by asking for contact information and repair details.`
      };

      // Replace the user message with delegation message
      normalizedMessages[normalizedMessages.length - 1] = delegationMessage;
    }
    // If customer is already identified and user selects a menu option, route to appropriate agent
    else if (session.customerId && session.conversationStep === "menu") {
      if (userInput === "1" || userInput.includes("修理履歴") || userInput.includes("repair history")) {
        // Keep using customer-identification agent but it will use directRepairHistory tool
        targetAgentId = "customer-identification";
        session.conversationStep = "repair-history";
        console.log(`🔍 Using customer-identification agent with directRepairHistory tool for customer: ${session.customerId}`);
      } else if (userInput === "2" || userInput.includes("製品") || userInput.includes("product")) {
        targetAgentId = "repair-agent";
        session.conversationStep = "product-selection";
        console.log(`🔍 Routing to repair-agent for customer: ${session.customerId}`);
      } else if (userInput === "3" || userInput.includes("予約") || userInput.includes("scheduling")) {
        targetAgentId = "repair-scheduling";
        session.conversationStep = "scheduling";
        console.log(`🔍 Routing to repair-scheduling for customer: ${session.customerId}`);
      }
    }
    
    // If customer is identified for the first time, update session
    if (!session.customerId && userInput.match(/CUST\d+/)) {
      session.customerId = userInput;
      session.conversationStep = "menu";
      console.log(`🔍 Customer identified: ${session.customerId}`);
      
      // Store customer data in session (simple approach for now)
      console.log(`🔍 [SESSION] Storing customer data in session: ${session.customerId}`);
    }
    
    // Update session timestamp
    session.lastInteraction = Date.now();
    
    const agent = await getAgentById(targetAgentId);
    if (!agent) {
      return res.status(500).json({ error: `Agent '${targetAgentId}' not found` });
    }
    
    // SDKv5 handles streaming headers automatically
    
    // Execute the agent using Mastra's stream method
    const resolvedAgent = await agent; // Resolve the agent promise first
    console.log("🔍 Resolved agent methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(resolvedAgent)));
    console.log("🔍 Resolved agent type:", typeof resolvedAgent);
    console.log("🔍 Resolved agent stream method:", typeof resolvedAgent.stream);
    
    // Create a comprehensive context object with session data for tools
    // CRITICAL: customerId must be passed to all agents for database lookups
    const toolContext = {
      sessionId: sessionId,
      session: session,
      customerId: session.customerId,  // This is used by all database lookup tools
      customerProfile: session.customerProfile,
      // Ensure customerId is available at root level for Zapier tools
      ...(session.customerId && { customerId: session.customerId })
    };

    console.log(`🔍 [CONTEXT] Tool context for agent ${targetAgentId}:`, {
      hasCustomerId: !!toolContext.customerId,
      customerId: toolContext.customerId,
      sessionId: toolContext.sessionId
    });
    
    console.log(`🔍 Tool context:`, JSON.stringify(toolContext, null, 2));
    
    // APPLICATION-LEVEL BUSINESS LOGIC - Direct implementation since AI tool calling is broken
    let directResponse = null;

    console.log(`🔧 [DIRECT] START: targetAgentId = "${targetAgentId}", type = ${typeof targetAgentId}`);
    console.log(`🔧 [DIRECT] Checking for direct implementation: agent=${targetAgentId}, customerId=${toolContext.customerId}`);
    console.log(`🔧 [DIRECT] About to check condition: targetAgentId === "repair-agent" is ${targetAgentId === "repair-agent"}`);

    if (targetAgentId === "repair-agent") { // Direct product lookup - FORCE TEST
      directResponse = "TEST: Direct implementation triggered for repair-agent!";
      console.log(`🔧 [DIRECT] CONDITION MET - Executing direct product lookup`);
      // Direct product lookup implementation
      console.log(`🔧 [DIRECT] Executing product lookup for customer: ${toolContext.customerId}`);
      try {
        // For testing, use CUST007 directly
        const customerIdToUse = toolContext.customerId || "CUST007";
        console.log(`🔧 [DIRECT] Using customer ID: ${customerIdToUse}`);

      const productResult = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
        spreadsheet: "1Ojv-SeOaIt7aqiLlNhUnWZLax87r8RqG83lg03nS1is",
        instructions: `Get all products for customer ID: ${customerIdToUse}`,
        worksheet: "products",
        lookup_key: "顧客ID",
        lookup_value: customerIdToUse,
        row_count: "50"
      });

        let products = [];
        if (productResult && productResult.rows) {
          products = productResult.rows.map((row: any) => ({
            productId: row["COL$A"] || row["製品ID"],
            customerId: row["COL$B"] || row["顧客ID"],
            productCategory: row["COL$C"] || row["製品カテゴリ"],
            model: row["COL$D"] || row["型式"],
            serialNumber: row["COL$E"] || row["シリアル番号"],
            warrantyStatus: row["COL$F"] || row["保証状況"]
          }));
        }

        directResponse = `Here are your registered products:\n\n${products.map((p: any) =>
          `• ${p.productCategory} - ${p.model} (Serial: ${p.serialNumber}, Warranty: ${p.warrantyStatus})`
        ).join('\n')}\n\nPlease tell me which product needs repair.`;

      } catch (error) {
        console.error(`❌ [DIRECT] Product lookup failed:`, error);
        directResponse = "I apologize, but I'm having trouble accessing your product information right now. Please try again.";
      }

    } else if (targetAgentId === "repair-history-ticket" && toolContext.customerId) {
      // Direct repair history lookup implementation
      console.log(`🔧 [DIRECT] Executing repair history lookup for customer: ${toolContext.customerId}`);
      try {
        const repairResult = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
          spreadsheet: "1Ojv-SeOaIt7aqiLlNhUnWZLax87r8RqG83lg03nS1is",
          worksheet: "repairs",
          lookup_key: "顧客ID",
          lookup_value: toolContext.customerId,
          row_count: "10"
        });

        let repairs = [];
        if (repairResult && repairResult.rows) {
          repairs = repairResult.rows.map((row: any) => ({
            repairId: row["COL$A"] || row["修理ID"],
            date: row["COL$B"] || row["日時"],
            productId: row["COL$C"] || row["製品ID"],
            customerId: row["COL$D"] || row["顧客ID"],
            issue: row["COL$E"] || row["問題内容"],
            status: row["COL$F"] || row["ステータス"],
            visitRequired: row["COL$G"] || row["訪問要否"],
            priority: row["COL$H"] || row["優先度"],
            handler: row["COL$I"] || row["対応者"]
          }));
        }

        if (repairs.length > 0) {
          directResponse = `Here is your repair history:\n\n${repairs.map((r: any) =>
            `• ${r.date}: ${r.issue} (${r.status}) - Priority: ${r.priority}`
          ).join('\n')}\n\nWhat issue are you experiencing with your equipment?`;
        } else {
          directResponse = "I don't see any previous repairs in your history. What issue are you experiencing with your equipment?";
        }

      } catch (error) {
        console.error(`❌ [DIRECT] Repair history lookup failed:`, error);
        directResponse = "I apologize, but I'm having trouble accessing your repair history right now. Please try again.";
      }
    }

    if (directResponse) {
      // Return direct response in AI SDK v5 streaming format
      console.log(`✅ [DIRECT] Returning direct response for ${targetAgentId} in AI SDK v5 format`);

      // Set streaming headers
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Generate message ID
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      // Send message start
      res.write(`f:{"messageId":"${messageId}"}\n`);

      // Send text content character by character (AI SDK v5 format)
      for (const char of directResponse) {
        const escaped = char.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
        res.write(`0:"${escaped}"\n`);
      }

      // Send finish metadata
      res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${directResponse.length}},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${directResponse.length}}}\n`);

      res.end();
      return;
    }

    // Use SDKv5 streamVNext for agents that don't need direct implementation
    console.log(`🤖 [SDKv5] Using streamVNext for agent: ${targetAgentId}`);

    const stream = await resolvedAgent.streamVNext(normalizedMessages, {
      format: 'aisdk',  // Use AI SDK v5 format as per documentation
      memory: {
        thread: sessionId,
        resource: targetAgentId,
      },
    });

    // Return trace ID in response headers for client to use in subsequent requests
    if (conversationCtx) {
      res.setHeader('x-trace-id', conversationCtx.traceId);
      res.setHeader('x-conversation-id', conversationCtx.conversationId);
    }

    // Get the UI message stream response (SDKv5 compatible)
    const uiResponse = stream.toUIMessageStreamResponse();

    // For Express compatibility, we need to manually handle the Response object
    // Extract the readable stream from the Response
    if (uiResponse.body) {
      // Set appropriate headers
      res.setHeader('Content-Type', uiResponse.headers.get('Content-Type') || 'text/plain');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Pipe the response body to Express response
      const reader = uiResponse.body.getReader();
      const pump = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              res.end();
              break;
            }
            res.write(value);
          }
        } catch (error) {
          console.error('❌ Stream pump error:', error);
          res.end();
        }
      };

      pump();
    } else {
      // Fallback: try to get the response as text
      try {
        const text = await uiResponse.text();
        res.send(text);
      } catch (error) {
        console.error('❌ UI Response handling error:', error);
        res.status(500).json({ error: 'Streaming failed' });
      }
    }
    
  } catch (error: unknown) {
    console.error("❌ [Endpoint] /customer-identification/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Legacy endpoint for UI compatibility - redirects to customer-identification
app.post("/api/agents/repair-workflow-orchestrator/stream", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const agent = await getAgentById("customer-identification");
    
    if (!agent) {
      return res.status(500).json({ error: "Agent 'customer-identification' not found" });
    }

    console.log(`🔍 Processing UI request with ${messages.length} messages`);
    console.log(`🔍 Request body:`, JSON.stringify(req.body, null, 2));
    
    // Normalize messages to handle complex UI format
    const normalizedMessages = messages.map((msg: any) => {
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        // Extract text from content array format
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'user', content: textContent };
      } else if (msg.role === 'assistant' && Array.isArray(msg.content)) {
        // Extract text from assistant content array format
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'assistant', content: textContent };
      }
      return msg;
    });
    
    console.log(`🔍 Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));
    
    // SDKv5 handles streaming headers automatically
    
    // Execute the agent using Mastra's stream method
    const resolvedAgent = await agent; // Resolve the agent promise first
    console.log("🔍 Resolved agent methods:", Object.getOwnPropertyNames(Object.getPrototypeOf(resolvedAgent)));
    console.log("🔍 Resolved agent type:", typeof resolvedAgent);
    console.log("🔍 Resolved agent stream method:", typeof resolvedAgent.stream);
    
    // Use SDKv5 streamVNext with proper format (following Mastra documentation)
    console.log(`🤖 [SDKv5] Using streamVNext for legacy UI endpoint`);

    const stream = await resolvedAgent.streamVNext(normalizedMessages, {
      format: 'aisdk',
      memory: {
        thread: `legacy-${Date.now()}`,
        resource: "customer-identification",
      },
    });

    // Use direct streaming in AI SDK v5 format for better performance
    console.log(`🔄 [AI SDK v5] Streaming directly in AI SDK v5 format`);

    // Set streaming headers for AI SDK v5 format
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    let totalLength = 0;
    try {
      // Stream text chunks directly in AI SDK v5 format
      for await (const chunk of stream.textStream) {
        if (typeof chunk === 'string' && chunk.length > 0) {
          // Send the entire chunk as one piece (AI SDK v5 format)
          const escaped = chunk.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
          res.write(`0:"${escaped}"\n`);
          totalLength += chunk.length;
        }
      }

      // Send finish metadata
      res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

      console.log(`✅ [AI SDK v5] Streaming complete, total characters: ${totalLength}`);
      res.end();

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] Streaming error:`, streamError);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }
    
  } catch (error: unknown) {
    console.error("❌ [Endpoint] /repair-workflow-orchestrator/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Legacy endpoint for UI compatibility - redirects to customer-identification
app.post("/api/agents/orchestrator/stream", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const agent = await getAgentById("customer-identification");
    
    if (!agent) {
      return res.status(500).json({ error: "Agent 'customer-identification' not found" });
    }

    console.log(`🔍 Processing orchestrator request with ${messages.length} messages`);
    
    // Normalize messages to handle complex UI format
    const normalizedMessages = messages.map((msg: any) => {
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'user', content: textContent };
      } else if (msg.role === 'assistant' && Array.isArray(msg.content)) {
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'assistant', content: textContent };
      }
      return msg;
    });
    
    // SDKv5 handles streaming headers automatically
    
    // Use SDKv5 streamVNext with proper format
    console.log(`🤖 [SDKv5] Using streamVNext for orchestrator endpoint`);

    const resolvedAgent = await agent;
    const stream = await resolvedAgent.streamVNext(normalizedMessages, {
      format: 'aisdk',
      memory: {
        thread: `orchestrator-${Date.now()}`,
        resource: "orchestrator",
      },
    });

    // Use direct streaming in AI SDK v5 format for better performance
    console.log(`🔄 [AI SDK v5] Streaming directly in AI SDK v5 format`);

    // Set streaming headers for AI SDK v5 format
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    let totalLength = 0;
    try {
      // Stream text chunks directly in AI SDK v5 format
      for await (const chunk of stream.textStream) {
        if (typeof chunk === 'string' && chunk.length > 0) {
          // Send the entire chunk as one piece (AI SDK v5 format)
          const escaped = chunk.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
          res.write(`0:"${escaped}"\n`);
          totalLength += chunk.length;
        }
      }

      // Send finish metadata
      res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

      console.log(`✅ [AI SDK v5] Streaming complete, total characters: ${totalLength}`);
      res.end();

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] Streaming error:`, streamError);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }
    
  } catch (error: unknown) {
    console.error("❌ [Endpoint] /orchestrator/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Individual agent endpoints for direct access
app.post("/api/agents/repair-agent/stream", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);
    const session = getSession(sessionId);
    const userInput = messages.length > 0 ? messages[0].content || "" : "";

    // Extract customer data from user input if not already in session
    if (!session.customerId) {
      const customerData = extractCustomerDataFromInput(userInput);
      if (customerData) {
        console.log(`🔍 [REPAIR-AGENT] Extracted customer data from input:`, customerData);
        session.customerId = customerData.customerId;
        session.customerProfile = customerData;
        console.log(`🔍 [REPAIR-AGENT] Customer ID stored in session: ${session.customerId}`);
      }

      // Also check for direct customer ID mentions (like CUST007)
      const directCustMatch = userInput.match(/CUST\d+/i) || userInput.match(/顧客ID:?\s*([A-Z0-9]+)/i);
      if (directCustMatch && !session.customerId) {
        session.customerId = directCustMatch[1] || directCustMatch[0];
        console.log(`🔍 [REPAIR-AGENT] Direct customer ID detected: ${session.customerId}`);
      }
    }

    // Check for direct implementation first - FORCE PRODUCT LOOKUP
    let directResponse = null;

    console.log(`🔧 [REPAIR-AGENT] Starting endpoint, sessionId: ${sessionId}, customerId: ${session.customerId}`);

    // Let the agent handle product lookup using the proper tools
    console.log(`🤖 [AGENT] Delegating to repair-agent to handle product lookup`);

    const agent = await getAgentById("repair-agent");

    if (!agent) {
      return res.status(500).json({ error: "Repair agent not found" });
    }

    // Use SDKv5 streamVNext with proper format
    console.log(`🤖 [SDKv5] Using streamVNext for repair-agent endpoint`);

    const resolvedAgent = await agent;
    const stream = await resolvedAgent.streamVNext(messages, {
      format: 'aisdk',
      memory: {
        thread: sessionId,
        resource: "repair-agent",
      },
    });

    // Use toUIMessageStreamResponse() for proper AI SDK v5 format
    console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

    const uiResponse = stream.toUIMessageStreamResponse();

    // Extract the readable stream from the Response
    if (uiResponse.body) {
      // Set appropriate headers from the Response object
      uiResponse.headers.forEach((value: string, key: string) => {
        res.setHeader(key, value);
      });

      // Override/add CORS headers to ensure they're set
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      // Pipe the response body to Express response
      const reader = uiResponse.body.getReader();
      const pump = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              res.end();
              break;
            }
            res.write(value);
          }
        } catch (error) {
          console.error('❌ Stream pump error:', error);
          res.end();
        }
      };

      pump();
    } else {
      // Fallback: try to get the response as text
      try {
        const text = await uiResponse.text();
        res.send(text);
      } catch (error) {
        console.error('❌ UI Response handling error:', error);
        res.status(500).json({ error: 'Streaming failed' });
      }
    }

  } catch (error: unknown) {
    console.error("❌ [Endpoint] /repair-agent/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

app.post("/api/agents/repair-history-ticket/stream", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);
    const session = getSession(sessionId);
    const userInput = messages.length > 0 ? messages[0].content || "" : "";

    // Extract customer data from user input if not already in session
    if (!session.customerId) {
      const customerData = extractCustomerDataFromInput(userInput);
      if (customerData) {
        console.log(`🔍 [REPAIR-HISTORY] Extracted customer data from input:`, customerData);
        session.customerId = customerData.customerId;
        session.customerProfile = customerData;
        console.log(`🔍 [REPAIR-HISTORY] Customer ID stored in session: ${session.customerId}`);
      }

      // Also check for direct customer ID mentions (like CUST007)
      const directCustMatch = userInput.match(/CUST\d+/i) || userInput.match(/顧客ID:?\s*([A-Z0-9]+)/i);
      if (directCustMatch && !session.customerId) {
        session.customerId = directCustMatch[1] || directCustMatch[0];
        console.log(`🔍 [REPAIR-HISTORY] Direct customer ID detected: ${session.customerId}`);
      }
    }

    // Check for direct implementation first
    let directResponse = null;

    console.log(`🔧 [REPAIR-HISTORY] Starting endpoint, sessionId: ${sessionId}, customerId: ${session.customerId}`);
    if (session.customerId) {
      console.log(`🔧 [DIRECT] Session has customerId: ${session.customerId}, checking for direct repair history lookup`);
      try {
        // For testing, use customer ID from session
        const customerIdToUse = session.customerId || "CUST007";
        console.log(`🔧 [DIRECT] Using customer ID: ${customerIdToUse} for repair history lookup`);

        const repairResult = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
          spreadsheet: "1Ojv-SeOaIt7aqiLlNhUnWZLax87r8RqG83lg03nS1is",
          worksheet: "repairs",
          lookup_key: "顧客ID",
          lookup_value: customerIdToUse,
          row_count: "10"
        });

        let repairs = [];
        if (repairResult && repairResult.rows) {
          repairs = repairResult.rows.map((row: any) => ({
            repairId: row["COL$A"] || row["修理ID"],
            date: row["COL$B"] || row["日時"],
            productId: row["COL$C"] || row["製品ID"],
            customerId: row["COL$D"] || row["顧客ID"],
            issue: row["COL$E"] || row["問題内容"],
            status: row["COL$F"] || row["ステータス"],
            visitRequired: row["COL$G"] || row["訪問要否"],
            priority: row["COL$H"] || row["優先度"],
            handler: row["COL$I"] || row["対応者"]
          }));
        }

        if (repairs.length > 0) {
          directResponse = `お客様の修理履歴が見つかりました：\n\n${repairs.map((r: any) =>
            `• ${r.date}: ${r.issue} (${r.status}) - 優先度: ${r.priority}`
          ).join('\n')}\n\nどのような問題が発生していますか？`;
        } else {
          directResponse = "過去の修理履歴が見つかりませんでした。";
        }

        console.log(`✅ [DIRECT] Repair history lookup successful for customer: ${customerIdToUse}`);

      } catch (error) {
        console.error(`❌ [DIRECT] Repair history lookup failed:`, error);
        directResponse = "修理履歴の取得中にエラーが発生しました。";
      }
    }

    if (directResponse) {
      // Return direct response in AI SDK v5 streaming format
      console.log(`✅ [DIRECT] Returning direct response for repair-history-ticket in AI SDK v5 format`);

      // Set streaming headers
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Generate message ID
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

      // Send message start
      res.write(`f:{"messageId":"${messageId}"}\n`);

      // Send text content character by character (AI SDK v5 format)
      for (const char of directResponse) {
        const escaped = char.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
        res.write(`0:"${escaped}"\n`);
      }

      // Send finish metadata
      res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${directResponse.length}},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${directResponse.length}}}\n`);

      res.end();
      return;
    }

    const agent = await getAgentById("repair-history-ticket");

    if (!agent) {
      return res.status(500).json({ error: "Repair history agent not found" });
    }

    // Use SDKv5 streamVNext with proper format
    console.log(`🤖 [SDKv5] Using streamVNext for repair-history-ticket endpoint`);

    const resolvedAgent = await agent;
    const stream = await resolvedAgent.streamVNext(messages, {
      format: 'aisdk',
      memory: {
        thread: sessionId,
        resource: "repair-history-ticket",
      },
    });

    // Use toUIMessageStreamResponse() for proper AI SDK v5 format
    console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

    const uiResponse = stream.toUIMessageStreamResponse();

    // Extract the readable stream from the Response
    if (uiResponse.body) {
      // Set appropriate headers from the Response object
      uiResponse.headers.forEach((value: string, key: string) => {
        res.setHeader(key, value);
      });

      // Override/add CORS headers to ensure they're set
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      // Pipe the response body to Express response
      const reader = uiResponse.body.getReader();
      const pump = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              res.end();
              break;
            }
            res.write(value);
          }
        } catch (error) {
          console.error('❌ Stream pump error:', error);
          res.end();
        }
      };

      pump();
    } else {
      // Fallback: try to get the response as text
      try {
        const text = await uiResponse.text();
        res.send(text);
      } catch (error) {
        console.error('❌ UI Response handling error:', error);
        res.status(500).json({ error: 'Streaming failed' });
      }
    }

  } catch (error: unknown) {
    console.error("❌ [Endpoint] /repair-history-ticket/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

app.post("/api/agents/repair-scheduling/stream", async (req: Request, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);
    const session = getSession(sessionId);
    const userInput = messages.length > 0 ? messages[0].content || "" : "";

    // Extract customer data from user input if not already in session
    if (!session.customerId) {
      const customerData = extractCustomerDataFromInput(userInput);
      if (customerData) {
        console.log(`🔍 [REPAIR-SCHEDULING] Extracted customer data from input:`, customerData);
        session.customerId = customerData.customerId;
        session.customerProfile = customerData;
        console.log(`🔍 [REPAIR-SCHEDULING] Customer ID stored in session: ${session.customerId}`);
      }

      // Also check for direct customer ID mentions (like CUST007)
      const directCustMatch = userInput.match(/CUST\d+/i) || userInput.match(/顧客ID:?\s*([A-Z0-9]+)/i);
      if (directCustMatch && !session.customerId) {
        session.customerId = directCustMatch[1] || directCustMatch[0];
        console.log(`🔍 [REPAIR-SCHEDULING] Direct customer ID detected: ${session.customerId}`);
      }
    }

    console.log(`🔧 [REPAIR-SCHEDULING] Starting endpoint, sessionId: ${sessionId}, customerId: ${session.customerId}`);

    const agent = await getAgentById("repair-scheduling");

    if (!agent) {
      return res.status(500).json({ error: "Repair scheduling agent not found" });
    }

    // Use SDKv5 streamVNext with proper format
    console.log(`🤖 [SDKv5] Using streamVNext for repair-scheduling endpoint`);

    const resolvedAgent = await agent;
    const stream = await resolvedAgent.streamVNext(messages, {
      format: 'aisdk',
      memory: {
        thread: sessionId,
        resource: "repair-scheduling",
      },
    });

    // Use toUIMessageStreamResponse() for proper AI SDK v5 format
    console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

    const uiResponse = stream.toUIMessageStreamResponse();

    // Extract the readable stream from the Response
    if (uiResponse.body) {
      // Set appropriate headers from the Response object
      uiResponse.headers.forEach((value: string, key: string) => {
        res.setHeader(key, value);
      });

      // Override/add CORS headers to ensure they're set
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      // Pipe the response body to Express response
      const reader = uiResponse.body.getReader();
      const pump = async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) {
              res.end();
              break;
            }
            res.write(value);
          }
        } catch (error) {
          console.error('❌ Stream pump error:', error);
          res.end();
        }
      };

      pump();
    } else {
      // Fallback: try to get the response as text
      try {
        const text = await uiResponse.text();
        res.send(text);
      } catch (error) {
        console.error('❌ UI Response handling error:', error);
        res.status(500).json({ error: 'Streaming failed' });
      }
    }

  } catch (error: unknown) {
    console.error("❌ [Endpoint] /repair-scheduling/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// AI SDK v5 Compatible Streaming Endpoints for UI

// AWS Bedrock streaming endpoint (replaces Mastra agent framework)
async function handleTestStream(req: Request, res: Response) {
  try {
    console.log(`🚀🚀🚀 BEDROCK ENDPOINT CALLED AT ${new Date().toISOString()} 🚀🚀🚀`);

    const { messages, tools = {}, unstable_assistantMessageId, runConfig = {} } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    console.log(`🔥 AWS Bedrock streaming request, messages: ${messages.length}`);
    console.log(`🔥 Raw messages:`, JSON.stringify(messages, null, 2));

    // Normalize messages to handle complex UI format
    const normalizedMessages = messages.map((msg: any) => {
      // Handle UI format with 'parts' array
      if (msg.parts && Array.isArray(msg.parts)) {
        const textContent = msg.parts
          .filter((part: any) => part.type === 'text' && part.text)
          .map((part: any) => part.text)
          .join(' ');
        return { role: msg.role, content: textContent };
      }

      // Handle AI SDK v5 format with 'content' as array
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'user', content: textContent };
      } else if (msg.role === 'assistant' && Array.isArray(msg.content)) {
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'assistant', content: textContent };
      }

      // Handle simple string content (fallback)
      if (typeof msg.content === 'string') {
        return { role: msg.role, content: msg.content };
      }

      // Fallback: return as-is but ensure content is string
      return {
        role: msg.role,
        content: msg.content || ''
      };
    });

    console.log(`🔥 Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));

    // Direct AWS Bedrock integration
    console.log(`🔥 [AWS Bedrock] Creating Claude 3.5 Sonnet model...`);

    const { bedrock } = await import("@ai-sdk/amazon-bedrock");
    const model = bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0");

    console.log(`🔥 [AWS Bedrock] Starting streaming response...`);

    // Set up response headers for streaming
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate a unique message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    // Use Bedrock's native streaming API
    const bedrockStream = await model.doStream({
      inputFormat: 'messages',
      mode: { type: 'stream' },
      prompt: normalizedMessages.map(msg => ({
        role: msg.role,
        content: msg.content
      }))
    });

    console.log(`🔥 [AWS Bedrock] Stream created, processing chunks...`);

    let totalLength = 0;

    try {
      for await (const chunk of bedrockStream) {
        if (chunk && chunk.type === 'text-delta' && chunk.textDelta) {
          console.log(`🔥 [AWS Bedrock] Received chunk: ${chunk.textDelta.substring(0, 50)}...`);
          // Split into characters and emit each as a separate 0: line (AI SDK v5 format)
          for (const ch of chunk.textDelta) {
            const escaped = ch.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
            res.write(`0:"${escaped}"\n`);
            totalLength++;
          }
        }
      }
    } catch (readError) {
      console.error(`❌ [AWS Bedrock] Error reading stream:`, readError);
    }

    // Send finish metadata (AI SDK v5 format)
    res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
    res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

    console.log(`✅ [AWS Bedrock] Streaming complete, total characters: ${totalLength}`);
    res.end();

  } catch (error) {
    console.error(`❌ [AWS Bedrock] Streaming error:`, error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'AWS Bedrock streaming failed',
      timestamp: new Date().toISOString()
    });
  }
}

// Handle OPTIONS requests for streaming endpoints BEFORE the middleware
app.options(["/api/test/stream", "/test/stream"], (req: Request, res: Response) => {
  console.log(`🎯🎯🎯 OPTIONS REQUEST TO ${req.path} 🎯🎯🎯`);
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins();

  if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    console.log(`✅ CORS OPTIONS ALLOWED for origin: ${origin}`);
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
    res.status(200).end();
  } else {
    console.log(`🚫 CORS OPTIONS BLOCKED: Origin "${origin}" not in allowed list`);
    res.status(403).json({ error: 'Not allowed by CORS' });
  }
});

// Middleware to handle CORS for test stream endpoints
app.use(["/api/test/stream", "/test/stream"], (req: Request, res: Response, next) => {
  console.log(`🎯🎯🎯 REQUEST TO ${req.path} DETECTED 🎯🎯🎯`);
  console.log(`   Method: ${req.method}`);
  console.log(`   Origin: ${req.headers.origin}`);

  // Set CORS headers for actual requests
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins();

  if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    console.log(`✅ CORS ALLOWED for origin: ${origin}`);
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
  } else {
    console.log(`⚠️ CORS NOT SET: Origin "${origin}" not in allowed list or no origin provided`);
  }

  next();
});

// Handle OPTIONS requests for all agent endpoints
app.options("/api/agents/:agentId/stream", (req: Request, res: Response) => {
  console.log(`🎯🎯🎯 AGENT OPTIONS REQUEST TO ${req.path} 🎯🎯🎯`);
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins();

  if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    console.log(`✅ CORS AGENT OPTIONS ALLOWED for origin: ${origin}`);
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
    res.status(200).end();
  } else {
    console.log(`🚫 CORS AGENT OPTIONS BLOCKED: Origin "${origin}" not in allowed list`);
    res.status(403).json({ error: 'Not allowed by CORS' });
  }
});

// Handle OPTIONS for sanden-dev endpoints
app.options(["/sanden-dev/api/test/stream", "/sanden-dev/test/stream"], (req: Request, res: Response) => {
  console.log(`🎯🎯🎯 SANDEN-DEV OPTIONS REQUEST TO ${req.path} 🎯🎯🎯`);
  const origin = req.headers.origin;
  const allowedOrigins = getAllowedOrigins();

  if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
    console.log(`✅ CORS SANDEN-DEV OPTIONS ALLOWED for origin: ${origin}`);
    res.setHeader('Access-Control-Allow-Origin', origin || '*');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
    res.status(200).end();
  } else {
    console.log(`🚫 CORS SANDEN-DEV OPTIONS BLOCKED: Origin "${origin}" not in allowed list`);
    res.status(403).json({ error: 'Not allowed by CORS' });
  }
});

// AI SDK v5 streaming endpoint - Direct handling for /api/test/stream
app.get("/api/test/stream", async (req: Request, res: Response) => {
  try {
    console.log(`🤖 [AI SDK v5] GET /api/test/stream called`);

    // For GET requests, try to get messages from query parameters or use default
    let messages = [];
    if (req.query.messages) {
      try {
        messages = JSON.parse(req.query.messages as string);
      } catch (e) {
        console.log(`⚠️ [GET] Could not parse messages from query param, using empty array`);
      }
    }
    // Fallback to default message if no messages provided
    if (!Array.isArray(messages) || messages.length === 0) {
      messages = [{ role: "user", content: "こんにちは" }];
      console.log(`📝 [GET] Using default message: ${JSON.stringify(messages)}`);
    }
    const sessionId = getSessionId(req);

    const normalizedMessages = messages.map((msg: any) => ({
      role: msg.role,
      content: msg.content || msg.parts?.map((part: any) => part.text).join('') || ''
    }));

    console.log(`🔍 GET Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));

    // Get agent for customer identification
    const agent = await getAgentById("customer-identification");
    if (!agent) {
      console.error(`❌ Agent not found, sending error`);
      return res.status(500).json({ error: 'Agent not found' });
    }

    const resolvedAgent = await agent;

    // Direct compatibility with AI SDK v5 interfaces
    console.log(`🔄 [AI SDK v5] Using streamVNext for direct AI SDK v5 compatibility`);

    try {
      const stream = await resolvedAgent.streamVNext(normalizedMessages, {
        format: 'aisdk',
        memory: {
          thread: sessionId,
          resource: "customer-identification",
        },
      });

      // Use toUIMessageStreamResponse() for proper AI SDK v5 format
      console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

      const uiResponse = stream.toUIMessageStreamResponse();

      // Extract the readable stream from the Response
      if (uiResponse.body) {
        // Set appropriate headers from the Response object with explicit UTF-8
        uiResponse.headers.forEach((value: string, key: string) => {
          // Ensure UTF-8 charset for proper encoding
          if (key.toLowerCase() === 'content-type' && !value.includes('charset')) {
            value += '; charset=utf-8';
          }
          res.setHeader(key, value);
        });

        // Override/add CORS headers to ensure they're set
        const origin = req.headers.origin;
        const allowedOrigins = getAllowedOrigins();

        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin || '*');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
        }

        // Pipe the response body to Express response
        const reader = uiResponse.body.getReader();
        const pump = async () => {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                res.end();
                break;
              }
              res.write(value);
            }
          } catch (error) {
            console.error('❌ Stream pump error:', error);
            res.end();
          }
        };

        pump();
      } else {
        // Fallback: try to get the response as text
        try {
          const text = await uiResponse.text();
          res.send(text);
        } catch (error) {
          console.error('❌ UI Response handling error:', error);
          res.status(500).json({ error: 'Streaming failed' });
        }
      }

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] GET Stream error:`, streamError);

      // Send error response in AI SDK v5 format
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Override/add CORS headers for error response too
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      res.write(`f:{"messageId":"${messageId}"}\n`);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }

  } catch (error: unknown) {
    console.error("❌ [AI SDK v5] Stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Main streaming endpoint - handles both direct calls and redirects from /api/test/stream
app.get("/test/stream", async (req: Request, res: Response) => {
  try {
    console.log(`🤖 [AI SDK v5] GET /test/stream called`);

    // For GET requests, try to get messages from query parameters or use default
    let messages = [];
    if (req.query.messages) {
      try {
        messages = JSON.parse(req.query.messages as string);
      } catch (e) {
        console.log(`⚠️ [GET] Could not parse messages from query param, using empty array`);
      }
    }
    // Fallback to default message if no messages provided
    if (!Array.isArray(messages) || messages.length === 0) {
      messages = [{ role: "user", content: "こんにちは" }];
      console.log(`📝 [GET] Using default message: ${JSON.stringify(messages)}`);
    }
    const sessionId = getSessionId(req);

    // Start streaming immediately with acknowledgment
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Send initial message ID immediately
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);
    console.log(`🚀 [FAST START] GET streaming initiated immediately for session: ${sessionId}`);

    // Send a quick acknowledgment chunk to show we're alive
    res.write(`0:"Preparing response..."\n`);
    console.log(`⚡ [QUICK ACK] GET sent immediate acknowledgment`);

    const normalizedMessages = messages.map((msg: any) => ({
      role: msg.role,
      content: msg.content || msg.parts?.map((part: any) => part.text).join('') || ''
    }));

    console.log(`🔍 GET Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));

    // Get agent for customer identification
    const agent = await getAgentById("customer-identification");
    if (!agent) {
      console.error(`❌ Agent not found, sending error`);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
      return;
    }

    const resolvedAgent = await agent;

    // Direct compatibility with AI SDK v5 interfaces
    console.log(`🔄 [AI SDK v5] Using streamVNext for direct AI SDK v5 compatibility`);

    try {
      const stream = await resolvedAgent.streamVNext(normalizedMessages, {
        format: 'aisdk',
        memory: {
          thread: sessionId,
          resource: "customer-identification",
        },
      });

      // Use toUIMessageStreamResponse() for proper AI SDK v5 format
      console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

      const uiResponse = stream.toUIMessageStreamResponse();

      // Extract the readable stream from the Response
      if (uiResponse.body) {
        // Set appropriate headers from the Response object
        uiResponse.headers.forEach((value: string, key: string) => {
          res.setHeader(key, value);
        });

        // Override/add CORS headers to ensure they're set
        const origin = req.headers.origin;
        const allowedOrigins = getAllowedOrigins();

        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin || '*');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
        }

        // Pipe the response body to Express response
        const reader = uiResponse.body.getReader();
        const pump = async () => {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                res.end();
                break;
              }
              res.write(value);
            }
          } catch (error) {
            console.error('❌ Stream pump error:', error);
            res.end();
          }
        };

        pump();
      } else {
        // Fallback: try to get the response as text
        try {
          const text = await uiResponse.text();
          res.send(text);
        } catch (error) {
          console.error('❌ UI Response handling error:', error);
          res.status(500).json({ error: 'Streaming failed' });
        }
      }

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] GET Stream error:`, streamError);

      // Send error response in AI SDK v5 format
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Override/add CORS headers for error response too
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      res.write(`f:{"messageId":"${messageId}"}\n`);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }

  } catch (error: unknown) {
    console.error("❌ [AI SDK v5] Stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Main POST streaming endpoint - handles both direct calls and redirects from /api/test/stream
app.post("/test/stream", async (req: Request, res: Response) => {
  try {
    console.log(`🤖 [AI SDK v5] POST /test/stream called`);

    // Normalize messages for UI format
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);

    // Start streaming immediately with acknowledgment
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Send initial message ID immediately
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);
    console.log(`🚀 [FAST START] Streaming initiated immediately for session: ${sessionId}`);

    // Send a quick acknowledgment chunk to show we're alive
    res.write(`0:"Starting AI response..."\n`);
    console.log(`⚡ [QUICK ACK] Sent immediate acknowledgment`);

    const normalizedMessages = messages.map((msg: any) => ({
      role: msg.role,
      content: msg.content || msg.parts?.map((part: any) => part.text).join('') || ''
    }));

    console.log(`🔍 POST Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));

    // Get agent for customer identification (with timing)
    const agentStart = Date.now();
    console.log(`⏱️ [TIMING] Starting agent retrieval...`);
    const agent = await getAgentById("customer-identification");
    const agentRetrieveTime = Date.now() - agentStart;
    console.log(`⏱️ [TIMING] Agent retrieved in ${agentRetrieveTime}ms`);

    if (!agent) {
      console.error(`❌ Agent not found, sending error`);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
      return;
    }

    const resolveStart = Date.now();
    const resolvedAgent = await agent;
    const resolveTime = Date.now() - resolveStart;
    console.log(`⏱️ [TIMING] Agent resolved in ${resolveTime}ms`);

    // Direct compatibility with AI SDK v5 interfaces
    console.log(`🔄 [AI SDK v5] Using streamVNext for direct AI SDK v5 compatibility`);

    try {
      const stream = await resolvedAgent.streamVNext(normalizedMessages, {
        format: 'aisdk',
        memory: {
          thread: sessionId,
          resource: "customer-identification",
        },
      });

      // Use toUIMessageStreamResponse() for proper AI SDK v5 format
      console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

      const uiResponse = stream.toUIMessageStreamResponse();

      // Extract the readable stream from the Response
      if (uiResponse.body) {
        // Set appropriate headers from the Response object
        uiResponse.headers.forEach((value: string, key: string) => {
          res.setHeader(key, value);
        });

        // Override/add CORS headers to ensure they're set
        const origin = req.headers.origin;
        const allowedOrigins = getAllowedOrigins();

        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin || '*');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
        }

        // Pipe the response body to Express response
        const reader = uiResponse.body.getReader();
        const pump = async () => {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                res.end();
                break;
              }
              res.write(value);
            }
          } catch (error) {
            console.error('❌ Stream pump error:', error);
            res.end();
          }
        };

        pump();
      } else {
        // Fallback: try to get the response as text
        try {
          const text = await uiResponse.text();
          res.send(text);
        } catch (error) {
          console.error('❌ UI Response handling error:', error);
          res.status(500).json({ error: 'Streaming failed' });
        }
      }

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] POST Stream error:`, streamError);

      // Send error response in AI SDK v5 format
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Override/add CORS headers for error response too
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      res.write(`f:{"messageId":"${messageId}"}\n`);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }

  } catch (error: unknown) {
    console.error("❌ [AI SDK v5] POST Stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Also support POST requests for compatibility - direct handling for /api/test/stream
app.post("/api/test/stream", async (req: Request, res: Response) => {
  try {
    console.log(`🤖 [AI SDK v5] POST /api/test/stream called`);

    // Normalize messages for UI format
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);

    const normalizedMessages = messages.map((msg: any) => ({
      role: msg.role,
      content: msg.content || msg.parts?.map((part: any) => part.text).join('') || ''
    }));

    console.log(`🔍 POST Normalized messages:`, JSON.stringify(normalizedMessages, null, 2));

    // Get agent for customer identification
    const agent = await getAgentById("customer-identification");
    if (!agent) {
      console.error(`❌ Agent not found, sending error`);
      return res.status(500).json({ error: 'Agent not found' });
    }

    const resolvedAgent = await agent;

    // Direct compatibility with AI SDK v5 interfaces
    console.log(`🔄 [AI SDK v5] Using streamVNext for direct AI SDK v5 compatibility`);

    try {
      const stream = await resolvedAgent.streamVNext(normalizedMessages, {
        format: 'aisdk',
        memory: {
          thread: sessionId,
          resource: "customer-identification",
        },
      });

      // Use toUIMessageStreamResponse() for proper AI SDK v5 format
      console.log(`🔄 [AI SDK v5] Using toUIMessageStreamResponse for proper streaming format`);

      const uiResponse = stream.toUIMessageStreamResponse();

      // Extract the readable stream from the Response
      if (uiResponse.body) {
        // Set appropriate headers from the Response object
        uiResponse.headers.forEach((value: string, key: string) => {
          res.setHeader(key, value);
        });

        // Override/add CORS headers to ensure they're set
        const origin = req.headers.origin;
        const allowedOrigins = getAllowedOrigins();

        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
          res.setHeader('Access-Control-Allow-Origin', origin || '*');
          res.setHeader('Access-Control-Allow-Credentials', 'true');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
        }

        // Pipe the response body to Express response
        const reader = uiResponse.body.getReader();
        const pump = async () => {
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) {
                res.end();
                break;
              }
              res.write(value);
            }
          } catch (error) {
            console.error('❌ Stream pump error:', error);
            res.end();
          }
        };

        pump();
      } else {
        // Fallback: try to get the response as text
        try {
          const text = await uiResponse.text();
          res.send(text);
        } catch (error) {
          console.error('❌ UI Response handling error:', error);
          res.status(500).json({ error: 'Streaming failed' });
        }
      }

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] POST Stream error:`, streamError);

      // Send error response in AI SDK v5 format
      const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');

      // Override/add CORS headers for error response too
      const origin = req.headers.origin;
      const allowedOrigins = getAllowedOrigins();

      if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin || '*');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-session-id, x-trace-id');
      }

      res.write(`f:{"messageId":"${messageId}"}\n`);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }

  } catch (error: unknown) {
    console.error("❌ [AI SDK v5] POST Stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

app.post("/sanden-dev/api/test/stream", async (req: Request, res: Response) => {
  try {

    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const sessionId = getSessionId(req);
    const agent = await getAgentById("customer-identification");

    if (!agent) {
      return res.status(500).json({ error: "Customer identification agent not found" });
    }

    console.log(`🤖 [UI Compatibility] /sanden-dev/api/test/stream using customer-identification agent`);

    // Normalize messages for UI format
    const normalizedMessages = messages.map((msg: any) => ({
      role: msg.role,
      content: msg.content || msg.parts?.map((part: any) => part.text).join('') || ''
    }));

    const resolvedAgent = await agent;
    const stream = await resolvedAgent.streamVNext(normalizedMessages, {
      format: 'aisdk',
      memory: {
        thread: sessionId,
        resource: "customer-identification",
      },
    });

    // Use direct streaming in AI SDK v5 format for better performance
    console.log(`🔄 [AI SDK v5] Streaming directly in AI SDK v5 format`);

    // Set streaming headers for AI SDK v5 format
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    let totalLength = 0;
    try {
      // Stream text chunks directly in AI SDK v5 format
      for await (const chunk of stream.textStream) {
        if (typeof chunk === 'string') {
          // Send each character as a separate chunk (AI SDK v5 format)
          for (const char of chunk) {
            const escaped = char.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
            res.write(`0:"${escaped}"\n`);
            totalLength++;
          }
        }
      }

      // Send finish metadata
      res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

      console.log(`✅ [AI SDK v5] Streaming complete, total characters: ${totalLength}`);
      res.end();

    } catch (streamError) {
      console.error(`❌ [AI SDK v5] Streaming error:`, streamError);
      res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
      res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
      res.end();
    }

  } catch (error: unknown) {
    console.error("❌ [Endpoint] /sanden-dev/api/test/stream error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    return res.status(500).json({ error: message });
  }
});

// Direct AWS Bedrock streaming endpoint (bypasses Mastra agents)
async function handleBedrockStream(req: Request, res: Response) {
  try {
    const { messages, tools = {}, unstable_assistantMessageId, runConfig = {} } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    console.log(`🔥 AWS Bedrock direct streaming request, messages: ${messages.length}`);

    // Normalize messages to handle complex UI format
    const normalizedMessages = messages.map((msg: any) => {
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'user', content: textContent };
      } else if (msg.role === 'assistant' && Array.isArray(msg.content)) {
        const textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
        return { role: 'assistant', content: textContent };
      }
      return msg;
    });

    // Direct AWS Bedrock integration
    console.log(`🔥 [AWS Bedrock] Creating Claude 3.5 Sonnet model...`);

    const { bedrock } = await import("@ai-sdk/amazon-bedrock");
    const model = bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0");

    console.log(`🔥 [AWS Bedrock] Starting streaming response...`);

    // Set up response headers for streaming
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate a unique message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    // Use Bedrock's native streaming API
    const bedrockStream = await model.doStream({
      inputFormat: 'messages',
      mode: { type: 'stream' },
      prompt: normalizedMessages.map(msg => ({
        role: msg.role,
        content: msg.content
      }))
    });

    console.log(`🔥 [AWS Bedrock] Stream created, processing chunks...`);

    let totalLength = 0;

    try {
      for await (const chunk of bedrockStream) {
        if (chunk && chunk.type === 'text-delta' && chunk.textDelta) {
          console.log(`🔥 [AWS Bedrock] Received chunk: ${chunk.textDelta.substring(0, 50)}...`);
          // Split into characters and emit each as a separate 0: line (AI SDK v5 format)
          for (const ch of chunk.textDelta) {
            const escaped = ch.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
            res.write(`0:"${escaped}"\n`);
            totalLength++;
          }
        }
      }
    } catch (readError) {
      console.error(`❌ [AWS Bedrock] Error reading stream:`, readError);
    }

    // Send finish metadata (AI SDK v5 format)
    res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
    res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

    console.log(`✅ [AWS Bedrock] Streaming complete, total characters: ${totalLength}`);
    res.end();

  } catch (error) {
    console.error(`❌ [AWS Bedrock] Streaming error:`, error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'AWS Bedrock streaming failed',
      timestamp: new Date().toISOString()
    });
  }
}

app.post("/api/bedrock/stream", handleBedrockStream);
app.post("/sanden-dev/api/bedrock/stream", handleBedrockStream);

// AI SDK v5 Compatible Streaming Endpoints for UI
app.post("/api/agents/:agentId/stream/vnext/ui", async (req: Request, res: Response) => {
  try {
    const { agentId } = req.params;
    const { messages } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }

    console.log(`🤖 Mastra Playground stream request for agent: ${agentId}, messages: ${messages.length}`);
    console.log(`🔥🔥🔥 PLAYGROUND ENDPOINT HIT FOR ${agentId} 🔥🔥🔥`);

    // Use the same direct Bedrock streaming as /api/test/stream for f0ed compatibility
    console.log(`🚀🚀🚀 MASSTRA PLAYGROUND BEDROCK ENDPOINT CALLED FOR ${agentId.toUpperCase()} AT ${new Date().toISOString()} 🚀🚀🚀`);

    // Normalize messages to handle complex UI format and convert to Bedrock ContentBlock format
    const normalizedMessages = messages.map((msg: any) => {
      let textContent = '';

      // Handle UI format with 'parts' array
      if (msg.parts && Array.isArray(msg.parts)) {
        textContent = msg.parts
          .filter((part: any) => part.type === 'text' && part.text)
          .map((part: any) => part.text)
          .join(' ');
      }
      // Handle AI SDK v5 format with 'content' as array
      else if (Array.isArray(msg.content)) {
        textContent = msg.content
          .filter((item: any) => item.type === 'text' && item.text)
          .map((item: any) => item.text)
          .join(' ');
      }
      // Handle simple string content
      else if (typeof msg.content === 'string') {
        textContent = msg.content;
      }
      else {
        textContent = String(msg.content || '');
      }

      // Convert to Bedrock ContentBlock format
      return {
        role: msg.role,
        content: [
          {
            text: textContent
          }
        ]
      };
    });

    console.log(`🔥 Normalized messages for ${agentId}:`, JSON.stringify(normalizedMessages, null, 2));

    // Direct AWS Bedrock integration using AWS SDK
    console.log(`🔥 [AWS Bedrock] Creating AWS SDK client for ${agentId}...`);
    const { BedrockRuntimeClient, ConverseStreamCommand } = await import("@aws-sdk/client-bedrock-runtime");
    const client = new BedrockRuntimeClient({
      region: process.env.AWS_REGION || "ap-northeast-1"
    });

    console.log(`🔥 [AWS Bedrock] Starting streaming response for ${agentId}...`);
    // Set up response headers for streaming
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Generate a unique message ID
    const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    res.write(`f:{"messageId":"${messageId}"}\n`);

    // Create Bedrock streaming command
    const command = new ConverseStreamCommand({
      modelId: "anthropic.claude-3-5-sonnet-20240620-v1:0",
      messages: normalizedMessages
    });

    console.log(`🔥 [AWS Bedrock] Sending streaming command for ${agentId}...`);
    const response = await client.send(command);
    console.log(`🔥 [AWS Bedrock] Stream response received for ${agentId}, processing chunks...`);

    let totalLength = 0;
    try {
      for await (const chunk of response.stream!) {
        if (chunk.contentBlockDelta && chunk.contentBlockDelta.delta && chunk.contentBlockDelta.delta.text) {
          const text = chunk.contentBlockDelta.delta.text;
          console.log(`🔥 [AWS Bedrock] Received text chunk for ${agentId}: ${text.substring(0, 50)}...`);
          // Emit the text delta as a single 0: line (AI SDK v5 format)
          const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
          res.write(`0:"${escaped}"\n`);
          totalLength += text.length;
        }
      }
    }
    catch (readError) {
      console.error(`❌ [AWS Bedrock] Error reading stream for ${agentId}:`, readError);
    }

    // Send finish metadata (AI SDK v5 format)
    res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
    res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);
    console.log(`✅ [AWS Bedrock] Streaming complete for ${agentId}, total characters: ${totalLength}`);
    res.end();

  } catch (error) {
    console.error(`❌ [Endpoint] /api/agents/${req.params.agentId}/stream/vnext/ui error:`, error);
    res.status(500).json({
      error: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString()
    });
  }
});

// Plamo Model API Routes
app.get("/api/plamo/health", async (req: Request, res: Response) => {
  try {
    console.log("🔍 Plamo health check...");
    const health = await plamoProvider.healthCheck();
    console.log("✅ Plamo health:", health);
    res.json(health);
  } catch (error) {
    console.error("❌ Plamo health check error:", error);
    res.status(500).json({ 
      status: 'unhealthy', 
      error: error instanceof Error ? error.message : 'Unknown error' 
    });
  }
});

app.post("/api/plamo/chat/completions", async (req: Request, res: Response) => {
  try {
    const { messages, stream = true } = req.body;
    
    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: "Messages array is required" });
    }
    
    console.log(`🤖 Plamo chat request: ${messages.length} messages`);
    
    if (stream) {
      // Set headers for streaming response
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('Transfer-Encoding', 'chunked');
      
      // Generate a unique message ID
      const messageId = `plamo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      
      // Send the message ID first (Mastra f0ed format)
      res.write(`0:${JSON.stringify({ id: messageId })}\n`);
      
      // Get session context
      const sessionId = getSessionId(req);
      const session = getSession(sessionId);
      
      // Get streaming response with Langfuse integration
      const stream = await plamoProvider.generateStream(messages, {
        customerId: session.customerId,
        sessionId: sessionId,
        context: session
      });
      
      let fullTextLength = 0;
      
      stream.on('data', (chunk) => {
        if (chunk.textDelta) {
          fullTextLength += chunk.textDelta.length;
          // Send in Mastra f0ed format: 0:"text"
          res.write(`0:"${chunk.textDelta}"\n`);
        }
      });
      
      stream.on('end', (result) => {
        // Send finish metadata
        res.write(`0:${JSON.stringify({ 
          finishReason: 'stop',
          usage: result.usage 
        })}\n`);
        console.log(`✅ Plamo streaming complete, length: ${fullTextLength} characters`);
        res.end();
      });
      
      stream.on('error', (error) => {
        console.error("❌ Plamo streaming error:", error);
        res.write(`0:${JSON.stringify({ error: error.message })}\n`);
        res.end();
      });
      
    } else {
      // Non-streaming response
      const sessionId = getSessionId(req);
      const session = getSession(sessionId);
      
      const response = await plamoProvider.generate(messages, {
        customerId: session.customerId,
        sessionId: sessionId,
        context: session
      });
      
      res.json({
        id: `plamo-${Date.now()}`,
        text: response.text,
        usage: response.usage
      });
    }
    
  } catch (error) {
    console.error("❌ Plamo chat error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ error: message });
  }
});

app.post("/api/plamo/generate", async (req: Request, res: Response) => {
  try {
    const { messages, prompt } = req.body;
    
    if (!messages && !prompt) {
      return res.status(400).json({ error: "Messages array or prompt is required" });
    }
    
    console.log(`🤖 Plamo generate request`);
    
    let response;
    if (messages) {
      // Use messages array with Langfuse integration
      const sessionId = getSessionId(req);
      const session = getSession(sessionId);
      
      response = await plamoProvider.generate(messages, {
        customerId: session.customerId,
        sessionId: sessionId,
        context: session
      });
    } else {
      // Fallback to direct prompt (for backward compatibility)
      const testMessages = [{ role: 'user', content: prompt }];
      response = await plamoProvider.generate(testMessages);
    }
    
    res.json(response);
    
  } catch (error) {
    console.error("❌ Plamo generate error:", error);
    const message = error instanceof Error ? error.message : "Internal server error";
    res.status(500).json({ error: message });
  }
});


// UI proxy for non-API routes
app.use((req: Request, res: Response, next: NextFunction) => {
  // Skip API routes and health checks
  if (req.path.startsWith('/api/') ||
      req.path.startsWith('/health') ||
      req.path.startsWith('/plamo/')) {
    return next();
  }

  // For UI routes, proxy to the remote demo site
  console.log(`🌐 UI Proxy: ${req.method} ${req.path} -> demo.dev-maestra.vottia.me`);

  const proxy = createProxyMiddleware({
    target: 'https://demo.dev-maestra.vottia.me',
    changeOrigin: true,
    timeout: 90000,
    proxyTimeout: 90000,
    onProxyReq: (proxyReq: any, req: any, res: any) => {
      // Remove accept-encoding to avoid compression issues
      proxyReq.removeHeader('accept-encoding');
    },
    onProxyRes: (proxyRes: any, req: any, res: any) => {
      console.log(`✅ UI Proxy: ${req.method} ${req.path} -> ${proxyRes.statusCode}`);
    },
    onError: (err: any, req: any, res: any) => {
      console.error('❌ UI Proxy error:', err.message);
      res.status(500).send('UI temporarily unavailable');
    }
  } as any);

  proxy(req, res, next);
});

// Start server
const PORT = process.env.PORT ? parseInt(process.env.PORT) : 80; // Use PORT env var or default to 80

const server = app.listen(PORT, '0.0.0.0', () => {
  const actualPort = (server.address() as any)?.port || PORT;
  console.log(`🚀 SDKv5 Mastra server started successfully!`);
  console.log(`🌐 Server running on port ${actualPort} (configured in Lightsail firewall, env PORT=${PORT})`);
  console.log(`🔗 Main endpoint: POST /api/agents/customer-identification/stream`);
  console.log(`🔗 Legacy endpoints: POST /api/agents/repair-workflow-orchestrator/stream (redirects to customer-identification)`);
  console.log(`🔗 Individual agent endpoints:`);
  console.log(`   - POST /api/agents/repair-agent/stream`);
  console.log(`   - POST /api/agents/repair-history-ticket/stream`);
  console.log(`   - POST /api/agents/repair-scheduling/stream`);
  console.log(`🔗 AI SDK v5 UI endpoints:`);
  console.log(`   - POST /api/test/stream (SDKv5 streaming with customer-identification)`);
  console.log(`   - POST /api/agents/{agentId}/stream/vnext/ui (AI SDK v5 compatible)`);
  console.log(`🔗 Plamo model endpoints:`);
  console.log(`   - GET /api/plamo/health`);
  console.log(`   - POST /api/plamo/chat/completions (streaming)`);
  console.log(`   - POST /api/plamo/generate (non-streaming)`);
  console.log(`🔗 Health check: GET /health`);
  console.log(`🌐 UI: http://localhost:${actualPort} -> demo.dev-maestra.vottia.me`);
  console.log(`🎯 UI loads from remote, API calls handled locally on port ${actualPort}!`);
});

// Set server timeout to 120 seconds for long-running streaming requests
server.timeout = 120000;
server.keepAliveTimeout = 125000;
server.headersTimeout = 126000;

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('🛑 Shutting down server...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('🛑 Shutting down server...');
  process.exit(0);
});

// Export session functions for testing and memory tools
export { sessionStore, getSession };
