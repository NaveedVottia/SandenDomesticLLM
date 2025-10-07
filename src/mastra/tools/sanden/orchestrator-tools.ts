import { createTool } from "@mastra/core/tools";
import { langfuse } from "../../../integrations/langfuse.js";
import { conversationTracer } from "../../../conversation-tracer.js";
import { z } from "zod";
import { zapierMcp } from "../../../integrations/zapier-mcp.js";

let mastraInstance: any;

export function setMastraInstance(instance: any) {
  mastraInstance = instance;
}

// SANITIZATION HELPER - Remove CUSTOMER_DATA_* markers and sensitive data
const sanitizeResponse = (text: string): string => {
  return text
    .replace(/CUSTOMER_DATA_START[\s\S]*?CUSTOMER_DATA_END/g, '')
    .replace(/CUSTOMER_DATA_\w+/g, '')
    .replace(/CUSTOMER_/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

// HELPER to get conversation context from sessionId
const getConversationContext = (sessionId: string) => {
  return conversationTracer.getConversationContext(sessionId);
};

function getArgs<T = any>(args: any): T {
  // Accept tool args from multiple shapes: {input}, {context}, or top-level
  const inputPart = (args && typeof args === "object" ? args.input : undefined) || {};
  const contextPart = (args && typeof args === "object" ? args.context : undefined) || {};
  const topLevelPart: Record<string, any> = {};
  if (args && typeof args === "object") {
    for (const [key, value] of Object.entries(args)) {
      if (key === "writer" || key === "mastra" || key === "input" || key === "context") continue;
      topLevelPart[key] = value;
    }
  }
  const payload = { ...topLevelPart, ...contextPart, ...inputPart };
  return payload as T;
}

function extractDataFromResponse(response: string, dataType: string): any {
  const startTag = `${dataType}_DATA_START`;
  const endTag = `${dataType}_DATA_END`;
  const startIndex = response.indexOf(startTag);
  const endIndex = response.indexOf(endTag);
  if (startIndex !== -1 && endIndex !== -1) {
    const jsonStr = response.substring(startIndex + startTag.length, endIndex).trim();
    try { return JSON.parse(jsonStr); } catch { return null; }
  }
  return null;
}

type ToolExecuteArgs = { input?: any; context?: any; writer?: any; mastra?: any };

export const delegateTo = createTool({
  id: "delegateTo",
  description: "Delegates to another agent and returns their response",
  // Accept both strict and loose calls; default to customer-identification
  inputSchema: z.object({
    agentId: z.string().optional(),
    message: z.string().optional(),
    context: z.record(z.any()).optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ ok: z.boolean(), agentId: z.string(), response: z.string(), extractedData: z.any().optional() }),
  async execute(args: ToolExecuteArgs) {
    const parsed = getArgs(args) as { agentId?: string; message?: string; context?: Record<string, any>; sessionId?: string };
    const agentId = parsed.agentId || "customer-identification";
    const agentContext = parsed.context;
    const message = parsed.message || "A customer needs repair scheduling assistance. Please start the repair scheduling process immediately.";
    const sessionId = parsed.sessionId;

    // Get conversation context for tracing
    const conversationCtx = sessionId ? getConversationContext(sessionId) : null;
    const startTime = Date.now();

    try {
      const instance = mastraInstance;
      const agent = instance?.getAgentById ? instance.getAgentById(agentId) : instance?.agents?.[agentId];
      if (!agent) throw new Error(`agent_not_found:${agentId}`);

      const messages = [
        { role: "system", content: `Context: ${JSON.stringify(agentContext || {})}` },
        { role: "user", content: message },
      ];

      // Use text generation instead of streaming for tool execution
      const resolvedAgent = await agent;
      let memoryConfig = {
        thread: `delegate-${Date.now()}`,
        resource: agentId,
      };

      // Try with memory, fallback without if Aurora DSQL encryption causes issues
      let result;
      try {
        result = await resolvedAgent.generate(messages, { memory: memoryConfig });
      } catch (memoryError) {
        console.warn(`⚠️ [DELEGATE] Memory operation failed (possible Aurora DSQL encryption issue), retrying without memory:`, memoryError);
        try {
          result = await resolvedAgent.generate(messages);
          console.log(`✅ [DELEGATE] Agent ${agentId} executed successfully without memory`);
        } catch (noMemoryError) {
          console.error(`❌ [DELEGATE] Agent ${agentId} failed even without memory:`, noMemoryError);
          throw noMemoryError;
        }
      }

      const fullResponse = result.text || "";

      let extractedData = null;
      if (agentId === "customer-identification") extractedData = extractDataFromResponse(fullResponse, "CUSTOMER");
      else if (agentId === "repair-agent") extractedData = extractDataFromResponse(fullResponse, "PRODUCT");
      else if (agentId === "repair-history-ticket") extractedData = extractDataFromResponse(fullResponse, "ISSUE");
      else if (agentId === "repair-scheduling") extractedData = extractDataFromResponse(fullResponse, "REPAIR");

      // Automatically log customer data when extracted
      if (extractedData && agentId === "customer-identification") {
        try {
          const instance = mastraInstance;
          if (instance?.tools?.logCustomerData) {
            await instance.tools.logCustomerData.execute({ customerData: extractedData, source: "customer-identification", sessionId });
          }

          // Also try to look up real customer data from database if store name is mentioned
          if (extractedData.storeName || extractedData.name) {
            try {
              if (instance?.tools?.lookupCustomerFromDatabase) {
                const lookupResult = await instance.tools.lookupCustomerFromDatabase.execute({
                  storeName: extractedData.storeName || extractedData.name,
                  searchType: "store_name",
                  sessionId
                });

                if (lookupResult.found && lookupResult.customerData) {
                  console.log("Found real customer data from database:", lookupResult.customerData);
                  // Replace the fake data with real data
                  extractedData = { ...extractedData, ...lookupResult.customerData };
                }
              }
            } catch (error) {
              console.error("Failed to lookup customer data from database:", error);
            }
          }
        } catch (error) {
          console.error("Failed to auto-log customer data:", error);
        }
      }

      // Log tool execution within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "delegateTo",
          { agentId, messageLength: message?.length || 0, sessionId },
          { ok: true, agentId, response: sanitizeResponse(fullResponse), extractedData },
          true,
          latencyMs,
          { extractedKeys: extractedData ? Object.keys(extractedData) : [] }
        );
      }

      return { ok: true, agentId, response: sanitizeResponse(fullResponse), extractedData };
    } catch (error) {
      // Log failed tool execution within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "delegateTo",
          { agentId, sessionId },
          { ok: false },
          false,
          latencyMs,
          { error: String(error) }
        );
      }

      // Return the error as a response that the agent can handle
      return { ok: false, agentId, response: "I apologize, but I was unable to connect to the specialist. Please try again.", extractedData: null as any };
    }
  },
});

// Add forceDelegation tool that maps to delegateTo for Langfuse prompt compatibility
export const forceDelegation = createTool({
  id: "forceDelegation",
  description: "Force delegation to another agent (alias for delegateTo)",
  inputSchema: z.object({
    agentId: z.string().optional(),
    message: z.string().optional(),
    context: z.record(z.any()).optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ ok: z.boolean(), agentId: z.string(), response: z.string(), extractedData: z.any().optional() }),
  async execute(args: ToolExecuteArgs) {
    console.log("🔧 forceDelegation tool called with args:", JSON.stringify(args, null, 2));

    // Parse the arguments
    const parsed = getArgs(args) as { agentId?: string; message?: string; context?: Record<string, any>; sessionId?: string };
    const agentId = parsed.agentId || "customer-identification";
    const message = parsed.message || "Please confirm customer information.";

    console.log("🔧 forceDelegation delegating to agent:", agentId, "with message:", message);

    // Call delegateTo with the parsed arguments
    const result = await delegateTo.execute(args);
    console.log("🔧 forceDelegation tool result:", JSON.stringify(result, null, 2));
    return result;
  },
});

export const escalateToHuman = createTool({
  id: "escalateToHuman",
  description: "Escalate to human support for emergency or complex issues",
  inputSchema: z.object({
    reason: z.string(),
    priority: z.enum(["Low", "Medium", "High", "Emergency"]),
    context: z.record(z.any()).optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ success: z.boolean(), escalationId: z.string().optional(), message: z.string().optional() }),
  async execute(args: ToolExecuteArgs) {
    const { reason, priority, context, sessionId } = getArgs(args) as { reason: string; priority: "Low"|"Medium"|"High"|"Emergency"; context?: any; sessionId?: string };
    const conversationCtx = sessionId ? getConversationContext(sessionId) : null;
    const startTime = Date.now();

    if (priority !== "Emergency") {
      // Return neutral success; agent will phrase user-facing message
      const res = { success: true, escalationId: `DELEGATE-${Date.now()}`, message: "" };

      // Log within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "escalateToHuman",
          { reason, priority, sessionId },
          res,
          true,
          latencyMs
        );
      }

      return res;
    }
    const escalationId = `ESC-${Date.now()}`;
    try {
      await zapierMcp.callTool("google_sheets_create_spreadsheet_row", {
        instructions: "orchestrator escalation log",
        Timestamp: new Date().toISOString(),
        "Repair ID": context?.repairId || "",
        Status: priority,
        "Customer ID": context?.customerId || "",
        "Product ID": context?.productId || "",
        "担当者 (Handler)": "HUMAN",
        Issue: reason,
        Source: "orchestrator",
        Raw: JSON.stringify(context || {}),
      });
    } catch {}
    const out = { success: true, escalationId, message: "" };

    // Log within conversation trace if available
    if (conversationCtx) {
      const latencyMs = Date.now() - startTime;
      await conversationTracer.logToolExecution(
        conversationCtx,
        "escalateToHuman",
        { reason, priority, sessionId },
        out,
        true,
        latencyMs
      );
    }

    return out;
  },
});

export const validateContext = createTool({
  id: "validateContext",
  description: "Validate workflow context structure",
  inputSchema: z.object({
    context: z.record(z.any()),
    requiredFields: z.array(z.string()).optional(),
    schema: z.string().optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ isValid: z.boolean(), missingFields: z.array(z.string()), message: z.string() }),
  async execute(args: ToolExecuteArgs) {
    const { context, requiredFields, schema, sessionId } = getArgs(args) as { context: any; requiredFields?: string[]; schema?: string; sessionId?: string };
    const conversationCtx = sessionId ? getConversationContext(sessionId) : null;
    const startTime = Date.now();

    if (schema) return { isValid: true, missingFields: [], message: "ok" };
    const missing: string[] = [];
    for (const field of requiredFields || []) {
      const keys = field.split('.');
      let value: any = context;
      for (const key of keys) value = value?.[key];
      if (value === undefined || value === null) missing.push(field);
    }
    const res = { isValid: missing.length === 0, missingFields: missing, message: missing.length === 0 ? "ok" : "missing" };

    // Log within conversation trace if available
    if (conversationCtx) {
      const latencyMs = Date.now() - startTime;
      await conversationTracer.logToolExecution(
        conversationCtx,
        "validateContext",
        { requiredFields, sessionId },
        res,
        true,
        latencyMs
      );
    }

    return res;
  },
});

export const updateWorkflowState = createTool({
  id: "updateWorkflowState",
  description: "Update workflow state with new data",
  inputSchema: z.object({
    currentState: z.record(z.any()).optional(),
    updates: z.record(z.any()).optional(),
    newState: z.record(z.any()).optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ success: z.boolean(), newState: z.record(z.any()) }),
  async execute(args: ToolExecuteArgs) {
    const payload = getArgs(args) as { currentState?: any; updates?: any; newState?: any; sessionId?: string };
    const conversationCtx = payload.sessionId ? getConversationContext(payload.sessionId) : null;
    const startTime = Date.now();

    const newState = payload.newState ?? { ...(payload.currentState || {}), ...(payload.updates || {}) };
    const res = { success: true, newState };

    // Log within conversation trace if available
    if (conversationCtx) {
      const latencyMs = Date.now() - startTime;
      await conversationTracer.logToolExecution(
        conversationCtx,
        "updateWorkflowState",
        { hasUpdates: !!payload.updates, sessionId: payload.sessionId },
        res,
        true,
        latencyMs
      );
    }

    return res;
  },
});

export const lookupCustomerFromDatabase = createTool({
  id: "lookupCustomerFromDatabase",
  description: "Look up real customer data from the database using store name or other identifiers",
  inputSchema: z.object({
    storeName: z.string(),
    searchType: z.enum(["store_name", "customer_id", "phone", "email"]).optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ success: z.boolean(), customerData: z.record(z.any()).optional(), found: z.boolean() }),
  async execute(args: ToolExecuteArgs) {
    const { storeName, searchType = "store_name", sessionId } = getArgs(args) as { storeName: string; searchType?: string; sessionId?: string };
    const conversationCtx = sessionId ? getConversationContext(sessionId) : null;
    const startTime = Date.now();
    
    try {
      // Map search type to database column
      const lookupColumn = searchType === "store_name" ? "会社名" : 
                          searchType === "customer_id" ? "顧客ID" :
                          searchType === "phone" ? "電話番号" : "メールアドレス";
      
      // Create smart search queries for store name matching
      let searchQueries = [storeName];
      if (searchType === "store_name") {
        // Add common variations and translations
        if (storeName.toLowerCase().includes("welcia")) {
          searchQueries.push("ウエルシア");
          searchQueries.push("ウエルシア 川崎駅前店");
        }
        if (storeName.toLowerCase().includes("kawasaki")) {
          searchQueries.push("川崎");
        }
        if (storeName.toLowerCase().includes("station")) {
          searchQueries.push("駅前");
        }
      }
      
      // Try each search query
      for (const query of searchQueries) {
        try {
          console.log(`🔍 [DEBUG] Searching with query: "${query}"`);
          const result = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
            instructions: `Look up customer data by ${searchType} with query: ${query}`,
            worksheet: "Customers",
            lookup_key: lookupColumn,
            lookup_value: query,
            row_count: "5"
          });
          
          console.log(`🔍 [DEBUG] Zapier result:`, JSON.stringify(result, null, 2));
          
          // Handle different possible result structures
          let rows = [];
          
          // First, try to extract from content[0].text if it's a JSON string
          if (result && result.content && Array.isArray(result.content) && result.content[0] && result.content[0].text) {
            try {
              console.log(`🔍 [DEBUG] Found content[0].text, parsing JSON...`);
              const parsedContent = JSON.parse(result.content[0].text);
              console.log(`🔍 [DEBUG] Parsed content:`, JSON.stringify(parsedContent, null, 2));
              
              if (parsedContent && parsedContent.results && Array.isArray(parsedContent.results) && parsedContent.results[0] && parsedContent.results[0].rows) {
                rows = parsedContent.results[0].rows;
                console.log(`🔍 [DEBUG] Extracted rows from parsed content:`, JSON.stringify(rows, null, 2));
              }
            } catch (parseError) {
              console.log(`❌ [DEBUG] Failed to parse content[0].text as JSON:`, parseError);
            }
          }
          
          // Fallback to original logic if content parsing didn't work
          if (rows.length === 0) {
            if (result && result["0"] && result["0"].rows) {
              rows = result["0"].rows;
            } else if (result && Array.isArray(result)) {
              rows = result;
            } else if (result && result.rows) {
              rows = result.rows;
            } else if (result && result.results && result.results[0] && result.results[0].rows) {
              rows = result.results[0].rows;
            }
          }
          
          console.log(`🔍 [DEBUG] Final extracted rows:`, JSON.stringify(rows, null, 2));
          
          if (rows && rows.length > 0) {
            console.log(`✅ [DEBUG] Found ${rows.length} rows`);
            // Find the best match - for ドン・キホーテ, just take the first match
            const bestMatch = rows[0];
            
            console.log(`🔍 [DEBUG] Best match:`, JSON.stringify(bestMatch, null, 2));
            
            const customerData = {
              customerId: bestMatch["COL$A"] || bestMatch["顧客ID"] || bestMatch["id"],
              storeName: bestMatch["COL$B"] || bestMatch["会社名"] || bestMatch["storeName"],
              email: bestMatch["COL$C"] || bestMatch["メールアドレス"] || bestMatch["email"],
              phone: bestMatch["COL$D"] || bestMatch["電話番号"] || bestMatch["phone"],
              location: bestMatch["COL$E"] || bestMatch["所在地"] || bestMatch["location"],
              found: true
            };
            
            console.log(`✅ [DEBUG] Customer data:`, JSON.stringify(customerData, null, 2));
            
            const res = { success: true, customerData, found: true };

            // Log within conversation trace if available
            if (conversationCtx) {
              const latencyMs = Date.now() - startTime;
              await conversationTracer.logToolExecution(
                conversationCtx,
                "lookupCustomerFromDatabase",
                { storeName, searchType, matchedQuery: query, sessionId },
                res,
                true,
                latencyMs
              );
            }

            return res;
          } else {
            console.log(`❌ [DEBUG] No rows found in result:`, JSON.stringify(result, null, 2));
          }
        } catch (error) {
          console.error(`Failed to search with query "${query}":`, error);
        }
      }
      
      const res = { success: true, customerData: null, found: false };

      // Log within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "lookupCustomerFromDatabase",
          { storeName, searchType, triedQueries: searchQueries, sessionId },
          res,
          true,
          latencyMs
        );
      }

      return res;
    } catch (error) {
      console.error("Failed to lookup customer data:", error);
      const res = { success: false, customerData: null, found: false };

      // Log within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "lookupCustomerFromDatabase",
          { storeName, searchType, sessionId },
          res,
          false,
          latencyMs,
          { error: String(error) }
        );
      }

      return res;
    }
  },
});

export const logCustomerData = createTool({
  id: "logCustomerData",
  description: "Automatically log extracted customer data to Google Sheets via Zapier MCP",
  inputSchema: z.object({
    customerData: z.record(z.any()),
    source: z.string().optional(),
    sessionId: z.string().optional()
  }),
  outputSchema: z.object({ success: z.boolean(), logId: z.string().optional() }),
  async execute(args: ToolExecuteArgs) {
    const { customerData, source, sessionId } = getArgs(args) as { customerData: any; source?: string; sessionId?: string };
    const conversationCtx = sessionId ? getConversationContext(sessionId) : null;
    const startTime = Date.now();
    
    try {
      // Log to Google Sheets via Zapier MCP using correct database schema
      await zapierMcp.callTool("google_sheets_create_spreadsheet_row", {
        instructions: "Log customer data extraction to Customers worksheet",
        worksheet: "Customers",
        "顧客ID": customerData.customerId || `CUST-${Date.now()}`,
        "会社名": customerData.storeName || customerData.name || customerData.companyName || "",
        "メールアドレス": customerData.email || customerData.emailAddress || "",
        "電話番号": customerData.phoneNumber || customerData.phone || customerData.telephone || "",
        "所在地": customerData.address || customerData.location || customerData.area || "",
        "Source": source || "customer-identification",
        "Raw Data": JSON.stringify(customerData),
        "Status": "Identified",
        "担当者 (Handler)": "AI",
      });
      
      const logId = `LOG-${Date.now()}`;
      const res = { success: true, logId };

      // Log within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "logCustomerData",
          { customerData, source, sessionId },
          res,
          true,
          latencyMs
        );
      }

      return res;
    } catch (error) {
      console.error("Failed to log customer data:", error);
      const res = { success: false, logId: null };

      // Log within conversation trace if available
      if (conversationCtx) {
        const latencyMs = Date.now() - startTime;
        await conversationTracer.logToolExecution(
          conversationCtx,
          "logCustomerData",
          { customerData, source, sessionId },
          res,
          false,
          latencyMs,
          { error: String(error) }
        );
      }

      return res;
    }
  },
});

export const orchestratorTools = { delegateTo, escalateToHuman, validateContext, updateWorkflowState, logCustomerData, lookupCustomerFromDatabase };
