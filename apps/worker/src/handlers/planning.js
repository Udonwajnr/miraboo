import {
  pageSchema,
  pageDimensionsMm,
  isCodeDrawn,
  isTextless,
} from "@mirabo/contracts";
import {
  AdapterError,
  recommendBrief,
  planBlueprint,
  writeManuscript,
} from "@mirabo/ai";

const BATCH_SIZE = 8; // pages written per model call: small enough to stay in the output limit

const emptyScene = (brief) => ({
  ...pageDimensionsMm(brief.pageSize, brief.customSize),
  background: "#FFF9E8",
  elements: [],
});

/**
 * The real planning stages: INTERPRET, BLUEPRINT and MANUSCRIPT. Every provider call is
 * recorded in the ledger (cost, model, prompt version) and checked against the budget first.
 */
export function createPlanningHandlers({ adapter, repos, ledger }) {
  const usageHook = (book, job, step) => (event) =>
    ledger.record({ book, jobId: job.id, stage: step.stage, ...event });

  async function INTERPRET({ job, book, step }) {
    await ledger.assertBudget(book.id);
    const categories = (await repos.categories.list()).filter((c) => c.enabled);
    const recommendation = await recommendBrief({
      adapter,
      brief: book.brief,
      categories,
      onUsage: usageHook(book, job, step),
    });

    // Advice only fills gaps. Anything the founder chose stays as chosen.
    const patch = {};
    if (book.brief.category === "AUTO" && !book.categoryKey)
      patch.categoryKey = recommendation.category;
    if (!book.brief.title && (book.title === "Untitled book" || !book.title))
      patch.title = recommendation.title;
    if (Object.keys(patch).length)
      await repos.books.update(job.workspaceId, book.id, patch);
    return { recommendation };
  }

  async function BLUEPRINT({ job, book, step }) {
    await ledger.assertBudget(book.id);
    const fresh = await repos.books.getById(book.id);
    const steps = await repos.steps.listByJob(job.id);
    const recommendation =
      steps.find((s) => s.stage === "INTERPRET")?.output?.recommendation ??
      null;
    const category = fresh.categoryKey ?? recommendation?.category;
    if (!category)
      throw new AdapterError(
        "NOT_READY",
        "Choose a category first. Let Miraboo choose could not settle on one.",
        { retryable: false },
      );
    const brief = {
      ...fresh.brief,
      category,
      title:
        fresh.brief.title ??
        (fresh.title !== "Untitled book" ? fresh.title : recommendation?.title),
    };

    const blueprint = await planBlueprint({
      adapter,
      brief,
      recommendation,
      onUsage: usageHook(book, job, step),
    });
    await repos.books.update(job.workspaceId, book.id, {
      outline: {
        blueprint,
        recommendation,
        plannedAt: new Date().toISOString(),
        approvedAt: null,
        revision: job.revision,
      },
    });
    return { pages: blueprint.pages.length };
  }

  async function MANUSCRIPT({ job, book, step }) {
    const current = await repos.books.getById(book.id);
    const blueprint = current.outline?.blueprint;
    if (!blueprint)
      throw new AdapterError(
        "NOT_READY",
        "There is no outline to write from.",
        { retryable: false },
      );
    const brief = {
      ...current.brief,
      category: current.categoryKey ?? current.brief.category,
    };

    // Batches that finished in an earlier attempt are kept, so a retry never pays twice.
    const done = { ...(step.output?.done ?? {}) };
    // Exercise pages are drawn by code, so the writer is only asked about the pages that need words.
    // Pictures to colour and blank pages carry no words, so they are not sent to the writer either.
    const noWords = (p) => isCodeDrawn(p.type) || isTextless(p.type);
    const writable = blueprint.pages.filter((p) => !noWords(p));
    const ids = writable.map((p) => p.id);
    for (const p of blueprint.pages)
      if (noWords(p))
        done[p.id] = { title: "", text: "", instructions: "", items: [] };
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const batchIds = ids.slice(i, i + BATCH_SIZE);
      if (batchIds.every((id) => done[id])) continue;
      await ledger.assertBudget(book.id);
      const storySoFar = ids
        .slice(Math.max(0, i - 2), i)
        .map((id) => ({ id, text: done[id]?.text ?? "" }));
      const pages = await writeManuscript({
        adapter,
        brief,
        blueprint,
        pageIds: batchIds,
        storySoFar,
        onUsage: usageHook(book, job, step),
      });
      for (const p of pages)
        done[p.id] = {
          title: p.title,
          text: p.text,
          instructions: p.instructions,
          items: p.items,
        };
      await repos.steps.update(step.id, { output: { done } });
    }

    // Never write over a newer edit: check the revision once more right before saving.
    const latest = await repos.books.getById(book.id);
    if (!latest || latest.currentRevision !== job.revision)
      return { discarded: true };

    const pages = blueprint.pages.map((bp) =>
      pageSchema.parse({
        id: bp.id,
        order: bp.order,
        type: bp.type,
        revision: 1,
        content: { ...done[bp.id], artBrief: bp.artBrief, intent: bp.intent },
        scene: emptyScene(brief),
      }),
    );
    await repos.pages.replaceAll(job.workspaceId, book.id, pages);
    return { pages: pages.length, done };
  }

  return { INTERPRET, BLUEPRINT, MANUSCRIPT };
}
