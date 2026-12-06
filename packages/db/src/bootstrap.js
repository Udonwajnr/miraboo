import { hashPassword } from "./security.js";
import { CATEGORY_REGISTRY, TEMPLATE_REGISTRY, DEFAULT_THEME, DEMO_BRIEF, buildDemoPages } from "./seed-data.js";
import { usdToMicros } from "./money.js";

/** Create the first owner and their workspace, once. Safe to run again. */
export async function ensureOwner(repos, { email, password }) {
  let user = await repos.users.findByEmail(email);
  let created = false;
  if (!user) {
    user = await repos.users.create({ email, passwordHash: await hashPassword(password), role: "OWNER" });
    created = true;
  }
  let workspace = await repos.workspaces.findFirstForUser(user.id);
  if (!workspace) workspace = await repos.workspaces.create({ name: "Mirabo", ownerId: user.id });
  return { user, workspace, created };
}

/** Category registry, templates and brand kit. Upserts, so re-running updates in place. */
export async function seedRegistry(repos) {
  await repos.categories.upsertMany(CATEGORY_REGISTRY);
  await repos.templates.upsertMany(TEMPLATE_REGISTRY);
  await repos.themes.upsertMany([DEFAULT_THEME]);
  return { categories: CATEGORY_REGISTRY.length, templates: TEMPLATE_REGISTRY.length };
}

/** The four-page Milo demo book, created once per workspace. */
export async function seedDemoBook(repos, workspaceId) {
  const existing = (await repos.books.list(workspaceId)).find((b) => b.title === DEMO_BRIEF.title);
  if (existing) return { book: existing, created: false };
  const book = await repos.books.create(workspaceId, {
    title: DEMO_BRIEF.title,
    categoryKey: DEMO_BRIEF.category,
    brief: DEMO_BRIEF,
    limitMicros: usdToMicros(DEMO_BRIEF.budgetUsd),
  });
  await repos.pages.replaceAll(workspaceId, book.id, buildDemoPages());
  return { book, created: true };
}
