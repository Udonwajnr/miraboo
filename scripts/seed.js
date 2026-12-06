// Creates the category registry, templates, brand kit, the owner account and the Milo demo book.
// Safe to run more than once.
import { loadEnv } from "@mirabo/contracts";
import { connectDb, disconnectDb, ensureIndexes, createMongoRepos, ensureOwner, seedRegistry, seedDemoBook } from "@mirabo/db";

const env = loadEnv();
if (!env.OWNER_EMAIL || !env.OWNER_PASSWORD) {
  console.error("Set OWNER_EMAIL and OWNER_PASSWORD in .env first.");
  process.exit(1);
}
if (env.OWNER_PASSWORD.length < 12) {
  console.error("OWNER_PASSWORD must be at least 12 characters.");
  process.exit(1);
}

await connectDb(env.MONGODB_URI);
await ensureIndexes();
const repos = createMongoRepos();

const registry = await seedRegistry(repos);
const { user, workspace, created } = await ensureOwner(repos, { email: env.OWNER_EMAIL, password: env.OWNER_PASSWORD });
const demo = await seedDemoBook(repos, workspace.id);

console.log(`Registry: ${registry.categories} categories, ${registry.templates} templates`);
console.log(`Owner: ${user.email} (${created ? "created" : "already existed"})`);
console.log(`Demo book: ${demo.book.title} (${demo.created ? "created" : "already existed"})`);
await disconnectDb();
