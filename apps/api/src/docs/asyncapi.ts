import { FileProcessJobPayloadSchema } from "@health-vitals/contracts";
import { Queues } from "@health-vitals/platform";
import { z } from "zod";

type JsonObject = Record<string, unknown>;

function toAsyncApiSchema(schema: z.ZodType): JsonObject {
  const jsonSchema = z.toJSONSchema(schema, {
    target: "draft-07",
    io: "input",
  }) as JsonObject;
  const { $schema: _unusedSchema, ...rest } = jsonSchema;
  return rest;
}

export function buildAsyncApiDocument(): JsonObject {
  const queueName = Queues.FILE_PROCESSING;
  const dlqName = Queues.FILE_PROCESSING_DLQ;

  return {
    asyncapi: "3.0.0",
    info: {
      title: "Health Vitals Messaging API",
      version: "1.0.0",
      description:
        "AMQP 0-9-1 asynchronous job contracts between apps/api (publisher) and apps/worker (consumer). Payload schemas are generated directly from @health-vitals/contracts Zod definitions using input-mode JSON Schema so N/N+1 additive fields remain backward-compatible.",
    },
    defaultContentType: "application/json",
    servers: {
      production: {
        host: "{cloudamqp_host}",
        pathname: "/{vhost}",
        protocol: "amqps",
        protocolVersion: "0.9.1",
        description:
          "Production managed RabbitMQ broker on CloudAMQP (Little Lemur, us-east-1) using TLS and a default 30s AMQP heartbeat.",
        variables: {
          cloudamqp_host: {
            description: "CloudAMQP broker hostname provisioned for the production instance",
            default: "example.rmq.cloudamqp.com",
          },
          vhost: {
            description: "CloudAMQP virtual host",
            default: "health-vitals",
          },
        },
      },
      local: {
        host: "localhost:5672",
        pathname: "/",
        protocol: "amqp",
        protocolVersion: "0.9.1",
        description:
          "Local Docker Compose RabbitMQ broker (rabbitmq:3-management-alpine, compose.yml).",
      },
    },
    channels: {
      fileProcessing: {
        address: queueName,
        description:
          "Durable work queue decoupling PDF upload confirmation (POST /files/:file_id/upload-complete) from asynchronous PDF parsing and LLM biomarker extraction. Messages carry metadata only (no raw PDF bytes or clinical observations). N/N+1 rollout safety: asserted with { durable: true } only — never pass x-dead-letter-exchange queue arguments, which raise PRECONDITION_FAILED on existing durable queues.",
        messages: {
          fileProcessJob: {
            $ref: "#/components/messages/FileProcessJob",
          },
        },
        bindings: {
          amqp: {
            is: "queue",
            queue: {
              name: queueName,
              durable: true,
              exclusive: false,
              autoDelete: false,
              vhost: "/",
            },
            bindingVersion: "0.3.0",
          },
        },
      },
      fileProcessingDlq: {
        address: dlqName,
        description:
          "Durable dead-letter queue storing poison messages that fail JSON parsing or FileProcessJobPayloadSchema validation in apps/worker. Routed at the application level via publishToDeadLetter before channel.nack(msg, false, false) so the primary file_processing queue never needs x-dead-letter-exchange declaration arguments across N/N+1 deploys. Operators may optionally apply a RabbitMQ broker policy (dead-letter-exchange / dead-letter-routing-key) targeting this queue for broker-initiated dead-lettering without redeclaring file_processing.",
        messages: {
          deadLetterMessage: {
            $ref: "#/components/messages/DeadLetterEnvelope",
          },
        },
        bindings: {
          amqp: {
            is: "queue",
            queue: {
              name: dlqName,
              durable: true,
              exclusive: false,
              autoDelete: false,
              vhost: "/",
            },
            bindingVersion: "0.3.0",
          },
        },
      },
    },
    operations: {
      publishFileProcessJob: {
        action: "send",
        channel: {
          $ref: "#/channels/fileProcessing",
        },
        summary: "Enqueue a clinical PDF lab report for AI extraction",
        description:
          "Published by apps/api after committing files.status = 'QUEUED' in PostgreSQL (post-commit to avoid orphan messages), forwarding the HTTP X-Request-Id as optional correlation_id and active W3C traceparent when present. Republished by apps/worker's periodic recovery sweep (every 120s) for expired PROCESSING leases or orphaned QUEUED rows older than 2 minutes.",
        messages: [
          {
            $ref: "#/channels/fileProcessing/messages/fileProcessJob",
          },
        ],
        bindings: {
          amqp: {
            deliveryMode: 2,
            ack: true,
            bindingVersion: "0.3.0",
          },
        },
      },
      consumeFileProcessJob: {
        action: "receive",
        channel: {
          $ref: "#/channels/fileProcessing",
        },
        summary: "Consume and process a queued clinical PDF extraction job",
        description:
          "Consumed by apps/worker with prefetch = 1 and manual acknowledgements. The consumer validates payloads with FileProcessJobPayloadSchema (default strip behavior for N/N+1 compatibility; invalid JSON/schema messages are published to file_processing.dlq—falling back to a structured error log if DLQ publish fails—and then nack'd without requeue), binds optional correlation_id alongside fileId and attemptId in structured Pino logs, locks the files row with SELECT ... FOR UPDATE, acquires a 180s lease (renewed every 60s, max 3 attempts), extracts PDF text + LLM observations, and acks on completion or superseded lease.",
        messages: [
          {
            $ref: "#/channels/fileProcessing/messages/fileProcessJob",
          },
        ],
        bindings: {
          amqp: {
            ack: true,
            bindingVersion: "0.3.0",
          },
        },
      },
      publishDeadLetter: {
        action: "send",
        channel: {
          $ref: "#/channels/fileProcessingDlq",
        },
        summary: "Route a malformed or schema-invalid job payload to the DLQ",
        description:
          "Published persistently by apps/worker via publishToDeadLetter whenever a consumed message fails JSON parsing or FileProcessJobPayloadSchema validation, immediately before calling channel.nack(msg, false, false). Avoids modifying file_processing queue arguments while preserving poison payloads for inspection and replay.",
        messages: [
          {
            $ref: "#/channels/fileProcessingDlq/messages/deadLetterMessage",
          },
        ],
        bindings: {
          amqp: {
            deliveryMode: 2,
            ack: true,
            bindingVersion: "0.3.0",
          },
        },
      },
    },
    components: {
      messages: {
        FileProcessJob: {
          name: "FileProcessJob",
          title: "File Processing Job",
          summary:
            "Metadata payload referencing an uploaded clinical lab report PDF in object storage",
          contentType: "application/json",
          payload: {
            $ref: "#/components/schemas/FileProcessJobPayload",
          },
          bindings: {
            amqp: {
              contentEncoding: "utf-8",
              messageType: "FileProcessJob",
              bindingVersion: "0.3.0",
            },
          },
          examples: [
            {
              name: "UploadedLabReport",
              summary: "Job enqueued immediately after direct presigned PDF upload confirmation",
              payload: {
                file_id: "550e8400-e29b-41d4-a716-446655440000",
                object_key:
                  "123e4567-e89b-12d3-a456-426614174000/550e8400-e29b-41d4-a716-446655440000.pdf",
                user_id: "123e4567-e89b-12d3-a456-426614174000",
                enqueued_at: "2026-12-11T18:00:00.000Z",
                correlation_id: "7b8f5c20-4a1d-4e92-9f3a-0b1c2d3e4f5a",
                traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01",
              },
            },
          ],
        },
        DeadLetterEnvelope: {
          name: "DeadLetterEnvelope",
          title: "Dead-Letter Envelope",
          summary: "Diagnostic envelope wrapping a malformed or schema-invalid queue message",
          contentType: "application/json",
          payload: {
            $ref: "#/components/schemas/DeadLetterEnvelope",
          },
          bindings: {
            amqp: {
              contentEncoding: "utf-8",
              messageType: "DeadLetterEnvelope",
              bindingVersion: "0.3.0",
            },
          },
          examples: [
            {
              name: "InvalidSchemaMessage",
              summary: "Message rejected after failing FileProcessJobPayloadSchema validation",
              payload: {
                original_queue: queueName,
                reason: "invalid_schema",
                failed_at: "2026-12-30T00:00:00.000Z",
                issues: [{ path: "file_id", message: "Invalid UUID" }],
                raw_body: '{"file_id":"not-a-uuid"}',
                correlation_id: "7b8f5c20-4a1d-4e92-9f3a-0b1c2d3e4f5a",
              },
            },
          ],
        },
      },
      schemas: {
        FileProcessJobPayload: toAsyncApiSchema(FileProcessJobPayloadSchema),
        DeadLetterEnvelope: {
          type: "object",
          required: ["original_queue", "reason", "failed_at", "raw_body"],
          properties: {
            original_queue: {
              type: "string",
              description: "Source queue name from which the rejected message was consumed",
            },
            reason: {
              type: "string",
              enum: ["invalid_json", "invalid_schema"],
              description: "Classification of the rejection reason",
            },
            failed_at: {
              type: "string",
              format: "date-time",
              description: "ISO-8601 timestamp when the message was routed to the DLQ",
            },
            issues: {
              type: "array",
              description: "Zod validation issues when reason is invalid_schema",
              items: {
                type: "object",
                required: ["path", "message"],
                properties: {
                  path: { type: "string" },
                  message: { type: "string" },
                },
              },
            },
            raw_body: {
              type: "string",
              description: "Original UTF-8 message body captured verbatim for inspection",
            },
            correlation_id: {
              type: "string",
              description: "Optional correlation ID extracted from the rejected JSON payload",
            },
          },
        },
      },
    },
  };
}
