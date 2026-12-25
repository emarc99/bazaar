import * as Sentry from "@sentry/nextjs";

export interface BoundedSpanMap<V> {
  set(key: string, value: V, now?: number): void;
  get(key: string, now?: number): V | undefined;
  delete(key: string): boolean;
  readonly size: number;
}

export function createBoundedSpanMap<V>(
  maxEntries = 256,
  ttlMs = 10 * 60 * 1000
): BoundedSpanMap<V> {
  const store = new Map<string, { value: V; expiresAt: number }>();

  function pruneExpired(now: number) {
    for (const [k, entry] of store) {
      if (entry.expiresAt <= now) {
        store.delete(k);
      }
    }
  }

  return {
    set(key: string, value: V, now = Date.now()) {
      pruneExpired(now);
      if (store.has(key)) {
        store.delete(key);
      } else if (store.size >= maxEntries) {
        const oldestKey = store.keys().next().value;
        if (oldestKey !== undefined) {
          store.delete(oldestKey);
        }
      }
      store.set(key, { value, expiresAt: now + ttlMs });
    },
    get(key: string, now = Date.now()) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= now) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    delete(key: string) {
      return store.delete(key);
    },
    get size() {
      return store.size;
    },
  };
}

export function classifyAgentError(error: unknown): { type: string; message: string } {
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

export function extractSpanError(result: unknown): unknown {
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

export function createBazaarVercelAiHooks(opts?: {
  onObservedHook?: (info: {
    type: string;
    span: Sentry.Span;
    rawResultError: unknown;
    unwrappedError: unknown;
  }) => void;
}): NonNullable<Parameters<typeof Sentry.vercelAIIntegration>[0]> {
  const activeAgentSpans = createBoundedSpanMap<Sentry.Span>(256, 10 * 60 * 1000);

  return {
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
      opts?.onObservedHook?.({
        type: call.type,
        span,
        rawResultError: (result as { error?: unknown } | undefined)?.error,
        unwrappedError: spanError,
      });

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
        // Record the recovered tool/model error type on the HTTP root span for filtering,
        // without flipping a recovered HTTP 200 transaction to status: error.
        const rootSpan = Sentry.getRootSpan(agentSpan ?? span);
        if (rootSpan && rootSpan !== span && rootSpan !== agentSpan) {
          rootSpan.setAttribute("agent.recovered_tool_error_type", type);
        }
      }
    },
  };
}
