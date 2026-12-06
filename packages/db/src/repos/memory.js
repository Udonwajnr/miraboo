import { randomUUID } from "node:crypto";
import { sha256, newToken } from "../security.js";

/**
 * In-memory repositories with the same behaviour as the MongoDB ones.
 * Used by tests and for running the API with no database. Everything returned is a copy,
 * so callers cannot change stored data by accident.
 *
 * Repository contract (also run against MongoDB by tests/repos-contract.js):
 * - Every private lookup takes workspaceId, so one workspace can never read another's data.
 * - ids are strings.
 */
export function createMemoryRepos({ now = () => new Date() } = {}) {
  const store = {
    users: [],
    workspaces: [],
    sessions: [],
    books: [],
    pages: [],
    assets: [],
    reports: [],
    exports: [],
    jobs: [],
    steps: [],
    usage: [],
    categories: new Map(),
    templates: new Map(),
    themes: new Map(),
  };
  const copy = (x) => (x == null ? x : structuredClone(x));
  const touch = (doc) => Object.assign(doc, { updatedAt: now() });

  const users = {
    async count() {
      return store.users.length;
    },
    async create({ email, passwordHash, role = "OWNER" }) {
      const lower = email.trim().toLowerCase();
      if (store.users.some((u) => u.email === lower))
        throw Object.assign(new Error("Email already registered"), {
          code: "DUPLICATE",
        });
      const user = {
        id: randomUUID(),
        email: lower,
        passwordHash,
        role,
        createdAt: now(),
        updatedAt: now(),
      };
      store.users.push(user);
      return copy(user);
    },
    async findByEmail(email) {
      return copy(
        store.users.find(
          (u) => u.email === String(email).trim().toLowerCase(),
        ) ?? null,
      );
    },
    async findById(id) {
      return copy(store.users.find((u) => u.id === id) ?? null);
    },
  };

  const workspaces = {
    async create({ name, ownerId }) {
      const ws = {
        id: randomUUID(),
        name,
        ownerId,
        members: [{ userId: ownerId, role: "OWNER" }],
        createdAt: now(),
        updatedAt: now(),
      };
      store.workspaces.push(ws);
      return copy(ws);
    },
    async findFirstForUser(userId) {
      return copy(
        store.workspaces.find((w) =>
          w.members.some((m) => m.userId === userId),
        ) ?? null,
      );
    },
  };

  const sessions = {
    async create({ userId, workspaceId, ttlMs }) {
      const sid = newToken(32);
      const session = {
        sidHash: sha256(sid),
        userId,
        workspaceId,
        csrfToken: newToken(24),
        expiresAt: new Date(now().getTime() + ttlMs),
      };
      store.sessions.push(session);
      return {
        sid,
        csrfToken: session.csrfToken,
        expiresAt: session.expiresAt,
      };
    },
    async find(sid) {
      const hash = sha256(sid);
      const s = store.sessions.find((x) => x.sidHash === hash);
      if (!s || s.expiresAt <= now()) return null;
      return copy({
        userId: s.userId,
        workspaceId: s.workspaceId,
        csrfToken: s.csrfToken,
        expiresAt: s.expiresAt,
      });
    },
    async destroy(sid) {
      const hash = sha256(sid);
      store.sessions = store.sessions.filter((x) => x.sidHash !== hash);
    },
  };

  const books = {
    async create(
      workspaceId,
      { title, categoryKey = null, brief, limitMicros },
    ) {
      const book = {
        id: randomUUID(),
        workspaceId,
        title,
        categoryKey,
        brief,
        outline: null,
        status: "DRAFT",
        budget: { limitMicros, reservedMicros: 0, spentMicros: 0 },
        currentRevision: 1,
        approvedVersionId: null,
        archivedAt: null,
        createdAt: now(),
        updatedAt: now(),
      };
      store.books.push(book);
      return copy(book);
    },
    async list(workspaceId) {
      return store.books
        .filter((b) => b.workspaceId === workspaceId && !b.archivedAt)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(copy);
    },
    async get(workspaceId, id) {
      return copy(
        store.books.find(
          (b) => b.id === id && b.workspaceId === workspaceId && !b.archivedAt,
        ) ?? null,
      );
    },
    async getById(id) {
      return copy(store.books.find((b) => b.id === id) ?? null);
    },
    /** patch: { title?, categoryKey?, brief?, outline?, status?, approvedAt? }. A brief change starts a new revision. */
    async update(workspaceId, id, patch) {
      const b = store.books.find(
        (x) => x.id === id && x.workspaceId === workspaceId && !x.archivedAt,
      );
      if (!b) return null;
      for (const key of [
        "title",
        "categoryKey",
        "outline",
        "status",
        "approvedAt",
      ])
        if (patch[key] !== undefined) b[key] = copy(patch[key]);
      if (patch.brief !== undefined) {
        b.brief = copy(patch.brief);
        b.currentRevision += 1;
      }
      touch(b);
      return copy(b);
    },
    /** Keeps the requested page count in step with the real one, without starting a new revision. */
    async setPageCount(workspaceId, id, totalPages) {
      const b = store.books.find(
        (x) => x.id === id && x.workspaceId === workspaceId && !x.archivedAt,
      );
      if (!b) return null;
      b.brief = { ...b.brief, totalPages };
      touch(b);
      return copy(b);
    },
    async setStatus(id, status) {
      const b = store.books.find((x) => x.id === id);
      if (!b) return null;
      b.status = status;
      touch(b);
      return copy(b);
    },
    async archive(workspaceId, id) {
      const b = store.books.find(
        (x) => x.id === id && x.workspaceId === workspaceId && !x.archivedAt,
      );
      if (!b) return false;
      b.archivedAt = now();
      touch(b);
      return true;
    },
    /** Atomically hold money for a paid call. Returns false if it would pass the book's limit. */
    async reserve(id, micros) {
      const b = store.books.find((x) => x.id === id);
      if (!b || micros < 0) return false;
      if (
        b.budget.spentMicros + b.budget.reservedMicros + micros >
        b.budget.limitMicros
      )
        return false;
      b.budget.reservedMicros += micros;
      return true;
    },
    /** Release a reservation and record what was really spent (failed calls still count). */
    async settle(id, reservedMicros, actualMicros) {
      const b = store.books.find((x) => x.id === id);
      if (!b) return null;
      b.budget.reservedMicros = Math.max(
        0,
        b.budget.reservedMicros - reservedMicros,
      );
      b.budget.spentMicros += actualMicros;
      touch(b);
      return copy(b);
    },
  };

  const pages = {
    async replaceAll(workspaceId, bookId, list) {
      store.pages = store.pages.filter(
        (p) => !(p.bookId === bookId && p.workspaceId === workspaceId),
      );
      for (const p of list)
        store.pages.push({
          id: randomUUID(),
          workspaceId,
          bookId,
          pageId: p.id,
          order: p.order,
          type: p.type,
          content: copy(p.content ?? {}),
          scene: copy(p.scene),
          assetIds: [],
          revision: p.revision ?? 1,
        });
    },
    async list(workspaceId, bookId) {
      return store.pages
        .filter((p) => p.bookId === bookId && p.workspaceId === workspaceId)
        .sort((a, b) => a.order - b.order)
        .map(copy);
    },
    async insert(workspaceId, bookId, p) {
      const row = {
        id: randomUUID(),
        workspaceId,
        bookId,
        pageId: p.id,
        order: p.order,
        type: p.type,
        content: copy(p.content ?? {}),
        scene: copy(p.scene),
        assetIds: copy(p.assetIds ?? []),
        revision: 1,
      };
      store.pages.push(row);
      return copy(row);
    },
    async remove(workspaceId, bookId, pageId) {
      const before = store.pages.length;
      store.pages = store.pages.filter(
        (p) =>
          !(
            p.workspaceId === workspaceId &&
            p.bookId === bookId &&
            p.pageId === pageId
          ),
      );
      return store.pages.length < before;
    },
    /** Numbers the pages 1, 2, 3 in the order given. */
    async reorder(workspaceId, bookId, pageIds) {
      pageIds.forEach((pageId, i) => {
        const page = store.pages.find(
          (p) =>
            p.workspaceId === workspaceId &&
            p.bookId === bookId &&
            p.pageId === pageId,
        );
        if (page) page.order = i + 1;
      });
    },
    async update(workspaceId, bookId, pageId, patch) {
      const page = store.pages.find(
        (p) =>
          p.workspaceId === workspaceId &&
          p.bookId === bookId &&
          p.pageId === pageId,
      );
      if (!page) return null;
      if (patch.assetIds !== undefined) page.assetIds = copy(patch.assetIds);
      if (patch.content !== undefined) page.content = copy(patch.content);
      if (patch.scene !== undefined) page.scene = copy(patch.scene);
      return copy(page);
    },
  };

  const assets = {
    async create(doc) {
      const row = {
        id: randomUUID(),
        kind: "PAGE_ART",
        reviewStatus: "PENDING",
        license: "generated",
        archivedAt: null,
        ...copy(doc),
        createdAt: now(),
      };
      store.assets.push(row);
      return copy(row);
    },
    async get(workspaceId, id) {
      return copy(
        store.assets.find(
          (a) => a.id === id && a.workspaceId === workspaceId && !a.archivedAt,
        ) ?? null,
      );
    },
    async listByBook(workspaceId, bookId) {
      return store.assets
        .filter(
          (a) =>
            a.workspaceId === workspaceId &&
            a.bookId === bookId &&
            !a.archivedAt,
        )
        .map(copy);
    },
    async findByHash(workspaceId, bookId, hash) {
      return copy(
        store.assets.find(
          (a) =>
            a.workspaceId === workspaceId &&
            a.bookId === bookId &&
            a.hash === hash &&
            !a.archivedAt,
        ) ?? null,
      );
    },
  };

  const reports = {
    async create(doc) {
      const row = { id: randomUUID(), ...copy(doc), createdAt: now() };
      store.reports.push(row);
      return copy(row);
    },
    async latest(workspaceId, bookId) {
      const rows = store.reports.filter(
        (r) => r.workspaceId === workspaceId && r.bookId === bookId,
      );
      return copy(rows[rows.length - 1] ?? null);
    },
  };

  const exportsRepo = {
    async create(doc) {
      const row = { id: randomUUID(), ...copy(doc), createdAt: now() };
      store.exports.push(row);
      return copy(row);
    },
    async get(workspaceId, id) {
      return copy(
        store.exports.find(
          (e) => e.id === id && e.workspaceId === workspaceId,
        ) ?? null,
      );
    },
    async listByBook(workspaceId, bookId) {
      return store.exports
        .filter((e) => e.workspaceId === workspaceId && e.bookId === bookId)
        .reverse()
        .map(copy);
    },
  };

  const jobs = {
    async create(doc) {
      const existing = store.jobs.find(
        (j) =>
          j.workspaceId === doc.workspaceId &&
          j.idempotencyKey === doc.idempotencyKey,
      );
      if (existing) return { job: copy(existing), created: false };
      const job = {
        id: randomUUID(),
        kind: "generate",
        state: "QUEUED",
        stage: null,
        stages: [],
        progress: { done: 0, total: doc.stages?.length ?? 0 },
        estimatedMicros: 0,
        reservedMicros: 0,
        retryCount: 0,
        cancelRequested: false,
        error: null,
        finishedAt: null,
        ...copy(doc),
        createdAt: now(),
        updatedAt: now(),
      };
      store.jobs.push(job);
      return { job: copy(job), created: true };
    },
    async get(workspaceId, id) {
      return copy(
        store.jobs.find((j) => j.id === id && j.workspaceId === workspaceId) ??
          null,
      );
    },
    async getById(id) {
      return copy(store.jobs.find((j) => j.id === id) ?? null);
    },
    async listByBook(workspaceId, bookId) {
      return store.jobs
        .filter((j) => j.bookId === bookId && j.workspaceId === workspaceId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(copy);
    },
    async update(id, patch) {
      const j = store.jobs.find((x) => x.id === id);
      if (!j) return null;
      Object.assign(j, copy(patch));
      touch(j);
      return copy(j);
    },
  };

  const steps = {
    async getOrCreate({
      jobId,
      workspaceId,
      bookId,
      revision,
      stage,
      pageId = "",
    }) {
      let s = store.steps.find(
        (x) => x.jobId === jobId && x.stage === stage && x.pageId === pageId,
      );
      if (!s) {
        s = {
          id: randomUUID(),
          jobId,
          workspaceId,
          bookId,
          revision,
          stage,
          pageId,
          state: "QUEUED",
          attempts: 0,
          error: null,
          output: null,
          reservedMicros: 0,
          startedAt: null,
          finishedAt: null,
          createdAt: now(),
          updatedAt: now(),
        };
        store.steps.push(s);
      }
      return copy(s);
    },
    async get(id) {
      return copy(store.steps.find((x) => x.id === id) ?? null);
    },
    async update(id, patch) {
      const s = store.steps.find((x) => x.id === id);
      if (!s) return null;
      Object.assign(s, copy(patch));
      touch(s);
      return copy(s);
    },
    async listByJob(jobId) {
      return store.steps.filter((x) => x.jobId === jobId).map(copy);
    },
    async listByState(states) {
      return store.steps.filter((x) => states.includes(x.state)).map(copy);
    },
  };

  const usage = {
    async record(doc) {
      const row = {
        id: randomUUID(),
        jobId: null,
        stage: null,
        ok: true,
        error: null,
        ...copy(doc),
        createdAt: now(),
      };
      store.usage.push(row);
      return copy(row);
    },
    async listByBook(workspaceId, bookId) {
      return store.usage
        .filter((u) => u.workspaceId === workspaceId && u.bookId === bookId)
        .map(copy);
    },
  };

  const registry = (map) => ({
    async upsertMany(list) {
      for (const item of list)
        map.set(`${item.key}@${item.version}`, copy(item));
    },
    async list() {
      return [...map.values()].map(copy);
    },
  });

  return {
    kind: "memory",
    users,
    workspaces,
    sessions,
    books,
    pages,
    assets,
    reports,
    exports: exportsRepo,
    jobs,
    steps,
    usage,
    categories: registry(store.categories),
    templates: registry(store.templates),
    themes: registry(store.themes),
    async ping() {
      return { ok: true };
    },
  };
}
