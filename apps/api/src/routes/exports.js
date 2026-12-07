import { Router } from "express";
import { notFound } from "../errors.js";
import { presentExport } from "../presenters.js";

/** Draft PDFs. Read-only, workspace scoped, always marked as drafts until a human approves the book. */
export function exportRoutes({ repos, storage }) {
  const router = Router();

  router.get("/:id", async (req, res) => {
    const exp = await repos.exports.get(req.auth.workspaceId, req.params.id);
    if (!exp) throw notFound("Export");
    res.json({ data: presentExport(exp), meta: { requestId: req.id } });
  });

  router.get("/:id/file", async (req, res) => {
    const exp = await repos.exports.get(req.auth.workspaceId, req.params.id);
    if (!exp) throw notFound("Export");
    const bytes = await storage.get(exp.storageKey);
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `${exp.print ? "print" : "draft"}-${exp.bookId}-r${exp.revision}.pdf`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      ETag: `"${exp.checksum}"`,
    });
    res.send(bytes);
  });

  return router;
}
