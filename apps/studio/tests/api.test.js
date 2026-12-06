import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { api, upload, setCsrf, ApiError, usd, kb, elapsed } from "../src/lib/api.js";

let calls;
const reply = (status, body) => async (url, init) => { calls.push({ url, init }); return { ok: status < 400, status, json: async () => body }; };
beforeEach(() => { calls = []; setCsrf(null); });

test("reads send no CSRF token; writes send the one from sign-in", async () => {
  setCsrf("tok123");
  globalThis.fetch = reply(200, { data: { ok: true } });
  await api("/books");
  await api("/books", { method: "POST", body: { a: 1 } });
  assert.equal(calls[0].init.headers["x-csrf-token"], undefined);
  assert.equal(calls[1].init.headers["x-csrf-token"], "tok123");
  assert.equal(calls[1].init.headers["content-type"], "application/json");
  assert.equal(calls[1].init.body, '{"a":1}');
  assert.equal(calls[0].url, "/api/v1/books", "always the same origin");
  assert.equal(calls[0].init.credentials, "same-origin");
});

test("the data envelope is unwrapped", async () => {
  globalThis.fetch = reply(200, { data: [1, 2], meta: { requestId: "r" } });
  assert.deepEqual(await api("/x"), [1, 2]);
});

test("an API error keeps its status, code, message and details", async () => {
  globalThis.fetch = reply(422, { error: { code: "VALIDATION_FAILED", message: "Bad brief", details: [{ path: "prompt", message: "Too short" }] } });
  await assert.rejects(api("/books", { method: "POST", body: {} }), (err) => err instanceof ApiError && err.status === 422 && err.code === "VALIDATION_FAILED" && err.message === "Bad brief" && err.details[0].path === "prompt");
});

test("an unreachable server gives a plain message, not a stack trace", async () => {
  globalThis.fetch = async () => { throw new TypeError("fetch failed"); };
  await assert.rejects(api("/x"), (err) => err.code === "NETWORK" && /Is the API running/.test(err.message));
});

test("a reply that is not JSON still fails cleanly", async () => {
  globalThis.fetch = async () => ({ ok: false, status: 502, json: async () => { throw new Error("not json"); } });
  await assert.rejects(api("/x"), (err) => err.status === 502 && /502/.test(err.message));
});

test("money and sizes are shown for people", () => {
  assert.equal(usd(0), "$0.00");
  assert.equal(usd(1.7), "$1.70");
  assert.equal(usd(0.039), "$0.039");
  assert.equal(usd(null), "");
  assert.equal(kb(1500), "2 KB");
  assert.equal(kb(2_500_000), "2.5 MB");
});

test("a picture is sent as raw bytes with its own type and the CSRF token", async () => {
  setCsrf("tok9");
  globalThis.fetch = reply(201, { data: { id: "asset1" } });
  const file = { type: "image/png", size: 3 };
  assert.deepEqual(await upload("/books/b1/assets/upload", file), { id: "asset1" });
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers["content-type"], "image/png");
  assert.equal(calls[0].init.headers["x-csrf-token"], "tok9");
  assert.equal(calls[0].init.body, file);
});

test("a refused upload gives the server's plain message", async () => {
  globalThis.fetch = reply(422, { error: { code: "VALIDATION_FAILED", message: "The picture is too small" } });
  await assert.rejects(upload("/x", { type: "image/png" }), (e) => e.status === 422 && /too small/.test(e.message));
});

test("how long a job has been running reads naturally", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");
  const ago = (s) => new Date(now - s * 1000).toISOString();
  assert.equal(elapsed(ago(9), now), "9s");
  assert.equal(elapsed(ago(125), now), "2m 05s");
  assert.equal(elapsed(ago(3780), now), "1h 03m");
  assert.equal(elapsed(ago(-5), now), "0s", "a clock that is slightly ahead never shows a negative time");
});
