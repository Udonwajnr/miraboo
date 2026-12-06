import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryRepos, usdToMicros } from "@mirabo/db";
import { createQueueClient } from "@mirabo/queue";
import { createOrchestrator, PIPELINE } from "../src/orchestrator/orchestrator.js";
import { createMockHandlers } from "../src/processors/mock.js";
import { startWorkers } from "../src/queues/workers.js";

// Opt-in: needs a real Redis. Example: REDIS_URL_TEST=redis://localhost:6379 npm test
const url = process.env.REDIS_URL_TEST;

test("a job runs through real BullMQ queues and adding the same key twice queues once", { skip: !url && "set REDIS_URL_TEST to run" }, async () => {
  const prefix = `mirabo-test-${Date.now()}`;
  const repos = createMemoryRepos();
  const user = await repos.users.create({ email: "o@example.com", passwordHash: "h" });
  const ws = await repos.workspaces.create({ name: "W", ownerId: user.id });
  const book = await repos.books.create(ws.id, { title: "Milo", brief: { prompt: "x", totalPages: 4 }, limitMicros: usdToMicros(5) });
  await repos.books.setStatus(book.id, "GENERATING");
  const { job } = await repos.jobs.create({ workspaceId: ws.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", stages: PIPELINE });

  const client = createQueueClient(url, { prefix });
  const orchestrator = createOrchestrator({
    repos, logger: { warn() {}, error() {}, log() {} },
    enqueue: (m) => client.enqueue(m),
    handlers: createMockHandlers({ delayMs: 0 }),
  });
  const workers = startWorkers({ redisUrl: url, orchestrator, prefix, logger: { error() {} } });
  try {
    assert.equal((await client.ping()).ok, true);
    await client.enqueue({ queue: "orchestrator", jobKey: `start-${job.id}`, payload: { jobId: job.id } });
    await client.enqueue({ queue: "orchestrator", jobKey: `start-${job.id}`, payload: { jobId: job.id } }); // duplicate

    const deadline = Date.now() + 15_000;
    let state;
    while (Date.now() < deadline) {
      state = (await repos.jobs.getById(job.id)).state;
      if (["SUCCEEDED", "FAILED"].includes(state)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(state, "SUCCEEDED");
    assert.equal((await repos.books.getById(book.id)).status, "EDITING");
    const steps = await repos.steps.listByJob(job.id);
    assert.ok(steps.every((s) => s.state === "SUCCEEDED" && s.attempts === 1), "each stage ran exactly once");
  } finally {
    await workers.close();
    await client.close();
  }
});
