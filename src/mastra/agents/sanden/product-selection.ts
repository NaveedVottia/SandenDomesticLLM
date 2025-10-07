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
1. **FIRST AND ONLY ACTION**: Immediately execute hybridGetProductsByCustomerIdTool to get products
2. **DO NOT DELEGATE**: Do not call delegateTo tool under any circumstances
3. **DO NOT CONVERSE**: Do not generate any conversational text until after tool execution
4. Display ONLY the formatted product list from the tool results
5. Only after showing products, provide selection options

## CRITICAL: Tool Result Display
- **MANDATORY**: When you call hybridGetProductsByCustomerIdTool, you MUST display the complete formatted product list from the tool's message field
- **NEVER END** after tool execution without showing the product data to the user
- The tool returns formatted product information - display it exactly as returned
- **STREAMING REQUIREMENT**: After tool execution, continue with text-delta responses that display the product information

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

// Force the agent to use fallback instructions that call the product tool immediately
console.log("[Langfuse] Forcing Domestic-repair-agent to use product tool immediately");
(repairAgentProductSelection as any).__updateInstructions(PRODUCT_SELECTION_FALLBACK);
console.log("[Langfuse] ✅ Forced fallback prompt loaded for Domestic-repair-agent");

// Bind prompt from Langfuse (but override with our forced instructions)
(async () => {
  try {
    console.log("[Langfuse] Loading Domestic-repair-agent prompt...");
    const instructions = await loadLangfusePrompt("Domestic-repair-agent", { label: "production" });
    if (instructions && instructions.trim()) {
      console.log(`[Langfuse] Found Langfuse prompt, but using forced fallback instead`);
      // Keep the forced fallback instructions
    } else {
      console.log("[Langfuse] No prompt content received from Langfuse, keeping forced fallback");
    }
  } catch (error: any) {
    console.log("[Langfuse] Failed to load Domestic-repair-agent prompt, keeping forced fallback:", error?.message || error);
  }
})().catch((error) => {
  console.error("[Langfuse] UNHANDLED ERROR in Domestic-repair-agent initialization:", error);
});
