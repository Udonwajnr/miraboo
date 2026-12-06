import { createLocalStorage } from "./local.js";

export { createLocalStorage, StorageError, assertValidKey } from "./local.js";

/**
 * Storage contract (every adapter must implement it):
 *   put(key, bytes, { contentType }) -> { key, size, checksum }
 *   get(key) -> Buffer                      (throws StorageError NOT_FOUND)
 *   exists(key) -> boolean
 *   delete(key) -> void                     (missing key is not an error)
 *   healthCheck() -> { ok: boolean, detail?: string }
 * File bytes never live in MongoDB; only the key and checksum are stored there.
 */
export function createStorage(env) {
  if (env.STORAGE_DRIVER === "local") {
    return createLocalStorage({ root: env.STORAGE_ROOT });
  }
  throw new Error(
    `STORAGE_DRIVER=${env.STORAGE_DRIVER} is not implemented yet. Use "local" for now; the S3 adapter arrives with the first deployment.`,
  );
}
