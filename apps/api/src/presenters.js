import { microsToUsd } from "@mirabo/db";
import { getCategory } from "@mirabo/contracts";

export const presentUser = (u) => ({ id: u.id, email: u.email, role: u.role });

export const presentBook = (b) => ({
  id: b.id,
  title: b.title,
  categoryKey: b.categoryKey,
  brief: b.brief,
  status: b.status,
  approvedAt: b.approvedAt ?? null,
  currentRevision: b.currentRevision,
  outline: b.outline?.blueprint
    ? {
        pageCount: b.outline.blueprint.pages.length,
        plannedAt: b.outline.plannedAt,
        approved:
          Boolean(b.outline.approvedAt) &&
          b.outline.revision === b.currentRevision,
        upToDate: b.outline.revision === b.currentRevision,
      }
    : null,
  budget: {
    limitUsd: microsToUsd(b.budget.limitMicros),
    reservedUsd: microsToUsd(b.budget.reservedMicros),
    spentUsd: microsToUsd(b.budget.spentMicros),
  },
  createdAt: b.createdAt,
  updatedAt: b.updatedAt,
});

export const presentPage = (p) => ({
  id: p.pageId,
  order: p.order,
  type: p.type,
  revision: p.revision,
  content: p.content,
  scene: p.scene,
});

export const presentJob = (j, steps) => ({
  id: j.id,
  bookId: j.bookId,
  revision: j.revision,
  kind: j.kind,
  options: j.options ?? null,
  state: j.state,
  stage: j.stage,
  progress: j.progress,
  estimatedCostUsd: microsToUsd(j.estimatedMicros ?? 0),
  retryCount: j.retryCount,
  cancelRequested: j.cancelRequested,
  error: j.error,
  createdAt: j.createdAt,
  finishedAt: j.finishedAt ?? null,
  ...(steps
    ? {
        steps: steps.map((s) => ({
          stage: s.stage,
          state: s.state,
          attempts: s.attempts,
          error: s.error,
          ...(s.stage === "ASSETS"
            ? {
                picturesDrawn: Object.keys(s.output?.pages ?? {}).length,
                sheetsDrawn: Object.keys(s.output?.sheets ?? {}).length,
              }
            : {}),
        })),
      }
    : {}),
});

export const presentCategory = (c) => {
  const meta = getCategory(c.key);
  return {
    key: c.key,
    name: c.name,
    enabled: c.enabled,
    status: c.enabled ? "enabled" : "coming_soon",
    ageMin: c.ageMin,
    ageMax: c.ageMax,
    priority: c.priority,
    group: meta?.group ?? "General Books",
    description: meta?.description ?? "",
    family: meta?.family ?? null,
    strategy: meta?.strategy ?? null,
    subcategories: meta?.subcategories ?? [],
    defaults: meta?.defaults ?? null,
    options: meta?.options ?? [],
    aliases: meta?.aliases ?? [],
    pageTypes: meta?.pageTypes ?? c.pageTypes ?? [],
  };
};

export const presentAsset = (a) => ({
  id: a.id,
  bookId: a.bookId,
  kind: a.kind,
  mimeType: a.mimeType,
  width: a.width,
  height: a.height,
  size: a.size,
  provider: a.provider,
  model: a.model,
  license: a.license,
  reviewStatus: a.reviewStatus,
  pageId: a.metadata?.pageId ?? null,
  characterId: a.metadata?.characterId ?? null,
  fileUrl: `/api/v1/assets/${a.id}/file`,
  createdAt: a.createdAt,
});

export const presentExport = (e) => ({
  id: e.id,
  bookId: e.bookId,
  revision: e.revision,
  format: e.format,
  sizeBytes: e.sizeBytes,
  pageCount: e.pageCount,
  checksum: e.checksum,
  watermarked: e.watermarked,
  print: Boolean(e.print),
  bleedMm: e.bleedMm ?? 0,
  notes: e.notes ?? [],
  createdAt: e.createdAt,
  fileUrl: `/api/v1/exports/${e.id}/file`,
});

export const presentReport = (r) => ({
  id: r.id,
  bookId: r.bookId,
  revision: r.revision,
  summary: r.summary,
  issues: r.issues,
  createdAt: r.createdAt,
});
