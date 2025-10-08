import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { zapierMcp } from "../../../integrations/zapier-mcp.js";
import { auroraDSQL } from "../../../integrations/aurora-dsql";
import { sharedMemory } from "../../agents/sanden/customer-identification.js";
import { extractCustomerId, validateCustomerId, createToolContext } from "../../utils/customer-context.js";

export const createRepairTool = createTool({
  id: "createRepair",
  description: "Create a new repair record in the Sanden repair system",
  inputSchema: z.object({
    repairData: z.object({
      customerId: z.string().optional(),
      issueDescription: z.string().optional(),
      priority: z.enum(["Low", "Medium", "High", "Emergency"]).optional(),
      estimatedCost: z.string().optional(),
      estimatedTime: z.string().optional(),
    }).describe("Repair data for creation"),
    sessionId: z.string().describe("Session ID for validation"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    const { repairData, sessionId } = context;

    try {
      // Append a log row to Logs indicating creation intent
      await zapierMcp.callTool("google_sheets_create_spreadsheet_row", {
        instructions: "repair create log",
        Timestamp: new Date().toISOString(),
        "Repair ID": "",
        Status: "CREATE",
        "Customer ID": repairData?.customerId || "",
        "Product ID": "",
        "担当者 (Handler)": "AI",
        Issue: repairData?.issueDescription || "",
        Source: "agent",
        Raw: JSON.stringify(repairData || {}),
      });

      return {
        success: true,
        data: repairData,
        message: "修理記録を作成しました。",
      };
    } catch (error: any) {
      return {
        success: false,
        data: null,
        message: `Repair creation failed: ${error.message}`,
      };
    }
  },
});

export const updateRepairTool = createTool({
  id: "updateRepair",
  description: "Update an existing repair record in the Sanden repair system",
  inputSchema: z.object({
    repairId: z.string().describe("Repair ID for update"),
    updates: z.object({
      status: z.enum(["Pending", "In Progress", "Completed", "Cancelled"]).optional(),
      actualCost: z.string().optional(),
      completionDate: z.string().optional(),
      notes: z.string().optional(),
    }).describe("Updates for repair record"),
    sessionId: z.string().describe("Session ID for validation"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    const { repairId, updates, sessionId } = context;

    try {
      // Update Spreadsheet Row (Repairs sheet in salesforce_customer_data)
      await zapierMcp.callTool("google_sheets_update_spreadsheet_row", {
        instructions: "repair update",
        修理ID: repairId,
        ステータス: updates?.status || "",
        備考: updates?.notes || "",
      });
      return {
        success: true,
        data: { repairId, updates },
        message: "修理記録を更新しました。",
      };
    } catch (error: any) {
      return {
        success: false,
        data: null,
        message: `Repair update failed: ${error.message}`,
      };
    }
  },
});

export const getRepairStatusTool = createTool({
  id: "getRepairStatus",
  description: "Get the status of a repair record in the Sanden repair system",
  inputSchema: z.object({
    repairId: z.string().describe("Repair ID for status check"),
    sessionId: z.string().describe("Session ID for validation"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    const { repairId, sessionId } = context;

    try {
      const rows = await zapierMcp.callTool("google_sheets_get_many_spreadsheet_rows_advanced", {
        instructions: "get repair status",
        worksheet: "Repairs",
        row_count: 50,
      });
      const list = (rows?.results as any[]) || [];
      const found = list.find((r: any) => r?.["COL$A"] === repairId || r?.修理ID === repairId);
      return {
        success: true,
        data: found || null,
        message: "修理状況を取得しました。",
      };
    } catch (error: any) {
      return {
        success: false,
        data: null,
        message: `Failed to get repair status: ${error.message}`,
      };
    }
  },
});

export const hybridGetRepairsByCustomerIdTool = createTool({
  id: "hybridGetRepairsByCustomerId",
  description: "Get repair history for a specific customer ID from the Sanden repair system",
  inputSchema: z.object({
    customerId: z.string().optional().describe("Customer ID to get repair history for (optional - will use memory if not provided)"),
    sessionId: z.string().optional().describe("Session ID for validation (optional)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    // Use standardized customer context handling
    const toolContext = createToolContext(context);
    const validation = validateCustomerId(toolContext);
    
    if (!validation.isValid) {
      console.log(`❌ [DEBUG] Customer ID validation failed: ${validation.errorMessage}`);
      return {
        success: false,
        data: null,
        message: validation.errorMessage || "顧客IDが見つかりません。先に顧客識別を完了してください。",
      };
    }

    const customerId = validation.customerId!;
    const sessionId = toolContext.sessionId || "default-session";

    try {
      console.log(`🔍 [Zapier] Getting repair history for customer ID: ${customerId} from 'repairs' worksheet`);

      // Query Google Sheets via Zapier
      const result = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
        spreadsheet: "1Ojv-SeOaIt7aqiLlNhUnWZLax87r8RqG83lg03nS1is", // Same spreadsheet as other tools
        worksheet: "repairs",
        lookup_key: "顧客ID",
        lookup_value: customerId,
        row_count: "20"
      });
      
      console.log(`🔍 [Zapier] Query result for repair history:`, JSON.stringify(result, null, 2));

      // Handle Zapier response format (similar to customer/product tools)
      let rows = [];
      if (result && result.rows) {
        rows = result.rows;
      } else if (result && result.results && result.results[0] && result.results[0].rows) {
        rows = result.results[0].rows;
      }

      console.log(`🔍 [Zapier] Extracted repair rows:`, JSON.stringify(rows, null, 2));

      if (rows && rows.length > 0) {
        console.log(`✅ [DEBUG] Found ${rows.length} repair records`);

        // Format the repair history data (using COL$ format like other Zapier tools)
        const repairHistory = rows.map((row: any) => ({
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
        
        console.log(`✅ [DEBUG] Formatted repair history:`, JSON.stringify(repairHistory, null, 2));
        
        return {
          success: true,
          data: repairHistory,
          message: `顧客ID ${customerId} の修理履歴を取得しました。`,
        };
      } else {
        console.log(`❌ [DEBUG] No repair records found for customer ID: ${customerId}`);
        return {
          success: true,
          data: [],
          message: `顧客ID ${customerId} の修理履歴は見つかりませんでした。`,
        };
      }
    } catch (error: any) {
      console.error(`❌ [DEBUG] Error getting repair history:`, error);
      return {
        success: false,
        data: null,
        message: `Failed to get repair history: ${error.message}`,
      };
    }
  },
});

export const directRepairHistory = createTool({
  id: "directRepairHistory",
  description: "Retrieve repair history directly from the repairs worksheet",
  inputSchema: z.object({
    customerId: z.string().optional().describe("Customer ID to get repair history for"),
    sessionId: z.string().describe("Session ID for tracking"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.array(z.any()),
    message: z.string(),
    formattedHistory: z.string(),
  }),
  execute: async ({ context, writer }: { context: any; writer?: any }) => {
    const { customerId, sessionId } = context;

    try {
      // Use Zapier to get repair history from "repairs" worksheet
      const result = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
        instructions: `Get all repairs for customer ID: ${customerId}`,
        worksheet: "repairs",
        lookup_key: "顧客ID",
        lookup_value: customerId || "",
        row_count: "50"
      });

      // Extract rows from the correct format
      let rows = [];
      if (result && result.content && Array.isArray(result.content) && result.content[0] && result.content[0].text) {
        try {
          const parsedContent = JSON.parse(result.content[0].text);
          if (parsedContent && parsedContent.results && Array.isArray(parsedContent.results) && parsedContent.results[0] && parsedContent.results[0].rows) {
            rows = parsedContent.results[0].rows;
          }
        } catch (parseError) {
          console.error(`Failed to parse content[0].text as JSON:`, parseError);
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

      // Normalize and sort (most recent first when possible)
      const items = rows.map((r: any) => ({
        repairId: r?.COL$A || r?.修理ID || "",
        date: r?.COL$B || r?.日時 || "",
        productId: r?.COL$C || r?.製品ID || "",
        customerId: r?.COL$D || r?.顧客ID || "",
        issue: r?.COL$E || r?.問題内容 || "",
        status: r?.COL$F || r?.ステータス || "",
        visitRequired: r?.COL$G || r?.訪問要否 || "",
        priority: r?.COL$H || r?.優先度 || "",
        handler: r?.COL$I || r?.対応者 || "",
      }));

      // Format the repair history for display in agent response
      let formattedHistory = "";
      if (items.length > 0) {
        formattedHistory = `**${customerId}の修理履歴 (${items.length}件)**\n\n`;
        items.forEach((it: any) => {
          const priority = String(it.priority || "");
          const isHigh = /高|High|緊急|Emergency/i.test(priority);
          const alert = isHigh ? "🚨" : "";
          // Bullet list lines to match menu rendering
          formattedHistory += `- ${alert}修理ID: ${it.repairId}\n`;
          formattedHistory += `- 日時: ${it.date}\n`;
          formattedHistory += `- 問題: ${it.issue}\n`;
          formattedHistory += `- 状態: ${it.status}\n`;
          formattedHistory += `- 優先度: ${priority || "-"}\n`;
          formattedHistory += `- 担当者: ${it.handler}\n`;
          formattedHistory += `- 現場訪問必要: ${it.visitRequired}\n\n`;
        });
      } else {
        formattedHistory = `このお客様の修理履歴は見つかりませんでした。`;
      }

      // Don't stream directly - let the agent handle the response
      // The agent will use the formattedHistory in its final response

      return {
        success: true,
        message: formattedHistory,
        data: items,
        formattedHistory: formattedHistory,
      };
    } catch (error: any) {
      return {
        success: false,
        data: [],
        message: `FAQ検索に失敗しました: ${error.message}`,
      };
    }
  },
});

export const searchFAQDatabase = createTool({
  id: "searchFAQDatabase",
  description: "Search the FAQ database for answers to common questions",
  inputSchema: z.object({
    query: z.string().describe("Search query for FAQ"),
    sessionId: z.string().describe("Session ID for tracking"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.array(z.any()),
    message: z.string(),
  }),
  execute: async ({ context, writer }: { context: any; writer?: any }) => {
    const { query, sessionId } = context;

    try {
      // For now, return a mock FAQ response since we don't have a dedicated FAQ worksheet
      // In a real implementation, this would search a FAQ worksheet
      const faqResults = [
        {
          question: "修理の予約方法を教えてください",
          answer: "修理予約は当社のウェブサイトまたはお電話にて承っております。まずはお客様情報をご確認の上、修理内容をお知らせください。"
        },
        {
          question: "保証期間について",
          answer: "製品によって異なりますが、通常1年間の保証が付いています。詳しくは製品マニュアルをご確認ください。"
        }
      ].filter(item =>
        item.question.includes(query) || item.answer.includes(query)
      );

      if (writer && faqResults.length) {
        let out = `「${query}」に関するFAQ:\n\n`;
        faqResults.forEach((faq: any, idx: any) => {
          out += `${idx + 1}. ${faq.question}\n   ${faq.answer}\n\n`;
        });
        out += `1. 新しい質問を入力する\n2. メインメニューに戻る`;
        try { writer.write(out); } catch {}
      }

      return {
        success: true,
        message: faqResults.length ? "FAQが見つかりました。" : "該当するFAQが見つかりませんでした。",
        data: faqResults,
      };
    } catch (error: any) {
      return {
        success: false,
        data: [],
        message: `FAQ検索に失敗しました: ${error.message}`,
      };
    }
  },
});

// Export all repair tools
export const repairTools = {
  createRepairTool,
  updateRepairTool,
  getRepairStatusTool,
  hybridGetRepairsByCustomerIdTool,
  directRepairHistory,
  searchFAQDatabase,
};
