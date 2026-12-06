import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryRepos, usdToMicros } from "@mirabo/db";
import { createOrchestrator, PIPELINE } from "../src/orchestrator/orchestrator.js";

const quiet = { warn() {}, error() {}, log() {} };
const brief = { prompt: "A rabbit discovers courage", totalPages: 4 };

/** Runs queue messages in-process, in order, so tests need no Redis. */
async function harness({ handlers, maxAttempts = 3 } = {}) {
  const repos = createMemoryRepos();
  const user = await repos.users.create({ email: "o@example.com", passwordHash: "h" });
  const ws = await repos.workspaces.create({ name: "W", ownerId: user.id });
  const book = await repos.books.create(ws.id, { title: "Milo", brief, limitMicros: usdToMicros(5) });
  await repos.books.setStatus(book.id, "GENERATING");
  const { job } = await repos.jobs.create({ workspaceId: ws.id, bookId: book.id, revision: 1, idempotencyKey: "key-12345678", stages: PIPELINE });

  const queue = [];
  const calls = [];
  const defaults = Object.fromEntries(PIPELINE.map((s) => [s, async () => ({ ok: s })]));
  const wrapped = Object.fromEntries(
    Object.entries({ ...defaults, ...handlers }).map(([stage, fn]) => [stage, async (ctx) => { calls.push(stage); return fn(ctx); }]),
  );
  const orch = createOrchestrator({
    repos, logger: quiet, maxAttempts, random: () => 0,
    enqueue: async (msg) => { queue.push(msg); },
    handlers: wrapped,
  });
  const drain = async (limit = 200) => {
    for (let i = 0; queue.length && i < limit; i++) await orch.runStep(queue.shift().payload);
  };
  return { repos, ws, book, job, orch, queue, calls, drain };
}

test("a job runs every stage in order and leaves the book ready for editing", async () => {
  const h = await harness();
  await h.orch.start(h.job.id);
  await h.drain();
  assert.deepEqual(h.calls, PIPELINE);
  const job = await h.repos.jobs.getById(h.job.id);
  assert.equal(job.state, "SUCCEEDED");
  assert.deepEqual(job.progress, { done: PIPELINE.length, total: PIPELINE.length });
  assert.equal((await h.repos.books.getById(h.book.id)).status, "EDITING");
  assert.ok((await h.repos.steps.listByJob(h.job.id)).every((s) => s.state === "SUCCEEDED"));
});

test("the pipeline never publishes and stops before the human review stage", async () => {
  const h = await harness();
  assert.ok(!PIPELINE.includes("REVIEW"));
  await h.orch.start(h.job.id);
  await h.drain();
  assert.notEqual((await h.repos.books.getById(h.book.id)).status, "PUBLISHED");
});

test("a transient failure retries with backoff, then succeeds", async () => {
  let failures = 1;
  const h = await harness({
    handlers: { MANUSCRIPT: async () => { if (failures-- > 0) throw Object.assign(new Error("429 slow down"), { code: "QUOTA", retryable: true }); return { ok: true }; } },
  });
  await h.orch.start(h.job.id);
  await h.drain();
  assert.equal(h.calls.filter((s) => s === "MANUSCRIPT").length, 2);
  const step = (await h.repos.steps.listByJob(h.job.id)).find((s) => s.stage === "MANUSCRIPT");
  assert.equal(step.attempts, 2);
  assert.equal((await h.repos.jobs.getById(h.job.id)).state, "SUCCEEDED");
});

test("retries are bounded, then the job fails visibly and the book returns to draft", async () => {
  const h = await harness({ handlers: { ASSETS: async () => { throw Object.assign(new Error("timeout"), { retryable: true }); } }, maxAttempts: 3 });
  await h.orch.start(h.job.id);
  await h.drain();
  assert.equal(h.calls.filter((s) => s === "ASSETS").length, 3);
  const job = await h.repos.jobs.getById(h.job.id);
  assert.equal(job.state, "FAILED");
  assert.equal(job.error.stage, "ASSETS");
  assert.equal((await h.repos.books.getById(h.book.id)).status, "DRAFT");
  assert.ok(!h.calls.includes("COMPOSE"), "later stages do not run after a failure");
});

test("errors that need a correction are not retried", async () => {
  const h = await harness({ handlers: { MANUSCRIPT: async () => { throw Object.assign(new Error("bad json"), { code: "INVALID_JSON" }); } } });
  await h.orch.start(h.job.id);
  await h.drain();
  assert.equal(h.calls.filter((s) => s === "MANUSCRIPT").length, 1);
  assert.equal((await h.repos.jobs.getById(h.job.id)).state, "FAILED");
});

test("a result that arrives after the book was edited is discarded (stale)", async () => {
  let h;
  h = await harness({
    handlers: {
      MANUSCRIPT: async ({ book }) => {
        // The founder edits the brief while this step is running.
        await h.repos.books.update(h.ws.id, book.id, { brief: { ...brief, totalPages: 8 } });
        return { ok: "late" };
      },
    },
  });
  await h.orch.start(h.job.id);
  await h.drain();
  const job = await h.repos.jobs.getById(h.job.id);
  assert.equal(job.state, "STALE");
  const step = (await h.repos.steps.listByJob(h.job.id)).find((s) => s.stage === "MANUSCRIPT");
  assert.equal(step.state, "STALE");
  assert.equal(step.output, null, "the late output was not saved");
  assert.ok(!h.calls.includes("ART_BIBLE"));
});

test("cancelling stops the job between steps", async () => {
  let h;
  h = await harness({
    handlers: { BLUEPRINT: async () => { await h.repos.jobs.update(h.job.id, { cancelRequested: true }); return {}; } },
  });
  await h.orch.start(h.job.id);
  await h.drain();
  assert.equal((await h.repos.jobs.getById(h.job.id)).state, "CANCELLED");
  assert.ok(!h.calls.includes("MANUSCRIPT"));
  assert.equal((await h.repos.books.getById(h.book.id)).status, "DRAFT");
});

test("duplicate delivery of a finished step does not repeat the work", async () => {
  const h = await harness();
  await h.orch.start(h.job.id);
  const first = h.queue[0].payload;
  await h.drain();
  const before = h.calls.length;
  await h.orch.runStep(first); // the same message arrives again
  assert.equal(h.calls.length, before);
  assert.equal((await h.repos.jobs.getById(h.job.id)).state, "SUCCEEDED");
});

test("restart recovery resumes an interrupted step and keeps finished ones", async () => {
  const h = await harness();
  await h.orch.start(h.job.id);
  await h.drain(3); // INTERPRET, BLUEPRINT, MANUSCRIPT done
  assert.deepEqual(h.calls, ["INTERPRET", "BLUEPRINT", "MANUSCRIPT"]);
  // The worker dies in the middle of ART_BIBLE: the step is left RUNNING and the queue is lost.
  const next = h.queue.shift();
  const step = await h.repos.steps.get(next.payload.stepId);
  await h.repos.steps.update(step.id, { state: "RUNNING", attempts: 1 });
  h.queue.length = 0;

  const { requeued } = await h.orch.recover();
  assert.equal(requeued, 1);
  await h.drain();
  assert.equal((await h.repos.jobs.getById(h.job.id)).state, "SUCCEEDED");
  assert.equal(h.calls.filter((s) => s === "INTERPRET").length, 1, "finished stages were not repeated");
});

test("recovery gives up on a step that keeps getting interrupted", async () => {
  const h = await harness({ maxAttempts: 2 });
  await h.orch.start(h.job.id);
  const step = await h.repos.steps.get(h.queue[0].payload.stepId);
  await h.repos.steps.update(step.id, { state: "RUNNING", attempts: 2 });
  h.queue.length = 0;
  await h.orch.recover();
  assert.equal((await h.repos.jobs.getById(h.job.id)).state, "FAILED");
});
