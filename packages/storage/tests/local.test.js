import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createLocalStorage, createStorage, StorageError } from "../src/index.js";

async function tempStorage() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "mirabo-storage-"));
  return { root, storage: createLocalStorage({ root }) };
}

test("put, get, exists and delete round-trip with a checksum", async () => {
  const { storage } = await tempStorage();
  const bytes = Buffer.from("hello mirabo");
  const saved = await storage.put("books/b1/page-1.txt", bytes, { contentType: "text/plain" });
  assert.equal(saved.size, bytes.length);
  assert.equal(saved.checksum.length, 64);
  assert.equal(await storage.exists("books/b1/page-1.txt"), true);
  assert.deepEqual(await storage.get("books/b1/page-1.txt"), bytes);
  await storage.delete("books/b1/page-1.txt");
  assert.equal(await storage.exists("books/b1/page-1.txt"), false);
  await storage.delete("books/b1/page-1.txt"); // deleting a missing key is fine
});

test("getting a missing key fails with NOT_FOUND", async () => {
  const { storage } = await tempStorage();
  await assert.rejects(() => storage.get("nope/missing.bin"), (e) => e instanceof StorageError && e.code === "NOT_FOUND");
});

test("path traversal and odd keys are rejected", async () => {
  const { storage } = await tempStorage();
  for (const key of ["../evil", "a/../../evil", "/abs/path", "a//b", "", "a/./b", "bad key", ".hidden"]) {
    await assert.rejects(() => storage.put(key, Buffer.from("x")), (e) => e.code === "INVALID_KEY", `key ${JSON.stringify(key)}`);
  }
});

test("put refuses non-Buffer input", async () => {
  const { storage } = await tempStorage();
  await assert.rejects(() => storage.put("a/b.txt", "a string"), (e) => e.code === "INVALID_BYTES");
});

test("healthCheck reports ok for a writable root", async () => {
  const { storage } = await tempStorage();
  assert.deepEqual(await storage.healthCheck(), { ok: true });
});

test("createStorage picks local and refuses unimplemented drivers", async () => {
  const { root } = await tempStorage();
  assert.equal(createStorage({ STORAGE_DRIVER: "local", STORAGE_ROOT: root }).driver, "local");
  assert.throws(() => createStorage({ STORAGE_DRIVER: "s3", STORAGE_ROOT: root }), /not implemented/);
});
