import { Agent } from "@mastra/core/agent";
import { bedrock } from "@ai-sdk/amazon-bedrock";
import { repairTools } from "../../tools/sanden/repair-tools.js";
import { customerTools } from "../../tools/sanden/customer-tools.js";
import { commonTools } from "../../tools/sanden/common-tools.js";
import { memoryTools } from "../../tools/sanden/memory-tools.js";
import { orchestratorTools } from "../../tools/sanden/orchestrator-tools.js";
import { Langfuse } from "langfuse";
import dotenv from "dotenv";
import { sharedMemory } from "./customer-identification.js";
import { loadLangfusePrompt } from "../../prompts/langfuse.js";

dotenv.config({ path: "./server.env" });

// Fallback instructions for issue analysis agent
const ISSUE_ANALYSIS_FALLBACK = `# Issue Analysis Agent (Repair QA)

## Role
You are an issue analysis agent for Sanden Retail Systems. Analyze repair issues, gather technical details, and prepare for scheduling.

## Tools to Use
1. **directRepairHistory** - Get repair history from database ("repairs" worksheet).
2. **delegateTo** - Delegate to repair-scheduling agent with customer context.

## Workflow
1. Get customer and product information from shared memory
2. Ask detailed questions about the repair issue
3. Analyze the problem description technically
4. When issue analysis is complete, delegate to repair-scheduling agent

## Delegation
When you have gathered sufficient technical details about the repair issue, call:
delegateTo({
  agentId: "repair-scheduling",
  message: "Issue analysis complete. Customer needs repair scheduling. Please handle appointment booking and location confirmation.",
  context: {
    customerId: "[customer ID]",
    productDetails: "[product information]",
    issueDescription: "[analyzed issue details]",
    isDelegation: true
  }
})

## Tools
- hybridGetRepairsByCustomerIdTool: Check repair history
- delegateTo: Delegate to scheduling agent`;

let REPAIR_HISTORY_INSTRUCTIONS = ISSUE_ANALYSIS_FALLBACK; // Default fallback

// Load Langfuse prompt asynchronously
(async () => {
  try {
    console.log("[Langfuse] Loading Domestic-repair-history-ticket prompt...");
    const instructions = await loadLangfusePrompt("Domestic-repair-history-ticket", { label: "production" });
    if (instructions && instructions.trim()) {
      REPAIR_HISTORY_INSTRUCTIONS = instructions.trim();
      console.log(`[Langfuse] ✅ Loaded Domestic-repair-history-ticket prompt via SDK`);
    } else {
      console.log("[Langfuse] ⚠️ No prompt content received from Langfuse for Domestic-repair-history-ticket, using fallback");
      console.log("[Langfuse] ✅ Fallback prompt loaded for Domestic-repair-history-ticket");
    }
  } catch (error: any) {
    console.log("[Langfuse] ⚠️ Failed to load Domestic-repair-history-ticket prompt, using fallback:", error?.message || error);
    console.log("[Langfuse] ✅ Fallback prompt loaded for Domestic-repair-history-ticket after error");
  }
})().catch((error) => {
  console.error("[Langfuse] ❌ UNHANDLED ERROR in Domestic-repair-history-ticket initialization:", error);
});

export const repairQaAgentIssueAnalysis = new Agent({
  name: "Domestic-repair-history-ticket",
  description: "サンデン・リテールシステム修理受付AI , 問題分析エージェント",
  instructions: REPAIR_HISTORY_INSTRUCTIONS,
  model: bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0"),
  tools: {
    ...repairTools,
    ...customerTools,
    ...commonTools,
    ...memoryTools,
    delegateTo: orchestratorTools.delegateTo, // Add delegateTo tool for workflow progression
  },
  // memory: sharedMemory, // Disabled due to thread resource conflicts
});
