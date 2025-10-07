import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { bedrock } from "@ai-sdk/amazon-bedrock";
import { schedulingTools } from "../../tools/sanden/scheduling-tools.js";
import { customerTools } from "../../tools/sanden/customer-tools.js";
import { productTools } from "../../tools/sanden/product-tools.js";
import { commonTools } from "../../tools/sanden/common-tools.js";
import { memoryTools } from "../../tools/sanden/memory-tools.js";
import { orchestratorTools } from "../../tools/sanden/orchestrator-tools.js";
import { loadLangfusePrompt } from "../../prompts/langfuse.js";
import { langfuse } from "../../../integrations/langfuse.js";
import { sharedMemory } from "./customer-identification.js";
import { schedulingInstructions } from "./scheduling.js";

export const repairVisitConfirmationAgent = new Agent({
  name: "Domestic-repair-scheduling",
  description: "Sanden Retail System Repair Reception AI, Repair Scheduling Agent",
   
  // Instructions will be populated from Langfuse at runtime
  instructions: "",
  
  model: bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0"),
  tools: {
    ...schedulingTools,
    ...customerTools,
    ...productTools,
    ...commonTools,
    ...memoryTools, // Add memory tools
    ...orchestratorTools, // Add delegation tools
  } as any,
  // memory: sharedMemory, // Disabled due to thread resource conflicts
});

// Bind prompt from Langfuse with English fallback
(async () => {
  try {
    const prompt = await loadLangfusePrompt("repair-scheduling", { label: "production" });
    if (prompt && prompt.trim()) {
      // Use Langfuse prompt if available
      Object.defineProperty(repairVisitConfirmationAgent, 'instructions', {
        value: prompt,
        writable: true,
        configurable: true
      });
      console.log("✅ Using Langfuse prompt for repair-scheduling agent");
      try {
        await langfuse.logPrompt("repair-scheduling", { label: "production", agentId: "repair-scheduling" }, prompt, { length: prompt?.length || 0 });
      } catch {}
    } else {
      console.log("⚠️ Langfuse prompt empty, using English hardcoded instructions as fallback");
      Object.defineProperty(repairVisitConfirmationAgent, 'instructions', {
        value: schedulingInstructions,
        writable: true,
        configurable: true
      });
    }
  } catch (error) {
    console.log("❌ Langfuse prompt loading failed, using English hardcoded instructions:", error instanceof Error ? error.message : String(error));
    Object.defineProperty(repairVisitConfirmationAgent, 'instructions', {
      value: schedulingInstructions,
      writable: true,
      configurable: true
    });
  }
})();
