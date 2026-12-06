import { QUEUES, createStageWorker } from "@mirabo/queue";

/**
 * One worker per queue. The orchestrator queue decides what is next; the stage queues
 * run the actual work. Every worker survives a bad job: errors are handled inside
 * runStep, and anything unexpected is logged rather than crashing the process.
 */
export function startWorkers({ redisUrl, orchestrator, logger = console, prefix = "mirabo" }) {
  const safe = (fn, label) => async (payload) => {
    try {
      await fn(payload);
    } catch (err) {
      logger.error?.(`${label} failed: ${err?.message ?? err}`);
      throw err; // BullMQ records the failure
    }
  };

  const workers = [
    createStageWorker(redisUrl, QUEUES.orchestrator, safe((p) => orchestrator.advance(p.jobId), "orchestrator"), { prefix, concurrency: 4 }),
  ];
  for (const name of [QUEUES.planning, QUEUES.manuscript, QUEUES.artwork, QUEUES.composition, QUEUES.preflight, QUEUES.pdf]) {
    workers.push(createStageWorker(redisUrl, name, safe((p) => orchestrator.runStep(p), name), { prefix, concurrency: 2 }));
  }
  return {
    async close() {
      await Promise.all(workers.map((w) => w.close()));
    },
  };
}
