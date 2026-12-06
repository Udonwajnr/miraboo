import { test, before, after } from "node:test";
import mongoose from "mongoose";
import { connectDb, disconnectDb, ensureIndexes, createMongoRepos } from "../src/index.js";
import { runReposContract } from "./repos-contract.js";

// Runs the same contract against a real MongoDB. Start one with `docker compose up -d`,
// then:  MONGODB_URI_TEST=mongodb://localhost:27017/mirabo_test npm test
const uri = process.env.MONGODB_URI_TEST;

if (!uri) {
  test("MongoDB repository contract (skipped: set MONGODB_URI_TEST to run it)", { skip: true }, () => {});
} else {
  before(async () => {
    await connectDb(uri);
    await mongoose.connection.dropDatabase();
    await ensureIndexes();
  });
  after(async () => {
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });
  runReposContract("mongo", async () => {
    // Each test builds its own world; users use fixed emails, so start from clean collections.
    for (const name of ["users", "workspaces", "sessions", "books", "pages", "jobs", "jobsteps", "categories"]) {
      await mongoose.connection.collection(name).deleteMany({});
    }
    return createMongoRepos();
  });
}
