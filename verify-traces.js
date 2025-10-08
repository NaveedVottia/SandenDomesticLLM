// Verify that traces are actually being recorded in Langfuse
import { Langfuse } from "langfuse";
import dotenv from "dotenv";

dotenv.config({ path: "./server.env" });

const langfuse = new Langfuse({
  publicKey: process.env.LANGFUSE_PUBLIC_KEY,
  secretKey: process.env.LANGFUSE_SECRET_KEY,
  baseUrl: process.env.LANGFUSE_HOST,
});

async function verifyTraces() {
  console.log("🔍 Verifying Langfuse traces after API calls...");

  try {
    // Wait a moment for traces to be processed
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Check for recent traces (last 10 minutes)
    const since = new Date(Date.now() - 10 * 60 * 1000);

    // Get observations (spans, generations, events)
    const observations = await langfuse.getObservations({ fromTimestamp: since });

    console.log(`📊 Found ${observations.length} observations in the last 10 minutes`);

    if (observations.length > 0) {
      console.log("✅ SUCCESS: Traces are being recorded in Langfuse!");
      console.log("\n🔥 Recent observations:");

      // Show the most recent observations
      const recentObs = observations.slice(0, 10);
      recentObs.forEach((obs, i) => {
        console.log(`${i + 1}. ${obs.type}: ${obs.name}`);
        console.log(`   Trace ID: ${obs.traceId}`);
        console.log(`   Time: ${obs.timestamp}`);
        if (obs.metadata) {
          console.log(`   Metadata:`, JSON.stringify(obs.metadata, null, 2));
        }
        console.log("");
      });

      // Check for conversation traces specifically
      const convTraces = observations.filter(obs =>
        obs.name === 'conversation' ||
        obs.traceId.startsWith('conv_') ||
        obs.name.includes('agent')
      );

      if (convTraces.length > 0) {
        console.log(`🎯 Found ${convTraces.length} conversation-related observations!`);
        console.log("✅ Langfuse observability is working perfectly!");
      }

    } else {
      console.log("⚠️ No observations found in the last 10 minutes");
      console.log("💡 Possible reasons:");
      console.log("   - API calls haven't been made recently");
      console.log("   - Traces are still being processed");
      console.log("   - Check your Langfuse dashboard directly");
    }

    // Also check for traces directly
    const traces = await langfuse.getTraces({ fromTimestamp: since });
    console.log(`📈 Found ${traces.length} traces in the last 10 minutes`);

    if (traces.length > 0) {
      console.log("\n📋 Recent traces:");
      traces.slice(0, 5).forEach((trace, i) => {
        console.log(`${i + 1}. ${trace.name} (${trace.id}) - User: ${trace.userId}`);
      });
    }

  } catch (error) {
    console.error("❌ Failed to verify traces:", error.message);
  } finally {
    await langfuse.shutdownAsync();
  }
}

verifyTraces();
