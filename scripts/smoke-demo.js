// End-to-end check against a running API and worker in demo mode:
// sign in, create a book, approve the budget, generate, and wait for the job to finish.
import { loadEnv } from "@mirabo/contracts";

const env = loadEnv();
const base = process.env.API_URL ?? `http://localhost:${env.PORT}`;
if (!env.OWNER_EMAIL || !env.OWNER_PASSWORD) throw new Error("Set OWNER_EMAIL and OWNER_PASSWORD in .env");

let cookie = "";
let csrf = "";
async function call(method, path, body, headers = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", cookie, ...(csrf ? { "x-csrf-token": csrf } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = set.map((c) => c.split(";")[0]).join("; ");
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${json?.error?.code}: ${json?.error?.message}`);
  return json;
}

const step = (msg) => console.log(`- ${msg}`);

const ready = await fetch(base + "/ready").then((r) => r.json());
step(`ready: ${ready.status} ${JSON.stringify(ready.checks)}`);
if (ready.status !== "ready") throw new Error("API is not ready. Are Mongo and Redis running?");

const login = await call("POST", "/api/v1/auth/login", { email: env.OWNER_EMAIL, password: env.OWNER_PASSWORD });
csrf = login.data.csrfToken;
step(`signed in as ${login.data.user.email}`);

const book = (await call("POST", "/api/v1/books", {
  prompt: "Smoke test: a rabbit named Milo learns to be brave",
  totalPages: 6,
  budgetUsd: 5,
  category: "STORYBOOK",
  mode: "guided",
  artDirection: { style: "soft watercolour" },
})).data;
step(`created book ${book.id}`);

async function waitFor(jobId, label) {
  const deadline = Date.now() + 90_000;
  let state = "QUEUED";
  let last = "";
  while (Date.now() < deadline && !["SUCCEEDED", "FAILED", "CANCELLED", "STALE"].includes(state)) {
    await new Promise((r) => setTimeout(r, 500));
    const j = (await call("GET", `/api/v1/jobs/${jobId}`)).data;
    state = j.state;
    const line = `${label}: ${j.state} ${j.stage ?? ""} ${j.progress?.done}/${j.progress?.total}`;
    if (line !== last) step(line);
    last = line;
    if (state === "FAILED") throw new Error(`${label} failed: ${JSON.stringify(j.error)}`);
  }
  if (state !== "SUCCEEDED") throw new Error(`${label} ended as ${state}`);
}

// Guided mode: plan the pages, approve the plan, then generate.
const plan = (await call("POST", `/api/v1/books/${book.id}/outline`, { approveBudget: true }, { "idempotency-key": `smoke-plan-${Date.now()}` })).data;
await waitFor(plan.id, "outline");
const outline = (await call("GET", `/api/v1/books/${book.id}/outline`)).data;
step(`outline has ${outline.blueprint.pages.length} pages: "${outline.blueprint.title}"`);
await call("POST", `/api/v1/books/${book.id}/outline/approve`, {});
step("outline approved");

const job = (await call("POST", `/api/v1/books/${book.id}/generate`, { approveBudget: true }, { "idempotency-key": `smoke-gen-${Date.now()}` })).data;
await waitFor(job.id, "generate");

const after = (await call("GET", `/api/v1/books/${book.id}`)).data;
const pages = (await call("GET", `/api/v1/books/${book.id}/pages`)).data;
const usage = (await call("GET", `/api/v1/books/${book.id}/usage`)).data;
const assets = (await call("GET", `/api/v1/books/${book.id}/assets`)).data;
const sheets = assets.filter((a) => a.kind === "CHARACTER_SHEET").length;
step(`book status: ${after.status}, pages: ${pages.length}, images: ${assets.length} (${sheets} character sheets), model calls: ${usage.length}, spent: $${after.budget.spentUsd}`);
if (assets.length < 2) throw new Error("No images were made");
const quality = (await call("GET", `/api/v1/books/${book.id}/quality`)).data;
const exportsList = (await call("GET", `/api/v1/books/${book.id}/exports`)).data;
step(`quality: ${quality.summary.critical} critical, ${quality.summary.warnings} warnings, print ready: ${quality.summary.printReady}; draft PDFs: ${exportsList.length}`);
if (!exportsList.length) throw new Error("No draft PDF was made");
if (pages.length !== 6 || !pages[2]?.content?.text) throw new Error("Pages or text are missing");
console.log(`Smoke test passed. Draft PDF: ${base}${exportsList[0].fileUrl} (open it while signed in) or run: npm run preview -- ${book.id}`);
