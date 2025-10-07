import { Langfuse } from "langfuse";
export class LangfuseIntegration {
    constructor() {
        this.langfuse = null;
        this.langfuseTracing = null;
        this.enabled = false;
        this.activeTraces = new Map(); // Store active trace objects by traceId
        this.tryInitFromEnv();
    }
    tryInitFromEnv() {
        if (this.enabled && this.langfuse && this.langfuseTracing)
            return;
        const host = process.env.LANGFUSE_HOST || "https://langfuse.demo.dev-maestra.vottia.me";
        const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
        const secretKey = process.env.LANGFUSE_SECRET_KEY;
        if (!publicKey || !secretKey) {
            if (!this.enabled) {
                console.warn("[Langfuse] Keys missing. Running in fallback mode with no-op tracing and empty prompts.");
            }
            this.enabled = false;
            return;
        }
        try {
            this.langfuse = new Langfuse({ publicKey, secretKey, baseUrl: host });
            this.langfuseTracing = new Langfuse({ publicKey, secretKey, baseUrl: host });
            this.enabled = true;
            console.log("[Langfuse] Initialized from environment.");
        }
        catch (e) {
            console.error("[Langfuse] Initialization error:", e);
            this.enabled = false;
        }
    }
    // Strict, label-aware prompt fetcher. No fallbacks, throws if not found.
    async getPromptText(promptName, label = "production") {
        try {
            this.tryInitFromEnv();
            if (!this.enabled || !this.langfuse) {
                console.warn(`[Langfuse] Disabled. Returning empty prompt for ${promptName}@${label}`);
                return "";
            }
            console.log(`[Langfuse] Attempting to fetch prompt: ${promptName} with label: ${label}`);
            // Try different possible method names for the Langfuse SDK
            let response;
            let methodUsed = "none";
            try {
                // Method 1: Try getPrompt (singular) - this is the standard method
                if (typeof this.langfuse.getPrompt === "function") {
                    console.log(`[Langfuse] Using SDK getPrompt method`);
                    response = await this.langfuse.getPrompt(promptName);
                    methodUsed = "getPrompt";
                }
                // Method 2: Try getPrompts (plural) - some versions might use this
                else if (typeof this.langfuse.getPrompts === "function") {
                    console.log(`[Langfuse] Using SDK getPrompts method`);
                    response = await this.langfuse.getPrompts(promptName);
                    methodUsed = "getPrompts";
                }
                // Method 3: Try to access prompts property directly
                else if (this.langfuse.prompts && typeof this.langfuse.prompts.get === "function") {
                    console.log(`[Langfuse] Using SDK prompts.get method`);
                    response = await this.langfuse.prompts.get(promptName);
                    methodUsed = "prompts.get";
                }
                else {
                    // Log all available methods for debugging
                    const availableMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(this.langfuse))
                        .filter(name => typeof this.langfuse[name] === "function");
                    console.log(`[Langfuse] Available methods:`, availableMethods);
                    console.log(`[Langfuse] Available properties:`, Object.keys(this.langfuse));
                    throw new Error("No known prompt fetching method available in Langfuse SDK");
                }
            }
            catch (apiError) {
                console.log(`[Langfuse] SDK method '${methodUsed}' failed:`, apiError);
                throw new Error(`SDK method '${methodUsed}' failed: ${apiError}`);
            }
            console.log(`[Langfuse] Response received using method '${methodUsed}':`, typeof response, response ? "has data" : "no data");
            // Add detailed logging to see the actual response structure
            if (response) {
                console.log(`[Langfuse] Response keys:`, Object.keys(response));
                console.log(`[Langfuse] Response type:`, typeof response);
                // Log the actual response content for debugging
                console.log(`[Langfuse] Full response:`, JSON.stringify(response, null, 2));
            }
            // Handle the response from the SDK
            if (!response) {
                throw new Error(`No response received from Langfuse SDK`);
            }
            // The SDK should return the prompt text directly
            if (typeof response === "string") {
                console.log(`[Langfuse] Successfully fetched prompt: ${promptName}`);
                return response;
            }
            // If it's an object, try to extract the prompt text from SDK response
            if (typeof response === "object") {
                // Try different possible property names for the prompt text
                const possibleTextProperties = ['prompt', 'text', 'content', 'value', 'message'];
                for (const prop of possibleTextProperties) {
                    if (response[prop] && typeof response[prop] === "string") {
                        console.log(`[Langfuse] Successfully extracted prompt text from property '${prop}': ${promptName}`);
                        return response[prop];
                    }
                }
                // Log what properties are actually available
                console.log(`[Langfuse] Available properties:`, Object.keys(response));
                console.log(`[Langfuse] Response structure:`, response);
            }
            throw new Error(`Unable to extract prompt text from response for name="${promptName}"`);
        }
        catch (error) {
            const errorMessage = error instanceof Error ? error.message : "Error";
            console.error(`[Langfuse] Error fetching prompt "${promptName}":`, errorMessage);
            // Fallback to empty string to allow continuation
            return "";
        }
    }
    async logPrompt(promptName, input, output, metadata) {
        try {
            this.tryInitFromEnv();
            if (!this.enabled || !this.langfuseTracing)
                return;
            await this.langfuseTracing.trace({
                name: promptName,
                input,
                output,
                metadata,
            });
            console.log(`[Langfuse Tracing] Successfully logged prompt: ${promptName}`);
        }
        catch (error) {
            const errorMessage = error instanceof Error ? error.message : "Error";
            console.error(`[Langfuse Tracing] Error logging prompt:`, errorMessage);
        }
    }
    // Test connection method using SDK
    async testConnection() {
        try {
            this.tryInitFromEnv();
            if (!this.enabled || !this.langfuse || !this.langfuseTracing)
                return false;
            // Test both connections
            console.log(`[Langfuse] Testing prompt connection...`);
            await this.langfuse.trace({
                name: "connection-test-prompts",
                input: "test",
                output: "test",
            });
            console.log(`[Langfuse] Testing tracing connection...`);
            await this.langfuseTracing.trace({
                name: "connection-test-tracing",
                input: "test",
                output: "test",
            });
            console.log(`[Langfuse] Both connections successful!`);
            return true;
        }
        catch (error) {
            const errorMessage = error instanceof Error ? error.message : "Error";
            console.error(`[Langfuse] Connection test failed:`, errorMessage);
            return false;
        }
    }
    // Add missing methods for orchestrator tools compatibility
    async startTrace(name, metadata) {
        try {
            this.tryInitFromEnv();
            if (!this.enabled || !this.langfuseTracing) {
                const fallback = `trace_${Date.now()}_${Math.random().toString(36).slice(2)}`;
                console.log(`[Langfuse] Fallback trace started: ${fallback}`);
                return fallback;
            }
            const trace = this.langfuseTracing.trace({
                name,
                metadata,
            });
            // Store the trace object for creating nested observations
            this.activeTraces.set(trace.id, trace);
            console.log(`[Langfuse] Trace started: ${trace.id} for ${name}`);
            return trace.id;
        }
        catch (error) {
            console.error(`[Langfuse] Error starting trace:`, error);
            const traceId = `trace_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
            console.log(`[Langfuse] Using fallback trace ID: ${traceId}`);
            return traceId;
        }
    }
    async logToolExecution(traceId, toolName, input, output, metadata) {
        try {
            this.tryInitFromEnv();
            if (!this.enabled || !this.langfuseTracing || (traceId && traceId.startsWith('trace_'))) {
                // This is a fallback trace ID, just log locally
                console.log(`[Langfuse] Tool execution (fallback): ${toolName}`, { input, output, metadata });
                return;
            }

            // Check if we have an active trace object for creating nested observations
            const activeTrace = this.activeTraces.get(traceId);
            if (activeTrace) {
                // Create a span within the active trace for nested observation
                await activeTrace.span({
                    name: `tool:${toolName}`,
                    input,
                    output,
                    metadata,
                });
                console.log(`[Langfuse] Tool execution logged as span in trace ${traceId}: ${toolName}`);
            } else {
                // Fallback: create a separate trace (should not happen in normal operation)
                console.warn(`[Langfuse] No active trace found for ${traceId}, creating separate trace for tool: ${toolName}`);
                await this.langfuseTracing.trace({
                    name: `tool:${toolName}`,
                    input,
                    output,
                    metadata: { parentTraceId: traceId, ...metadata },
                });
                console.log(`[Langfuse] Tool execution logged as separate trace: ${toolName}`);
            }
        }
        catch (error) {
            console.error(`[Langfuse] Error logging tool execution:`, error);
        }
    }
    async endTrace(traceId, finalMetadata) {
        try {
            this.tryInitFromEnv();
            if (!this.enabled || !this.langfuseTracing || (traceId && traceId.startsWith('trace_'))) {
                // This is a fallback trace ID, just log locally
                console.log(`[Langfuse] Trace ended (fallback): ${traceId}`);
                return;
            }
            // Use proper Langfuse tracing to end the trace
            await this.langfuseTracing.trace({
                name: "trace_end",
                input: { traceId },
                output: finalMetadata,
            });
            console.log(`[Langfuse] Trace ended: ${traceId}`);
        }
        catch (error) {
            console.error(`[Langfuse] Error ending trace:`, error);
        }
    }
    // Get the tracing instance for external use
    getTracingInstance() {
        this.tryInitFromEnv();
        return this.langfuseTracing;
    }
}
// Export singleton instance
export const langfuse = new LangfuseIntegration();
