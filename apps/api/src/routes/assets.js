import { Router } from "express";
import { notFound } from "../errors.js";
import { presentAsset } from "../presenters.js";

/** Read-only for now: list a book's assets, fetch one, download its bytes. Everything is workspace scoped. */
export function assetRoutes({ repos, storage }) {
  const router = Router();

  router.get("/:id", async (req, res) => {
    const asset = await repos.assets.get(req.auth.workspaceId, req.params.id);
    if (!asset) throw notFound("Asset");
    res.json({ data: presentAsset(asset), meta: { requestId: req.id } });
  });

  router.get("/:id/file", async (req, res) => {
    const asset = await repos.assets.get(req.auth.workspaceId, req.params.id);
    if (!asset) throw notFound("Asset");
    const bytes = await storage.get(asset.storageKey);
    res.set({
      "Content-Type": asset.mimeType ?? "application/octet-stream",
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
      ETag: `"${asset.hash}"`,
    });
    res.send(bytes);
  });

  return router;
}
