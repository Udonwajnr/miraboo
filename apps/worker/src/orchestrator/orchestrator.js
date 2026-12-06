import { AUTO_STAGES } from "@mirabo/contracts";
import { QUEUES, STAGE_QUEUE } from "@mirabo/queue";

/** Stages the machine runs by itself. REVIEW is a human step, so the pipeline stops before it. */
export const PIPELINE = AUTO_STAGES;

const TERMINAL_JOB = new Set(["SUCCEEDED", "FAILED", "CANCELLED", "STALE"]);

/**
 * The orchestrator keeps every stage dependency in the database (so it survives a restart)
 * and uses the queue only to deliver work.
 *
 * Rules it enforces:
 *  - A step that already succeeded is never run again (reuse completed output).
 *  - A result is applied only if the book is still on the revision the job started with.
 *  - Transient failures retry with jittered, bounded backoff; others fail visibly.
 *  - Cancellation is cooperative: it takes effect between steps.
 */
export function createOrchestrator({ repos, enqueue, handlers, logger = console, maxAttempts = 3, random = Math.random }) {
  const backoffMs = (attempt) => Math.round(Math.min(30_000, 500 * 2 ** attempt) * (0.5 + random() / 2));

  const schedule = (job, step, delayMs = 0) =>
    enqueue({
      queue: STAGE_QUEUE[step.stage],
      // BullMQ rejects ":" in custom ids, so the attempt number is joined with "-".
      jobKey: `${step.id}-${step.attempts}`,
      payload: { jobId: job.id, stepId: step.id, bookId: job.bookId, revision: job.revision, stage: step.stage },
      delayMs,
    });

  async function finishJob(job, state, extra = {}) {
    // Give back the money held for this job. Real spending was already recorded per paid call.
    const fresh = await repos.jobs.getById(job.id);
    if (fresh?.reservedMicros > 0) await repos.books.settle(job.bookId, fresh.reservedMicros, 0);
    await repos.jobs.update(job.id, { state, finishedAt: new Date(), reservedMicros: 0, ...extra });
  }

  /** Decide what runs next for a job. Safe to call any number of times. */
  async function advance(jobId) {
    const job = await repos.jobs.getById(jobId);
    if (!job || TERMINAL_JOB.has(job.state)) return;

    if (job.cancelRequested) {
      await finishJob(job, "CANCELLED");
      await repos.books.setStatus(job.bookId, job.kind === "rebuild" ? "EDITING" : "DRAFT");
      return;
    }
    const book = await repos.books.getById(job.bookId);
    if (!book || book.currentRevision !== job.revision) {
      await finishJob(job, "STALE", { error: { code: "STALE", message: "The book changed after this job started." } });
      return;
    }

    const steps = await repos.steps.listByJob(job.id);
    const done = new Set(steps.filter((s) => s.state === "SUCCEEDED").map((s) => s.stage));
    const next = job.stages.find((stage) => !done.has(stage));

    if (!next) {
      await repos.jobs.update(job.id, { progress: { done: job.stages.length, total: job.stages.length }, stage: null });
      await finishJob(job, "SUCCEEDED");
      // A planning-only job leaves the book as a draft awaiting approval; a full run is ready to edit.
      await repos.books.setStatus(job.bookId, job.kind === "outline" ? "DRAFT" : "EDITING");
      return;
    }

    const step = await repos.steps.getOrCreate({ jobId: job.id, workspaceId: job.workspaceId, bookId: job.bookId, revision: job.revision, stage: next });
    await repos.jobs.update(job.id, { state: "RUNNING", stage: next, progress: { done: done.size, total: job.stages.length } });
    await schedule(job, step);
  }

  /** Run one step. This is what a stage worker calls for each queue message. */
  async function runStep({ jobId, stepId }) {
    const job = await repos.jobs.getById(jobId);
    const step = await repos.steps.get(stepId);
    if (!job || !step || TERMINAL_JOB.has(job.state)) return;
    if (step.state === "SUCCEEDED") return advance(jobId); // duplicate delivery: do not repeat paid work
    if (job.cancelRequested) return advance(jobId);

    const book = await repos.books.getById(job.bookId);
    if (!book || book.currentRevision !== job.revision) return advance(jobId); // marks the job STALE

    const attempts = step.attempts + 1;
    await repos.steps.update(step.id, { state: "RUNNING", attempts, startedAt: new Date(), error: null });

    let output;
    try {
      output = await handlers[step.stage]({ job, book, step: { ...step, attempts }, repos });
    } catch (err) {
      const retryable = err?.retryable !== false && err?.code !== "SAFETY" && err?.code !== "INVALID_JSON";
      const info = { code: err?.code ?? "ERROR", message: String(err?.message ?? err).slice(0, 500) };
      if (retryable && attempts < maxAttempts) {
        await repos.steps.update(step.id, { state: "RETRY_WAIT", error: info });
        await schedule(job, { ...step, attempts }, backoffMs(attempts));
        return;
      }
      logger.warn?.(`step ${step.stage} failed for job ${job.id}: ${info.message}`);
      await repos.steps.update(step.id, { state: "FAILED", error: info, finishedAt: new Date() });
      await finishJob(job, "FAILED", { error: { ...info, stage: step.stage } });
      await repos.books.setStatus(job.bookId, job.kind === "rebuild" ? "EDITING" : "DRAFT");
      return;
    }

    // A late result must never overwrite a newer edit: re-check the revision before applying.
    const latest = await repos.books.getById(job.bookId);
    if (!latest || latest.currentRevision !== job.revision) {
      await repos.steps.update(step.id, { state: "STALE", finishedAt: new Date() });
      await finishJob(job, "STALE", { error: { code: "STALE", message: "The book changed while this step ran. Its result was discarded." } });
      return;
    }
    await repos.steps.update(step.id, { state: "SUCCEEDED", output: output ?? null, finishedAt: new Date() });
    await advance(jobId);
  }

  /**
   * Call once when a worker starts. Steps that were RUNNING when the process died are put
   * back in the queue; steps that already succeeded are left alone.
   */
  async function recover() {
    const stuck = await repos.steps.listByState(["RUNNING", "RETRY_WAIT"]);
    let requeued = 0;
    for (const step of stuck) {
      const job = await repos.jobs.getById(step.jobId);
      if (!job || TERMINAL_JOB.has(job.state)) continue;
      if (step.attempts >= maxAttempts) {
        await repos.steps.update(step.id, { state: "FAILED", finishedAt: new Date(), error: { code: "INTERRUPTED", message: "Interrupted too many times" } });
        await finishJob(job, "FAILED", { error: { code: "INTERRUPTED", message: "Interrupted too many times", stage: step.stage } });
        continue;
      }
      await repos.steps.update(step.id, { state: "RETRY_WAIT" });
      await schedule(job, step);
      requeued += 1;
    }
    return { requeued };
  }

  return { advance, runStep, recover, start: advance };
}

export { QUEUES, STAGE_QUEUE };
