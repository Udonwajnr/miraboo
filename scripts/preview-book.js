// Writes a plain web page you can open in a browser to look at a book: every page with its
// text and picture. Usage: npm run preview -- <bookId>   (or leave the id out for the newest book)
import fs from "node:fs/promises";
import path from "node:path";
import { loadEnv } from "@mirabo/contracts";
import { connectDb, disconnectDb, createMongoRepos, models } from "@mirabo/db";
import { createStorage } from "@mirabo/storage";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const env = loadEnv();
await connectDb(env.MONGODB_URI);
const repos = createMongoRepos();
const storage = createStorage(env);

let bookId = process.argv[2];
if (!bookId) {
  const newest = await models.Book.findOne({ archivedAt: null }).sort({ updatedAt: -1 }).lean();
  if (!newest) throw new Error("No books found. Run the smoke test first.");
  bookId = String(newest._id);
}
const book = await repos.books.getById(bookId);
if (!book) throw new Error(`Book ${bookId} not found`);
const pages = await repos.pages.list(book.workspaceId, book.id);
const assets = await repos.assets.listByBook(book.workspaceId, book.id);
const usage = await repos.usage.listByBook(book.workspaceId, book.id);

const out = path.resolve(env.STORAGE_ROOT, "preview", book.id);
await fs.mkdir(path.join(out, "img"), { recursive: true });
const fileFor = async (asset) => {
  const name = `${asset.id}.${asset.mimeType === "image/jpeg" ? "jpg" : asset.mimeType === "image/webp" ? "webp" : "png"}`;
  await fs.writeFile(path.join(out, "img", name), await storage.get(asset.storageKey));
  return `img/${name}`;
};

const sheets = [];
for (const a of assets.filter((x) => x.kind === "CHARACTER_SHEET")) sheets.push(`<figure><img src="${await fileFor(a)}"><figcaption>Character sheet: ${esc(a.metadata?.characterId)}</figcaption></figure>`);

const cards = [];
for (const p of pages) {
  const art = assets.find((a) => a.id === (p.assetIds?.[0] ?? p.content?.heroAssetId));
  const c = p.content ?? {};
  cards.push(`<section><h3>Page ${p.order} <small>${esc(p.type)} (${esc(p.pageId)})</small></h3>
    ${art ? `<img src="${await fileFor(art)}">` : '<div class="none">no picture for this page type</div>'}
    ${c.title ? `<h4>${esc(c.title)}</h4>` : ""}${c.text ? `<p>${esc(c.text)}</p>` : ""}${c.instructions ? `<p class="ins">${esc(c.instructions)}</p>` : ""}
    ${c.items?.length ? `<ul>${c.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : ""}</section>`);
}
const spent = usage.reduce((n, u) => n + (u.actualMicros ?? 0), 0) / 1e6;
const html = `<!doctype html><meta charset="utf-8"><title>${esc(book.title)}</title>
<style>body{font:16px system-ui;margin:24px;background:#faf6ee;color:#222}h1{margin:0}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px}
section,figure{background:#fff;border-radius:10px;padding:12px;margin:0;box-shadow:0 1px 4px #0002}img{width:100%;border-radius:6px}small{color:#888;font-weight:400}.ins{color:#666;font-style:italic}.none{padding:40px 0;text-align:center;color:#aaa}</style>
<h1>${esc(book.title)}</h1><p>Status ${esc(book.status)}. ${pages.length} pages, ${assets.length} images, ${usage.length} model calls, $${spent.toFixed(4)} spent. This is a working preview, not the final layout.</p>
${sheets.length ? `<h2>Characters</h2><div class="grid">${sheets.join("")}</div>` : ""}<h2>Pages</h2><div class="grid">${cards.join("")}</div>`;
await fs.writeFile(path.join(out, "index.html"), html);
console.log(`Preview written. Open this file in your browser:\n${path.join(out, "index.html")}`);
await disconnectDb();
