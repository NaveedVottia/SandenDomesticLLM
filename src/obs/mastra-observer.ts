// Mastra v5 integration with Langfuse tracing
import { langfuse } from "./langfuse";
import type { TraceManager } from "./trace-manager";

export type RunArgs = {
  input: {
    userMessage: string;
    conversationId: string;
  };
  memory?: Record<string, any>;
};

export type AgentRunFn = (args: RunArgs) => Promise<{
  output: string;
  model?: string;
  tokenUsage?: { input: number; output: number };
  toolCalls?: Array<{ name: string; args: any; result?: any; error?: any }>;
}>;

/** Wraps an agent with tracing. */
export function withTracing(
  tm: TraceManager,
  agentName: string,
  run: AgentRunFn
): AgentRunFn {
  return async (args: RunArgs) => {
    if (!langfuse) {
      // Langfuse disabled - just run the agent without tracing
      console.log(`⚠️ Langfuse tracing disabled - running ${agentName} without observability`);
      return await run(args);
    }

    tm.startTrace({
      name: "conversation",
      metadata: {
        agent: agentName,
        turnStartedAt: Date.now()
      }
    });

    const agentSpan = tm.span({
      name: `agent:${agentName}`,
      metadata: {
        input: args.input,
        memoryKeys: Object.keys(args.memory || {})
      }
    });

    try {
      const result = await run(args);

      // record the main model generation
      tm.generation({
        name: `gen:${agentName}`,
        model: result.model || "unknown",
        prompt: {
          user: args.input.userMessage,
          memory: args.memory
        },
        output: result.output,
        usage: result.tokenUsage
      });

      // record tool calls if any
      for (const tc of result.toolCalls || []) {
        const span = tm.span({
          name: `tool:${tc.name}`,
          metadata: { args: tc.args }
        });

        if (tc.error) {
          tm.event({
            name: `tool:${tc.name}:error`,
            level: "ERROR",
            data: { error: tc.error }
          });
        } else {
          tm.event({
            name: `tool:${tc.name}:result`,
            level: "DEFAULT",
            data: tc.result
          });
        }

        // Span updates are handled automatically
      }

      // Agent span updates are handled automatically

      return result;
    } catch (err: any) {
      tm.event({
        name: `agent:${agentName}:error`,
        level: "ERROR",
        data: {
          message: err?.message,
          stack: err?.stack
        }
      });

      // Span updates are handled automatically

      throw err;
    }
  };
}
