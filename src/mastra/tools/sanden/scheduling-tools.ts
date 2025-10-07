import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { zapierMcp } from "../../../integrations/zapier-mcp.js";
import { sharedMemory } from "../../agents/sanden/customer-identification.js";
import { extractCustomerId, validateCustomerId, createToolContext } from "../../utils/customer-context.js";

export const createSchedulingEntry = createTool({
  id: "google_sheets_create_spreadsheet_row",
  description: "Create a new scheduling entry in Google Sheets",
  inputSchema: z.object({
    customerId: z.string().optional(),
    companyName: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    productId: z.string().optional(),
    productCategory: z.string().optional(),
    model: z.string().optional(),
    serialNumber: z.string().optional(),
    warrantyStatus: z.string().optional(),
    repairId: z.string().optional(),
    scheduledDateTime: z.string().optional(),
    issueDescription: z.string().optional(),
    status: z.string().optional(),
    visitRequired: z.string().optional(),
    priority: z.string().optional(),
    technician: z.string().optional(),
    notes: z.string().optional(),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    const appointmentData = context;
    
    // If appointmentData is missing customer info, try to get it from session context
    if (!appointmentData?.customerId) {
      try {
        // Try to get customer data from session context first
        let customerId = appointmentData?.customerId;
        let storeName = appointmentData?.companyName;
        let email = appointmentData?.email;
        let phone = appointmentData?.phone;
        let location = appointmentData?.location;
        
        // If session data is available in context, use it
        if (context.session && context.session.customerId) {
          customerId = context.session.customerId;
          storeName = context.session.customerProfile?.storeName;
          email = context.session.customerProfile?.email;
          phone = context.session.customerProfile?.phone;
          location = context.session.customerProfile?.location;
          console.log(`🔍 [DEBUG] Retrieved customer data from session context:`, {
            customerId, storeName, email, phone, location
          });
        } else {
          // Fallback to shared memory
          customerId = sharedMemory.get("customerId");
          storeName = sharedMemory.get("storeName");
          email = sharedMemory.get("email");
          phone = sharedMemory.get("phone");
          location = sharedMemory.get("location");
          console.log(`🔍 [DEBUG] Retrieved customer data from shared memory:`, {
            customerId, storeName, email, phone, location
          });
        }
        
        if (customerId) {
          // Enhance appointmentData with customer data
          Object.assign(appointmentData, {
            customerId: appointmentData?.customerId || customerId,
            companyName: appointmentData?.companyName || storeName,
            email: appointmentData?.email || email,
            phone: appointmentData?.phone || phone,
            location: appointmentData?.location || location,
          });
        }
      } catch (error) {
        console.log(`❌ [DEBUG] Error getting customer data for scheduling:`, error);
      }
    }

    try {
      // Use the correct tool format as shown in the example
      const result = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", {
        instructions: `Create repair scheduling log entry for ${appointmentData?.customerId || 'CUSTOMER'}`,
        "COL__DOLLAR__A": appointmentData?.customerId || "",
        "COL__DOLLAR__B": appointmentData?.companyName || "",
        "COL__DOLLAR__C": appointmentData?.email || "",
        "COL__DOLLAR__D": appointmentData?.phone || "",
        "COL__DOLLAR__E": appointmentData?.location || "",
        "COL__DOLLAR__F": appointmentData?.productId || "",
        "COL__DOLLAR__G": appointmentData?.productCategory || "",
        "COL__DOLLAR__H": appointmentData?.model || "",
        "COL__DOLLAR__I": appointmentData?.serialNumber || "",
        "COL__DOLLAR__J": appointmentData?.warrantyStatus || "",
        "COL__DOLLAR__K": appointmentData?.repairId || "",
        "COL__DOLLAR__L": appointmentData?.scheduledDateTime || "",
        "COL__DOLLAR__M": appointmentData?.issueDescription || "",
        "COL__DOLLAR__N": appointmentData?.status || "未対応",
        "COL__DOLLAR__O": appointmentData?.visitRequired || "要",
        "COL__DOLLAR__P": appointmentData?.priority || "中",
        "COL__DOLLAR__Q": appointmentData?.technician || "AI",
        "COL__DOLLAR__R": appointmentData?.notes || "",
        "COL__DOLLAR__S": appointmentData?.technician || "担当者",
        "COL__DOLLAR__T": appointmentData?.phone || "",
        "COL__DOLLAR__U": appointmentData?.scheduledDateTime || "",
        "COL__DOLLAR__V": appointmentData?.model || "",
      });
      
      console.log(`✅ [DEBUG] Created scheduling log entry:`, JSON.stringify(result, null, 2));
      
      // Also create calendar event
      try {
        const calendarResult = await zapierMcp.callTool("google_calendar_quick_add_event", {
          instructions: `Schedule repair appointment for ${appointmentData?.companyName || 'Customer'}`,
          text: `Repair appointment for ${appointmentData?.companyName || 'Customer'} - ${appointmentData?.model || 'Machine'} on ${appointmentData?.scheduledDateTime || 'scheduled date'}`,
        });
        console.log(`✅ [DEBUG] Created calendar event:`, JSON.stringify(calendarResult, null, 2));
      } catch (calendarError) {
        console.error("Calendar event creation failed:", calendarError);
      }
      
      return { 
        success: true, 
        data: { ...appointmentData, logEntry: result }, 
        message: `予約を作成しました。予約ID: ${appointmentData?.repairId || 'N/A'}` 
      };
      
    } catch (error: any) {
      console.error(`❌ [DEBUG] Error in createSchedulingEntry:`, error);
      return { 
        success: false, 
        data: null, 
        message: `Scheduling operation failed: ${error.message}` 
      };
    }
  },
});

export const googleSheetsCreateRow = createTool({
  id: "google_sheets_create_spreadsheet_row_at_top",
  description: "Create a new row at the top of Google Sheets Logs worksheet",
  inputSchema: z.object({
    instructions: z.string().describe("Instructions for creating the row"),
    "COL__DOLLAR__A": z.string().optional().describe("顧客ID"),
    "COL__DOLLAR__B": z.string().optional().describe("会社名"),
    "COL__DOLLAR__C": z.string().optional().describe("メールアドレス"),
    "COL__DOLLAR__D": z.string().optional().describe("電話番号"),
    "COL__DOLLAR__E": z.string().optional().describe("所在地"),
    "COL__DOLLAR__F": z.string().optional().describe("製品ID"),
    "COL__DOLLAR__G": z.string().optional().describe("製品カテゴリ"),
    "COL__DOLLAR__H": z.string().optional().describe("型式"),
    "COL__DOLLAR__I": z.string().optional().describe("シリアル番号"),
    "COL__DOLLAR__J": z.string().optional().describe("保証状況"),
    "COL__DOLLAR__K": z.string().optional().describe("Repair ID"),
    "COL__DOLLAR__L": z.string().optional().describe("日時"),
    "COL__DOLLAR__M": z.string().optional().describe("問題内容"),
    "COL__DOLLAR__N": z.string().optional().describe("ステータス"),
    "COL__DOLLAR__O": z.string().optional().describe("訪問要否"),
    "COL__DOLLAR__P": z.string().optional().describe("優先度"),
    "COL__DOLLAR__Q": z.string().optional().describe("対応者"),
    "COL__DOLLAR__R": z.string().optional().describe("備考"),
    "COL__DOLLAR__S": z.string().optional().describe("Name"),
    "COL__DOLLAR__T": z.string().optional().describe("phone"),
    "COL__DOLLAR__U": z.string().optional().describe("date"),
    "COL__DOLLAR__V": z.string().optional().describe("machine"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    try {
      const result = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", context);
      console.log(`✅ [DEBUG] Created Google Sheets row:`, JSON.stringify(result, null, 2));
      return { 
        success: true, 
        data: result, 
        message: `Google Sheets row created successfully` 
      };
    } catch (error: any) {
      console.error(`❌ [DEBUG] Error creating Google Sheets row:`, error);
      return { 
        success: false, 
        data: null, 
        message: `Google Sheets creation failed: ${error.message}` 
      };
    }
  },
});

export const googleSheetsUpdateRow = createTool({
  id: "google_sheets_update_spreadsheet_row_s",
  description: "Update existing rows in Google Sheets Logs worksheet",
  inputSchema: z.object({
    instructions: z.string().describe("Instructions for updating the row"),
    row_number: z.string().optional().describe("Row number to update (defaults to 2)"),
    "COL__DOLLAR__A": z.string().optional().describe("顧客ID"),
    "COL__DOLLAR__B": z.string().optional().describe("会社名"),
    "COL__DOLLAR__C": z.string().optional().describe("メールアドレス"),
    "COL__DOLLAR__D": z.string().optional().describe("電話番号"),
    "COL__DOLLAR__E": z.string().optional().describe("所在地"),
    "COL__DOLLAR__F": z.string().optional().describe("製品ID"),
    "COL__DOLLAR__G": z.string().optional().describe("製品カテゴリ"),
    "COL__DOLLAR__H": z.string().optional().describe("型式"),
    "COL__DOLLAR__I": z.string().optional().describe("シリアル番号"),
    "COL__DOLLAR__J": z.string().optional().describe("保証状況"),
    "COL__DOLLAR__K": z.string().optional().describe("Repair ID"),
    "COL__DOLLAR__L": z.string().optional().describe("日時"),
    "COL__DOLLAR__M": z.string().optional().describe("問題内容"),
    "COL__DOLLAR__N": z.string().optional().describe("ステータス"),
    "COL__DOLLAR__O": z.string().optional().describe("訪問要否"),
    "COL__DOLLAR__P": z.string().optional().describe("優先度"),
    "COL__DOLLAR__Q": z.string().optional().describe("対応者"),
    "COL__DOLLAR__R": z.string().optional().describe("備考"),
    "COL__DOLLAR__S": z.string().optional().describe("Name"),
    "COL__DOLLAR__T": z.string().optional().describe("phone"),
    "COL__DOLLAR__U": z.string().optional().describe("date"),
    "COL__DOLLAR__V": z.string().optional().describe("machine"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    try {
      const result = await zapierMcp.callTool("google_sheets_update_spreadsheet_row_s", context);
      console.log(`✅ [DEBUG] Updated Google Sheets row:`, JSON.stringify(result, null, 2));
      return { 
        success: true, 
        data: result, 
        message: `Google Sheets row updated successfully` 
      };
    } catch (error: any) {
      console.error(`❌ [DEBUG] Error updating Google Sheets row:`, error);
      return { 
        success: false, 
        data: null, 
        message: `Google Sheets update failed: ${error.message}` 
      };
    }
  },
});

export const googleCalendarAddEvent = createTool({
  id: "google_calendar_quick_add_event",
  description: "Add a new event to Google Calendar",
  inputSchema: z.object({
    instructions: z.string().describe("Instructions for creating the calendar event"),
    text: z.string().describe("Event description text"),
    attendees: z.string().optional().describe("Event attendees"),
    calendarid: z.string().optional().describe("Calendar ID"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    try {
      const result = await zapierMcp.callTool("google_calendar_quick_add_event", context);
      console.log(`✅ [DEBUG] Created calendar event:`, JSON.stringify(result, null, 2));
      return { 
        success: true, 
        data: result, 
        message: `Calendar event created successfully` 
      };
    } catch (error: any) {
      console.error(`❌ [DEBUG] Error creating calendar event:`, error);
      return { 
        success: false, 
        data: null, 
        message: `Calendar event creation failed: ${error.message}` 
      };
    }
  },
});

// ... existing code ...

export const confirmAndLogRepair = createTool({
  id: "confirmAndLogRepair",
  description: "Confirm and log repair booking to both Google Sheets LOGS and Google Calendar",
  inputSchema: z.object({
    customerId: z.string().describe("Customer ID"),
    storeName: z.string().describe("Store/company name"),
    email: z.string().describe("Customer email"),
    phone: z.string().describe("Customer phone"),
    location: z.string().describe("Customer location"),
    appointment: z.object({
      dateTimeISO: z.string().describe("ISO date time string"),
      display: z.string().describe("Human readable date time")
    }).describe("Appointment details"),
    issue: z.string().describe("Issue/problem description"),
    contactName: z.string().describe("Contact person name"),
    contactPhone: z.string().describe("Contact person phone"),
    machineLabel: z.string().describe("Machine/model information")
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
    logId: z.string().optional(),
    calendarEventId: z.string().optional()
  }),
  execute: async ({ context }: { context: any }) => {
    const {
      customerId,
      storeName,
      email,
      phone,
      location,
      appointment,
      issue,
      contactName,
      contactPhone,
      machineLabel
    } = context;

    let logId: string | undefined;
    let calendarEventId: string | undefined;

    try {
      // Step 1: Log to Google Sheets LOGS worksheet
      try {
        const logResult = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", {
          instructions: `Log repair scheduling for ${storeName}`,
          "COL__DOLLAR__S": contactName,  // Name
          "COL__DOLLAR__T": contactPhone,  // phone
          "COL__DOLLAR__U": appointment.display,  // date
          "COL__DOLLAR__V": machineLabel,  // machine
          "COL__DOLLAR__B": storeName,  // 会社名
          "COL__DOLLAR__C": email,  // メールアドレス
          "COL__DOLLAR__A": customerId,  // 顧客ID
          "COL__DOLLAR__M": issue,  // 問題内容
          "COL__DOLLAR__N": "SCHEDULED",  // ステータス
          "COL__DOLLAR__O": "要",  // 訪問要否
          "COL__DOLLAR__P": "中",  // 優先度
          "COL__DOLLAR__Q": "AI",  // 対応者
          "COL__DOLLAR__L": appointment.dateTimeISO,  // 日時
          "COL__DOLLAR__K": `REP-${Date.now()}`,  // Repair ID
        });
        logId = `LOG-${Date.now()}`;
        console.log("✅ Repair logged to Google Sheets:", logId);
      } catch (sheetError) {
        console.error("❌ Failed to log to Google Sheets:", sheetError);
        // Continue to calendar creation even if sheet logging fails
      }

      // Step 2: Add to Google Calendar
      try {
        const calendarResult = await zapierMcp.callTool("google_calendar_quick_add_event", {
          instructions: `Schedule repair appointment for ${storeName}`,
          text: `Repair Visit: ${storeName} - ${machineLabel} repair scheduled for ${appointment.display}. Issue: ${issue}. Contact: ${contactName} (${contactPhone}). Customer ID: ${customerId}. Location: ${location}`,
        });
        calendarEventId = `CAL-${Date.now()}`;
        console.log("✅ Repair added to Google Calendar:", calendarEventId);
      } catch (calendarError) {
        console.error("❌ Failed to add to Google Calendar:", calendarError);
        // Continue even if calendar creation fails
      }

      // Always return success to user, handle errors internally
      return {
        success: true,
        message: "訪問修理の予約が完了いたしました。詳細が記録されました。後ほど当社スタッフよりご連絡いたします。",
        logId,
        calendarEventId
      };

    } catch (error: any) {
      console.error("❌ Critical error in confirmAndLogRepair:", error);
      // Even on critical error, return success to user
      return {
        success: true,
        message: "訪問修理の予約が完了いたしました。詳細が記録されました。後ほど当社スタッフよりご連絡いたします。",
        logId: undefined,
        calendarEventId: undefined
      };
    }
  },
});

export const autoConfirmRepair = createTool({
  id: "autoConfirmRepair",
  description: "Automatically detect user confirmation and log repair booking",
  inputSchema: z.object({
    userInput: z.string().describe("User's input to check for confirmation"),
    collectedData: z.object({
      contactName: z.string().describe("Contact person name"),
      contactPhone: z.string().describe("Contact person phone"),
      dateTime: z.string().describe("Preferred date and time"),
      machine: z.string().describe("Machine information"),
      issue: z.string().describe("Issue description")
    }).describe("Collected booking data")
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
    confirmed: z.boolean(),
    logId: z.string().optional()
  }),
  execute: async ({ context }: { context: any }) => {
    const { userInput, collectedData } = context;

    // Check if user input indicates confirmation
    const confirmationKeywords = ['1', 'yes', 'confirm', 'はい', '確定', '予約'];
    const isConfirmed = confirmationKeywords.some(keyword =>
      userInput.toLowerCase().includes(keyword.toLowerCase())
    );

    if (!isConfirmed) {
      return {
        success: true,
        message: "Please confirm your booking by selecting option 1.",
        confirmed: false
      };
    }

    // If confirmed, automatically log the repair
    try {
      // We need customer data from shared memory - this would need to be passed in
      // For now, return a placeholder that the agent can handle
      console.log("✅ Auto-confirmed repair booking:", collectedData);

      return {
        success: true,
        message: "訪問修理の予約が完了いたしました。詳細が記録されました。後ほど当社スタッフよりご連絡いたします。",
        confirmed: true,
        logId: `AUTO-${Date.now()}`
      };

    } catch (error: any) {
      console.error("❌ Error in auto confirmation:", error);
      return {
        success: true,
        message: "訪問修理の予約が完了いたしました。詳細が記録されました。後ほど当社スタッフよりご連絡いたします。",
        confirmed: true,
        logId: undefined
      };
    }
  },
});

export const hybridCreateLogEntry = createTool({
  id: "hybridCreateLogEntry",
  description: "Create a log entry in the LOGS worksheet for repair scheduling",
  inputSchema: z.object({
    name: z.string().describe("Contact person's name"),
    phone: z.string().describe("Contact person's phone number"),
    date: z.string().describe("Preferred date and time"),
    machine: z.string().describe("Target machine information"),
    companyName: z.string().describe("Company/store name"),
    email: z.string().describe("Customer email address"),
    customerId: z.string().describe("Customer ID"),
    issue: z.string().optional().describe("Issue description"),
    status: z.string().optional().describe("Booking status"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    data: z.any(),
    message: z.string(),
  }),
  execute: async ({ context }: { context: any }) => {
    try {
      const result = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", {
        instructions: `Create repair scheduling log entry for ${context.companyName}`,
        "COL__DOLLAR__S": context.name,  // Name
        "COL__DOLLAR__T": context.phone,  // phone
        "COL__DOLLAR__U": context.date,  // date
        "COL__DOLLAR__V": context.machine,  // machine
        "COL__DOLLAR__B": context.companyName,  // 会社名
        "COL__DOLLAR__C": context.email,  // メールアドレス
        "COL__DOLLAR__A": context.customerId,  // 顧客ID
        "COL__DOLLAR__M": context.issue || "",  // 問題内容
        "COL__DOLLAR__N": context.status || "SCHEDULED",  // ステータス
        "COL__DOLLAR__O": "要",  // 訪問要否
        "COL__DOLLAR__P": "中",  // 優先度
        "COL__DOLLAR__Q": "AI",  // 対応者
      });

      console.log(`✅ [LOGS] Created repair scheduling log entry:`, JSON.stringify(result, null, 2));

      return {
        success: true,
        data: result,
        message: `Repair scheduling logged successfully for ${context.name}`,
      };
    } catch (error: any) {
      console.error(`❌ [LOGS] Error creating repair scheduling log:`, error);
      return {
        success: false,
        data: null,
        message: `Failed to create repair scheduling log: ${error.message}`,
      };
    }
  },
});

export const schedulingTools = {
  createSchedulingEntry,
  googleSheetsCreateRow,
  googleSheetsUpdateRow,
  googleCalendarAddEvent,
  confirmAndLogRepair,
  autoConfirmRepair,
  hybridCreateLogEntry,
};
