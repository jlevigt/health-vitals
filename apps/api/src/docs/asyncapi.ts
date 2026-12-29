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
          "Durable work queue decoupling PDF upload confirmation (POST /files/:file_id/upload-complete) from asynchronous PDF parsing and LLM biomarker extraction. Messages carry metadata only (no raw PDF bytes or clinical observations).",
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
    },
    operations: {
      publishFileProcessJob: {
        action: "send",
        channel: {
          $ref: "#/channels/fileProcessing",
        },
        summary: "Enqueue a clinical PDF lab report for AI extraction",
        description:
          "Published by apps/api after committing files.status = 'QUEUED' in PostgreSQL (post-commit to avoid orphan messages), forwarding the HTTP X-Request-Id as optional correlation_id when present. Republished by apps/worker's periodic recovery sweep (every 120s) for expired PROCESSING leases or orphaned QUEUED rows older than 2 minutes.",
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
          "Consumed by apps/worker with prefetch = 1 and manual acknowledgements. The consumer validates payloads with FileProcessJobPayloadSchema (default strip behavior for N/N+1 compatibility; invalid JSON/schema messages are nack'd without requeue), binds optional correlation_id alongside fileId and attemptId in structured Pino logs, locks the files row with SELECT ... FOR UPDATE, acquires a 180s lease (renewed every 60s, max 3 attempts), extracts PDF text + LLM observations, and acks on completion or superseded lease.",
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
              },
            },
          ],
        },
      },
      schemas: {
        FileProcessJobPayload: toAsyncApiSchema(FileProcessJobPayloadSchema),
      },
    },
  };
}
