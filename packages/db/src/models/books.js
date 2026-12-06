import mongoose from "mongoose";
import { BOOK_STATUS, PAGE_TYPES } from "@mirabo/contracts";

const { Schema } = mongoose;
const opts = { timestamps: true, versionKey: false };
const oid = { type: Schema.Types.ObjectId, required: true };

// Money is stored as integer micro-dollars so totals never drift.
const bookSchema = new Schema(
  {
    workspaceId: { ...oid, ref: "Workspace" },
    title: { type: String, required: true },
    categoryKey: { type: String, default: null },
    brief: { type: Schema.Types.Mixed, required: true },
    outline: { type: Schema.Types.Mixed, default: null },
    status: { type: String, enum: BOOK_STATUS, default: "DRAFT" },
    budget: {
      limitMicros: { type: Number, required: true, min: 0 },
      reservedMicros: { type: Number, default: 0, min: 0 },
      spentMicros: { type: Number, default: 0, min: 0 },
    },
    currentRevision: { type: Number, default: 1 },
    approvedVersionId: { type: Schema.Types.ObjectId, default: null },
    archivedAt: { type: Date, default: null },
  },
  opts,
);
bookSchema.index({ workspaceId: 1, archivedAt: 1, updatedAt: -1 });

const pageSchema = new Schema(
  {
    workspaceId: oid,
    bookId: { ...oid, ref: "Book" },
    pageId: { type: String, required: true }, // stable across reordering
    order: { type: Number, required: true },
    type: { type: String, enum: PAGE_TYPES, required: true },
    content: { type: Schema.Types.Mixed, default: {} },
    scene: { type: Schema.Types.Mixed, required: true },
    assetIds: [Schema.Types.ObjectId],
    revision: { type: Number, default: 1 },
  },
  opts,
);
pageSchema.index({ bookId: 1, order: 1 }, { unique: true });
pageSchema.index({ bookId: 1, pageId: 1 }, { unique: true });

// Immutable snapshot taken when a book is approved.
const bookVersionSchema = new Schema(
  {
    workspaceId: oid,
    bookId: oid,
    version: { type: Number, required: true },
    manifest: { type: Schema.Types.Mixed, required: true },
    approvedBy: Schema.Types.ObjectId,
    approvedAt: Date,
  },
  opts,
);
bookVersionSchema.index({ bookId: 1, version: 1 }, { unique: true });

const characterSchema = new Schema(
  {
    workspaceId: oid,
    bookId: oid,
    key: { type: String, required: true },
    bible: Schema.Types.Mixed,
    referenceAssetIds: [Schema.Types.ObjectId],
    approved: { type: Boolean, default: false },
  },
  opts,
);
characterSchema.index({ bookId: 1, key: 1 }, { unique: true });

export const Book = mongoose.models.Book ?? mongoose.model("Book", bookSchema);
export const Page = mongoose.models.Page ?? mongoose.model("Page", pageSchema);
export const BookVersion = mongoose.models.BookVersion ?? mongoose.model("BookVersion", bookVersionSchema);
export const Character = mongoose.models.Character ?? mongoose.model("Character", characterSchema);
