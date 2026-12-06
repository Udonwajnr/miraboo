import { loadEnv } from "@mirabo/contracts";
import { connectDb, disconnectDb, createMongoRepos } from "@mirabo/db";
import { createAdapter, createLedger, ratesFromEnv } from "@mirabo/ai";
import { createQueueClient } from "@mirabo/queue";
import { createStorage } from "@mirabo/storage";
import { createOrchestrator } from "./orchestrator/orchestrator.js";
import { createHandlers } from "./handlers/index.js";
import { startWorkers } from "./queues/workers.js";

const env = loadEnv();

await connectDb(env.MONGODB_URI);
const repos = createMongoRepos();
const queue = createQueueClient(env.REDIS_URL);
const adapter = createAdapter(env);
const storage = createStorage(env);
const ledger = createLedger({ repos, rates: ratesFromEnv(env) });
const orchestrator = createOrchestrator({
  repos,
  enqueue: (msg) => queue.enqueue(msg),
  handlers: createHandlers({ adapter, repos, ledger, storage, mockDelayMs: env.MOCK_STAGE_DELAY_MS, chromiumPath: env.CHROMIUM_PATH }),
});

// Pick up work that was interrupted by a crash or restart before taking new work.
const { requeued } = await orchestrator.recover();
const workers = startWorkers({ redisUrl: env.REDIS_URL, orchestrator });
console.log(`Worker ready (${env.AI_MODE} mode). Recovered ${requeued} interrupted step(s).`);
if (env.AI_MODE === "live") {
  console.log("Live mode: outline, manuscript, art bible and images are real. Layout, quality checks and the draft PDF run in code.");
}

async function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  await workers.close();
  await queue.close();
  await disconnectDb();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
