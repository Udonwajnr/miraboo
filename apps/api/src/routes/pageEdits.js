import express from "express";
import { createHash, randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import {
  sceneSchema,
  redoRequestSchema,
  usePictureSchema,
  pageDimensionsMm,
  strategyOf,
  nearestAspect,
} from "@mirabo/contracts";
import { composePage, runPreflight } from "@mirabo/layout";
import { planExercises } from "@mirabo/exercises";
import { TEMPLATE_REGISTRY, DEFAULT_THEME, microsToUsd } from "@mirabo/db";
import {
  makeImage,
  makeEdit,
  rewritePageText,
  composeImagePrompt,
  composeColoringPrompt,
  cleanLineArt,
  estimateCostMicros,
  ratesFromEnv,
} from "@mirabo/ai";
import { HttpError, notFound } from "../errors.js";
import { limiter } from "../middleware/security.js";
import { presentPage, presentAsset } from "../presenters.js";

const EXT = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };
const MIN_UPLOAD_PX = 300;

/** Every image element in a scene, including the ones inside groups. */
function imageIds(elements, found = []) {
  for (const el of elements) {
    if (el.type === "image") found.push(el.assetId);
    if (el.type === "group") imageIds(el.children, found);
  }
  return found;
}

function textElements(elements, found = []) {
  for (const el of elements) {
    if (el.type === "text") found.push(el);
    if (el.type === "group") textElements(el.children, found);
  }
  return found;
}

function swapAsset(elements, from, to) {
  let changed = false;
  const walk = (list) =>
    list.map((el) => {
      if (el.type === "image" && from.includes(el.assetId)) {
        changed = true;
        return { ...el, assetId: to };
      }
      if (el.type === "group") return { ...el, children: walk(el.children) };
      return el;
    });
  const next = walk(elements);
  return { elements: next, changed };
}

/**
 * Editing routes: save a page the founder changed by hand, put a page's layout back, bring
 * in or redraw a picture, and approve the book. Everything is checked on the server;
 * the Studio is only a convenience.
 */
export function registerPageEditRoutes(
  router,
  { env, repos, storage, ai, ledger, editor, reply, loadBook },
) {
  const uploads = limiter({
    windowMs: 60 * 60_000,
    limit: 60,
    message: "Too many uploads this hour.",
  });
  const paid = limiter({
    windowMs: 60 * 60_000,
    limit: 60,
    message: "Too many paid requests this hour.",
  });

  function assertEditable(book, pages) {
    if (book.status === "GENERATING")
      throw new HttpError(
        409,
        "BOOK_LOCKED",
        "This book is generating. Wait for it to finish.",
      );
    if (!pages.length)
      throw new HttpError(
        409,
        "NOT_READY",
        "There are no pages to edit yet. Make the book first.",
      );
  }

  async function loadPages(req, book) {
    const pages = await repos.pages.list(req.auth.workspaceId, book.id);
    assertEditable(book, pages);
    return pages;
  }

  /** The quality report is rewritten after every change, so it never describes an older version. */
  async function refreshQuality(workspaceId, book) {
    const pages = await repos.pages.list(workspaceId, book.id);
    const assets = await repos.assets.listByBook(workspaceId, book.id);
    const report = runPreflight({
      book,
      brief: book.brief,
      pages,
      assetsById: new Map(assets.map((a) => [a.id, a])),
      blueprint: book.outline?.blueprint,
    });
    await repos.reports.create({
      workspaceId,
      bookId: book.id,
      revision: book.currentRevision,
      jobId: null,
      summary: report.summary,
      issues: report.issues,
    });
    return report.summary;
  }

  /** Any edit takes an approved book back to editing: approval always describes exactly what was approved. */
  async function afterEdit(req, book) {
    if (book.status === "APPROVED")
      await repos.books.update(req.auth.workspaceId, book.id, {
        status: "EDITING",
        approvedAt: null,
      });
    return refreshQuality(req.auth.workspaceId, book);
  }

  async function catalog() {
    const stored = await repos.templates.list();
    const themes = await repos.themes.list();
    const templates = [
      ...stored,
      ...TEMPLATE_REGISTRY.filter((t) => !stored.some((x) => x.key === t.key)),
    ];
    const theme =
      themes.find((t) => t.key === DEFAULT_THEME.key) ??
      themes[0] ??
      DEFAULT_THEME;
    return { templates, theme };
  }

  async function recompose({ workspaceId, book, pages, pageId }) {
    const assets = await repos.assets.listByBook(workspaceId, book.id);
    const assetsById = new Map(assets.map((a) => [a.id, a]));
    const { templates, theme } = await catalog();
    const brief = {
      ...book.brief,
      category: book.categoryKey ?? book.brief.category,
    };
    const exercises = planExercises({ pages, brief, bookId: book.id });
    const page = pages.find((p) => p.pageId === pageId);
    const { scene, warnings } = composePage({
      page,
      book,
      brief,
      templates,
      theme,
      assetsById,
      exercises,
      pageSize: book.brief.pageSize ?? "A4",
      sizeMm: pageDimensionsMm(book.brief.pageSize, book.brief.customSize),
    });
    await repos.pages.update(workspaceId, book.id, pageId, { scene });
    return { scene, warnings };
  }

  const findPage = (pages, pageId) => {
    const page = pages.find((p) => p.pageId === pageId);
    if (!page) throw notFound("Page");
    return page;
  };

  // Save a hand-edited page. The page size cannot change, and every picture must belong to this book.
  router.patch("/:id/pages/:pageId", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);

    const parsed = z.object({ scene: sceneSchema }).safeParse(req.body);
    if (!parsed.success) {
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "The page is not valid.",
        parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      );
    }
    const scene = parsed.data.scene;
    if (
      page.scene &&
      (scene.widthMm !== page.scene.widthMm ||
        scene.heightMm !== page.scene.heightMm)
    ) {
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "The page size cannot be changed here.",
        [{ path: "scene", message: "Page size is fixed" }],
      );
    }
    const ids = [...new Set(imageIds(scene.elements))];
    for (const id of ids) {
      const asset = await repos.assets.get(req.auth.workspaceId, id);
      if (!asset || String(asset.bookId) !== String(book.id)) {
        throw new HttpError(
          422,
          "VALIDATION_FAILED",
          "A picture on this page does not belong to this book.",
          [{ path: "scene", message: `Unknown picture ${id}` }],
        );
      }
    }

    // Keep the words in step: editing a linked text box edits the page's text too.
    const before = new Map(
      textElements(page.scene?.elements ?? []).map((e) => [e.id, e]),
    );
    const content = { ...(page.content ?? {}) };
    for (const el of textElements(scene.elements)) {
      const old = before.get(el.id);
      if (
        old &&
        old.text !== el.text &&
        el.contentKey?.startsWith("content.") &&
        !el.override
      ) {
        content[el.contentKey.slice("content.".length)] = el.text;
      }
    }
    if (ids.length) content.heroAssetId = ids[0];
    await repos.pages.update(req.auth.workspaceId, book.id, page.pageId, {
      scene,
      content,
      assetIds: ids,
    });

    const summary = await afterEdit(req, book);
    const saved = (await repos.pages.list(req.auth.workspaceId, book.id)).find(
      (p) => p.pageId === page.pageId,
    );
    reply(req, res, { page: presentPage(saved), quality: summary });
  });

  // Put one page's layout back to what the template makes. Free, instant, and it discards hand edits.
  router.post("/:id/pages/:pageId/relayout", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);
    const { warnings } = await recompose({
      workspaceId: req.auth.workspaceId,
      book,
      pages,
      pageId: page.pageId,
    });
    const summary = await afterEdit(req, book);
    const saved = (await repos.pages.list(req.auth.workspaceId, book.id)).find(
      (p) => p.pageId === page.pageId,
    );
    reply(req, res, { page: presentPage(saved), warnings, quality: summary });
  });

  // Bring in the founder's own picture. Sent as raw image bytes.
  router.post(
    "/:id/assets/upload",
    editor,
    uploads,
    express.raw({
      type: ["image/png", "image/jpeg", "image/webp"],
      limit: "15mb",
    }),
    async (req, res) => {
      const book = await loadBook(req);
      if (!Buffer.isBuffer(req.body) || !req.body.length) {
        throw new HttpError(
          422,
          "VALIDATION_FAILED",
          "Send a PNG, JPEG or WebP picture as the request body.",
        );
      }
      let meta;
      try {
        meta = await sharp(req.body).metadata();
      } catch {
        meta = null;
      }
      if (
        !meta?.width ||
        !meta?.height ||
        !EXT[`image/${meta.format === "jpg" ? "jpeg" : meta.format}`]
      ) {
        throw new HttpError(
          422,
          "VALIDATION_FAILED",
          "That file is not a picture Miraboo can read. Use PNG, JPEG or WebP.",
        );
      }
      if (Math.min(meta.width, meta.height) < MIN_UPLOAD_PX) {
        throw new HttpError(
          422,
          "VALIDATION_FAILED",
          `The picture is too small (${meta.width} by ${meta.height}). Use one at least ${MIN_UPLOAD_PX} pixels on the short side.`,
        );
      }
      const mimeType = `image/${meta.format === "jpg" ? "jpeg" : meta.format}`;
      const hash = createHash("sha256").update(req.body).digest("hex");
      const existing = await repos.assets.findByHash(
        req.auth.workspaceId,
        book.id,
        hash,
      );
      if (existing) return reply(req, res, presentAsset(existing));
      const key = `workspaces/${req.auth.workspaceId}/books/${book.id}/assets/${hash}.${EXT[mimeType]}`;
      await storage.put(key, req.body, { contentType: mimeType });
      const asset = await repos.assets.create({
        workspaceId: req.auth.workspaceId,
        bookId: book.id,
        storageKey: key,
        kind: "PAGE_ART",
        hash,
        size: req.body.length,
        mimeType,
        width: meta.width,
        height: meta.height,
        prompt: null,
        provider: "upload",
        model: null,
        license: "uploaded",
        reviewStatus: "APPROVED",
        metadata: { uploadedBy: req.auth.user.id },
      });
      reply(req, res, presentAsset(asset), 201);
    },
  );

  // Three new versions of one page's words. Nothing is saved: the author picks one and it goes in like any typed edit.
  router.post("/:id/pages/:pageId/rewrite", editor, paid, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);
    const { instruction } = redoRequestSchema.parse(req.body ?? {});
    if (!page.content?.text?.trim())
      throw new HttpError(
        409,
        "NOT_READY",
        "This page has no story text to write again.",
      );
    await ledger.assertBudget(book.id).catch(() => {
      throw new HttpError(
        409,
        "BUDGET_EXCEEDED",
        "The budget for this book is used up.",
      );
    });
    const at = pages.findIndex((p) => p.pageId === page.pageId);
    const brief = {
      ...book.brief,
      category: book.categoryKey ?? book.brief.category,
    };
    let options;
    try {
      options = await rewritePageText({
        adapter: ai,
        book,
        brief,
        page,
        instruction,
        before: pages[at - 1]?.content?.text ?? "",
        after: pages[at + 1]?.content?.text ?? "",
        onUsage: (e) => ledger.record({ book, stage: "REWRITE", ...e }),
      });
    } catch (err) {
      throw new HttpError(
        err.retryable ? 503 : 422,
        err.code === "SAFETY" ? "VALIDATION_FAILED" : "NOT_READY",
        `The words could not be written: ${err.message}`,
      );
    }
    reply(req, res, { options });
  });

  /** Put an asset on a page in place of its current picture, keeping the layout. A page with no picture box is laid out again. */
  async function showPicture(req, book, page, asset) {
    const swapped = page.scene
      ? swapAsset(page.scene.elements, page.assetIds ?? [], asset.id)
      : { changed: false };
    await repos.pages.update(req.auth.workspaceId, book.id, page.pageId, {
      assetIds: [asset.id],
      content: { ...page.content, heroAssetId: asset.id },
      ...(swapped.changed
        ? { scene: { ...page.scene, elements: swapped.elements } }
        : {}),
    });
    if (!swapped.changed) {
      const fresh = await repos.pages.list(req.auth.workspaceId, book.id);
      await recompose({
        workspaceId: req.auth.workspaceId,
        book,
        pages: fresh,
        pageId: page.pageId,
      });
    }
    const summary = await afterEdit(req, book);
    const saved = (await repos.pages.list(req.auth.workspaceId, book.id)).find(
      (p) => p.pageId === page.pageId,
    );
    return {
      page: presentPage(saved),
      asset: presentAsset(asset),
      quality: summary,
    };
  }

  // Every picture this page has had, oldest first: the thread behind the Studio's picture chat.
  router.get("/:id/pages/:pageId/pictures", async (req, res) => {
    const book = await loadBook(req);
    const pages = await repos.pages.list(req.auth.workspaceId, book.id);
    const page = findPage(pages, req.params.pageId);
    const current = page.assetIds?.[0] ?? null;
    const assets = await repos.assets.listByBook(req.auth.workspaceId, book.id);
    // Pictures tagged for this page, the one on it now, and anything they were changed from (an uploaded picture has no page tag).
    const art = assets.filter((a) => a.kind === "PAGE_ART");
    const ids = new Set(
      art
        .filter(
          (a) =>
            a.metadata?.pageId === page.pageId ||
            (page.assetIds ?? []).includes(a.id),
        )
        .map((a) => a.id),
    );
    for (let grew = true; grew; ) {
      grew = false;
      for (const a of art) {
        const parent = a.metadata?.parentAssetId;
        if (ids.has(a.id) && parent && !ids.has(String(parent))) {
          ids.add(String(parent));
          grew = true;
        }
      }
    }
    const versions = art
      .filter((a) => ids.has(a.id))
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt))
      .map((a) => ({
        ...presentAsset(a),
        instruction: a.metadata?.instruction ?? "",
        source:
          a.provider === "upload"
            ? "uploaded"
            : a.metadata?.redraw
              ? a.metadata.mode === "change"
                ? "changed"
                : "redrawn"
              : "drawn",
        current: a.id === current,
      }));
    reply(req, res, versions);
  });

  // Go back to a picture the page had before. Free: nothing is drawn.
  router.post("/:id/pages/:pageId/picture", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);
    const { assetId } = usePictureSchema.parse(req.body ?? {});
    const asset = await repos.assets.get(req.auth.workspaceId, assetId);
    if (
      !asset ||
      String(asset.bookId) !== String(book.id) ||
      asset.kind !== "PAGE_ART"
    ) {
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "That picture does not belong to this book.",
        [{ path: "assetId", message: "Unknown picture" }],
      );
    }
    reply(req, res, await showPicture(req, book, page, asset));
  });

  // Draw one page's picture again, or change the current one with a note. Paid, so it needs approval.
  // The old picture stays in the page's thread, so the founder can always go back.
  router.post("/:id/pages/:pageId/redraw", editor, paid, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);
    const rates = ratesFromEnv(env);
    const estimated = estimateCostMicros({ textTokens: 0, images: 1 }, rates);
    const { approveBudget, instruction, mode } = redoRequestSchema.parse(
      req.body ?? {},
    );
    if (!approveBudget) {
      throw new HttpError(
        422,
        "BUDGET_APPROVAL_REQUIRED",
        "Approve the cost to draw this picture again.",
        {
          estimatedCostUsd: microsToUsd(estimated),
          limitUsd: microsToUsd(book.budget.limitMicros),
        },
      );
    }
    const current = page.assetIds?.[0]
      ? await repos.assets.get(req.auth.workspaceId, page.assetIds[0])
      : null;
    if (mode === "change") {
      if (!current)
        throw new HttpError(
          409,
          "NOT_READY",
          "This page has no picture to change yet. Draw it first.",
        );
      if (!instruction)
        throw new HttpError(
          422,
          "VALIDATION_FAILED",
          "Say what should change in the picture.",
          [{ path: "instruction", message: "A note is needed" }],
        );
    }
    const artBible = book.outline?.artBible;
    const scenePlan = artBible?.scenes?.find((s) => s.pageId === page.pageId);
    if (mode === "new" && !scenePlan)
      throw new HttpError(
        409,
        "NOT_READY",
        "This page has no picture plan, so there is nothing to draw again.",
      );
    const left =
      book.budget.limitMicros -
      book.budget.reservedMicros -
      book.budget.spentMicros;
    if (left < estimated)
      throw new HttpError(
        409,
        "BUDGET_EXCEEDED",
        "There is not enough budget left for one more picture.",
        {
          estimatedCostUsd: microsToUsd(estimated),
          remainingUsd: microsToUsd(Math.max(0, left)),
        },
      );
    await ledger.assertBudget(book.id).catch(() => {
      throw new HttpError(
        409,
        "BUDGET_EXCEEDED",
        "The budget for this book is used up.",
      );
    });

    const brief = {
      ...book.brief,
      category: book.categoryKey ?? book.brief.category,
    };
    const coloring =
      strategyOf(brief.category) === "coloring" && page.type === "COLORING";
    const failure = (err, what) =>
      new HttpError(
        err.retryable ? 503 : 422,
        err.code === "SAFETY" ? "VALIDATION_FAILED" : "NOT_READY",
        `The picture could not be ${what}: ${err.message}`,
      );
    let prompt;
    let result;
    if (mode === "change") {
      prompt = [
        `Change this picture as follows: ${instruction}.`,
        "Keep everything else exactly the same: the same subject, arrangement, style and size.",
        coloring
          ? "It must stay a black and white coloring book page: clean black outlines on a pure white background, no shading, no grey, no colour, no text."
          : "No text, no lettering, no watermarks.",
      ].join(" ");
      try {
        result = await makeEdit({
          adapter: ai,
          sourceAsset: {
            bytes: await storage.get(current.storageKey),
            mimeType: current.mimeType,
            hash: current.hash,
          },
          prompt,
          onUsage: (e) => ledger.record({ book, stage: "REDRAW", ...e }),
        });
      } catch (err) {
        throw failure(err, "changed");
      }
    } else {
      // Character sheets keep the look consistent with the other pages. A coloring book has none.
      const all = await repos.assets.listByBook(req.auth.workspaceId, book.id);
      const characters = coloring
        ? []
        : artBible.characters.filter((c) =>
            scenePlan.characterIds.includes(c.id),
          );
      const references = [];
      for (const c of characters) {
        const sheet = all.find(
          (a) =>
            a.kind === "CHARACTER_SHEET" && a.metadata?.characterId === c.id,
        );
        if (sheet)
          references.push({
            bytes: await storage.get(sheet.storageKey),
            mimeType: sheet.mimeType,
            hash: sheet.hash,
          });
      }
      const shape = page.scene
        ? { widthMm: page.scene.widthMm, heightMm: page.scene.heightMm }
        : pageDimensionsMm(brief.pageSize, brief.customSize);
      const base = coloring
        ? composeColoringPrompt({
            scene: scenePlan,
            settings: brief.settings,
            ageMin: brief.ageMin,
            ageMax: brief.ageMax,
          })
        : composeImagePrompt({ artBible, scene: scenePlan, characters });
      prompt = instruction
        ? `${base}\nChange requested by the author: ${instruction}`
        : base;
      try {
        result = await makeImage({
          adapter: ai,
          prompt,
          references,
          aspectRatio: coloring
            ? nearestAspect(shape.widthMm, shape.heightMm)
            : scenePlan.aspectRatio,
          resolution: 1024,
          onUsage: (e) => ledger.record({ book, stage: "REDRAW", ...e }),
        });
      } catch (err) {
        throw failure(err, "drawn");
      }
    }

    // Coloring pages are cleaned to plain black lines on white, and measured for the quality check.
    let lineArt;
    if (coloring) {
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

    const hash = createHash("sha256").update(result.bytes).digest("hex");
    let asset = await repos.assets.findByHash(
      req.auth.workspaceId,
      book.id,
      hash,
    );
    if (!asset) {
      const key = `workspaces/${req.auth.workspaceId}/books/${book.id}/assets/${hash}.${EXT[result.mimeType] ?? "png"}`;
      await storage.put(key, result.bytes, { contentType: result.mimeType });
      asset = await repos.assets.create({
        workspaceId: req.auth.workspaceId,
        bookId: book.id,
        storageKey: key,
        kind: "PAGE_ART",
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
        metadata: {
          pageId: page.pageId,
          characterIds: scenePlan?.characterIds ?? [],
          safeTextArea: scenePlan?.safeTextArea,
          aspectRatio: scenePlan?.aspectRatio,
          redraw: true,
          mode,
          instruction,
          parentAssetId: current?.id ?? null,
          ...(lineArt ? { lineArt } : {}),
        },
      });
    }
    reply(req, res, await showPicture(req, book, page, asset));
  });

  // ---- Page management: add, copy, remove and reorder pages. The covers stay first and last. ----
  const MAX_PAGES = 300;
  const MIN_PAGES = 2;
  const hasCovers = (list) => ({
    front: list.some((p) => p.type === "FRONT_COVER"),
    back: list.some((p) => p.type === "BACK_COVER"),
  });
  const edgesOk = (list) => {
    const { front, back } = hasCovers(list);
    return (
      !(front && list[0].type !== "FRONT_COVER") &&
      !(back && list.at(-1).type !== "BACK_COVER")
    );
  };

  /** After the pages changed: number them, fix the page count, re-run the checks, and send the new list back. */
  async function settle(req, book, orderedIds) {
    const workspaceId = req.auth.workspaceId;
    await repos.pages.reorder(workspaceId, book.id, orderedIds);
    await repos.books.setPageCount(workspaceId, book.id, orderedIds.length);
    const fresh = await loadBook(req);
    const quality = await afterEdit(req, fresh);
    const pages = (await repos.pages.list(workspaceId, book.id)).map(
      presentPage,
    );
    return { pages, quality };
  }

  /** Where a new page may go: just after the given page, but never in front of the front cover or behind the back cover. */
  function slotAfter(pages, afterPageId) {
    const { front, back } = hasCovers(pages);
    const wanted = afterPageId
      ? pages.findIndex((p) => p.pageId === afterPageId) + 1
      : pages.length;
    return Math.min(
      Math.max(wanted, front ? 1 : 0),
      pages.length - (back ? 1 : 0),
    );
  }

  const starterText = (widthMm, heightMm, bottom, linked) => ({
    id: "text-1",
    type: "text",
    x: 15,
    y: bottom ? heightMm * 0.62 : 20,
    w: widthMm - 30,
    h: bottom ? heightMm * 0.3 : 50,
    rotation: 0,
    zIndex: 1,
    opacity: 1,
    locked: false,
    text: linked ? "Write the words for this page." : "Type your words here.",
    ...(linked ? { contentKey: "content.text" } : {}),
    override: false,
    fontFamily: "Nunito",
    fontSizePt: 22,
    align: "left",
    bold: false,
    italic: false,
    lineHeight: 1.4,
    color: "#1E2B26",
  });

  router.post("/:id/pages", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const { kind = "BLANK", afterPageId } = z
      .object({
        kind: z.enum(["BLANK", "PICTURE"]).optional(),
        afterPageId: z.string().max(64).optional(),
      })
      .parse(req.body ?? {});
    if (pages.length >= MAX_PAGES)
      throw new HttpError(
        409,
        "NOT_READY",
        `A book can have up to ${MAX_PAGES} pages.`,
      );
    const model = pages.find((p) => p.scene)?.scene;
    if (!model)
      throw new HttpError(
        409,
        "NOT_READY",
        "There are no pages to copy the size from yet.",
      );
    const picture = kind === "PICTURE";
    const pageId = `pg_${randomUUID().slice(0, 8)}`;
    const scene = {
      widthMm: model.widthMm,
      heightMm: model.heightMm,
      background: "#FFFFFF",
      elements: [starterText(model.widthMm, model.heightMm, picture, picture)],
    };
    await repos.pages.insert(req.auth.workspaceId, book.id, {
      id: pageId,
      order: pages.length + 1,
      type: picture ? "STORY" : "PARENT_GUIDE",
      content: picture ? { text: scene.elements[0].text } : {},
      scene,
    });
    const ids = pages.map((p) => p.pageId);
    ids.splice(slotAfter(pages, afterPageId), 0, pageId);
    reply(req, res, { pageId, ...(await settle(req, book, ids)) }, 201);
  });

  router.post("/:id/pages/:pageId/duplicate", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);
    if (page.type === "FRONT_COVER" || page.type === "BACK_COVER")
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "A book has one front cover and one back cover, so a cover cannot be copied.",
      );
    if (pages.length >= MAX_PAGES)
      throw new HttpError(
        409,
        "NOT_READY",
        `A book can have up to ${MAX_PAGES} pages.`,
      );
    const pageId = `pg_${randomUUID().slice(0, 8)}`;
    await repos.pages.insert(req.auth.workspaceId, book.id, {
      id: pageId,
      order: pages.length + 1,
      type: page.type,
      content: page.content ?? {},
      scene: page.scene,
      assetIds: page.assetIds ?? [],
    });
    const ids = pages.map((p) => p.pageId);
    ids.splice(ids.indexOf(page.pageId) + 1, 0, pageId);
    reply(req, res, { pageId, ...(await settle(req, book, ids)) }, 201);
  });

  router.delete("/:id/pages/:pageId", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const page = findPage(pages, req.params.pageId);
    if (page.type === "FRONT_COVER" || page.type === "BACK_COVER")
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "The covers cannot be deleted. Change what is on them instead.",
      );
    if (pages.length <= MIN_PAGES)
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        `A book needs at least ${MIN_PAGES} pages.`,
      );
    await repos.pages.remove(req.auth.workspaceId, book.id, page.pageId);
    reply(
      req,
      res,
      await settle(
        req,
        book,
        pages.filter((p) => p.pageId !== page.pageId).map((p) => p.pageId),
      ),
    );
  });

  router.put("/:id/pages/order", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const { pageIds } = z
      .object({ pageIds: z.array(z.string().max(64)).max(MAX_PAGES) })
      .parse(req.body ?? {});
    const known = new Map(pages.map((p) => [p.pageId, p]));
    if (
      pageIds.length !== pages.length ||
      new Set(pageIds).size !== pageIds.length ||
      pageIds.some((id) => !known.has(id))
    ) {
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "The new order must list every page exactly once.",
      );
    }
    if (!edgesOk(pageIds.map((id) => known.get(id))))
      throw new HttpError(
        422,
        "VALIDATION_FAILED",
        "The front cover stays first and the back cover stays last.",
      );
    reply(req, res, await settle(req, book, pageIds));
  });

  // The founder's decision that the book is ready. Critical findings need to be acknowledged out loud.
  router.post("/:id/approve", editor, async (req, res) => {
    const book = await loadBook(req);
    const pages = await loadPages(req, book);
    const { acknowledgeIssues = false } = z
      .object({ acknowledgeIssues: z.boolean().optional() })
      .parse(req.body ?? {});
    const summary = await refreshQuality(req.auth.workspaceId, book);
    if (summary.critical > 0 && !acknowledgeIssues) {
      throw new HttpError(
        409,
        "ISSUES_NOT_ACKNOWLEDGED",
        `The quality report still has ${summary.critical} must-fix finding${summary.critical === 1 ? "" : "s"}. Fix them, or approve anyway by acknowledging them.`,
        { critical: summary.critical },
      );
    }
    const updated = await repos.books.update(req.auth.workspaceId, book.id, {
      status: "APPROVED",
      approvedAt: new Date().toISOString(),
    });
    reply(req, res, {
      status: updated.status,
      approvedAt: updated.approvedAt ?? new Date().toISOString(),
      pages: pages.length,
      quality: summary,
      acknowledgedIssues: summary.critical > 0,
    });
  });
}
