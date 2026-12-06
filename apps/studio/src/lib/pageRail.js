// Rules for moving pages in the page strip. The server checks the same rules.

/** The front cover stays first and the back cover stays last. */
export function canPlace(pages, from, to) {
  if (from === to || to < 0 || to >= pages.length) return false;
  const moving = pages[from];
  if (moving.type === "FRONT_COVER" || moving.type === "BACK_COVER") return false;
  const front = pages[0]?.type === "FRONT_COVER";
  const back = pages.at(-1)?.type === "BACK_COVER";
  if (front && to === 0) return false;
  if (back && to === pages.length - 1) return false;
  return true;
}

export function reorder(pages, from, to) {
  if (!canPlace(pages, from, to)) return pages;
  const next = [...pages];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next.map((p, i) => ({ ...p, order: i + 1 }));
}

export const isCover = (page) => page.type === "FRONT_COVER" || page.type === "BACK_COVER";