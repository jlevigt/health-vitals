import { describe, expect, it } from "bun:test";
import { FileProcessJobPayloadSchema } from "@health-vitals/contracts";
import { Queues } from "@health-vitals/platform";
import express from "express";
import request from "supertest";
import { buildAsyncApiDocument } from "./asyncapi.ts";
import { docsRouter } from "./routes.ts";

function createDocsTestApp() {
  const app = express();
  app.use("/", docsRouter);
  return app;
}

describe("AsyncAPI 3.0 Messaging Docs", () => {
  const app = createDocsTestApp();

  it("serves a valid AsyncAPI 3.0.0 JSON specification at GET /asyncapi.json", async () => {
    const res = await request(app).get("/asyncapi.json");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.headers["cache-control"]).toBe("public, max-age=300");
    expect(res.body.asyncapi).toBe("3.0.0");
    expect(res.body.info.title).toBe("Health Vitals Messaging API");
    expect(res.body.defaultContentType).toBe("application/json");
    expect(res.body.servers.production.protocol).toBe("amqps");
    expect(res.body.servers.local.protocol).toBe("amqp");
  });

  it("documents the durable file_processing channel and AMQP 0-9-1 send/receive operations", () => {
    const doc = buildAsyncApiDocument() as {
      channels: {
        fileProcessing: {
          address: string;
          bindings: {
            amqp: {
              is: string;
              queue: { name: string; durable: boolean };
              bindingVersion: string;
            };
          };
        };
      };
      operations: {
        publishFileProcessJob: {
          action: string;
          channel: { $ref: string };
          bindings: { amqp: { deliveryMode: number; ack: boolean } };
        };
        consumeFileProcessJob: {
          action: string;
          channel: { $ref: string };
          bindings: { amqp: { ack: boolean } };
        };
      };
    };

    expect(doc.channels.fileProcessing.address).toBe(Queues.FILE_PROCESSING);
    expect(doc.channels.fileProcessing.bindings.amqp.is).toBe("queue");
    expect(doc.channels.fileProcessing.bindings.amqp.queue.name).toBe(Queues.FILE_PROCESSING);
    expect(doc.channels.fileProcessing.bindings.amqp.queue.durable).toBe(true);
    expect(doc.channels.fileProcessing.bindings.amqp.bindingVersion).toBe("0.3.0");

    expect(doc.operations.publishFileProcessJob.action).toBe("send");
    expect(doc.operations.publishFileProcessJob.channel.$ref).toBe("#/channels/fileProcessing");
    expect(doc.operations.publishFileProcessJob.bindings.amqp.deliveryMode).toBe(2);

    expect(doc.operations.consumeFileProcessJob.action).toBe("receive");
    expect(doc.operations.consumeFileProcessJob.channel.$ref).toBe("#/channels/fileProcessing");
    expect(doc.operations.consumeFileProcessJob.bindings.amqp.ack).toBe(true);
  });

  it("generates FileProcessJobPayload schema from @health-vitals/contracts with N/N+1 compatibility", () => {
    const doc = buildAsyncApiDocument() as {
      components: {
        messages: {
          FileProcessJob: {
            contentType: string;
            payload: { $ref: string };
            examples: Array<{ payload: unknown }>;
          };
        };
        schemas: {
          FileProcessJobPayload: {
            $schema?: string;
            type: string;
            properties: Record<
              string,
              {
                type: string;
                format?: string;
                minLength?: number;
                maxLength?: number;
                pattern?: string;
              }
            >;
            required: string[];
            additionalProperties?: boolean;
          };
        };
      };
    };

    const message = doc.components.messages.FileProcessJob;
    expect(message.contentType).toBe("application/json");
    expect(message.payload.$ref).toBe("#/components/schemas/FileProcessJobPayload");

    const schema = doc.components.schemas.FileProcessJobPayload;
    expect(schema.$schema).toBeUndefined();
    expect(schema.type).toBe("object");
    expect(schema.required).toEqual(["file_id", "object_key", "user_id", "enqueued_at"]);
    expect(schema.properties.file_id?.format).toBe("uuid");
    expect(schema.properties.user_id?.format).toBe("uuid");
    expect(schema.properties.correlation_id).toMatchObject({
      type: "string",
      minLength: 1,
      maxLength: 128,
      pattern: "^[A-Za-z0-9._-]+$",
    });
    expect(schema.properties.traceparent).toMatchObject({
      type: "string",
      minLength: 1,
      maxLength: 128,
    });
    // Input-mode schema omits additionalProperties: false so older workers tolerate additive N+1 fields
    expect(schema.additionalProperties).toBeUndefined();

    // Verify documented example payload validates against the live Zod contract
    expect(message.examples.length).toBeGreaterThan(0);
    for (const example of message.examples) {
      const parsed = FileProcessJobPayloadSchema.safeParse(example.payload);
      expect(parsed.success).toBe(true);
    }

    // Verify older v1 payload without correlation_id remains valid
    expect(
      FileProcessJobPayloadSchema.safeParse({
        file_id: "550e8400-e29b-41d4-a716-446655440000",
        object_key: "123e4567-e89b-12d3-a456-426614174000/550e8400-e29b-41d4-a716-446655440000.pdf",
        user_id: "123e4567-e89b-12d3-a456-426614174000",
        enqueued_at: "2026-12-11T18:00:00.000Z",
      }).success,
    ).toBe(true);
  });

  it("does not leak environment secrets or broker credentials in /asyncapi.json", async () => {
    const res = await request(app).get("/asyncapi.json");
    const serialized = JSON.stringify(res.body);

    expect(serialized).not.toContain("DATABASE_URL");
    expect(serialized).not.toContain("SECRET_JWT_KEY");
    expect(serialized).not.toContain("GEMINI_API_KEY");
    expect(serialized).not.toContain("RESEND_API_KEY");
    expect(serialized).not.toContain("STORAGE_SECRET_KEY");
    expect(serialized).not.toContain("RABBITMQ_URL");
    expect(serialized).not.toContain("amqp://local");
    expect(serialized).not.toContain("guest:guest");
  });

  it("documents the N/N+1 safe file_processing.dlq channel, operation, and DeadLetterEnvelope schema", () => {
    const doc = buildAsyncApiDocument() as {
      channels: {
        fileProcessing: {
          description: string;
          bindings: { amqp: { queue: Record<string, unknown> } };
        };
        fileProcessingDlq: {
          address: string;
          description: string;
          bindings: {
            amqp: {
              is: string;
              queue: { name: string; durable: boolean };
              bindingVersion: string;
            };
          };
        };
      };
      operations: {
        publishDeadLetter: {
          action: string;
          channel: { $ref: string };
          bindings: { amqp: { deliveryMode: number; ack: boolean } };
        };
      };
      components: {
        messages: {
          DeadLetterEnvelope: {
            contentType: string;
            payload: { $ref: string };
            examples: Array<{ payload: Record<string, unknown> }>;
          };
        };
        schemas: {
          DeadLetterEnvelope: {
            type: string;
            required: string[];
            properties: Record<string, unknown>;
          };
        };
      };
    };

    // Primary queue binding must NOT declare x-dead-letter-exchange arguments
    expect(doc.channels.fileProcessing.bindings.amqp.queue).not.toHaveProperty("arguments");
    expect(doc.channels.fileProcessing.description).toContain("PRECONDITION_FAILED");

    expect(doc.channels.fileProcessingDlq.address).toBe(Queues.FILE_PROCESSING_DLQ);
    expect(doc.channels.fileProcessingDlq.bindings.amqp.is).toBe("queue");
    expect(doc.channels.fileProcessingDlq.bindings.amqp.queue.name).toBe(
      Queues.FILE_PROCESSING_DLQ,
    );
    expect(doc.channels.fileProcessingDlq.bindings.amqp.queue.durable).toBe(true);
    expect(doc.channels.fileProcessingDlq.description).toContain("policy");

    expect(doc.operations.publishDeadLetter.action).toBe("send");
    expect(doc.operations.publishDeadLetter.channel.$ref).toBe("#/channels/fileProcessingDlq");
    expect(doc.operations.publishDeadLetter.bindings.amqp.deliveryMode).toBe(2);

    const dlqMessage = doc.components.messages.DeadLetterEnvelope;
    expect(dlqMessage.contentType).toBe("application/json");
    expect(dlqMessage.payload.$ref).toBe("#/components/schemas/DeadLetterEnvelope");
    expect(dlqMessage.examples[0]?.payload.original_queue).toBe(Queues.FILE_PROCESSING);

    const dlqSchema = doc.components.schemas.DeadLetterEnvelope;
    expect(dlqSchema.type).toBe("object");
    expect(dlqSchema.required).toEqual(["original_queue", "reason", "failed_at", "raw_body"]);
    expect(dlqSchema.properties).toHaveProperty("issues");
    expect(dlqSchema.properties).toHaveProperty("correlation_id");
  });
});
