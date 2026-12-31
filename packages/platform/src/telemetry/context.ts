/**
 * W3C Trace Context propagation helpers and safe span execution utilities.
 *
 * Works seamlessly in dormant mode (when OTel SDK is not initialized) as
 * zero-overhead pass-throughs returning undefined / empty objects.
 */

import {
  type Attributes,
  context,
  propagation,
  type Span,
  type SpanKind,
  SpanStatusCode,
  type Tracer,
  trace,
} from "@opentelemetry/api";

const ZERO_TRACE_ID = "00000000000000000000000000000000";
const ZERO_SPAN_ID = "0000000000000000";

export interface ActiveTraceFields {
  trace_id?: string;
  span_id?: string;
}

/**
 * Extract active `trace_id` and `span_id` for Pino log correlation.
 * Returns an empty object when no valid span is active.
 */
export function getActiveTraceFields(): ActiveTraceFields {
  const spanContext = trace.getActiveSpan()?.spanContext();
  if (
    !spanContext ||
    spanContext.traceId === ZERO_TRACE_ID ||
    spanContext.spanId === ZERO_SPAN_ID
  ) {
    return {};
  }
  return {
    trace_id: spanContext.traceId,
    span_id: spanContext.spanId,
  };
}

/**
 * Inject the active W3C `traceparent` header value for async propagation
 * across RabbitMQ jobs (returns `undefined` when dormant or no span is active).
 */
export function injectTraceparent(): string | undefined {
  const carrier: Record<string, string> = {};
  propagation.inject(context.active(), carrier);
  const candidate = carrier.traceparent;
  return typeof candidate === "string" && candidate.length > 0 ? candidate : undefined;
}

/**
 * Extract an upstream W3C `traceparent` header (from HTTP or RabbitMQ payload)
 * and execute `fn` inside the restored trace context.
 */
export function withExtractedTraceparent<T>(traceparent: string | undefined, fn: () => T): T {
  if (!traceparent || traceparent.trim().length === 0) {
    return fn();
  }
  const carrier: Record<string, string> = { traceparent: traceparent.trim() };
  const extracted = propagation.extract(context.active(), carrier);
  return context.with(extracted, fn);
}

export interface WithSpanOptions {
  kind?: SpanKind;
  attributes?: Attributes;
}

/**
 * Run an async function inside an active OpenTelemetry span, recording any
 * thrown error and always closing the span cleanly.
 */
export async function withSpan<T>(
  tracer: Tracer,
  name: string,
  fn: (span: Span) => Promise<T>,
  options?: WithSpanOptions,
): Promise<T> {
  return tracer.startActiveSpan(
    name,
    {
      kind: options?.kind,
      attributes: options?.attributes,
    },
    async (span) => {
      try {
        const result = await fn(span);
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (error: unknown) {
        span.recordException(error instanceof Error ? error : String(error));
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: error instanceof Error ? error.message : String(error),
        });
        throw error;
      } finally {
        span.end();
      }
    },
  );
}
