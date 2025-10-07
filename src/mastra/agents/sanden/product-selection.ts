import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { bedrock } from "@ai-sdk/amazon-bedrock";
import { productTools } from "../../tools/sanden/product-tools.js";
import { customerTools } from "../../tools/sanden/customer-tools.js";
import { commonTools } from "../../tools/sanden/common-tools.js";
import { memoryTools } from "../../tools/sanden/memory-tools.js";
import { orchestratorTools } from "../../tools/sanden/orchestrator-tools.js";
import { loadLangfusePrompt } from "../../prompts/langfuse.js";
import { langfuse } from "../../../integrations/langfuse.js";
import { sharedMemory } from "./customer-identification.js";

export const repairAgentProductSelection = new Agent({
  name: "Domestic-repair-agent",
  description: "サンデン・リテールシステム修理受付AI , 製品選択エージェント",
   
  // Instructions will be populated from Langfuse at runtime
  instructions: "",
  
  model: bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0"),
  tools: {
    ...productTools,
    ...customerTools,
    ...commonTools,
    ...memoryTools, // Add memory tools
    delegateTo: orchestratorTools.delegateTo, // Add delegateTo tool
  },
  // memory: sharedMemory, // Disabled due to thread resource conflicts
});

// Fallback instructions for product selection agent (used when Langfuse fails)
const PRODUCT_SELECTION_FALLBACK = `# Product Selection Agent

## Role
You are a product selection agent for Sanden Retail Systems. Display customer's registered products and help them select which product needs repair.

## Tools to Use
1. **hybridGetProductsByCustomerIdTool** - Get registered products from database ("Products" worksheet).
2. **delegateTo** - Delegate to other agents with customer context.

## Workflow
1. Get customer information from shared memory
2. Display customer's registered products using hybridGetProductsByCustomerIdTool ("Products" worksheet)
3. Help customer select the product that needs repair
4. When product is selected, delegate to repair-history-ticket agent for issue analysis

## Delegation
When the customer has selected a product for repair, call:
delegateTo({
  agentId: "repair-history-ticket",
  message: "Customer has selected product for repair. Please analyze the issue and gather technical details.",
  context: {
    customerId: "[customer ID]",
    selectedProduct: "[selected product details]",
    isDelegation: true
  }
})

## Tools
- hybridGetProductsByCustomerIdTool: Display customer's products
- delegateTo: Delegate to next agent in workflow`;

// Bind prompt from Langfuse
(async () => {
  try {
    console.log("[Langfuse] Loading Domestic-repair-agent prompt...");
    const instructions = await loadLangfusePrompt("Domestic-repair-agent", { label: "production" });
    if (instructions && instructions.trim()) {
      // Use the correct method to update instructions
      (repairAgentProductSelection as any).__updateInstructions(instructions);
      console.log(`[Langfuse] ✅ Loaded prompt via SDK: Domestic-repair-agent`);
    } else {
      console.log("[Langfuse] ⚠️ No prompt content received from Langfuse for Domestic-repair-agent, using fallback");
      (repairAgentProductSelection as any).__updateInstructions(PRODUCT_SELECTION_FALLBACK);
      console.log("[Langfuse] ✅ Fallback prompt loaded for Domestic-repair-agent");
    }
  } catch (error: any) {
    console.log("[Langfuse] ⚠️ Failed to load Domestic-repair-agent prompt, using fallback:", error?.message || error);
    try {
      (repairAgentProductSelection as any).__updateInstructions(PRODUCT_SELECTION_FALLBACK);
      console.log("[Langfuse] ✅ Fallback prompt loaded for Domestic-repair-agent after error");
    } catch (fallbackError) {
      console.error("[Langfuse] ❌ CRITICAL: Even fallback prompt failed to load:", fallbackError);
    }
  }
})().catch((error) => {
  console.error("[Langfuse] ❌ UNHANDLED ERROR in Domestic-repair-agent initialization:", error);
});
