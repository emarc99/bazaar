import * as Sentry from "@sentry/nextjs";

const activeAgentSpans = new Map<string, Sentry.Span>();

function classifyAgentError(error: unknown): { type: string; message: string } {
  if (error instanceof Error) {
    const message = error.message || error.name || "agent_error";
    if (error.name === "PriceParseError" || /naive Naira parser rejected/i.test(message)) {
      return { type: "PriceParseError", message };
    }
    if (/429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(message)) {
      return { type: "rate_limit", message };
    }
    if (/503|timeout|HeadersTimeoutError/i.test(message)) {
      return { type: "upstream_timeout", message };
    }
    return { type: error.name || "agent_error", message };
  }
  return { type: "agent_error", message: String(error ?? "Unknown agent error") };
}

function extractSpanError(result: unknown): unknown {
  if (!result || typeof result !== "object") return undefined;
  const r = result as {
    error?: unknown;
    response?: {
      error?: unknown;
      output?: { type?: unknown; error?: unknown };
    };
  };
  if (r.error !== undefined && r.error !== null) return r.error;
  if (r.response?.output?.type === "tool-error") {
    return r.response.output.error ?? new Error("Tool execution failed");
  }
  if (r.response?.error !== undefined && r.response?.error !== null) {
    return r.response.error;
  }
  return undefined;
}

Sentry.init({
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate:
    process.env.NODE_ENV === "development"
      ? 1.0
      : Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? "1.0"),
  release: process.env.SENTRY_RELEASE ?? "bazaar@2.0.0",
  integrations: (defaults) => [
    // Keep back-to-back identical 429 / PriceParseError events visible instead of collapsing them.
    ...defaults.filter(({ name }) => name !== "Dedupe"),
    Sentry.vercelAIIntegration({
      recordInputs: true,
      recordOutputs: true,
      onSpanStart(span, call) {
        const callId = typeof call.event.callId === "string" ? call.event.callId : undefined;
        if (call.type === "generateText") {
          if (typeof call.event.functionId === "string") {
            span.setAttribute("gen_ai.agent.name", call.event.functionId);
          }
          if (callId) {
            activeAgentSpans.set(callId, span);
          }
        }
      },
      onSpanEnd(span, call, result) {
        const callId = typeof call.event.callId === "string" ? call.event.callId : undefined;
        const spanError = extractSpanError(result);
        if (call.type === "generateText") {
          if (callId) {
            activeAgentSpans.delete(callId);
          }
          if (spanError !== undefined) {
            const { type, message } = classifyAgentError(spanError);
            span.setAttribute("agent.error_type", type);
            span.setStatus({ code: 2, message });
            const rootSpan = Sentry.getRootSpan(span);
            if (rootSpan && rootSpan !== span) {
              rootSpan.setAttribute("agent.error_type", type);
              rootSpan.setStatus({ code: 2, message });
            }
          }
          return;
        }

        if (
          (call.type === "languageModelCall" || call.type === "executeTool") &&
          spanError !== undefined
        ) {
          const { type, message } = classifyAgentError(spanError);
          span.setAttribute("agent.error_type", type);
          const agentSpan = callId ? activeAgentSpans.get(callId) : undefined;
          if (agentSpan) {
            agentSpan.setAttribute("agent.error_type", type);
            agentSpan.setStatus({ code: 2, message });
          }
          const rootSpan = Sentry.getRootSpan(agentSpan ?? span);
          if (rootSpan && rootSpan !== span && rootSpan !== agentSpan) {
            rootSpan.setAttribute("agent.error_type", type);
            rootSpan.setStatus({ code: 2, message });
          }
        }
      },
    }),
  ],
});
