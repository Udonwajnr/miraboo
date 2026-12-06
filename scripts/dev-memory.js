// Try the whole system with no MongoDB: the API and the worker run in this one process and keep
// data in memory (it disappears when you stop it). Pictures and PDFs still go to ./data.
// Needs Redis (docker compose up -d). Sign in with OWNER_EMAIL and OWNER_PASSWORD from .env.
import { loadEnv } from "@mirabo/contracts";
import { createMemoryRepos, ensureOwner, seedRegistry, seedDemoBook } from "@mirabo/db";
import { createAdapter, createLedger, ratesFromEnv } from "@mirabo/ai";
import { createQueueClient } from "@mirabo/queue";
import { createStorage } from "@mirabo/storage";
import { createApp } from "../apps/api/src/app.js";
import { createLogger } from "../apps/api/src/logger.js";
import { createOrchestrator } from "../apps/worker/src/orchestrator/orchestrator.js";
import { createHandlers } from "../apps/worker/src/handlers/index.js";
import { startWorkers } from "../apps/worker/src/queues/workers.js";

const env = loadEnv();
if (!env.OWNER_EMAIL || !env.OWNER_PASSWORD) {
  console.error("Set OWNER_EMAIL and OWNER_PASSWORD in .env first.");
  process.exit(1);
}
const repos = createMemoryRepos();
await seedRegistry(repos);
const { workspace } = await ensureOwner(repos, { email: env.OWNER_EMAIL, password: env.OWNER_PASSWORD });
await seedDemoBook(repos, workspace.id);

const prefix = `mirabo-mem-${Date.now()}`; // a fresh queue namespace, so old jobs from another run never leak in
const queue = createQueueClient(env.REDIS_URL, { prefix });
const storage = createStorage(env);
const ai = createAdapter(env);
const ledger = createLedger({ repos, rates: ratesFromEnv(env) });
const orchestrator = createOrchestrator({
  repos,
  enqueue: (m) => queue.enqueue(m),
  handlers: createHandlers({ adapter: ai, repos, ledger, storage, mockDelayMs: env.MOCK_STAGE_DELAY_MS, chromiumPath: env.CHROMIUM_PATH }),
});
const workers = startWorkers({ redisUrl: env.REDIS_URL, orchestrator, prefix, logger: console });
const app = createApp({ env, repos, queue, storage, ai, logger: createLogger({ level: "info" }) });
const server = app.listen(env.PORT, () => console.log(`API and worker running on http://localhost:${env.PORT} (${env.AI_MODE} mode, in-memory data). Sign in as ${env.OWNER_EMAIL}.`));

async function shutdown() {
  server.close();
  await workers.close();
  await queue.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
