// Langfuse trace manager for single trace per conversation
import { langfuse } from "./langfuse";
import type { SessionContext } from "./session-middleware";

type StartTraceInput = {
  name?: string;        // optional display name
  release?: string;     // your app version
  metadata?: Record<string, any>;
};

export class TraceManager {
  private started = false;

  constructor(private ctx: SessionContext) {}

  /** idempotent, safe to call multiple times */
  startTrace(init?: StartTraceInput) {
    if (this.started || !langfuse) return;

    const { traceId, userId, sessionId, conversationId, browserId, ipHash } = this.ctx;

    langfuse.trace({
      id: traceId,
      name: init?.name || "conversation",
      userId: userId || `anon:${browserId}`,
      release: init?.release,
      metadata: {
        sessionId,
        conversationId,
        browserId,
        ipHash,
        ...init?.metadata
      },
      tags: ["mastra", "chat", "v5"]
    });

    this.started = true;
  }

  /** close the trace when the conversation is done */
  async endTrace() {
    if (!langfuse) return;
    // Langfuse traces don't have explicit endTime, just update metadata
    langfuse.trace({
      id: this.ctx.traceId,
      metadata: { conversationEnded: new Date().toISOString() }
    });

    // Critical: Force flush traces in serverless environment
    try {
      await langfuse.flushAsync();
      console.log(`🔄 Langfuse traces flushed for conversation: ${this.ctx.traceId}`);
    } catch (error) {
      console.error(`❌ Failed to flush Langfuse traces:`, error);
    }
  }

  /** create a child span, e.g. for an agent run or tool call */
  span(input: {
    name: string;
    metadata?: Record<string, any>;
  }) {
    if (!langfuse) return null;
    const { traceId } = this.ctx;
    return langfuse.span({
      traceId,
      name: input.name,
      metadata: input.metadata
    });
  }

  /** log a model generation with prompt plus output */
  generation(input: {
    name: string;
    model: string;
    prompt: string | object;
    output?: string | object;
    usage?: { input: number; output: number } | undefined;
    metadata?: Record<string, any>;
  }) {
    if (!langfuse) return null;
    const { traceId } = this.ctx;
    return langfuse.generation({
      traceId,
      name: input.name,
      model: input.model,
      input: typeof input.prompt === 'string' ? input.prompt : JSON.stringify(input.prompt),
      output: input.output ? (typeof input.output === 'string' ? input.output : JSON.stringify(input.output)) : undefined,
      usage: input.usage,
      metadata: input.metadata
    });
  }

  /** arbitrary events like guardrail decisions, retries, warnings */
  event(input: {
    name: string;
    level?: "DEBUG" | "DEFAULT" | "WARNING" | "ERROR";
    data?: any
  }) {
    if (!langfuse) return null;
    const { traceId } = this.ctx;

    // Map our levels to Langfuse levels
    const levelMap: Record<string, "DEBUG" | "DEFAULT" | "WARNING" | "ERROR"> = {
      "DEBUG": "DEBUG",
      "INFO": "DEFAULT",
      "WARN": "WARNING",
      "WARNING": "WARNING",
      "ERROR": "ERROR"
    };

    return langfuse.event({
      traceId,
      name: input.name,
      level: levelMap[input.level || "INFO"] || "DEFAULT",
      input: input.data
    });
  }
}
