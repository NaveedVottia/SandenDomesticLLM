import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { sharedMemory } from "../../agents/sanden/customer-identification.js";

// Session management functions (imported from mastra-server.ts)
let sessionStore: Map<string, any> | null = null;
let getSession: ((sessionId: string) => any) | null = null;

// Lazy load session functions to avoid circular imports
async function getSessionStore() {
  if (!sessionStore || !getSession) {
    try {
      // Temporarily disable dynamic import to fix build issue
      // const serverModule = await import("../../mastra-server.ts");
      // sessionStore = serverModule.sessionStore;
      // getSession = serverModule.getSession;
      console.warn("Session store import disabled for build, using fallback");
    } catch (error) {
      console.warn("Could not import session store, falling back to global memory:", error);
    }
  }
  return { sessionStore, getSession };
}

// Working memory template for customer profiles
const WORKING_MEMORY_TEMPLATE = `# Customer Profile
- **Customer ID**: {{customerId}}
- **Store Name**: {{storeName}}
- **Email**: {{email}}
- **Phone**: {{phone}}
- **Location**: {{location}}
- **Last Interaction**: {{lastInteraction}}
- **Current Agent**: {{currentAgent}}
- **Session Start**: {{sessionStart}}`;

// Enhanced memory corruption detection for Aurora DSQL encryption issues
const isCorruptedValue = (value: any): boolean => {
  if (!value) return false;

  // Check for string values that are suspiciously long (likely encrypted data)
  if (typeof value === 'string' && value.length > 500) {
    // Additional checks for encryption artifacts
    const hasBinaryChars = /[\x00-\x1F\x7F-\x9F]/.test(value); // Control characters
    const hasRepeatedPatterns = /(.{10,})\1{2,}/.test(value); // Repeated patterns
    const looksLikeBase64 = /^[A-Za-z0-9+/]*={0,2}$/.test(value) && value.length > 100;

    if (hasBinaryChars || hasRepeatedPatterns || looksLikeBase64) {
      return true;
    }
  }

  // Check for objects that might be corrupted
  if (typeof value === 'object' && value !== null) {
    try {
      // Try to serialize - corrupted objects might fail or produce huge strings
      const serialized = JSON.stringify(value);
      if (serialized.length > 10000) {
        return true;
      }
      // Try to deserialize back - corrupted data might not round-trip
      const deserialized = JSON.parse(serialized);
      if (JSON.stringify(deserialized) !== serialized) {
        return true;
      }
    } catch {
      return true; // JSON operations failed - likely corrupted
    }
  }

  return false;
};

// Safe memory getter with enhanced Aurora DSQL encryption fallback
const safeMemoryGet = (key: string, defaultValue: any = null) => {
  try {
    const value = sharedMemory.get(key);

    // Check if value is corrupted by Aurora DSQL encryption
    if (isCorruptedValue(value)) {
      console.warn(`⚠️ [MEMORY] Aurora DSQL encryption corruption detected for key '${key}' (type: ${typeof value}, length: ${value?.length || 'N/A'})`);
      // Clear the corrupted value
      try {
        sharedMemory.set(key, null);
      } catch (clearError) {
        console.error(`❌ [MEMORY] Failed to clear corrupted key '${key}':`, clearError);
      }
      return defaultValue;
    }

    return value !== undefined ? value : defaultValue;
  } catch (error) {
    console.error(`❌ [MEMORY] Error retrieving key '${key}':`, error);
    return defaultValue;
  }
};

// Safe memory setter with error handling
const safeMemorySet = (key: string, value: any) => {
  try {
    sharedMemory.set(key, value);
    return true;
  } catch (error) {
    console.error(`❌ [MEMORY] Error setting key '${key}':`, error);
    return false;
  }
};

// Session-scoped memory operations
export const sessionMemoryGet = async (sessionId: string, key: string, defaultValue: any = null) => {
  try {
    const { getSession } = await getSessionStore();
    if (!getSession) {
      console.warn(`⚠️ [SESSION-MEMORY] Session store not available, using global memory for ${key}`);
      return safeMemoryGet(key, defaultValue);
    }

    const session = getSession(sessionId);
    if (!session || !session.memory) {
      return defaultValue;
    }

    // Check for corruption in session memory
    const value = session.memory[key];
    if (isCorruptedValue(value)) {
      console.warn(`⚠️ [SESSION-MEMORY] Aurora DSQL encryption corruption detected for session ${sessionId}, key '${key}' (type: ${typeof value}, length: ${value?.length || 'N/A'})`);
      // Clear the corrupted value
      try {
        delete session.memory[key];
      } catch (clearError) {
        console.error(`❌ [SESSION-MEMORY] Failed to clear corrupted session key '${key}':`, clearError);
      }
      return defaultValue;
    }

    return value || defaultValue;
  } catch (error) {
    console.error(`❌ [SESSION-MEMORY] Error getting session ${sessionId} key '${key}':`, error);
    return defaultValue;
  }
};

export const sessionMemorySet = async (sessionId: string, key: string, value: any) => {
  try {
    const { getSession } = await getSessionStore();
    if (!getSession) {
      console.warn(`⚠️ [SESSION-MEMORY] Session store not available, using global memory for ${key}`);
      return safeMemorySet(key, value);
    }

    const session = getSession(sessionId);
    if (!session) {
      console.error(`❌ [SESSION-MEMORY] Session ${sessionId} not found`);
      return false;
    }

    // Initialize memory object if it doesn't exist
    if (!session.memory) {
      session.memory = {};
    }

    session.memory[key] = value;
    session.lastInteraction = Date.now();
    return true;
  } catch (error) {
    console.error(`❌ [SESSION-MEMORY] Error setting session ${sessionId} key '${key}':`, error);
    return false;
  }
};

export const sessionMemoryClear = async (sessionId: string) => {
  try {
    const { getSession } = await getSessionStore();
    if (!getSession) {
      console.warn(`⚠️ [SESSION-MEMORY] Session store not available, clearing global memory`);
      // Clear common global memory keys (fallback)
      const keysToClear = [
        "customerId", "storeName", "email", "phone", "location",
        "lastInteraction", "currentAgent", "sessionStart"
      ];
      keysToClear.forEach(key => safeMemorySet(key, null));
      return true;
    }

    const session = getSession(sessionId);
    if (session) {
      session.memory = {};
      session.customerId = undefined;
      session.customerProfile = undefined;
      session.currentAgent = undefined;
      session.conversationStep = undefined;
    }
    return true;
  } catch (error) {
    console.error(`❌ [SESSION-MEMORY] Error clearing session ${sessionId}:`, error);
    return false;
  }
};

// Helper function to get formatted customer profile from memory
const getCustomerProfile = () => {
  try {
    const customerId = safeMemoryGet("customerId");
    const storeName = safeMemoryGet("storeName");
    const email = safeMemoryGet("email");
    const phone = safeMemoryGet("phone");
    const location = safeMemoryGet("location");
    const lastInteraction = safeMemoryGet("lastInteraction");
    const currentAgent = safeMemoryGet("currentAgent");
    const sessionStart = safeMemoryGet("sessionStart");

    if (customerId) {
      return WORKING_MEMORY_TEMPLATE
        .replace("{{customerId}}", customerId || "N/A")
        .replace("{{storeName}}", storeName || "N/A")
        .replace("{{email}}", email || "N/A")
        .replace("{{phone}}", phone || "N/A")
        .replace("{{location}}", location || "N/A")
        .replace("{{lastInteraction}}", lastInteraction || "N/A")
        .replace("{{currentAgent}}", currentAgent || "N/A")
        .replace("{{sessionStart}}", sessionStart || "N/A");
    }
    return null;
  } catch (error) {
    console.log(`❌ [DEBUG] Error getting customer profile:`, error);
    return null;
  }
};

// Session-scoped customer profile helper
const getSessionCustomerProfile = async (sessionId: string) => {
  try {
    const customerId = await sessionMemoryGet(sessionId, "customerId");
    const storeName = await sessionMemoryGet(sessionId, "storeName");
    const email = await sessionMemoryGet(sessionId, "email");
    const phone = await sessionMemoryGet(sessionId, "phone");
    const location = await sessionMemoryGet(sessionId, "location");
    const lastInteraction = await sessionMemoryGet(sessionId, "lastInteraction");
    const currentAgent = await sessionMemoryGet(sessionId, "currentAgent");
    const sessionStart = await sessionMemoryGet(sessionId, "sessionStart");

    if (customerId) {
      return WORKING_MEMORY_TEMPLATE
        .replace("{{customerId}}", customerId || "N/A")
        .replace("{{storeName}}", storeName || "N/A")
        .replace("{{email}}", email || "N/A")
        .replace("{{phone}}", phone || "N/A")
        .replace("{{location}}", location || "N/A")
        .replace("{{lastInteraction}}", lastInteraction || "N/A")
        .replace("{{currentAgent}}", currentAgent || "N/A")
        .replace("{{sessionStart}}", sessionStart || "N/A");
    }
    return null;
  } catch (error) {
    console.log(`❌ [SESSION-PROFILE] Error getting profile for session ${sessionId}:`, error);
    return null;
  }
};

// Memory management tools
export const getCustomerProfileTool = createTool({
  id: "getCustomerProfile",
  description: "Get the current customer profile from session memory",
  inputSchema: z.object({
    sessionId: z.string().optional().describe("Session ID to get profile from (uses global memory if not provided)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    profile: z.string().optional(),
    customerId: z.string().optional(),
    hasProfile: z.boolean(),
  }),
  execute: async ({ input }: { input?: any }) => {
    try {
      const sessionId = input?.sessionId;
      let profile: string | null = null;
      let customerId: string | null = null;

      if (sessionId) {
        // Use session-scoped memory
        profile = await getSessionCustomerProfile(sessionId);
        customerId = await sessionMemoryGet(sessionId, "customerId");
      } else {
        // Fallback to global memory for backward compatibility
        profile = getCustomerProfile();
        customerId = safeMemoryGet("customerId");
      }

      if (profile && customerId) {
        console.log(`🔍 [PROFILE] Retrieved customer profile for ${customerId} (session: ${sessionId || 'global'})`);
        return {
          success: true,
          profile,
          customerId,
          hasProfile: true,
        };
      } else {
        console.log(`🔍 [PROFILE] No customer profile found (session: ${sessionId || 'global'})`);
        return {
          success: true,
          hasProfile: false,
        };
      }
    } catch (error) {
      console.error(`❌ [PROFILE] Error in getCustomerProfileTool:`, error);
      return {
        success: false,
        hasProfile: false,
      };
    }
  },
});

export const updateCurrentAgentTool = createTool({
  id: "updateCurrentAgent",
  description: "Update the current agent in session memory",
  inputSchema: z.object({
    agentName: z.string().describe("Name of the current agent"),
    sessionId: z.string().optional().describe("Session ID to update (uses global memory if not provided)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
  execute: async ({ input }: { input: any }) => {
    try {
      const { agentName, sessionId } = input;

      if (sessionId) {
        // Use session-scoped memory
        const agentSet = await sessionMemorySet(sessionId, "currentAgent", agentName);
        const timestampSet = await sessionMemorySet(sessionId, "lastInteraction", new Date().toISOString());

        if (!agentSet || !timestampSet) {
          return {
            success: false,
            message: "Failed to update session memory",
          };
        }
      } else {
        // Fallback to global memory for backward compatibility
        const agentSet = safeMemorySet("currentAgent", agentName);
        const timestampSet = safeMemorySet("lastInteraction", new Date().toISOString());

        if (!agentSet || !timestampSet) {
          return {
            success: false,
            message: "Failed to update memory (possible encryption issue)",
          };
        }
      }

      console.log(`🔄 [AGENT] Updated current agent to: ${agentName} (session: ${sessionId || 'global'})`);
      return {
        success: true,
        message: `Current agent updated to ${agentName}`,
      };
    } catch (error: any) {
      console.error(`❌ [AGENT] Error in updateCurrentAgentTool:`, error);
      return {
        success: false,
        message: `Failed to update current agent: ${error.message}`,
      };
    }
  },
});

export const clearCustomerMemoryTool = createTool({
  id: "clearCustomerMemory",
  description: "Clear all customer data from session memory",
  inputSchema: z.object({
    sessionId: z.string().optional().describe("Session ID to clear (clears global memory if not provided)"),
  }),
  outputSchema: z.object({
    success: z.boolean(),
    message: z.string(),
  }),
  execute: async ({ input }: { input?: any }) => {
    try {
      const sessionId = input?.sessionId;

      if (sessionId) {
        // Clear session-scoped memory
        const cleared = await sessionMemoryClear(sessionId);
        if (!cleared) {
          return {
            success: false,
            message: "Failed to clear session memory",
          };
        }

        console.log(`🧹 [MEMORY] Cleared all customer data for session ${sessionId}`);
        return {
          success: true,
          message: `Session memory cleared successfully`,
        };
      } else {
        // Fallback to global memory clearing for backward compatibility
        const keysToClear = [
          "customerId", "storeName", "email", "phone", "location",
          "lastInteraction", "currentAgent", "sessionStart"
        ];

        let clearedCount = 0;
        keysToClear.forEach(key => {
          try {
            if (safeMemorySet(key, null)) {
              clearedCount++;
            }
          } catch (error) {
            console.log(`❌ [MEMORY] Failed to clear key ${key}:`, error);
          }
        });

        console.log(`🧹 [MEMORY] Cleared ${clearedCount}/${keysToClear.length} global customer memory keys`);
        return {
          success: true,
          message: `Global customer memory cleared successfully (${clearedCount} keys)`,
        };
      }
    } catch (error: any) {
      console.error(`❌ [MEMORY] Error in clearCustomerMemoryTool:`, error);
      return {
        success: false,
        message: `Failed to clear customer memory: ${error.message}`,
      };
    }
  },
});

// Export memory tools
export const memoryTools = {
  getCustomerProfileTool,
  updateCurrentAgentTool,
  clearCustomerMemoryTool,
};

// Export safe memory functions for testing and advanced usage
export { safeMemoryGet, safeMemorySet };
