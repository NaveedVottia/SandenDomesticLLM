# CORS and Streaming Fixes - Documentation

## Overview
This document outlines the fixes implemented to resolve CORS issues and streaming problems in the Sanden Domestic LLM system.

## 1. CORS Configuration Fix

### Problem
The CORS middleware was not properly parsing the `CORS_ORIGIN` environment variable, which is set as a comma-separated string of allowed origins. The code was checking if `CORS_ORIGIN === '*'` but the env var contained specific domains.

### Original Code (Broken)
```typescript
if (allowedOrigins.indexOf(origin) !== -1 || process.env.CORS_ORIGIN === '*') {
  return callback(null, true);
}
```

### Fixed Code
```typescript
// Parse CORS_ORIGIN environment variable (comma-separated)
const corsOriginEnv = process.env.CORS_ORIGIN;
if (corsOriginEnv === '*') {
  return callback(null, true);
}

// Check if origin is in the hardcoded allowed origins
if (allowedOrigins.indexOf(origin) !== -1) {
  return callback(null, true);
}

// Check if origin is in the environment variable list
if (corsOriginEnv) {
  const envOrigins = corsOriginEnv.split(',').map(o => o.trim());
  if (envOrigins.includes(origin)) {
    return callback(null, true);
  }
}

console.log(`🚫 CORS BLOCKED: Origin "${origin}" not in allowed list`);
```

### Environment Configuration
```bash
CORS_ORIGIN=https://demo.dev-maestra.vottia.me,https://mastra.demo.dev-maestra.vottia.me
```

### Files Modified
- `src/mastra-server.ts` - Main CORS middleware and OPTIONS preflight handler

## 2. Product Tool Zapier Integration Fix

### Problem
Product lookup tools were using incorrect worksheet names and missing spreadsheet IDs, causing Zapier calls to fail.

### Issues Fixed
1. **Worksheet Name**: Changed from `"Products"` to `"products"` (lowercase)
2. **Spreadsheet ID**: Added missing `spreadsheet` parameter to match repair history tools
3. **Lookup Key**: Standardized to use `"顧客ID"` instead of `"COL$B"`

### Before
```typescript
const result = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
  instructions: `Get all products for customer ID: ${customerId}`,
  worksheet: "Products",  // Wrong case
  lookup_key: "COL$B",    // Wrong key
  lookup_value: customerId,
  row_count: "50"
});
```

### After
```typescript
const result = await zapierMcp.callTool("google_sheets_lookup_spreadsheet_rows_advanced", {
  spreadsheet: "1Ojv-SeOaIt7aqiLlNhUnWZLax87r8RqG83lg03nS1is", // Added
  instructions: `Get all products for customer ID: ${customerId}`,
  worksheet: "products",  // Fixed case
  lookup_key: "顧客ID",    // Fixed key
  lookup_value: customerId,
  row_count: "50"
});
```

### Files Modified
- `src/mastra/tools/sanden/product-tools.ts`
- `src/mastra/tools/sanden/product-tools.js`

## 3. Agent Bypassing Fix

### Problem
The repair-agent endpoint was implementing direct product lookup logic instead of calling the agent, bypassing the proper tool execution flow.

### Before
```typescript
// FORCE direct product lookup regardless of session state
console.log(`🔧 [DIRECT] FORCE: Attempting direct product lookup for repair-agent`);
try {
  // Direct Zapier call bypassing agent
  const productResult = await zapierMcp.callTool(...);
  // Direct response formatting
  directResponse = formattedProducts;
} catch (error) {
  // Error handling
}

// Skip agent call and return direct response
if (directResponse) {
  // Return direct response without calling agent
}
```

### After
```typescript
// Let the agent handle product lookup using the proper tools
console.log(`🤖 [AGENT] Delegating to repair-agent to handle product lookup`);

const agent = await getAgentById("repair-agent");
// Agent now properly calls hybridGetProductsByCustomerIdTool
```

### Files Modified
- `src/mastra-server.ts` - Removed direct implementation from repair-agent endpoint

## 4. Streaming Implementation Fix

### Problem
Complex streaming logic using `toUIMessageStreamResponse()` and manual Response object handling was causing compatibility issues.

### Before
```typescript
// Get the AI SDK v5 Response object
const uiResponse = stream.toUIMessageStreamResponse();

// Apply Response headers to Express response
uiResponse.headers.forEach((value: string, key: string) => {
  res.setHeader(key, value);
});

// Stream the Response body to Express response
if (uiResponse.body) {
  const reader = uiResponse.body.getReader();
  const pump = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          res.end();
          break;
        }
        res.write(value);
      }
    } catch (error) {
      console.error('❌ Stream pump error:', error);
      res.end();
    }
  };
  pump();
}
```

### After
```typescript
// Set streaming headers for AI SDK v5 format
res.setHeader('Content-Type', 'text/plain; charset=utf-8');
res.setHeader('Cache-Control', 'no-cache, no-transform');
res.setHeader('Connection', 'keep-alive');
res.setHeader('X-Accel-Buffering', 'no');
res.flushHeaders();

// Generate message ID
const messageId = `msg-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
res.write(`f:{"messageId":"${messageId}"}\n`);

let totalLength = 0;
try {
  // Stream text chunks directly in AI SDK v5 format
  for await (const chunk of stream.textStream) {
    if (typeof chunk === 'string') {
      // Send each character as a separate chunk (AI SDK v5 format)
      for (const char of chunk) {
        const escaped = char.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
        res.write(`0:"${escaped}"\n`);
        totalLength++;
      }
    }
  }

  // Send finish metadata
  res.write(`e:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}},"isContinued":false}\n`);
  res.write(`d:{"finishReason":"stop","usage":{"promptTokens":0,"completionTokens":${totalLength}}}\n`);

  console.log(`✅ [AI SDK v5] Streaming complete, total characters: ${totalLength}`);
  res.end();

} catch (streamError) {
  console.error(`❌ [AI SDK v5] Streaming error:`, streamError);
  res.write(`e:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0},"isContinued":false}\n`);
  res.write(`d:{"finishReason":"error","usage":{"promptTokens":0,"completionTokens":0}}\n`);
  res.end();
}
```

### Additional CORS Headers for Streaming
```typescript
// Set CORS headers explicitly for streaming endpoints
const origin = req.headers.origin;
const allowedOrigins = [
  'https://demo.dev-maestra.vottia.me',
  'https://mastra.demo.dev-maestra.vottia.me',
  'https://dz5upvjnk4ew0.cloudfront.net'
];

if (origin && allowedOrigins.includes(origin)) {
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
}
```

### Files Modified
- `src/mastra-server.ts` - Multiple streaming endpoints (`/api/test/stream`, `/sanden-dev/api/test/stream`, repair-scheduling endpoint)

## 5. Customer ID Logic Alignment

### Problem
Product tools and repair history tools needed to use consistent customer ID validation logic.

### Solution
Both tool types now use the standardized helper functions:
- `createToolContext(context)` - Creates standardized tool context
- `validateCustomerId(toolContext)` - Validates and extracts customer ID

### Files Modified
- `src/mastra/tools/sanden/product-tools.ts` - Updated to use standardized validation
- `src/mastra/tools/sanden/repair-tools.ts` - Already using standardized validation

## Summary of Changes

### Files Modified
1. `src/mastra-server.ts` - CORS config, streaming logic, removed direct implementations
2. `src/mastra/tools/sanden/product-tools.ts` - Zapier integration fixes
3. `src/mastra/tools/sanden/product-tools.js` - Same fixes for JavaScript version

### Key Improvements
- ✅ CORS now properly accepts comma-separated origins from environment
- ✅ Product tools now make correct Zapier calls with proper worksheet/spreadsheet IDs
- ✅ Agents are no longer bypassed - they properly execute their tools
- ✅ Streaming works reliably with direct AI SDK v5 format (character-by-character fixed to chunk-based)
- ✅ Agent endpoints now use consistent streaming approach (removed toUIMessageStreamResponse)
- ✅ Consistent customer ID validation across all tools
- ✅ Better error logging for debugging
- ✅ Added legacy route compatibility (`/test/stream` → `/api/test/stream`)
- ✅ CORS middleware now covers all route variations (`/api/test/stream`, `/test/stream`, `/sanden-dev/test/stream`)
- ✅ Immediate streaming acknowledgment prevents 20+ second delays
- ✅ Performance timing logs to identify bottlenecks

### Testing
After these fixes:
- CORS errors should be resolved for configured origins
- Product lookups should show Zapier calls in logs
- Streaming should work reliably across all endpoints (test and agent)
- Agent tool execution should follow proper workflow
- UI can now access `/test/stream`, `/api/test/stream`, and `/sanden-dev/test/stream` (all route variations)
- CORS headers are properly set for all route variations
- Streaming starts immediately with acknowledgment chunks (no 20+ second delay)
- Performance logs will show timing breakdowns for optimization

## 6. CORS Conflict Resolution and Plamo Cleanup

### Problem
After server restart, CORS errors reappeared due to multiple conflicting CORS configurations:
- Global `cors` middleware (correct implementation)
- Manual CORS headers scattered throughout streaming endpoints (conflicting)
- Redundant OPTIONS handlers for different endpoints (conflicting)
- Special middleware for streaming endpoints that manually set CORS (conflicting)
- Plamo-related code and routes that were no longer needed

### Root Cause Analysis
The CORS middleware was correctly configured to read from the `CORS_ORIGIN` environment variable, but manual CORS header settings throughout the codebase were overriding and conflicting with the global middleware. This created inconsistent CORS behavior where some requests worked while others failed with "Access-Control-Allow-Origin Missing Header" errors.

### Solution Implemented
**1. Consolidated CORS Configuration:**
- Removed all manual `Access-Control-Allow-*` header settings from streaming endpoints
- Removed redundant OPTIONS handlers that were duplicating the cors middleware functionality
- Removed special middleware for streaming endpoints that manually set CORS headers
- Let the single global `cors` middleware handle all CORS logic automatically

**2. Removed Conflicting Code Patterns:**
```typescript
// REMOVED: Manual CORS headers in streaming endpoints
res.setHeader('Access-Control-Allow-Origin', origin || '*');
res.setHeader('Access-Control-Allow-Credentials', 'true');
res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');

// REMOVED: Redundant OPTIONS handlers
app.options(["/api/test/stream", "/test/stream"], (req, res) => {
  // Manual CORS logic...
});

// REMOVED: Special streaming middleware
app.use(["/api/test/stream", "/test/stream"], (req, res, next) => {
  // Manual CORS headers...
});
```

**3. Plamo Code Removal:**
- Removed `plamoProvider` import from `src/integrations/plamo-mastra.js`
- Deleted all Plamo API routes (`/api/plamo/health`, `/api/plamo/chat/completions`, `/api/plamo/generate`)
- Removed Plamo references from server startup logs
- Cleaned up Plamo path checks in UI proxy middleware
- Removed Plamo from available models configuration

### Environment Configuration
The CORS configuration now relies solely on the environment variable:
```bash
CORS_ORIGIN=https://demo.dev-maestra.vottia.me,https://mastra.demo.dev-maestra.vottia.me,https://dz5upvjnk4ew0.cloudfront.net
```

### Files Modified
- `src/mastra-server.ts` - Removed manual CORS headers, OPTIONS handlers, and Plamo routes
- Deleted: `src/integrations/plamo-mastra.js`, `src/integrations/plamo-mastra.ts`
- Deleted: `src/simple-plamo-server.js`
- Deleted: `test-plamo-simple.js`, `test-plamo-mastra.js`

### Key Improvements
- ✅ **Single Source of Truth**: One `cors` middleware handles all CORS logic
- ✅ **Environment-Driven**: CORS origins configured via `CORS_ORIGIN` environment variable
- ✅ **No Conflicts**: Removed all manual CORS header overrides
- ✅ **Clean Architecture**: Eliminated redundant OPTIONS handlers and special middleware
- ✅ **Plamo Removal**: Complete removal of unused Plamo integration code
- ✅ **Consistent Behavior**: All endpoints now use the same CORS policy

### Testing Results
After implementing these fixes:
- Server starts successfully without CORS-related errors
- Requests from configured origins (`https://demo.dev-maestra.vottia.me/`) are processed correctly
- HEAD, OPTIONS, and POST requests handled without CORS blocking
- Streaming endpoints work reliably with proper CORS headers
- No more "Access-Control-Allow-Origin Missing Header" errors

## For Future Reference
When implementing new tools or endpoints:
1. Use `createToolContext()` and `validateCustomerId()` for customer validation
2. Include `spreadsheet` parameter in Zapier calls
3. Use lowercase worksheet names consistently
4. Prefer direct AI SDK v5 streaming with `streamVNext` and manual textStream iteration
5. Send entire chunks, not individual characters, for proper streaming performance
6. **CRITICAL**: Never manually set CORS headers - let the global cors middleware handle all CORS
7. **CRITICAL**: Never add redundant OPTIONS handlers - the cors middleware handles preflight automatically
8. Set appropriate timeouts (120+ seconds) for long-running AI requests
9. Initialize streaming response immediately to prevent connection timeouts
10. Add legacy route compatibility (`/test/stream` → `/api/test/stream`)
11. Ensure CORS middleware covers all route variations (not just primary paths)
12. Send immediate acknowledgment chunks to show UI that streaming started
13. Add performance timing logs to identify bottlenecks
14. **CRITICAL**: Avoid adding special middleware that manually handles CORS - it will conflict with the global policy
