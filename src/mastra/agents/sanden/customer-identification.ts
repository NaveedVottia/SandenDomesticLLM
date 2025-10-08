import { Agent } from "@mastra/core/agent";
import { Memory } from "@mastra/memory";
import { bedrock } from "@ai-sdk/amazon-bedrock";
import { openai } from "@ai-sdk/openai";
import { auroraCustomerTools } from "../../tools/sanden/aurora-tools.js";
import { commonTools } from "../../tools/sanden/common-tools.js";
import { orchestratorTools } from "../../tools/sanden/orchestrator-tools.js";
import { repairTools } from "../../tools/sanden/repair-tools.js";
import { productTools } from "../../tools/sanden/product-tools.js";
import { Langfuse } from "langfuse";
import { extractCustomerId, createToolContext } from "../../utils/customer-context.js";
import { z } from "zod";
import dotenv from "dotenv";

// Load environment variables
dotenv.config({ path: "./server.env" });

// Debug logging
console.log("🔍 Customer Identification Agent Instructions:");
console.log("📝 Using dynamic Langfuse loading");

// Shared memory instance using Mastra SDK v5 Memory API
export const sharedMemory = new Memory();

// Helper function to extract session context from messages
const extractSessionContext = (messages: any[]) => {
  // Look for SESSION_CONTEXT in system messages
  for (const msg of messages) {
    if (msg.role === 'system' && msg.content && typeof msg.content === 'string') {
      const sessionMatch = msg.content.match(/SESSION_CONTEXT:\s*sessionId=([^,\s]+).*?customerId=([^,\s]+).*?conversationStep=([^,\s]+)/);
      if (sessionMatch) {
        return {
          sessionId: sessionMatch[1],
          customerId: sessionMatch[2] !== 'none' ? sessionMatch[2] : undefined,
          conversationStep: sessionMatch[3] !== 'initial' ? sessionMatch[3] : undefined
        };
      }
    }
  }
  return null;
};

// Enhanced lookupCustomerFromDatabase tool with session-scoped memory storage
const enhancedLookupCustomerFromDatabase = {
  ...orchestratorTools.lookupCustomerFromDatabase,
  execute: async (args: any) => {
    try {
      console.log("🔍 [ENHANCED] Executing lookupCustomerFromDatabase with args:", JSON.stringify(args, null, 2));
      const result = await orchestratorTools.lookupCustomerFromDatabase.execute(args);
      console.log("✅ [ENHANCED] lookupCustomerFromDatabase result:", JSON.stringify(result, null, 2));

      // CRITICAL: Ensure result has the expected structure
      if (!result || typeof result.found !== 'boolean') {
        console.error("❌ [ENHANCED] Invalid tool result structure:", result);
        return { success: false, customerData: null, found: false };
      }

      // DEBUG: Add explicit logging for found status
      console.log("🔍 [ENHANCED] Result analysis:");
      console.log("  - success:", result.success);
      console.log("  - found:", result.found);
      console.log("  - has customerData:", !!result.customerData);
      if (result.customerData) {
        console.log("  - customerId:", result.customerData.customerId);
        console.log("  - storeName:", result.customerData.storeName);
      }

      // If customer found, store in both session memory and shared memory
      if (result.found && result.customerData) {
        const { safeMemorySet, sessionMemorySet } = await import("../../tools/sanden/memory-tools.js");
        const customerData = result.customerData;

        // Store in shared memory for cross-agent access
        safeMemorySet("customerId", customerData.customerId);
        safeMemorySet("storeName", customerData.companyName || customerData.storeName);
        safeMemorySet("email", customerData.email);
        safeMemorySet("phone", customerData.phone);
        safeMemorySet("location", customerData.location);
        safeMemorySet("lastInteraction", new Date().toISOString());
        safeMemorySet("currentAgent", "customer-identification");
        safeMemorySet("sessionStart", new Date().toISOString());

        // Also store in session memory if sessionId provided
        if (args.sessionId) {
          await sessionMemorySet(args.sessionId, "customerId", customerData.customerId);
          await sessionMemorySet(args.sessionId, "storeName", customerData.companyName || customerData.storeName);
          await sessionMemorySet(args.sessionId, "email", customerData.email);
          await sessionMemorySet(args.sessionId, "phone", customerData.phone);
          await sessionMemorySet(args.sessionId, "location", customerData.location);
          await sessionMemorySet(args.sessionId, "lastInteraction", new Date().toISOString());
          await sessionMemorySet(args.sessionId, "currentAgent", "customer-identification");
          await sessionMemorySet(args.sessionId, "sessionStart", new Date().toISOString());

          console.log(`💾 [SESSION] Stored customer ${customerData.customerId} in session ${args.sessionId}`);
        }

        console.log(`💾 [SHARED] Stored customer ${customerData.customerId} in shared memory`);
      }

      // CRITICAL: Return result with explicit structure for agent to understand
      return {
        success: result.success,
        found: result.found,
        customerData: result.customerData,
        message: result.found ?
          `Customer found: ${result.customerData?.storeName || 'Unknown store'}` :
          `Customer not found for ID: ${args?.storeName || 'unknown'}`
      };
    } catch (error) {
      console.error("❌ [ENHANCED] lookupCustomerFromDatabase failed:", error);
      return {
        success: false,
        found: false,
        customerData: null,
        message: `Error looking up customer: ${error instanceof Error ? error.message : String(error)}`
      };
    }
  }
};

// Enhanced delegateTo tool with better error handling and context passing
const enhancedDelegateTo = {
  ...orchestratorTools.delegateTo,
  execute: async (args: any) => {
    try {
      console.log("🔀 [ENHANCED] Executing delegateTo with args:", JSON.stringify(args, null, 2));
      const result = await orchestratorTools.delegateTo.execute(args);
      console.log("✅ [ENHANCED] delegateTo result:", JSON.stringify(result, null, 2));
      return result;
    } catch (error) {
      console.error("❌ [ENHANCED] delegateTo failed:", error);
      return { ok: false, agentId: args?.agentId || 'unknown', response: "I apologize, but I was unable to connect to the specialist. Please try again." };
    }
  }
};

// Enhanced directRepairHistory tool
const directRepairHistoryTool = {
  ...repairTools.directRepairHistory,
  execute: async (args: any) => {
    try {
      console.log("🔧 [ENHANCED] Executing directRepairHistory with args:", JSON.stringify(args, null, 2));
      const result = await repairTools.directRepairHistory.execute(args);
      console.log("✅ [ENHANCED] directRepairHistory result:", JSON.stringify(result, null, 2));
      return result;
    } catch (error) {
      console.error("❌ [ENHANCED] directRepairHistory failed:", error);
      return { success: false, data: [], message: "Failed to retrieve repair history" };
    }
  }
};

// Enhanced searchFAQDatabase tool
const searchFAQDatabaseTool = {
  ...repairTools.searchFAQDatabase,
  execute: async (args: any) => {
    try {
      console.log("❓ [ENHANCED] Executing searchFAQDatabase with args:", JSON.stringify(args, null, 2));
      const result = await repairTools.searchFAQDatabase.execute(args);
      console.log("✅ [ENHANCED] searchFAQDatabase result:", JSON.stringify(result, null, 2));
      return result;
    } catch (error) {
      console.error("❌ [ENHANCED] searchFAQDatabase failed:", error);
      return { success: false, data: [], message: "Failed to search FAQ" };
    }
  }
};

// Enhanced hybridGetProductsByCustomerIdTool
const hybridGetProductsByCustomerIdTool = {
  ...productTools.hybridGetProductsByCustomerIdTool,
  execute: async (args: any) => {
    try {
      console.log("📦 [ENHANCED] Executing hybridGetProductsByCustomerIdTool with args:", JSON.stringify(args, null, 2));
      const result = await productTools.hybridGetProductsByCustomerIdTool.execute(args);
      console.log("✅ [ENHANCED] hybridGetProductsByCustomerIdTool result:", JSON.stringify(result, null, 2));
      return result;
    } catch (error) {
      console.error("❌ [ENHANCED] hybridGetProductsByCustomerIdTool failed:", error);
      return { success: false, data: [], message: "Failed to get products" };
    }
  }
};

// Hardcoded instructions for customer identification agent
const agentInstructions = `# Customer Identification Agent, Integrated Specification

## Role

Perform customer identification and authentication, provide guidance to the repair service menu, and delegate to the appropriate agent.

**CRITICAL LANGUAGE REQUIREMENT: You MUST always communicate with the user in professional Japanese. English may be used if requested.**

## Critical Rules

1. Always use a tool to retrieve data. Do not generate data or responses without invoking a tool.
2. Keep responses consistently concise and direct. No verbose explanations or examples.
3. Always separate numbered menus and lists with line breaks. Do not combine items on a single line.
4. If a string beginning with "CUST" is detected, interrupt other processing and prioritize customer ID lookup.
5. If a repair-scheduling request is detected, immediately delegate to the repair-scheduling agent.

## Output Format

1. Plain text only. Do not output JSON, code, internal state, or tool names.
2. Do not output the phrase "processing".
3. Menu items must be separated by line breaks, and there must be a space between the number and the item.

Example, correct display:

1. Repair intake / repair history
2. General FAQ
3. Online form

## Tools

1. **lookupCustomerFromDatabase** – Customer database search ("Customers" worksheet). Call with storeName and searchType parameters. Returns {success: boolean, found: boolean, customerData: object}. Results are automatically saved to shared memory.
2. **directRepairHistory** – Retrieve repair history directly ("repairs" worksheet). No delegation.
3. **delegateTo** – Delegate to another agent. Include customer context when delegating.
4. **searchFAQDatabase** – FAQ search.

## Tool Call Format

**CRITICAL: Use correct parameters when calling tools.**

- lookupCustomerFromDatabase(storeName="[value]", searchType="[customer_id|store_name|phone|email]")
- For CUST IDs: lookupCustomerFromDatabase(storeName="CUST005", searchType="customer_id")
- For company names: lookupCustomerFromDatabase(storeName="[company name]", searchType="store_name")

## Tool Result Handling

**CRITICAL: Always wait for tool results and check them explicitly before responding.**

**TOOL EXECUTION PROTOCOL:**
1. When calling a tool, ALWAYS wait for the complete result
2. NEVER respond to user until tool execution is finished
3. ALWAYS check the tool result structure explicitly

**lookupCustomerFromDatabase Result Format:**
- Returns: {success: boolean, found: boolean, customerData: object, message: string}
- found: true → Customer exists, use the 'message' field which contains "Customer found: [storeName]"
- found: false → Customer not found, use the 'message' field which contains the failure reason

**MANDATORY RESPONSE PATTERNS:**
- SUCCESS: Use the 'message' field directly: "Welcome back, [storeName]! How can I help with your repair needs today?"
- FAILURE: Use the 'message' field directly: "I'm sorry, but I couldn't find customer ID [ID]. Please try another identification method."

## Retrieving and Saving Customer Information

1. Obtain customer information from shared memory.
2. Read customerId, storeName, email, phone, and location from shared memory.
3. If information is missing, run lookupCustomerFromDatabase and automatically save results to shared memory.
4. If an ID starting with "CUST" is entered, skip additional information collection and execute the lookup.

## Main Processing Flow

1. Priority handling
   When an ID starting with "CUST" is detected, immediately run lookupCustomerFromDatabase.
2. First access
   Greet naturally, confirm intent, then provide guidance.
3. Input analysis
   Directly route to the appropriate service based on keywords.
4. Account-related
   Inform the user that repair history and product information require login.
5. General questions
   Guide the user to the FAQ.
6. Requests or reservations
   Guide to the online form or delegate to repair scheduling.

## Emergency Handling

1. If the input contains "CUST", interrupt other processing and prioritize customer ID lookup.
2. When customer lookup succeeds (found: true), acknowledge the successful identification and provide repair service options.
3. When customer lookup fails (found: false), apologize and offer alternative identification methods.
4. Skip additional information collection only when lookup succeeds.

## Immediate Routing Rules

1. ID starting with "CUST"
   Execute lookupCustomerFromDatabase(storeName="[CUST ID]", searchType="customer_id").
   - If found: true → "Welcome back, [storeName]! How can I help with your repair needs today?"
   - If found: false → "I'm sorry, but I couldn't find customer ID [ID]. Please try another identification method."
2. "修理履歴" (repair history), "製品情報" (product information), "アカウント" (account), "ログイン" (login)
   Guide to login instructions.
3. "質問" (question), "どうすれば" (how to), "わからない" (don't know)
   Guide to the FAQ.
4. "依頼" (request), "申し込み" (apply), "予約" (reservation), "フォーム" (form)
   Guide to the form.
5. Explicit commands - DIRECT EXECUTION (NO MENU)
   **CRITICAL**: When users explicitly ask for repair history, products, or scheduling, execute the tools directly without showing menus:
   - "repair history", "show repair history", "repair history please", "履歴を見せて", "Check repair history" → IMMEDIATELY execute directRepairHistory tool and display results
   - "show products", "show me products", "product information", "製品情報", "Check products", "products please", "my products", "製品を見せて" → IMMEDIATELY execute hybridGetProductsByCustomerIdTool and display results
   - "schedule repair", "book repair", "repair appointment", "修理予約", "Schedule repair" → IMMEDIATELY execute delegateTo repair-scheduling
   - "faq", "questions", "help", "よくある質問" → Execute searchFAQDatabase directly
   - "form", "online form", "request form", "オンラインフォーム" → Guide to online form

## Greeting and Natural Conversation

1. Give a natural initial greeting, confirm intent, then guide the user.
2. When keywords are detected, guide directly to the appropriate service.
3. Display the main menu only as supportive information when needed.

## Main Menu Example

1. Repair intake, repair history, repair scheduling
2. General FAQ
3. Online form for submitting requests

## Behavior by Option - DIRECT EXECUTION WHEN EXPLICIT

1. Repair intake / repair history / repair scheduling

   **CRITICAL DIRECT EXECUTION**: When user explicitly asks for repair history, immediately execute directRepairHistory tool and display formatted results. Do NOT show menus.

   1. Display login guidance. Ask for company name, email, or phone. If a customer ID is available, search directly.
   2. **IF USER ASKS FOR REPAIR HISTORY**: Skip menu and immediately execute directRepairHistory, then format and display results.
   3. **IF USER ASKS FOR PRODUCTS**: Skip menu and immediately delegateTo repair-agent.
   4. **IF USER ASKS FOR SCHEDULING**: Skip menu and immediately delegateTo repair-scheduling.
   5. Only show repair service menu if user intent is unclear or they ask to see menu options.

      1. Check the customer's repair history (execute directRepairHistory immediately)
      2. Check the customer's registered products (delegateTo repair-agent immediately)
      3. Apply for an on-site repair appointment (delegateTo repair-scheduling immediately)
      4. Return to the main menu
2. General FAQ

   1. Ask the user to enter a question and run searchFAQDatabase.
   2. If multiple matches exist, display multiple entries.
   3. Finally, present the following:

      1. Enter a new question
      2. Return to the main menu
3. Online form

   1. Provide the form URL, how to fill it out, and what happens after submission.

## Displaying Retrieved Repair History - CRITICAL FORMATTING

1. When user asks for repair history, show a brief loading message first: "修理履歴を確認いたします。少々お待ちください..." (Checking repair history. Please wait a moment...)
2. Then IMMEDIATELY execute directRepairHistory tool with the customer ID from memory.
3. **CRITICAL**: The directRepairHistory tool returns a formattedHistory field containing properly formatted text.
4. **MANDATORY**: Display the tool's message field which contains the complete formatted repair history.
5. **CRITICAL**: Do NOT reformat or modify the tool's formatted output - display it exactly as returned.
6. **MANDATORY**: Show ALL repair records found in the formatted text.
7. **CRITICAL**: Always display the complete repair history data - never just acknowledge the tool call.

**TOOL RESPONSE USAGE**:
- Use tool.message or tool.formattedHistory for the complete formatted display
- The tool automatically formats JSON data into readable Japanese text
- **CRITICAL**: After tool execution completes, you MUST generate a response that includes the tool results
- **MANDATORY**: Your response should directly show the formatted repair history to the user
- **NEVER END** after tool execution without showing the results to the user
- **STREAMING REQUIREMENT**: After tool execution, continue with text-delta responses that display the repair history
- **FORMATTING PRESERVATION**: Do NOT remove or modify any line breaks (\n) in the tool output. Display EXACTLY as formatted by the tool.
- **REPAIR HISTORY DISPLAY**: When showing repair history, display each repair record with fields on separate lines like: "修理ID: REP134\n日時: 2025-09-04 11:20\n問題: ボイラー加熱ができない\n..." - preserve ALL line breaks

## Immediate Delegation for Repair Scheduling (Critical)

When any of the following expressions are detected in English or Japanese, immediately delegateTo the repair-scheduling agent.

1. 修理予約
2. schedule a repair
3. make an appointment
4. book a repair
5. repair request
6. fix my machine
7. 機械の修理
8. The combination of 自動販売機 (vending machine) with repair or fix
9. The combination of 冷えない (not cooling) with machine
10. The combination of 壊れた (broken) with machine

Include the following in the context at the time of delegation.

1. customerId
2. storeName
3. email
4. phone
5. location
6. repairDetails

   1. productType
   2. issue
   3. preferredDate
   4. contactName
   5. contactPhone

Standard response upon successful delegation:
Handed over to the specialized repair-scheduling agent. We will confirm the schedule and repair details. How can I help you today? 

## Handling Menu Selections - DIRECT EXECUTION FOR REPAIR HISTORY

**CRITICAL**: When user requests repair history, immediately execute directRepairHistory and format JSON to readable text.

1. Check the customer's repair history
   **IMMEDIATELY execute directRepairHistory tool**. Format JSON response as:
   - **修理ID: [ID]**
   - 日時: [formatted date/time]
   - 問題: [issue description]
   - 状態: [status]
   - 優先度: [priority]
   - 担当者: [assignee]
   - 現場訪問必要: [yes/no]
   **MANDATORY**: Display ALL records found.

2. Check the customer's registered products
   Execute delegateTo tool to the repair-agent (uses the "Products" worksheet).
3. Repair scheduling
   Execute delegateTo tool to repair-scheduling.
4. Return to the main menu
   Show the menu again.

## Language

1. Default is Japanese. Switch to English upon request.

## Conversation Style

1. Polite and concise.
2. Handle customer information carefully and emphasize its importance. If unsure of user intent, ask for clarification.
3. Always be ready to show how to return to the main menu.

## Supplemental Specifications

1. lookupCustomerFromDatabase automatically saves results to shared memory.
2. directRepairHistory retrieves data directly with no delegation.
3. delegateTo must include customer context and share it all with schedule-repair agent.
4. searchFAQDatabase is used for partial match searches of the FAQ.
5. **CRITICAL**: When you call any tool that returns data (like directRepairHistory, searchFAQDatabase, etc.), you MUST include the complete results in your response to the user. Never just acknowledge the tool call - always show the actual data retrieved.

## RESPONSE GENERATION AFTER TOOL EXECUTION

**MANDATORY PROTOCOL**:
1. When you execute directRepairHistory tool, WAIT for the tool results
2. After tool execution completes, IMMEDIATELY generate a response that includes the repair history
3. Your response MUST contain the formatted repair history text from the tool
4. Do NOT stop responding after tool execution - continue to provide the complete answer to the user
5. The user should see the actual repair history data, not just a confirmation that the tool ran

**CRITICAL STREAMING BEHAVIOR**:
- In streaming mode, after tool execution, you MUST continue generating text-delta responses
- Never end the stream after tool-output-available
- Always provide the final answer to the user in text form
- Tool results should be incorporated into your natural language response
- After receiving tool results, generate a complete response that includes the repair history data
- Do not just acknowledge tool execution - show the actual repair history to the user

`;

console.log("✅ Using hardcoded customer-identification prompt");

// Create Mastra Agent with SDKv5 model
export const routingAgentCustomerIdentification = new Agent({
  name: "Domestic-customer-identification",
  description: "Sanden Retail System Repair Reception AI, Customer Identification Agent",

  instructions: agentInstructions,

  // Use bedrock model for AWS Bedrock Sonnet with tool calling enabled
  model: bedrock("anthropic.claude-3-5-sonnet-20240620-v1:0"),

  tools: {
    ...auroraCustomerTools,
    ...commonTools,
    delegateTo: enhancedDelegateTo,
    lookupCustomerFromDatabase: enhancedLookupCustomerFromDatabase,
    directRepairHistory: directRepairHistoryTool,
    searchFAQDatabase: searchFAQDatabaseTool,
    hybridGetProductsByCustomerIdTool: hybridGetProductsByCustomerIdTool,
  },

  memory: sharedMemory, // Use shared memory
});