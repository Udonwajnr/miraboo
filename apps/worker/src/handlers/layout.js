import { createHash } from "node:crypto";
import sharp from "sharp";
import {
  composePage,
  runPreflight,
  planResample,
  resampleNotes,
  BLEED_MM,
  PRINT_DPI,
} from "@mirabo/layout";
import { planExercises } from "@mirabo/exercises";
import { renderBookPdf } from "@mirabo/render";
import { TEMPLATE_REGISTRY, DEFAULT_THEME } from "@mirabo/db";
import { AdapterError } from "@mirabo/ai";
import { pageDimensionsMm } from "@mirabo/contracts";

/**
 * COMPOSE, PREFLIGHT and DRAFT_PDF. None of these call an AI provider, so they cost nothing
 * and give the same result every time for the same book.
 */
export function createLayoutHandlers({ repos, storage, executablePath }) {
  async function load(job) {
    const book = await repos.books.getById(job.bookId);
    const pages = await repos.pages.list(job.workspaceId, job.bookId);
    const assets = await repos.assets.listByBook(job.workspaceId, job.bookId);
    const assetsById = new Map(assets.map((a) => [a.id, a]));
    return { book, pages, assetsById };
  }

  async function catalog() {
    const stored = await repos.templates.list();
    const themes = await repos.themes.list();
    // Built-in templates fill any the database does not have yet, so new templates work without re-seeding.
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

  async function COMPOSE({ job }) {
    const { book, pages, assetsById } = await load(job);
    if (!pages.length)
      throw new AdapterError(
        "NOT_READY",
        "There are no pages to lay out. Write the manuscript first.",
        { retryable: false },
      );
    const { templates, theme } = await catalog();
    const brief = {
      ...book.brief,
      category: book.categoryKey ?? book.brief.category,
    };
    const exercises = planExercises({ pages, brief, bookId: book.id });
    const used = {};
    const warnings = [];
    for (const page of pages) {
      const {
        scene,
        templateKey,
        warnings: w,
      } = composePage({
        page: { ...page, pageId: page.pageId },
        book,
        brief,
        templates,
        theme,
        assetsById,
        exercises,
        pageSize: book.brief.pageSize ?? "A4",
        sizeMm: pageDimensionsMm(book.brief.pageSize, book.brief.customSize),
      });
      await repos.pages.update(job.workspaceId, job.bookId, page.pageId, {
        scene,
      });
      used[page.pageId] = templateKey;
      warnings.push(...w.map((x) => ({ ...x, pageId: page.pageId })));
    }
    return { pages: pages.length, templates: used, warnings };
  }

  async function PREFLIGHT({ job }) {
    const { book, pages, assetsById } = await load(job);
    const brief = book.brief;
    const report = runPreflight({
      book,
      brief,
      pages,
      assetsById,
      blueprint: book.outline?.blueprint,
    });
    await repos.reports.create({
      workspaceId: job.workspaceId,
      bookId: job.bookId,
      revision: job.revision,
      jobId: job.id,
      summary: report.summary,
      issues: report.issues,
    });
    // Findings never stop the job. A person reads them in review; that step is mandatory either way.
    return report.summary;
  }

  async function DRAFT_PDF({ job }) {
    const { pages, assetsById } = await load(job);
    const missing = pages.filter((p) => !p.scene?.elements?.length);
    if (missing.length)
      throw new AdapterError(
        "NOT_READY",
        `Pages not laid out yet: ${missing.map((p) => p.pageId).join(", ")}.`,
        { retryable: false },
      );

    const dataUrls = new Map();
    for (const a of assetsById.values()) {
      dataUrls.set(
        a.id,
        `data:${a.mimeType};base64,${(await storage.get(a.storageKey)).toString("base64")}`,
      );
    }
    const { pdf, overflow, pageCount } = await renderBookPdf({
      pages,
      assetUrl: (id) => dataUrls.get(id) ?? "",
      draft: true,
      executablePath,
    }).catch((err) => {
      if (err.code === "BROWSER_UNAVAILABLE")
        throw new AdapterError("RENDER_UNAVAILABLE", err.message, {
          retryable: false,
        });
      throw err;
    });

    const checksum = createHash("sha256").update(pdf).digest("hex");
    const key = `workspaces/${job.workspaceId}/books/${job.bookId}/exports/draft-r${job.revision}-${checksum.slice(0, 12)}.pdf`;
    await storage.put(key, pdf, { contentType: "application/pdf" });
    const notes = overflow.map(
      (o) =>
        `Text on ${o.pageId} overflows its box in the browser (${o.element}).`,
    );
    const exp = await repos.exports.create({
      workspaceId: job.workspaceId,
      bookId: job.bookId,
      revision: job.revision,
      jobId: job.id,
      format: "PDF",
      storageKey: key,
      checksum,
      sizeBytes: pdf.length,
      pageCount,
      watermarked: true,
      notes,
    });

    if (overflow.length) {
      // Real-font measurement found problems the estimate missed: add them to the latest report.
      const latest = await repos.reports.latest(job.workspaceId, job.bookId);
      const issues = [
        ...(latest?.issues ?? []),
        ...overflow.map((o) => ({
          severity: "CRITICAL",
          code: "TEXT_OVERFLOW_RENDERED",
          pageId: o.pageId,
          message: `Text on ${o.pageId} overflows when drawn with real fonts.`,
          evidence: { element: o.element },
        })),
      ];
      const summary = {
        ...(latest?.summary ?? {}),
        critical: issues.filter((i) => i.severity === "CRITICAL").length,
        printReady: false,
      };
      await repos.reports.create({
        workspaceId: job.workspaceId,
        bookId: job.bookId,
        revision: job.revision,
        jobId: job.id,
        summary,
        issues,
      });
    }
    return {
      exportId: exp.id,
      sizeBytes: pdf.length,
      pageCount,
      overflow: overflow.length,
    };
  }

  /**
   * The file for a printer. Pictures are enlarged to 300 dpi at the size they are printed, artwork
   * runs into a 3.175 mm bleed, pages are numbered, and there is no DRAFT mark. Resampling adds no
   * real detail, so the notes say plainly which pictures started soft.
   */
  async function PRINT_PDF({ job }) {
    const { book, pages, assetsById } = await load(job);
    if (book.status !== "APPROVED")
      throw new AdapterError(
        "NOT_READY",
        "Only an approved book can be exported for print.",
        { retryable: false },
      );
    const missing = pages.filter((p) => !p.scene?.elements?.length);
    if (missing.length)
      throw new AdapterError(
        "NOT_READY",
        `Pages not laid out yet: ${missing.map((p) => p.pageId).join(", ")}.`,
        { retryable: false },
      );
    const options = job.options ?? {};

    const plan = planResample({
      pages,
      assetsById,
      bleedMm: BLEED_MM,
      targetDpi: PRINT_DPI,
    });
    const dataUrls = new Map();
    for (const a of assetsById.values()) {
      const bytes = await storage.get(a.storageKey);
      const scale = plan.get(a.id)?.scale ?? 1;
      if (scale <= 1) {
        dataUrls.set(
          a.id,
          `data:${a.mimeType};base64,${bytes.toString("base64")}`,
        );
        continue;
      }
      const image = sharp(bytes).resize({
        width: Math.round(a.width * scale),
        height: Math.round(a.height * scale),
        kernel: "lanczos3",
      });
      const meta = await sharp(bytes).metadata();
      // JPEG keeps a book of enlarged pictures a sensible size; pictures with transparency stay PNG.
      const out = meta.hasAlpha
        ? await image.png({ compressionLevel: 9 }).toBuffer()
        : await image
            .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
            .toBuffer();
      dataUrls.set(
        a.id,
        `data:${meta.hasAlpha ? "image/png" : "image/jpeg"};base64,${out.toString("base64")}`,
      );
    }

    const print = {
      bleedMm: BLEED_MM,
      pageNumbers: options.pageNumbers !== false,
      footerText: options.footerText || "",
    };
    const { pdf, overflow, pageCount } = await renderBookPdf({
      pages,
      assetUrl: (id) => dataUrls.get(id) ?? "",
      draft: false,
      print,
      executablePath,
    }).catch((err) => {
      if (err.code === "BROWSER_UNAVAILABLE")
        throw new AdapterError("RENDER_UNAVAILABLE", err.message, {
          retryable: false,
        });
      throw err;
    });

    const checksum = createHash("sha256").update(pdf).digest("hex");
    const key = `workspaces/${job.workspaceId}/books/${job.bookId}/exports/print-r${job.revision}-${checksum.slice(0, 12)}.pdf`;
    await storage.put(key, pdf, { contentType: "application/pdf" });
    const notes = [
      `Page size with bleed: ${(pages[0].scene.widthMm + 2 * BLEED_MM).toFixed(1)} by ${(pages[0].scene.heightMm + 2 * BLEED_MM).toFixed(1)} mm (3.175 mm bleed on every side).`,
      ...resampleNotes(plan),
      ...overflow.map(
        (o) =>
          `Text on ${o.pageId} overflows its box in the browser (${o.element}).`,
      ),
    ];
    const exp = await repos.exports.create({
      workspaceId: job.workspaceId,
      bookId: job.bookId,
      revision: job.revision,
      jobId: job.id,
      format: "PDF",
      storageKey: key,
      checksum,
      sizeBytes: pdf.length,
      pageCount,
      watermarked: false,
      print: true,
      bleedMm: BLEED_MM,
      notes,
    });
    return {
      exportId: exp.id,
      sizeBytes: pdf.length,
      pageCount,
      enlarged: [...plan.values()].filter((r) => r.scale > 1).length,
      overflow: overflow.length,
    };
  }

  return { COMPOSE, PREFLIGHT, DRAFT_PDF, PRINT_PDF };
}
