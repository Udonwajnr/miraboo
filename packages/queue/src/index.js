import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";

/** One queue per kind of work, so a slow image stage never blocks planning. */
export const QUEUES = {
  orchestrator: "orchestrator",
  planning: "planning",
  manuscript: "manuscript",
  artwork: "artwork",
  composition: "composition",
  preflight: "preflight",
  pdf: "pdf",
};

export const STAGE_QUEUE = {
  INTERPRET: QUEUES.planning,
  BLUEPRINT: QUEUES.planning,
  MANUSCRIPT: QUEUES.manuscript,
  ART_BIBLE: QUEUES.artwork,
  ASSETS: QUEUES.artwork,
  COMPOSE: QUEUES.composition,
  PREFLIGHT: QUEUES.preflight,
  DRAFT_PDF: QUEUES.pdf,
  PRINT_PDF: QUEUES.pdf,
};

export const createConnection = (redisUrl) =>
  new IORedis(redisUrl, { maxRetriesPerRequest: null });

/**
 * Producer side. Payloads carry ids only (bookId, revision, stepId), never whole documents.
 * jobKey makes enqueueing idempotent: adding the same key twice queues one job.
 */
export function createQueueClient(redisUrl, { prefix = "mirabo" } = {}) {
  const connection = createConnection(redisUrl);
  const queues = new Map();
  const get = (name) => {
    if (!queues.has(name)) {
      queues.set(
        name,
        new Queue(name, {
          connection,
          prefix,
          defaultJobOptions: { removeOnComplete: 1000, removeOnFail: 5000 },
        }),
      );
    }
    return queues.get(name);
  };
  return {
    async enqueue({ queue, jobKey, payload, delayMs = 0 }) {
      await get(queue).add(queue, payload, { jobId: jobKey, delay: delayMs });
    },
    async ping() {
      try {
        const reply = await connection.ping();
        return { ok: reply === "PONG" };
      } catch (err) {
        return { ok: false, detail: err.message };
      }
    },
    async close() {
      await Promise.all([...queues.values()].map((q) => q.close()));
      await connection.quit().catch(() => {});
    },
  };
}

/** Consumer side. The processor receives the job payload. */
export function createStageWorker(
  redisUrl,
  queueName,
  processor,
  { prefix = "mirabo", concurrency = 2 } = {},
) {
  const connection = createConnection(redisUrl);
  const worker = new Worker(queueName, async (job) => processor(job.data), {
    connection,
    prefix,
    concurrency,
  });
  return {
    worker,
    async close() {
      await worker.close();
      await connection.quit().catch(() => {});
    },
  };
}
