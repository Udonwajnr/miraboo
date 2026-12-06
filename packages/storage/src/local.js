import fs from "node:fs/promises";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";

export class StorageError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "StorageError";
    this.code = code;
  }
}

const KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,255}$/;

/** Keys are relative, slash separated, and can never climb out of the storage root. */
export function assertValidKey(key) {
  if (typeof key !== "string" || !KEY_PATTERN.test(key) || key.split("/").some((p) => p === ".." || p === "." || p === "")) {
    throw new StorageError("INVALID_KEY", `Invalid storage key: ${JSON.stringify(key)}`);
  }
}

export function createLocalStorage({ root }) {
  const base = path.resolve(root);

  function resolveKey(key) {
    assertValidKey(key);
    const full = path.resolve(base, key);
    if (full !== base && !full.startsWith(base + path.sep)) {
      throw new StorageError("INVALID_KEY", "Key escapes the storage root");
    }
    return full;
  }

  return {
    driver: "local",

    async put(key, bytes, { contentType = "application/octet-stream" } = {}) {
      const full = resolveKey(key);
      if (!Buffer.isBuffer(bytes)) throw new StorageError("INVALID_BYTES", "put() needs a Buffer");
      await fs.mkdir(path.dirname(full), { recursive: true });
      // Write to a temp file then rename so readers never see half a file.
      const tmp = `${full}.${randomBytes(6).toString("hex")}.tmp`;
      await fs.writeFile(tmp, bytes);
      await fs.rename(tmp, full);
      return {
        key,
        size: bytes.length,
        contentType,
        checksum: createHash("sha256").update(bytes).digest("hex"),
      };
    },

    async get(key) {
      const full = resolveKey(key);
      try {
        return await fs.readFile(full);
      } catch (err) {
        if (err.code === "ENOENT") throw new StorageError("NOT_FOUND", `No file at ${key}`);
        throw err;
      }
    },

    async exists(key) {
      try {
        await fs.access(resolveKey(key));
        return true;
      } catch (err) {
        if (err instanceof StorageError) throw err;
        return false;
      }
    },

    async delete(key) {
      await fs.rm(resolveKey(key), { force: true });
    },

    async healthCheck() {
      try {
        await fs.mkdir(base, { recursive: true });
        const probe = path.join(base, `.health-${randomBytes(4).toString("hex")}`);
        await fs.writeFile(probe, "ok");
        await fs.rm(probe, { force: true });
        return { ok: true };
      } catch (err) {
        return { ok: false, detail: err.message };
      }
    },
  };
}
