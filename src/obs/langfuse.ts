// Langfuse client factory for Mastra observability
import { Langfuse } from "langfuse";

let langfuse: Langfuse | null = null;

try {
  if (process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY) {
    langfuse = new Langfuse({
      publicKey: process.env.LANGFUSE_PUBLIC_KEY,
      secretKey: process.env.LANGFUSE_SECRET_KEY,
      baseUrl: process.env.LANGFUSE_HOST || "https://cloud.langfuse.com",
      // Critical for serverless/short-lived environments - immediate flushing
      flushAt: 1, // Flush after every single trace for reliability
      flushInterval: 1000 // More frequent flushing
    });
    console.log("✅ Langfuse client initialized successfully with immediate flushing");
  } else {
    console.log("⚠️ Langfuse credentials not found - tracing disabled");
  }
} catch (error) {
  console.error("❌ Failed to initialize Langfuse client:", error);
  console.error("🔧 To enable Langfuse tracing:");
  console.error("   1. Set LANGFUSE_PUBLIC_KEY in server.env");
  console.error("   2. Set LANGFUSE_SECRET_KEY in server.env");
  console.error("   3. Set LANGFUSE_HOST (optional, defaults to cloud.langfuse.com)");
  console.error("   4. Get credentials from your Langfuse dashboard");
  langfuse = null;
}

export { langfuse };
