import { loadEnv, redactEnv } from "@mirabo/contracts";
import { connectDb, disconnectDb, ensureIndexes, createMongoRepos } from "@mirabo/db";
import { createQueueClient } from "@mirabo/queue";
import { createStorage } from "@mirabo/storage";
import { createAdapter } from "@mirabo/ai";
import { createApp } from "./app.js";
import { createLogger } from "./logger.js";

const env = loadEnv();
const logger = createLogger({ level: env.NODE_ENV === "production" ? "info" : "debug" });
logger.info("starting", { env: redactEnv(env) });

await connectDb(env.MONGODB_URI);
await ensureIndexes();

const repos = createMongoRepos();
const queue = createQueueClient(env.REDIS_URL);
const storage = createStorage(env);
const ai = createAdapter(env);
const app = createApp({ env, repos, queue, storage, ai, logger });

const server = app.listen(env.PORT, () => logger.info("listening", { port: env.PORT, aiMode: env.AI_MODE }));

async function shutdown(signal) {
  logger.info("shutting down", { signal });
  server.close();
  await queue.close();
  await disconnectDb();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
