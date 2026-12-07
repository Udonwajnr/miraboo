import { createHash } from "node:crypto";
import {
  AdapterError,
  planArtBible,
  makeImage,
  composeImagePrompt,
  composeColoringPrompt,
  cleanLineArt,
} from "@mirabo/ai";
import { strategyOf, nearestAspect, pageDimensionsMm } from "@mirabo/contracts";

const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const IMAGE_SIZE = 1024; // longest-side request; print resolution is checked in preflight (Phase B2b)

/**
 * ART_BIBLE writes the visual plan. ASSETS draws the character reference sheets first, then
 * one picture per illustrated page using those sheets as references.
 *
 * Money rules: the budget is checked before every image; each call is recorded whether it
 * works or not; finished images are remembered in the step, so a retry never pays twice.
 */
export function createArtworkHandlers({ adapter, repos, ledger, storage }) {
  const usageHook = (book, job, step) => (event) =>
    ledger.record({ book, jobId: job.id, stage: step.stage, ...event });

  async function ART_BIBLE({ job, book, step }) {
    await ledger.assertBudget(book.id);
    const current = await repos.books.getById(book.id);
    const blueprint = current.outline?.blueprint;
    if (!blueprint)
      throw new AdapterError(
        "NOT_READY",
        "There is no outline to design from.",
        { retryable: false },
      );
    const brief = {
      ...current.brief,
      category: current.categoryKey ?? current.brief.category,
    };

    const artBible = await planArtBible({
      adapter,
      brief,
      blueprint,
      onUsage: usageHook(book, job, step),
    });
    await repos.books.update(job.workspaceId, book.id, {
      outline: { ...current.outline, artBible },
    });
    return {
      characters: artBible.characters.length,
      scenes: artBible.scenes.length,
    };
  }

  /** Save image bytes to storage and an asset record. The same bytes are never stored twice. */
  async function saveImage({ job, book, result, kind, prompt, metadata }) {
    const hash = createHash("sha256").update(result.bytes).digest("hex");
    const existing = await repos.assets.findByHash(
      job.workspaceId,
      book.id,
      hash,
    );
    if (existing) return existing;
    const key = `workspaces/${job.workspaceId}/books/${book.id}/assets/${hash}.${EXT[result.mimeType] ?? "png"}`;
    await storage.put(key, result.bytes, { contentType: result.mimeType });
    return repos.assets.create({
      workspaceId: job.workspaceId,
      bookId: book.id,
      storageKey: key,
      kind,
      hash,
      size: result.bytes.length,
      mimeType: result.mimeType,
      width: result.width,
      height: result.height,
      prompt,
      provider: result.provider,
      model: result.model,
      license: "generated",
      reviewStatus: "PENDING",
      metadata,
    });
  }

  async function ASSETS({ job, book, step }) {
    const current = await repos.books.getById(book.id);
    const artBible = current.outline?.artBible;
    if (!artBible)
      throw new AdapterError(
        "NOT_READY",
        "There is no art bible to draw from.",
        { retryable: false },
      );
    const pages = await repos.pages.list(job.workspaceId, book.id);

    // Images that finished in an earlier attempt are kept, so a retry never pays for them again.
    const state = {
      sheets: { ...(step.output?.sheets ?? {}) },
      pages: { ...(step.output?.pages ?? {}) },
    };
    const failed = {};
    const remember = () => repos.steps.update(step.id, { output: state });
    const cancelled = async () =>
      Boolean((await repos.jobs.getById(job.id))?.cancelRequested);
    const onUsage = usageHook(book, job, step);
    const sheetBytes = new Map();
    // A coloring book has no recurring characters, so no reference sheets are drawn, and its pictures are line art.
    const coloring =
      strategyOf(current.categoryKey ?? current.brief.category) === "coloring";
    const pageShape = pageDimensionsMm(
      current.brief.pageSize,
      current.brief.customSize,
    );

    const loadSheet = async (characterId) => {
      if (sheetBytes.has(characterId)) return sheetBytes.get(characterId);
      const asset = await repos.assets.get(
        job.workspaceId,
        state.sheets[characterId],
      );
      if (!asset) return null;
      const ref = {
        bytes: await storage.get(asset.storageKey),
        mimeType: asset.mimeType,
        hash: asset.hash,
      };
      sheetBytes.set(characterId, ref);
      return ref;
    };

    // 1. Character reference sheets come first: every scene reuses them.
    for (const c of coloring ? [] : artBible.characters) {
      if (state.sheets[c.id]) continue;
      if (await cancelled()) return { ...state, stoppedEarly: true };
      await ledger.assertBudget(book.id);
      const prompt = `${c.sheetPrompt} Style: ${artBible.style}. Plain neutral background. No text, labels, numbers or watermarks.`;
      const result = await makeImage({
        adapter,
        prompt,
        aspectRatio: "1:1",
        resolution: IMAGE_SIZE,
        onUsage,
      });
      const asset = await saveImage({
        job,
        book,
        result,
        kind: "CHARACTER_SHEET",
        prompt,
        metadata: { characterId: c.id },
      });
      state.sheets[c.id] = asset.id;
      await remember();
    }

    // 2. One picture per illustrated page.
    for (const scene of artBible.scenes) {
      if (state.pages[scene.pageId]) continue;
      if (await cancelled()) return { ...state, stoppedEarly: true };
      await ledger.assertBudget(book.id);
      const page = pages.find((p) => p.pageId === scene.pageId);
      if (!page)
        throw new AdapterError(
          "NOT_READY",
          `Page ${scene.pageId} does not exist yet. Write the manuscript first.`,
          { retryable: false },
        );

      const characters = coloring
        ? []
        : artBible.characters.filter((c) => scene.characterIds.includes(c.id));
      const references = (
        await Promise.all(characters.map((c) => loadSheet(c.id)))
      ).filter(Boolean);
      const linePage = coloring && page.type === "COLORING";
      const aspectRatio = linePage
        ? nearestAspect(pageShape.widthMm, pageShape.heightMm)
        : scene.aspectRatio;
      const prompt = linePage
        ? composeColoringPrompt({
            scene,
            settings: current.brief.settings,
            ageMin: current.brief.ageMin,
            ageMax: current.brief.ageMax,
          })
        : composeImagePrompt({ artBible, scene, characters });
      try {
        let result = await makeImage({
          adapter,
          prompt,
          references,
          aspectRatio,
          resolution: IMAGE_SIZE,
          onUsage,
        });
        let lineArt;
        if (linePage) {
          const cleaned = await cleanLineArt(result.bytes);
          lineArt = cleaned.metrics;
          result = {
            ...result,
            bytes: cleaned.bytes,
            mimeType: cleaned.mimeType,
            width: cleaned.width,
            height: cleaned.height,
          };
        }
        const asset = await saveImage({
          job,
          book,
          result,
          kind: "PAGE_ART",
          prompt,
          metadata: {
            pageId: scene.pageId,
            characterIds: scene.characterIds,
            safeTextArea: scene.safeTextArea,
            aspectRatio,
            ...(lineArt ? { lineArt } : {}),
          },
        });
        await repos.pages.update(job.workspaceId, book.id, scene.pageId, {
          assetIds: [asset.id],
          content: { ...page.content, heroAssetId: asset.id },
        });
        state.pages[scene.pageId] = asset.id;
        await remember();
      } catch (err) {
        // A safety refusal affects one page only: keep going and report it at the end.
        // Anything else (quota, network, auth, bad config) stops the step and is handled by the retry rules.
        if (err.code !== "SAFETY") throw err;
        failed[scene.pageId] = err.code;
      }
    }

    const failedIds = Object.keys(failed);
    if (failedIds.length) {
      throw new AdapterError(
        "PARTIAL_FAILURE",
        `Images could not be made for pages: ${failedIds.join(", ")} (the provider declined them). The other images are saved.`,
        { retryable: false },
      );
    }
    return {
      ...state,
      sheetCount: Object.keys(state.sheets).length,
      pageCount: Object.keys(state.pages).length,
    };
  }

  return { ART_BIBLE, ASSETS };
}
