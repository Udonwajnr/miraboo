import mongoose from "mongoose";
import { sha256, newToken } from "../security.js";
import { User, Workspace, Session } from "../models/identity.js";
import { Category, Template, Theme } from "../models/catalog.js";
import { Book, Page } from "../models/books.js";
import { Job, JobStep } from "../models/jobs.js";
import { UsageLog, Asset, Export, QualityReport } from "../models/assets.js";

const { isValidObjectId } = mongoose;

/** Turn a lean Mongo document into a plain object with string ids. */
function plain(doc) {
  if (!doc) return null;
  const out = { ...doc, id: String(doc._id) };
  delete out._id;
  for (const key of [
    "workspaceId",
    "ownerId",
    "userId",
    "bookId",
    "jobId",
    "approvedVersionId",
  ]) {
    if (out[key] != null) out[key] = String(out[key]);
  }
  if (Array.isArray(out.assetIds)) out.assetIds = out.assetIds.map(String);
  return out;
}

const valid = (...ids) => ids.every((id) => isValidObjectId(id));
const isDuplicate = (err) => err?.code === 11000;

export function createMongoRepos() {
  const users = {
    count: () => User.countDocuments(),
    async create({ email, passwordHash, role = "OWNER" }) {
      try {
        return plain(
          (await User.create({ email, passwordHash, role })).toObject(),
        );
      } catch (err) {
        if (isDuplicate(err))
          throw Object.assign(new Error("Email already registered"), {
            code: "DUPLICATE",
          });
        throw err;
      }
    },
    async findByEmail(email) {
      return plain(
        await User.findOne({
          email: String(email).trim().toLowerCase(),
        }).lean(),
      );
    },
    async findById(id) {
      return valid(id) ? plain(await User.findById(id).lean()) : null;
    },
  };

  const workspaces = {
    async create({ name, ownerId }) {
      return plain(
        (
          await Workspace.create({
            name,
            ownerId,
            members: [{ userId: ownerId, role: "OWNER" }],
          })
        ).toObject(),
      );
    },
    async findFirstForUser(userId) {
      return valid(userId)
        ? plain(await Workspace.findOne({ "members.userId": userId }).lean())
        : null;
    },
  };

  const sessions = {
    async create({ userId, workspaceId, ttlMs }) {
      const sid = newToken(32);
      const csrfToken = newToken(24);
      const expiresAt = new Date(Date.now() + ttlMs);
      await Session.create({
        sidHash: sha256(sid),
        userId,
        workspaceId,
        csrfToken,
        expiresAt,
      });
      return { sid, csrfToken, expiresAt };
    },
    async find(sid) {
      const s = await Session.findOne({
        sidHash: sha256(sid),
        expiresAt: { $gt: new Date() },
      }).lean();
      return s
        ? {
            userId: String(s.userId),
            workspaceId: String(s.workspaceId),
            csrfToken: s.csrfToken,
            expiresAt: s.expiresAt,
          }
        : null;
    },
    async destroy(sid) {
      await Session.deleteOne({ sidHash: sha256(sid) });
    },
  };

  const books = {
    async create(
      workspaceId,
      { title, categoryKey = null, brief, limitMicros },
    ) {
      const doc = await Book.create({
        workspaceId,
        title,
        categoryKey,
        brief,
        budget: { limitMicros },
      });
      return plain(doc.toObject());
    },
    async list(workspaceId) {
      if (!valid(workspaceId)) return [];
      return (
        await Book.find({ workspaceId, archivedAt: null })
          .sort({ updatedAt: -1 })
          .lean()
      ).map(plain);
    },
    async get(workspaceId, id) {
      return valid(workspaceId, id)
        ? plain(
            await Book.findOne({
              _id: id,
              workspaceId,
              archivedAt: null,
            }).lean(),
          )
        : null;
    },
    async getById(id) {
      return valid(id) ? plain(await Book.findById(id).lean()) : null;
    },
    async update(workspaceId, id, patch) {
      if (!valid(workspaceId, id)) return null;
      const $set = {};
      for (const key of [
        "title",
        "categoryKey",
        "outline",
        "status",
        "approvedAt",
      ])
        if (patch[key] !== undefined) $set[key] = patch[key];
      const update = { $set };
      if (patch.brief !== undefined) {
        $set.brief = patch.brief;
        update.$inc = { currentRevision: 1 };
      }
      return plain(
        await Book.findOneAndUpdate(
          { _id: id, workspaceId, archivedAt: null },
          update,
          { new: true },
        ).lean(),
      );
    },
    /** Keeps the requested page count in step with the real one, without starting a new revision. */
    async setPageCount(workspaceId, id, totalPages) {
      if (!valid(workspaceId, id)) return null;
      return plain(
        await Book.findOneAndUpdate(
          { _id: id, workspaceId, archivedAt: null },
          { $set: { "brief.totalPages": totalPages } },
          { new: true },
        ).lean(),
      );
    },
    async setStatus(id, status) {
      return valid(id)
        ? plain(
            await Book.findByIdAndUpdate(
              id,
              { $set: { status } },
              { new: true },
            ).lean(),
          )
        : null;
    },
    async archive(workspaceId, id) {
      if (!valid(workspaceId, id)) return false;
      const r = await Book.updateOne(
        { _id: id, workspaceId, archivedAt: null },
        { $set: { archivedAt: new Date() } },
      );
      return r.modifiedCount === 1;
    },
    // One atomic update: the filter only matches while there is room under the limit,
    // so two workers cannot both spend the last dollar.
    async reserve(id, micros) {
      if (!valid(id) || micros < 0) return false;
      const r = await Book.updateOne(
        {
          _id: id,
          $expr: {
            $lte: [
              {
                $add: ["$budget.spentMicros", "$budget.reservedMicros", micros],
              },
              "$budget.limitMicros",
            ],
          },
        },
        { $inc: { "budget.reservedMicros": micros } },
      );
      return r.modifiedCount === 1;
    },
    async settle(id, reservedMicros, actualMicros) {
      if (!valid(id)) return null;
      // Two steps keep reservedMicros from going below zero.
      await Book.updateOne(
        { _id: id },
        { $inc: { "budget.spentMicros": actualMicros } },
      );
      return plain(
        await Book.findOneAndUpdate(
          { _id: id },
          [
            {
              $set: {
                "budget.reservedMicros": {
                  $max: [
                    0,
                    { $subtract: ["$budget.reservedMicros", reservedMicros] },
                  ],
                },
              },
            },
          ],
          { new: true },
        ).lean(),
      );
    },
  };

  const pages = {
    async replaceAll(workspaceId, bookId, list) {
      await Page.deleteMany({ workspaceId, bookId });
      if (list.length) {
        await Page.insertMany(
          list.map((p) => ({
            workspaceId,
            bookId,
            pageId: p.id,
            order: p.order,
            type: p.type,
            content: p.content ?? {},
            scene: p.scene,
            revision: p.revision ?? 1,
          })),
        );
      }
    },
    async list(workspaceId, bookId) {
      return valid(workspaceId, bookId)
        ? (
            await Page.find({ workspaceId, bookId }).sort({ order: 1 }).lean()
          ).map(plain)
        : [];
    },
    async insert(workspaceId, bookId, p) {
      if (!valid(workspaceId, bookId)) return null;
      return plain(
        (
          await Page.create({
            workspaceId,
            bookId,
            pageId: p.id,
            order: p.order,
            type: p.type,
            content: p.content ?? {},
            scene: p.scene,
            assetIds: p.assetIds ?? [],
            revision: 1,
          })
        ).toObject(),
      );
    },
    async remove(workspaceId, bookId, pageId) {
      if (!valid(workspaceId, bookId)) return false;
      return (
        (await Page.deleteOne({ workspaceId, bookId, pageId })).deletedCount ===
        1
      );
    },
    /** Numbers the pages 1, 2, 3 in the order given. (bookId, order) is unique, so every page is parked out of the way first. */
    async reorder(workspaceId, bookId, pageIds) {
      if (!valid(workspaceId, bookId) || !pageIds.length) return;
      const ops = (number) =>
        pageIds.map((pageId, i) => ({
          updateOne: {
            filter: { workspaceId, bookId, pageId },
            update: { $set: { order: number(i) } },
          },
        }));
      await Page.bulkWrite(ops((i) => 100000 + i));
      await Page.bulkWrite(ops((i) => i + 1));
    },
    /** patch: { assetIds?, content?, scene? }. Attaches artwork or a composed layout without touching other fields. */
    async update(workspaceId, bookId, pageId, patch) {
      if (!valid(workspaceId, bookId)) return null;
      const set = {};
      if (patch.assetIds !== undefined) set.assetIds = patch.assetIds;
      if (patch.content !== undefined) set.content = patch.content;
      if (patch.scene !== undefined) set.scene = patch.scene;
      const doc = await Page.findOneAndUpdate(
        { workspaceId, bookId, pageId },
        { $set: set },
        { new: true },
      ).lean();
      return plain(doc);
    },
  };

  const assets = {
    async create(doc) {
      return plain((await Asset.create(doc)).toObject());
    },
    async get(workspaceId, id) {
      return valid(workspaceId, id)
        ? plain(
            await Asset.findOne({
              _id: id,
              workspaceId,
              archivedAt: null,
            }).lean(),
          )
        : null;
    },
    async listByBook(workspaceId, bookId) {
      return valid(workspaceId, bookId)
        ? (
            await Asset.find({ workspaceId, bookId, archivedAt: null })
              .sort({ createdAt: 1 })
              .lean()
          ).map(plain)
        : [];
    },
    async findByHash(workspaceId, bookId, hash) {
      return valid(workspaceId, bookId)
        ? plain(
            await Asset.findOne({
              workspaceId,
              bookId,
              hash,
              archivedAt: null,
            }).lean(),
          )
        : null;
    },
  };

  const reports = {
    async create(doc) {
      return plain((await QualityReport.create(doc)).toObject());
    },
    async latest(workspaceId, bookId) {
      return valid(workspaceId, bookId)
        ? plain(
            await QualityReport.findOne({ workspaceId, bookId })
              .sort({ createdAt: -1 })
              .lean(),
          )
        : null;
    },
  };

  const exportsRepo = {
    async create(doc) {
      return plain((await Export.create(doc)).toObject());
    },
    async get(workspaceId, id) {
      return valid(workspaceId, id)
        ? plain(await Export.findOne({ _id: id, workspaceId }).lean())
        : null;
    },
    async listByBook(workspaceId, bookId) {
      return valid(workspaceId, bookId)
        ? (
            await Export.find({ workspaceId, bookId })
              .sort({ createdAt: -1 })
              .lean()
          ).map(plain)
        : [];
    },
  };

  const jobs = {
    async create(doc) {
      const find = () =>
        Job.findOne({
          workspaceId: doc.workspaceId,
          idempotencyKey: doc.idempotencyKey,
        }).lean();
      try {
        const job = await Job.create({
          ...doc,
          progress: { done: 0, total: doc.stages?.length ?? 0 },
        });
        return { job: plain(job.toObject()), created: true };
      } catch (err) {
        if (isDuplicate(err))
          return { job: plain(await find()), created: false };
        throw err;
      }
    },
    async get(workspaceId, id) {
      return valid(workspaceId, id)
        ? plain(await Job.findOne({ _id: id, workspaceId }).lean())
        : null;
    },
    async getById(id) {
      return valid(id) ? plain(await Job.findById(id).lean()) : null;
    },
    async listByBook(workspaceId, bookId) {
      return valid(workspaceId, bookId)
        ? (
            await Job.find({ workspaceId, bookId })
              .sort({ createdAt: -1 })
              .lean()
          ).map(plain)
        : [];
    },
    async update(id, patch) {
      return valid(id)
        ? plain(
            await Job.findByIdAndUpdate(
              id,
              { $set: patch },
              { new: true },
            ).lean(),
          )
        : null;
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
      return plain(
        await JobStep.findOneAndUpdate(
          { jobId, stage, pageId },
          {
            $setOnInsert: {
              workspaceId,
              bookId,
              revision,
              state: "QUEUED",
              attempts: 0,
            },
          },
          { upsert: true, new: true },
        ).lean(),
      );
    },
    async get(id) {
      return valid(id) ? plain(await JobStep.findById(id).lean()) : null;
    },
    async update(id, patch) {
      return valid(id)
        ? plain(
            await JobStep.findByIdAndUpdate(
              id,
              { $set: patch },
              { new: true },
            ).lean(),
          )
        : null;
    },
    async listByJob(jobId) {
      return valid(jobId)
        ? (await JobStep.find({ jobId }).lean()).map(plain)
        : [];
    },
    async listByState(states) {
      return (await JobStep.find({ state: { $in: states } }).lean()).map(plain);
    },
  };

  const usage = {
    async record(doc) {
      const row = await UsageLog.create({
        ...doc,
        bookId: doc.bookId,
        jobId: doc.jobId ?? undefined,
      });
      return plain(row.toObject());
    },
    async listByBook(workspaceId, bookId) {
      return valid(workspaceId, bookId)
        ? (
            await UsageLog.find({ workspaceId, bookId })
              .sort({ createdAt: 1 })
              .lean()
          ).map(plain)
        : [];
    },
  };

  const registry = (Model) => ({
    async upsertMany(list) {
      for (const item of list)
        await Model.updateOne(
          { key: item.key, version: item.version },
          { $set: item },
          { upsert: true },
        );
    },
    async list() {
      return (await Model.find().lean()).map(plain);
    },
  });

  return {
    kind: "mongo",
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
    categories: registry(Category),
    templates: registry(Template),
    themes: registry(Theme),
    async ping() {
      try {
        if (mongoose.connection.readyState !== 1)
          return { ok: false, detail: "not connected" };
        await mongoose.connection.db.admin().ping();
        return { ok: true };
      } catch (err) {
        return { ok: false, detail: err.message };
      }
    },
  };
}
