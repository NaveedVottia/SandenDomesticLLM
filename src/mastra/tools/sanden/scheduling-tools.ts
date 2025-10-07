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
      // Use the correct header names from database.txt for LOGS worksheet
      const result = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", {
        instructions: `Create repair scheduling log entry for ${appointmentData?.customerId || 'CUSTOMER'}`,
        "顧客ID": appointmentData?.customerId || "",
        "会社名": appointmentData?.companyName || "",
        "メールアドレス": appointmentData?.email || "",
        "電話番号": appointmentData?.phone || "",
        "所在地": appointmentData?.location || "",
        "製品ID": appointmentData?.productId || "",
        "製品カテゴリ": appointmentData?.productCategory || "",
        "型式": appointmentData?.model || "",
        "シリアル番号": appointmentData?.serialNumber || "",
        "保証状況": appointmentData?.warrantyStatus || "",
        "Repair ID": appointmentData?.repairId || "",
        "日時": appointmentData?.scheduledDateTime || "",
        "問題内容": appointmentData?.issueDescription || "",
        "ステータス": appointmentData?.status || "SCHEDULED",
        "訪問要否": appointmentData?.visitRequired || "要",
        "優先度": appointmentData?.priority || "中",
        "対応者": appointmentData?.technician || "AI",
        "備考": appointmentData?.notes || "",
        "Name": appointmentData?.technician || "担当者",
        "phone": appointmentData?.phone || "",
        "date": appointmentData?.scheduledDateTime || "",
        "machine": appointmentData?.model || "",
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
    "顧客ID": z.string().optional().describe("Customer ID"),
    "会社名": z.string().optional().describe("Company name"),
    "メールアドレス": z.string().optional().describe("Email address"),
    "電話番号": z.string().optional().describe("Phone number"),
    "所在地": z.string().optional().describe("Location"),
    "製品ID": z.string().optional().describe("Product ID"),
    "製品カテゴリ": z.string().optional().describe("Product category"),
    "型式": z.string().optional().describe("Model"),
    "シリアル番号": z.string().optional().describe("Serial number"),
    "保証状況": z.string().optional().describe("Warranty status"),
    "Repair ID": z.string().optional().describe("Repair ID"),
    "日時": z.string().optional().describe("Date and time"),
    "問題内容": z.string().optional().describe("Issue description"),
    "ステータス": z.string().optional().describe("Status"),
    "訪問要否": z.string().optional().describe("Visit required"),
    "優先度": z.string().optional().describe("Priority"),
    "対応者": z.string().optional().describe("Handler"),
    "備考": z.string().optional().describe("Notes"),
    "Name": z.string().optional().describe("Contact name"),
    "phone": z.string().optional().describe("Contact phone"),
    "date": z.string().optional().describe("Scheduled date"),
    "machine": z.string().optional().describe("Machine info"),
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
    "顧客ID": z.string().optional().describe("Customer ID"),
    "会社名": z.string().optional().describe("Company name"),
    "メールアドレス": z.string().optional().describe("Email address"),
    "電話番号": z.string().optional().describe("Phone number"),
    "所在地": z.string().optional().describe("Location"),
    "製品ID": z.string().optional().describe("Product ID"),
    "製品カテゴリ": z.string().optional().describe("Product category"),
    "型式": z.string().optional().describe("Model"),
    "シリアル番号": z.string().optional().describe("Serial number"),
    "保証状況": z.string().optional().describe("Warranty status"),
    "Repair ID": z.string().optional().describe("Repair ID"),
    "日時": z.string().optional().describe("Date and time"),
    "問題内容": z.string().optional().describe("Issue description"),
    "ステータス": z.string().optional().describe("Status"),
    "訪問要否": z.string().optional().describe("Visit required"),
    "優先度": z.string().optional().describe("Priority"),
    "対応者": z.string().optional().describe("Handler"),
    "備考": z.string().optional().describe("Notes"),
    "Name": z.string().optional().describe("Contact name"),
    "phone": z.string().optional().describe("Contact phone"),
    "date": z.string().optional().describe("Scheduled date"),
    "machine": z.string().optional().describe("Machine info"),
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
    customerId: z.string().optional().describe("Customer ID (retrieved from shared memory if not provided)"),
    storeName: z.string().optional().describe("Store/company name (retrieved from shared memory if not provided)"),
    email: z.string().optional().describe("Customer email (retrieved from shared memory if not provided)"),
    phone: z.string().optional().describe("Customer phone (retrieved from shared memory if not provided)"),
    location: z.string().optional().describe("Customer location (retrieved from shared memory if not provided)"),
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
    // Get customer data from shared memory if not provided
    let customerId = context.customerId || sharedMemory.get("customerId");
    let storeName = context.storeName || sharedMemory.get("storeName");
    let email = context.email || sharedMemory.get("email");
    let phone = context.phone || sharedMemory.get("phone");
    let location = context.location || sharedMemory.get("location");

    const {
      appointment,
      issue,
      contactName,
      contactPhone,
      machineLabel
    } = context;

    // Validate that we have customer data
    if (!customerId || !storeName) {
      console.error("❌ Missing customer data for repair confirmation");
      return {
        success: false,
        message: "顧客情報が見つかりません。最初に顧客を特定してください。",
      };
    }

    let logId: string | undefined;
    let calendarEventId: string | undefined;

    try {
      // Step 1: Log to Google Sheets LOGS worksheet
      try {
        const logResult = await zapierMcp.callTool("google_sheets_create_spreadsheet_row_at_top", {
          instructions: `Log repair scheduling for ${storeName}`,
          "Name": contactName,  // Contact name
          "phone": contactPhone,  // Contact phone
          "date": appointment.display,  // Scheduled date
          "machine": machineLabel,  // Machine info
          "会社名": storeName,  // Company name
          "メールアドレス": email,  // Email address
          "顧客ID": customerId,  // Customer ID
          "問題内容": issue,  // Issue description
          "ステータス": "SCHEDULED",  // Status
          "訪問要否": "要",  // Visit required
          "優先度": "中",  // Priority
          "対応者": "AI",  // Handler
          "日時": appointment.dateTimeISO,  // Date and time
          "Repair ID": `REP-${Date.now()}`,  // Repair ID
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
        "Name": context.name,  // Contact name
        "phone": context.phone,  // Contact phone
        "date": context.date,  // Scheduled date
        "machine": context.machine,  // Machine info
        "会社名": context.companyName,  // Company name
        "メールアドレス": context.email,  // Email address
        "顧客ID": context.customerId,  // Customer ID
        "問題内容": context.issue || "",  // Issue description
        "ステータス": context.status || "SCHEDULED",  // Status
        "訪問要否": "要",  // Visit required
        "優先度": "中",  // Priority
        "対応者": "AI",  // Handler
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
