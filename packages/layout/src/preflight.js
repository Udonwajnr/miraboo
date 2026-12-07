import { sceneSchema, pageNeedsArt, judgeLineArt } from "@mirabo/contracts";
import { checkExercise } from "@mirabo/exercises";
import { estimateText } from "./fit.js";

const MM_PER_INCH = 25.4;
const MIN_DPI_ERROR = 150; // below this, print looks soft
const TARGET_DPI = 300; // the spec's target
const SAFE_MARGIN_MM = 8;

const issue = (severity, code, pageId, message, evidence) => ({
  severity,
  code,
  pageId,
  message,
  ...(evidence ? { evidence } : {}),
});

/** Effective resolution of a picture at the size it is placed, counting the part cropped away by "cover". */
export function effectiveDpi({ asset, element }) {
  const scale =
    element.fit === "cover"
      ? Math.min(asset.width / element.w, asset.height / element.h)
      : Math.min(asset.width / element.w, asset.height / element.h);
  return Math.round(scale * MM_PER_INCH);
}

function cropFraction({ asset, element }) {
  const imageRatio = asset.width / asset.height;
  const boxRatio = element.w / element.h;
  return imageRatio > boxRatio
    ? 1 - boxRatio / imageRatio
    : 1 - imageRatio / boxRatio;
}

/**
 * Checks before anyone looks at the book. Returns findings, never throws. CRITICAL means "do not
 * print yet"; WARNING means "look at this"; INFO is a reminder. Human review is always needed.
 */
export function runPreflight({ brief, pages, assetsById, blueprint = null }) {
  const issues = [];
  const walk = (els, fn) =>
    els.forEach((e) => {
      fn(e);
      if (e.type === "group") walk(e.children, fn);
    });

  if (pages.length !== brief.totalPages) {
    issues.push(
      issue(
        "CRITICAL",
        "PAGE_COUNT",
        null,
        `The book has ${pages.length} pages but ${brief.totalPages} were requested.`,
      ),
    );
  }
  pages.forEach((p, i) => {
    if (p.order !== i + 1)
      issues.push(
        issue(
          "CRITICAL",
          "PAGE_ORDER",
          p.pageId,
          `Page ${p.pageId} is at position ${i + 1} but has order ${p.order}.`,
        ),
      );
  });

  const bpType = new Map((blueprint?.pages ?? []).map((p) => [p.id, p.type]));
  for (const page of pages) {
    const parsed = sceneSchema.safeParse(page.scene);
    if (!parsed.success) {
      issues.push(
        issue(
          "CRITICAL",
          "SCENE_INVALID",
          page.pageId,
          `The layout of ${page.pageId} is not valid: ${parsed.error.issues[0]?.message}`,
        ),
      );
      continue;
    }
    const scene = parsed.data;
    if (scene.elements.length === 0)
      issues.push(
        issue(
          "CRITICAL",
          "EMPTY_PAGE",
          page.pageId,
          `Page ${page.pageId} has nothing on it.`,
        ),
      );

    const hasImage = scene.elements.some((e) => e.type === "image");
    if (pageNeedsArt(page.type) && !hasImage)
      issues.push(
        issue(
          "CRITICAL",
          "MISSING_ART",
          page.pageId,
          `Page ${page.pageId} (${bpType.get(page.pageId) ?? page.type}) has no picture.`,
        ),
      );

    walk(scene.elements, (el) => {
      if (el.type === "image") {
        const asset = assetsById.get(el.assetId);
        if (!asset) {
          issues.push(
            issue(
              "CRITICAL",
              "ASSET_MISSING",
              page.pageId,
              `The picture on ${page.pageId} cannot be found.`,
            ),
          );
          return;
        }
        const dpi = effectiveDpi({ asset, element: el });
        if (dpi < MIN_DPI_ERROR)
          issues.push(
            issue(
              "CRITICAL",
              "LOW_RESOLUTION",
              page.pageId,
              `The picture on ${page.pageId} is ${dpi} dpi at print size. It needs a larger image before printing.`,
              { dpi, pixels: `${asset.width}x${asset.height}` },
            ),
          );
        else if (dpi < TARGET_DPI)
          issues.push(
            issue(
              "WARNING",
              "BELOW_TARGET_DPI",
              page.pageId,
              `The picture on ${page.pageId} is ${dpi} dpi, the target is ${TARGET_DPI}.`,
              { dpi },
            ),
          );
        const crop = cropFraction({ asset, element: el });
        if (el.fit === "cover" && crop > 0.2)
          issues.push(
            issue(
              "WARNING",
              "HEAVY_CROP",
              page.pageId,
              `About ${Math.round(crop * 100)}% of the picture on ${page.pageId} is cropped away.`,
              { crop: Math.round(crop * 100) },
            ),
          );
        if (asset.reviewStatus === "REJECTED")
          issues.push(
            issue(
              "CRITICAL",
              "ASSET_REJECTED",
              page.pageId,
              `The picture on ${page.pageId} was rejected in review.`,
            ),
          );
        if (page.type === "COLORING") {
          for (const f of judgeLineArt(asset.metadata?.lineArt))
            issues.push(
              issue(
                f.severity,
                f.code,
                page.pageId,
                `${f.message} (page ${page.pageId})`,
                asset.metadata.lineArt,
              ),
            );
        }
      } else if (el.type === "text") {
        const fit = estimateText({
          text: el.text,
          widthMm: el.w,
          heightMm: el.h,
          fontSizePt: el.fontSizePt,
          lineHeight: el.lineHeight,
        });
        if (!fit.fits)
          issues.push(
            issue(
              "CRITICAL",
              "TEXT_OVERFLOW",
              page.pageId,
              `Text on ${page.pageId} does not fit its box.`,
              { element: el.id },
            ),
          );
        if (
          el.x < SAFE_MARGIN_MM ||
          el.y < SAFE_MARGIN_MM ||
          el.x + el.w > scene.widthMm - SAFE_MARGIN_MM ||
          el.y + el.h > scene.heightMm - SAFE_MARGIN_MM
        ) {
          issues.push(
            issue(
              "WARNING",
              "SAFE_MARGIN",
              page.pageId,
              `Text on ${page.pageId} is closer than ${SAFE_MARGIN_MM} mm to the page edge.`,
              { element: el.id },
            ),
          );
        }
      } else if (el.type === "vectorExercise") {
        if (el.payload?.placeholder) {
          issues.push(
            issue(
              "WARNING",
              "EXERCISE_PLACEHOLDER",
              page.pageId,
              `Page ${page.pageId} still has a placeholder where the exercise belongs.`,
            ),
          );
        } else {
          for (const problem of checkExercise({
            exerciseKind: el.exerciseKind,
            seed: el.seed,
            payload: el.payload,
            widthMm: el.w,
            heightMm: el.h,
          })) {
            issues.push(
              issue(
                "CRITICAL",
                "EXERCISE_INVALID",
                page.pageId,
                `${problem} (page ${page.pageId})`,
                { element: el.id },
              ),
            );
          }
        }
      }
    });
  }

  // The same picture on two coloring pages means a repeat.
  const seenOn = new Map();
  for (const page of pages) {
    if (page.type !== "COLORING") continue;
    for (const id of page.assetIds ?? [])
      seenOn.set(id, [...(seenOn.get(id) ?? []), page.pageId]);
  }
  for (const [, on] of seenOn)
    if (on.length > 1)
      issues.push(
        issue(
          "WARNING",
          "DUPLICATE_PICTURE",
          on[1],
          `Pages ${on.join(" and ")} show the same picture.`,
        ),
      );

  const pending = [...assetsById.values()].filter(
    (a) => a.reviewStatus === "PENDING",
  ).length;
  issues.push(
    issue(
      "INFO",
      "HUMAN_REVIEW_REQUIRED",
      null,
      `${pending} picture(s) are waiting for review. Check them for stray text, odd hands, consistency and suitability for children.`,
    ),
  );

  const count = (s) => issues.filter((i) => i.severity === s).length;
  const summary = {
    critical: count("CRITICAL"),
    warnings: count("WARNING"),
    info: count("INFO"),
    pages: pages.length,
    printReady: count("CRITICAL") === 0,
  };
  return { summary, issues };
}
