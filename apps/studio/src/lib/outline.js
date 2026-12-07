// Plan editing helpers with no screen in them.
export const PAGE_TYPES = [
  "FRONT_COVER",
  "BACK_COVER",
  "TITLE",
  "COPYRIGHT",
  "STORY",
  "ACTIVITY",
  "TRACING",
  "COUNTING",
  "MATCHING",
  "COLORING",
  "PUZZLE",
  "PARENT_GUIDE",
  "ANSWER_KEY",
  "CERTIFICATE",
  "ABOUT_AUTHOR",
  "BLANK",
];
export const pageTypeName = (t) => t.replaceAll("_", " ").toLowerCase();

/** Pages keep their ids when moved; only the order numbers follow the new positions. */
export const renumber = (pages) =>
  pages.map((p, i) => ({ ...p, order: i + 1 }));
export function movePage(pages, from, to) {
  if (to < 0 || to >= pages.length) return pages;
  const next = [...pages];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return renumber(next);
}
