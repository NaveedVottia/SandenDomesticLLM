import { Mastra } from "@mastra/core/mastra";
import { PinoLogger } from "@mastra/loggers";
import { LibSQLStore } from "@mastra/libsql";
import { LangfuseExporter } from "langfuse-vercel";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

// Load environment variables from server.env BEFORE creating agents
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Try loading from /root/.env first (for root processes), fallback to relative path
dotenv.config({ path: "/root/.env" });
dotenv.config({ path: path.resolve(__dirname, "../..", "server.env") });

console.log("🔍 Loading environment variables for Mastra agents...");
console.log("LANGFUSE_HOST:", process.env.LANGFUSE_HOST ? "✅ Set" : "❌ Missing");
console.log("LANGFUSE_PUBLIC_KEY:", process.env.LANGFUSE_PUBLIC_KEY ? "✅ Set" : "❌ Missing");
console.log("LANGFUSE_SECRET_KEY:", process.env.LANGFUSE_SECRET_KEY ? "✅ Set" : "❌ Missing");
console.log("AWS_ACCESS_KEY_ID:", process.env.AWS_ACCESS_KEY_ID ? "✅ Set" : "❌ Missing");
console.log("AWS_SECRET_ACCESS_KEY:", process.env.AWS_SECRET_ACCESS_KEY ? "✅ Set" : "❌ Missing");

// Storage configuration - separate Aurora DSQL from Mastra memory
const MASTRA_STORAGE_URL = ":memory:"; // Always use memory for Mastra to avoid Aurora DSQL encryption issues
console.log("🗄️ Mastra storage: Using in-memory storage (Aurora DSQL reserved for business data only)");
console.log("🔐 Aurora DSQL: Available for customers/products/repairs data (encryption-safe operations)");

// Ensure AWS SDK can access environment credentials (for future Bedrock use)
if (process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY) {
  console.log("🔧 AWS credentials found in environment - available for Bedrock if needed");
  process.env.AWS_REGION = process.env.AWS_REGION || 'ap-northeast-1';
} else {
  console.warn("⚠️  AWS credentials not found - Bedrock will use instance IAM role if enabled");
}

// Import all agents
import { routingAgentCustomerIdentification } from "./agents/sanden/customer-identification.js";
import { repairAgentProductSelection } from "./agents/sanden/product-selection.js";
import { repairQaAgentIssueAnalysis } from "./agents/sanden/issue-analysis.js";
import { repairSchedulingAgent } from "./agents/sanden/scheduling.js";
import { setMastraInstance } from "./tools/sanden/orchestrator-tools.js";

// Create agents asynchronously
async function createMastraInstance() {
  const mastra = new Mastra({
    // No workflows needed - just agents
    agents: {
      // Main customer identification agent - entry point
      "customer-identification": routingAgentCustomerIdentification,

      // Sub-agents (accessed via delegateTo tool)
      "repair-agent": repairAgentProductSelection,
      "repair-history-ticket": repairQaAgentIssueAnalysis,
      "repair-scheduling": repairSchedulingAgent,
    },

    storage: new LibSQLStore({
      url: MASTRA_STORAGE_URL,
    }),

    logger: new PinoLogger({
      name: "Sanden Repair System",
      level: "info",
    }),

    // Disable built-in telemetry - we'll implement manual Langfuse tracing
    // for full conversation tracking at the server level
  });

  console.log("✅ Mastra instance created with 4 agents");
  console.log("✅ Main endpoint: POST /api/agents/customer-identification/stream");
  console.log("✅ Customer identification agent ready");

  // Debug: Check what agents are actually available
  console.log("🔍 Debug: Available agents in Mastra instance:");
  console.log("mastra.agents keys:", Object.keys(mastra.agents || {}));
  console.log("mastra.getAgentById available:", typeof mastra.getAgentById === 'function');
  console.log("Agent count:", Object.keys(mastra.agents || {}).length);
  
  // Test getting agents by ID
  const knownAgents = ["customer-identification", "repair-agent", "repair-history-ticket", "repair-scheduling"];
  console.log("🔍 Testing agent access by ID:");
  for (const id of knownAgents) {
    const agent = mastra.getAgentById(id);
    if (agent) {
      console.log(`✅ Agent '${id}' found via getAgentById`);
    } else {
      console.log(`❌ Agent '${id}' NOT found via getAgentById`);
    }
  }

  // Expose Mastra instance to orchestrator tools (delegateTo, etc.)
  setMastraInstance(mastra);

  return mastra;
}

// Export storage configuration for testing
export { MASTRA_STORAGE_URL };

// Export the promise that resolves to the mastra instance
export const mastraPromise = createMastraInstance();

// For backward compatibility, export a getter that waits for the promise
export const mastra = new Proxy({} as any, {
  get(target, prop) {
    return mastraPromise.then((instance) => instance[prop as keyof typeof instance]);
  }
});

// Start the Mastra server on port 80 (production port)
const port = 80;
console.log(`🚀 Mastra server configured for port ${port}`);
console.log(`🔗 Main endpoint: POST /api/agents/customer-identification/stream`);
console.log(`🔗 Health check: GET /health`);
console.log(`🌐 Server will be accessible on port ${port} (configured in Lightsail firewall)`);