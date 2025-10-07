// Mastra Conversation Tracing with Single Trace per Conversation
// Based on ai.streamtext patterns but adapted for Mastra agents

import { langfuse } from './integrations/langfuse.js';
import { v4 as uuidv4 } from 'uuid';

/**
 * Conversation Context - maintains state for a single conversation trace
 */
export interface ConversationCtx {
  traceId: string;
  userId?: string;
  conversationId: string;
  sessionId: string;
  startTime: Date;
  lastActivity: Date;
  metadata?: Record<string, any>;
}

/**
 * Step in a conversation trace
 */
export interface ConversationStep {
  step: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  agent?: string;
  tool?: string;
  prompt?: string;
  timestamp: Date;
  metadata?: Record<string, any>;
}

/**
 * Tool execution result within a conversation
 */
export interface ToolExecution {
  name: string;
  input: any;
  output: any;
  success: boolean;
  latencyMs?: number;
  timestamp: Date;
  metadata?: Record<string, any>;
}

/**
 * RAG retrieval step within a conversation
 */
export interface RagStep {
  query: string;
  documents: Array<{
    id: string;
    score?: number;
    source?: string;
    content?: string;
  }>;
  timestamp: Date;
  metadata?: Record<string, any>;
}

/**
 * Conversation Tracer - manages single traces per conversation
 */
export class ConversationTracer {
  private activeContexts = new Map<string, ConversationCtx>();
  private conversationSteps = new Map<string, ConversationStep[]>();
  private toolExecutions = new Map<string, ToolExecution[]>();
  private ragSteps = new Map<string, RagStep[]>();

  /**
   * Start a new conversation trace or resume an existing one
   */
  async startConversationTrace(
    sessionId: string,
    userId?: string,
    existingTraceId?: string,
    metadata?: Record<string, any>
  ): Promise<ConversationCtx> {
    // Set sessionId and userId for Langfuse tracking
    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        // Update the current trace with session and user info
        (tracingInstance as any).updateActiveTrace({
          sessionId: sessionId,
          userId: userId
        });
      }
    } catch (error) {
      console.error(`❌ Failed to set session/user tracking:`, error);
      // Continue without failing
    }
    const conversationId = uuidv4();
    const traceId = existingTraceId ?? uuidv4();
    const now = new Date();

    const ctx: ConversationCtx = {
      traceId,
      userId,
      conversationId,
      sessionId,
      startTime: now,
      lastActivity: now,
      metadata: {
        source: 'mastra-streaming',
        uiUrl: 'https://demo.dev-maestra.vottia.me/sanden-dev',
        env: process.env.NODE_ENV ?? 'dev',
        app: 'sanden-domestic-llm',
        version: '2025-10-02',
        ...metadata
      }
    };

    // Create the trace in Langfuse
    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await tracingInstance.trace({
          name: 'conversation-session',
          input: {
            event: 'session_start',
            conversationId,
            sessionId,
            traceId
          },
          output: { status: 'started' },
          metadata: ctx.metadata,
          sessionId: sessionId,
          userId: userId
        });

        console.log(`📊 Conversation trace started: ${traceId} for session ${sessionId}, user ${userId || 'anonymous'}`);
      } else {
        console.log(`⚠️ Langfuse tracing not available, continuing without tracing`);
      }
    } catch (error) {
      console.error(`❌ Failed to start conversation trace:`, error);
      // Continue with fallback - don't fail the conversation
    }

    this.activeContexts.set(sessionId, ctx);
    this.conversationSteps.set(sessionId, []);
    this.toolExecutions.set(sessionId, []);
    this.ragSteps.set(sessionId, []);

    return ctx;
  }

  /**
   * Log a user message in the conversation trace
   */
  async logUserMessage(
    ctx: ConversationCtx,
    content: string,
    agent?: string,
    metadata?: Record<string, any>
  ): Promise<void> {
    const step = this.getNextStepNumber(ctx.sessionId);
    const timestamp = new Date();

    const conversationStep: ConversationStep = {
      step,
      role: 'user',
      content,
      agent,
      timestamp,
      metadata: {
        conversationId: ctx.conversationId,
        ...metadata
      }
    };

    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await langfuse.logToolExecution(ctx.traceId, 'user-input', {
          role: 'user',
          content,
          step,
          agent
        }, {
          logged: true,
          step
        }, {
          ...conversationStep.metadata,
          sessionId: ctx.sessionId,
          userId: ctx.userId
        });

        console.log(`📝 User message logged: Step ${step} for session ${ctx.sessionId}`);
      }
    } catch (error) {
      console.error(`❌ Failed to log user message:`, error);
    }

    this.addStep(ctx.sessionId, conversationStep);
    this.updateActivity(ctx.sessionId);
  }

  /**
   * Log an assistant response in the conversation trace
   */
  async logAssistantResponse(
    ctx: ConversationCtx,
    content: string,
    agent: string,
    model?: string,
    tool?: string,
    prompt?: string,
    tokenUsage?: { input?: number; output?: number; total?: number },
    metadata?: Record<string, any>
  ): Promise<void> {
    const step = this.getNextStepNumber(ctx.sessionId);
    const timestamp = new Date();

    const conversationStep: ConversationStep = {
      step,
      role: 'assistant',
      content,
      agent,
      tool,
      prompt,
      timestamp,
      metadata: {
        conversationId: ctx.conversationId,
        model,
        tokenUsage,
        ...metadata
      }
    };

    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await langfuse.logToolExecution(ctx.traceId, 'assistant-response', {
          role: 'assistant',
          content: content.substring(0, 1000), // Limit content for tracing
          step,
          agent,
          tool,
          prompt,
          model: model || 'unknown'
        }, {
          role: 'assistant',
          content: content.substring(0, 1000),
          step,
          agent,
          tokenUsage
        }, {
          ...conversationStep.metadata,
          sessionId: ctx.sessionId,
          userId: ctx.userId
        });

        console.log(`📝 Assistant response logged: Step ${step} for session ${ctx.sessionId}`);
      }
    } catch (error) {
      console.error(`❌ Failed to log assistant response:`, error);
    }

    this.addStep(ctx.sessionId, conversationStep);
    this.updateActivity(ctx.sessionId);
  }

  /**
   * Log a tool execution within the conversation
   */
  async logToolExecution(
    ctx: ConversationCtx,
    name: string,
    input: any,
    output: any,
    success: boolean,
    latencyMs?: number,
    metadata?: Record<string, any>
  ): Promise<void> {
    const timestamp = new Date();

    const toolExecution: ToolExecution = {
      name,
      input,
      output,
      success,
      latencyMs,
      timestamp,
      metadata: {
        conversationId: ctx.conversationId,
        ...metadata
      }
    };

    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await langfuse.logToolExecution(ctx.traceId, name, toolExecution.input, toolExecution.output, {
          success: toolExecution.success,
          latencyMs: toolExecution.latencyMs,
          ...toolExecution.metadata,
          sessionId: ctx.sessionId,
          userId: ctx.userId
        });

        console.log(`🔧 Tool execution logged: ${name} (${success ? 'success' : 'failed'}) for session ${ctx.sessionId}`);
      }
    } catch (error) {
      console.error(`❌ Failed to log tool execution:`, error);
    }

    this.addToolExecution(ctx.sessionId, toolExecution);
    this.updateActivity(ctx.sessionId);
  }

  /**
   * Log a RAG retrieval step within the conversation
   */
  async logRagStep(
    ctx: ConversationCtx,
    query: string,
    documents: Array<{ id: string; score?: number; source?: string; content?: string }>,
    metadata?: Record<string, any>
  ): Promise<void> {
    const timestamp = new Date();

    const ragStep: RagStep = {
      query,
      documents,
      timestamp,
      metadata: {
        conversationId: ctx.conversationId,
        documentCount: documents.length,
        ...metadata
      }
    };

    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await langfuse.logToolExecution(ctx.traceId, 'rag.retrieve', { query: ragStep.query }, {
          documents: ragStep.documents.map(doc => ({
            id: doc.id,
            score: doc.score,
            source: doc.source,
            // Don't include full content in trace for brevity
            contentLength: doc.content?.length || 0
          }))
        }, {
          ...ragStep.metadata,
          sessionId: ctx.sessionId,
          userId: ctx.userId
        });

        console.log(`🔍 RAG step logged: ${documents.length} documents for session ${ctx.sessionId}`);
      }
    } catch (error) {
      console.error(`❌ Failed to log RAG step:`, error);
    }

    this.addRagStep(ctx.sessionId, ragStep);
    this.updateActivity(ctx.sessionId);
  }

  /**
   * Score a conversation turn (for evaluation/metrics)
   */
  async scoreTurn(
    ctx: ConversationCtx,
    name: string,
    value: number,
    comment?: string,
    metadata?: Record<string, any>
  ): Promise<void> {
    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await langfuse.logPrompt(`score:${name}`, {
          scoreName: name,
          value,
          comment
        }, {
          scoreName: name,
          value,
          comment,
          conversationId: ctx.conversationId,
          sessionId: ctx.sessionId
        }, {
          conversationId: ctx.conversationId,
          sessionId: ctx.sessionId,
          userId: ctx.userId,
          ...metadata
        });

        console.log(`📊 Turn scored: ${name} = ${value} for session ${ctx.sessionId}`);
      }
    } catch (error) {
      console.error(`❌ Failed to score turn:`, error);
    }
  }

  /**
   * End the conversation trace
   */
  async endConversationTrace(
    ctx: ConversationCtx,
    finalResult: 'completed' | 'abandoned' | 'error' = 'completed',
    finalMetadata?: Record<string, any>
  ): Promise<void> {
    const steps = this.conversationSteps.get(ctx.sessionId) || [];
    const toolExecutions = this.toolExecutions.get(ctx.sessionId) || [];
    const ragSteps = this.ragSteps.get(ctx.sessionId) || [];

    const summary = {
      conversationId: ctx.conversationId,
      sessionId: ctx.sessionId,
      userId: ctx.userId,
      totalSteps: steps.length,
      totalToolExecutions: toolExecutions.length,
      totalRagSteps: ragSteps.length,
      successfulToolExecutions: toolExecutions.filter(t => t.success).length,
      failedToolExecutions: toolExecutions.filter(t => !t.success).length,
      agentsUsed: [...new Set(steps.map(s => s.agent).filter(Boolean))],
      toolsUsed: [...new Set(steps.map(s => s.tool).filter(Boolean))],
      durationMs: Date.now() - ctx.startTime.getTime(),
      finalResult,
      ...finalMetadata
    };

    try {
      const tracingInstance = langfuse.getTracingInstance();
      if (tracingInstance) {
        await langfuse.endTrace(ctx.traceId, {
          event: 'session_end',
          result: finalResult,
          endedAt: new Date().toISOString(),
          ...summary
        });

        console.log(`📊 Conversation trace ended: ${ctx.traceId} (${finalResult})`);
      }
    } catch (error) {
      console.error(`❌ Failed to end conversation trace:`, error);
    }

    // Cleanup
    this.activeContexts.delete(ctx.sessionId);
    this.conversationSteps.delete(ctx.sessionId);
    this.toolExecutions.delete(ctx.sessionId);
    this.ragSteps.delete(ctx.sessionId);
  }

  /**
   * Get active conversation context for a session
   */
  getConversationContext(sessionId: string): ConversationCtx | undefined {
    return this.activeContexts.get(sessionId);
  }

  /**
   * Check if a session has an active conversation trace
   */
  hasActiveTrace(sessionId: string): boolean {
    return this.activeContexts.has(sessionId);
  }

  // Private helper methods

  private getNextStepNumber(sessionId: string): number {
    const steps = this.conversationSteps.get(sessionId) || [];
    return steps.length + 1;
  }

  private addStep(sessionId: string, step: ConversationStep): void {
    const steps = this.conversationSteps.get(sessionId) || [];
    steps.push(step);
    this.conversationSteps.set(sessionId, steps);
  }

  private addToolExecution(sessionId: string, execution: ToolExecution): void {
    const executions = this.toolExecutions.get(sessionId) || [];
    executions.push(execution);
    this.toolExecutions.set(sessionId, executions);
  }

  private addRagStep(sessionId: string, step: RagStep): void {
    const steps = this.ragSteps.get(sessionId) || [];
    steps.push(step);
    this.ragSteps.set(sessionId, steps);
  }

  private updateActivity(sessionId: string): void {
    const ctx = this.activeContexts.get(sessionId);
    if (ctx) {
      ctx.lastActivity = new Date();
    }
  }
}

// Export singleton instance
export const conversationTracer = new ConversationTracer();

// Helper functions for easy integration

/**
 * Start or resume a conversation trace for streaming endpoints
 */
export async function ensureConversationTrace(
  sessionId: string,
  userId?: string,
  existingTraceId?: string,
  metadata?: Record<string, any>
): Promise<ConversationCtx> {
  let ctx = conversationTracer.getConversationContext(sessionId);

  if (!ctx) {
    ctx = await conversationTracer.startConversationTrace(
      sessionId,
      userId,
      existingTraceId,
      metadata
    );
  }

  return ctx;
}

/**
 * Wrapper for Mastra agent streaming with conversation tracing
 */
export async function traceAgentStream(
  ctx: ConversationCtx,
  agentName: string,
  messages: any[],
  options?: any
): Promise<any> {
  // Log the user input first
  const lastMessage = messages[messages.length - 1];
  if (lastMessage?.role === 'user') {
    await conversationTracer.logUserMessage(
      ctx,
      lastMessage.content,
      agentName
    );
  }

  // The actual streaming logic would be handled by the caller
  // This function just sets up the tracing context

  return {
    ctx,
    agentName,
    messages,
    options
  };
}

/**
 * Complete a traced conversation turn
 */
export async function completeTracedTurn(
  ctx: ConversationCtx,
  agentName: string,
  response: string,
  model?: string,
  tokenUsage?: { input?: number; output?: number; total?: number }
): Promise<void> {
  await conversationTracer.logAssistantResponse(
    ctx,
    response,
    agentName,
    model,
    undefined, // tool
    undefined, // prompt
    tokenUsage
  );
}
