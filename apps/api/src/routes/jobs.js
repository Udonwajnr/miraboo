import { Router } from "express";
import { HttpError, notFound } from "../errors.js";
import { presentJob } from "../presenters.js";

const MAX_RETRIES = 3;
const TERMINAL = new Set(["SUCCEEDED", "FAILED", "CANCELLED", "STALE"]);

export function jobRoutes({ repos, queue, auth }) {
  const router = Router();
  const editor = auth.requireRole("EDITOR");
  const reply = (req, res, data, status = 200) => res.status(status).json({ data, meta: { requestId: req.id } });

  async function loadJob(req) {
    const job = await repos.jobs.get(req.auth.workspaceId, req.params.id);
    if (!job) throw notFound("Job");
    return job;
  }

  router.get("/:id", async (req, res) => {
    const job = await loadJob(req);
    reply(req, res, presentJob(job, await repos.steps.listByJob(job.id)));
  });

  // Cooperative: the running step finishes, then the job stops before the next one.
  router.post("/:id/cancel", editor, async (req, res) => {
    const job = await loadJob(req);
    if (TERMINAL.has(job.state)) return reply(req, res, presentJob(job));
    reply(req, res, presentJob(await repos.jobs.update(job.id, { cancelRequested: true })), 202);
  });

  // Bounded resume: only failed jobs, at most three times. Finished steps are kept.
  router.post("/:id/retry", editor, async (req, res) => {
    const job = await loadJob(req);
    if (job.state !== "FAILED" || job.retryCount >= MAX_RETRIES) {
      throw new HttpError(409, "JOB_NOT_RETRYABLE", "Only a failed job can be retried, up to three times.");
    }
    const book = await repos.books.getById(job.bookId);
    if (!book || book.currentRevision !== job.revision) throw new HttpError(409, "STALE_REVISION", "The book changed since this job ran. Start a new generation.", { currentRevision: book?.currentRevision });
    if (!(await repos.books.reserve(book.id, job.estimatedMicros))) throw new HttpError(409, "BUDGET_EXCEEDED", "Not enough budget left to retry.");

    for (const step of await repos.steps.listByJob(job.id)) {
      if (step.state !== "SUCCEEDED") await repos.steps.update(step.id, { state: "QUEUED", attempts: 0, error: null });
    }
    const retryCount = job.retryCount + 1;
    const updated = await repos.jobs.update(job.id, { state: "QUEUED", error: null, finishedAt: null, retryCount, reservedMicros: job.estimatedMicros });
    await repos.books.setStatus(book.id, "GENERATING");
    await queue.enqueue({ queue: "orchestrator", jobKey: `retry-${job.id}-${retryCount}`, payload: { jobId: job.id } });
    reply(req, res, presentJob(updated), 202);
  });

  return router;
}
