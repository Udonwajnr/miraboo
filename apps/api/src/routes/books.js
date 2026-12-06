import { Router } from "express";
import { briefSchema, bookPatchSchema, generateRequestSchema, idempotencyKeySchema, AUTO_STAGES, blueprintSchema, checkBlueprint } from "@mirabo/contracts";
import { z } from "zod";
import { usdToMicros, microsToUsd } from "@mirabo/db";
import { estimateCostMicros, ratesFromEnv, recommendBrief } from "@mirabo/ai";
import { HttpError, notFound } from "../errors.js";
import { validate, limiter } from "../middleware/security.js";
import { registerPageEditRoutes } from "./pageEdits.js";
import { presentBook, presentPage, presentJob, presentAsset, presentExport, presentReport } from "../presenters.js";

const ACTIVE = new Set(["QUEUED", "RUNNING"]);

export function bookRoutes({ env, repos, queue, auth, ai, ledger, storage }) {
  const router = Router();
  const editor = auth.requireRole("EDITOR");
  const reply = (req, res, data, status = 200, meta = {}) => res.status(status).json({ data, meta: { requestId: req.id, ...meta } });

  async function loadBook(req) {
    const book = await repos.books.get(req.auth.workspaceId, req.params.id);
    if (!book) throw notFound("Book");
    return book;
  }

  // Rough estimate until real planning exists: ~1,500 text tokens and one image per page.
  const estimateFor = (brief) =>
    estimateCostMicros({ textTokens: brief.totalPages * 1500 + 8000, images: brief.totalPages + 4 }, ratesFromEnv(env)); // +4: character sheets

  // Planning is text only: roughly 6,000 tokens plus 150 per page.
  const outlineEstimateFor = (brief) => estimateCostMicros({ textTokens: 6000 + brief.totalPages * 150, images: 0 }, ratesFromEnv(env));
  const outlineIsFresh = (book) => Boolean(book.outline?.blueprint) && book.outline.revision === book.currentRevision;
  const outlineIsApproved = (book) => outlineIsFresh(book) && Boolean(book.outline.approvedAt);
  const paidLimit = limiter({ windowMs: 60 * 60_000, limit: 60, message: "Too many paid requests this hour." });

  async function assertCategoryEnabled(categoryKey) {
    if (!categoryKey || categoryKey === "AUTO") return;
    const found = (await repos.categories.list()).find((c) => c.key === categoryKey);
    if (!found?.enabled) {
      throw new HttpError(422, "VALIDATION_FAILED", `The ${categoryKey} category is not enabled yet.`, [{ path: "category", message: "Category not enabled" }]);
    }
  }

  router.get("/", async (req, res) => {
    reply(req, res, (await repos.books.list(req.auth.workspaceId)).map(presentBook));
  });

  router.post("/", editor, validate(briefSchema), async (req, res) => {
    const brief = req.body;
    await assertCategoryEnabled(brief.category);
    const book = await repos.books.create(req.auth.workspaceId, {
      title: brief.title ?? "Untitled book",
      categoryKey: brief.category === "AUTO" ? null : brief.category,
      brief,
      limitMicros: usdToMicros(brief.budgetUsd),
    });
    reply(req, res, presentBook(book), 201);
  });

  router.get("/:id", async (req, res) => reply(req, res, presentBook(await loadBook(req))));

  router.patch("/:id", editor, validate(bookPatchSchema), async (req, res) => {
    const book = await loadBook(req);
    if (book.status === "GENERATING") throw new HttpError(409, "BOOK_LOCKED", "This book is generating. Cancel the job to edit it.");
    const { title, brief: briefPatch, expectedRevision } = req.body;
    if (expectedRevision !== undefined && expectedRevision !== book.currentRevision) {
      throw new HttpError(409, "STALE_REVISION", "The book changed since you loaded it.", { currentRevision: book.currentRevision });
    }
    const patch = {};
    if (title !== undefined) patch.title = title;
    if (briefPatch !== undefined) {
      const merged = briefSchema.parse({ ...book.brief, ...briefPatch }); // re-validate the whole brief
      await assertCategoryEnabled(merged.category);
      patch.brief = merged;
      patch.categoryKey = merged.category === "AUTO" ? null : merged.category;
      patch.outline = null; // a changed brief makes the old plan out of date
    }
    reply(req, res, presentBook(await repos.books.update(req.auth.workspaceId, book.id, patch)));
  });

  router.delete("/:id", editor, async (req, res) => {
    const book = await loadBook(req);
    if (book.status === "GENERATING") throw new HttpError(409, "BOOK_LOCKED", "This book is generating. Cancel the job first.");
    await repos.books.archive(req.auth.workspaceId, book.id);
    reply(req, res, { archived: true });
  });

  router.get("/:id/pages", async (req, res) => {
    const book = await loadBook(req);
    reply(req, res, (await repos.pages.list(req.auth.workspaceId, book.id)).map(presentPage));
  });

  router.get("/:id/exports", async (req, res) => {
    const book = await loadBook(req);
    reply(req, res, (await repos.exports.listByBook(req.auth.workspaceId, book.id)).map(presentExport));
  });

  router.get("/:id/quality", async (req, res) => {
    const book = await loadBook(req);
    const report = await repos.reports.latest(req.auth.workspaceId, book.id);
    if (!report) throw notFound("Quality report");
    reply(req, res, presentReport(report));
  });

  // What generating would cost, so the Studio can show it before asking for approval.
  router.get("/:id/estimate", async (req, res) => {
    const book = await loadBook(req);
    const left = book.budget.limitMicros - book.budget.reservedMicros - book.budget.spentMicros;
    reply(req, res, {
      generateUsd: microsToUsd(estimateFor(book.brief)),
      imageUsd: microsToUsd(estimateCostMicros({ textTokens: 0, images: 1 }, ratesFromEnv(env))),
      outlineUsd: microsToUsd(outlineEstimateFor(book.brief)),
      limitUsd: microsToUsd(book.budget.limitMicros),
      remainingUsd: microsToUsd(Math.max(0, left)),
      priced: estimateFor(book.brief) > 0,
    });
  });

  router.get("/:id/jobs", async (req, res) => {
    const book = await loadBook(req);
    reply(req, res, (await repos.jobs.listByBook(req.auth.workspaceId, book.id)).map((j) => presentJob(j)));
  });

  /**
   * Shared by outline and generate: hold the budget, create the job once, queue it.
   * Nothing is charged and the book stays editable if the queue is down.
   */
  async function startJob(req, res, { book, kind, stages, estimated, keySuffix }) {
    const header = req.get("idempotency-key");
    const key = header ? idempotencyKeySchema.parse(header) : `${book.id}:${book.currentRevision}:${keySuffix}`;
    const jobs = await repos.jobs.listByBook(req.auth.workspaceId, book.id);
    const reuse = (job) => reply(req, res, presentJob(job), 200, { reused: true, statusUrl: `/api/v1/jobs/${job.id}` });

    const same = jobs.find((j) => j.idempotencyKey === key);
    if (same) return reuse(same);
    if (jobs.some((j) => ACTIVE.has(j.state))) throw new HttpError(409, "JOB_ACTIVE", "Another job is already running for this book.");
    if (book.status === "GENERATING") throw new HttpError(409, "BOOK_LOCKED", "This book is already generating.");

    // Hold the money first. The update only succeeds while there is room under the book's limit.
    if (!(await repos.books.reserve(book.id, estimated))) {
      throw new HttpError(409, "BUDGET_EXCEEDED", "The estimated cost is more than the budget left for this book.", { estimatedCostUsd: microsToUsd(estimated), limitUsd: microsToUsd(book.budget.limitMicros) });
    }
    const { job, created } = await repos.jobs.create({
      workspaceId: req.auth.workspaceId, bookId: book.id, revision: book.currentRevision, idempotencyKey: key,
      kind, stages, estimatedMicros: estimated, reservedMicros: estimated,
    });
    if (!created) {
      await repos.books.settle(book.id, estimated, 0); // lost a race with an identical request
      return reuse(job);
    }

    await repos.books.setStatus(book.id, "GENERATING");
    try {
      await queue.enqueue({ queue: "orchestrator", jobKey: `start-${job.id}`, payload: { jobId: job.id } });
    } catch {
      await repos.jobs.update(job.id, { state: "FAILED", reservedMicros: 0, finishedAt: new Date(), error: { code: "QUEUE_UNAVAILABLE", message: "The job queue could not be reached." } });
      await repos.books.settle(book.id, estimated, 0);
      await repos.books.setStatus(book.id, "DRAFT");
      throw new HttpError(503, "NOT_READY", "The job queue is unavailable. Nothing was started and nothing was charged.");
    }
    reply(req, res, presentJob(job), 202, { statusUrl: `/api/v1/jobs/${job.id}`, estimatedCostUsd: microsToUsd(estimated) });
  }

  const requireApproval = (req, estimated, book) => {
    const { approveBudget } = generateRequestSchema.parse(req.body ?? {});
    if (!approveBudget) {
      throw new HttpError(422, "BUDGET_APPROVAL_REQUIRED", "Approve the budget to start.", { estimatedCostUsd: microsToUsd(estimated), limitUsd: microsToUsd(book.budget.limitMicros) });
    }
  };

  // Advice from the model. Nothing is saved: the founder decides what to apply.
  router.post("/:id/recommend", editor, paidLimit, async (req, res) => {
    const book = await loadBook(req);
    await ledger.assertBudget(book.id).catch(() => { throw new HttpError(409, "BUDGET_EXCEEDED", "The budget for this book is used up."); });
    const categories = (await repos.categories.list()).filter((c) => c.enabled);
    let recommendation;
    try {
      recommendation = await recommendBrief({ adapter: ai, brief: book.brief, categories, onUsage: (e) => ledger.record({ book, stage: "RECOMMEND", ...e }) });
    } catch (err) {
      throw new HttpError(err.retryable ? 503 : 422, err.code === "SAFETY" ? "VALIDATION_FAILED" : "NOT_READY", `The recommendation could not be made: ${err.message}`);
    }
    reply(req, res, { recommendation });
  });

  router.get("/:id/outline", async (req, res) => {
    const book = await loadBook(req);
    reply(req, res, book.outline ? { ...book.outline, upToDate: outlineIsFresh(book), approved: outlineIsApproved(book) } : null);
  });

  // Plan the pages. Costs a little, so it needs the same budget approval as generation.
  router.post("/:id/outline", editor, paidLimit, async (req, res) => {
    const book = await loadBook(req);
    const estimated = outlineEstimateFor(book.brief);
    requireApproval(req, estimated, book);
    await startJob(req, res, { book, kind: "outline", stages: ["INTERPRET", "BLUEPRINT"], estimated, keySuffix: `outline-${Date.now()}` });
  });

  // The founder may edit the plan by hand. Any edit clears approval.
  router.patch("/:id/outline", editor, validate(z.object({ blueprint: blueprintSchema })), async (req, res) => {
    const book = await loadBook(req);
    if (book.status === "GENERATING") throw new HttpError(409, "BOOK_LOCKED", "This book is generating.");
    if (!outlineIsFresh(book)) throw new HttpError(409, "NOT_READY", "There is no up-to-date outline to edit. Plan one first.");
    const issues = checkBlueprint(req.body.blueprint, { totalPages: book.brief.totalPages });
    if (issues.length) throw new HttpError(422, "VALIDATION_FAILED", "The outline breaks the rules.", issues.map((message) => ({ path: "blueprint", message })));
    const updated = await repos.books.update(req.auth.workspaceId, book.id, { outline: { ...book.outline, blueprint: req.body.blueprint, artBible: null, approvedAt: null, editedAt: new Date().toISOString() } });
    reply(req, res, { ...updated.outline, upToDate: true, approved: false });
  });

  router.post("/:id/outline/approve", editor, async (req, res) => {
    const book = await loadBook(req);
    if (book.status === "GENERATING") throw new HttpError(409, "BOOK_LOCKED", "This book is generating.");
    if (!outlineIsFresh(book)) throw new HttpError(409, "NOT_READY", "There is no up-to-date outline to approve. Plan one first.");
    const updated = await repos.books.update(req.auth.workspaceId, book.id, { outline: { ...book.outline, approvedAt: new Date().toISOString() } });
    reply(req, res, { ...updated.outline, upToDate: true, approved: true });
  });

  router.get("/:id/assets", async (req, res) => {
    const book = await loadBook(req);
    reply(req, res, (await repos.assets.listByBook(req.auth.workspaceId, book.id)).map(presentAsset));
  });

  router.get("/:id/usage", async (req, res) => {
    const book = await loadBook(req);
    const rows = await repos.usage.listByBook(req.auth.workspaceId, book.id);
    reply(req, res, rows.map((u) => ({ at: u.createdAt, stage: u.stage, task: u.kind, model: u.model, promptVersion: u.promptVersion, units: u.units, costUsd: microsToUsd(u.actualMicros), ok: u.ok, error: u.error })));
  });

  router.post("/:id/generate", editor, paidLimit, async (req, res) => {
    const book = await loadBook(req);
    const estimated = estimateFor(book.brief);
    requireApproval(req, estimated, book);

    // Guided mode never starts without an approved plan. If a plan is already approved, reuse it.
    const planned = outlineIsApproved(book);
    if (book.brief.mode === "guided" && !planned) {
      throw new HttpError(409, "NOT_READY", "Guided mode needs an approved outline first. Plan it with POST /outline, then approve it.");
    }
    const stages = planned ? AUTO_STAGES.filter((st) => st !== "INTERPRET" && st !== "BLUEPRINT") : AUTO_STAGES;
    await startJob(req, res, { book, kind: "generate", stages, estimated, keySuffix: "generate" });
  });

  // Draw the quality checks and the draft PDF again after hand edits. No AI is used, so it costs nothing.
  router.post("/:id/rebuild", editor, async (req, res) => {
    const book = await loadBook(req);
    if (!(await repos.pages.list(req.auth.workspaceId, book.id)).length) throw new HttpError(409, "NOT_READY", "There are no pages to build a PDF from yet.");
    await startJob(req, res, { book, kind: "rebuild", stages: ["PREFLIGHT", "DRAFT_PDF"], estimated: 0, keySuffix: `rebuild-${Date.now()}` });
  });

  registerPageEditRoutes(router, { env, repos, storage, ai, ledger, editor, reply, loadBook });

  return router;
}
