import mongoose from "mongoose";

const { Schema } = mongoose;
const opts = { timestamps: true, versionKey: false };
const oid = { type: Schema.Types.ObjectId, required: true };

// File bytes live in storage (local disk or S3). MongoDB holds only the key and metadata.
const assetSchema = new Schema(
  {
    workspaceId: oid,
    bookId: Schema.Types.ObjectId,
    storageKey: { type: String, required: true },
    kind: { type: String, default: "PAGE_ART" }, // PAGE_ART or CHARACTER_SHEET
    size: Number,
    metadata: Schema.Types.Mixed,
    hash: { type: String, required: true },
    mimeType: String,
    width: Number,
    height: Number,
    prompt: String,
    references: [Schema.Types.ObjectId],
    provider: String,
    model: String,
    license: { type: String, default: "generated" },
    reviewStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
    },
    candidateOf: Schema.Types.ObjectId, // a regenerated image stays a candidate until accepted
    archivedAt: { type: Date, default: null },
  },
  opts,
);
assetSchema.index({ workspaceId: 1, bookId: 1, hash: 1 });

const usageLogSchema = new Schema(
  {
    workspaceId: oid,
    bookId: Schema.Types.ObjectId,
    jobStepId: Schema.Types.ObjectId,
    jobId: Schema.Types.ObjectId,
    stage: String,
    provider: String,
    model: String,
    kind: String,
    promptVersion: String,
    inputHash: String,
    requestId: String,
    ok: { type: Boolean, default: true },
    error: Schema.Types.Mixed,
    units: Schema.Types.Mixed,
    estimatedMicros: { type: Number, default: 0 },
    actualMicros: { type: Number, default: 0 },
  },
  opts,
);
usageLogSchema.index({ workspaceId: 1, createdAt: -1 });

const exportSchema = new Schema(
  {
    workspaceId: oid,
    bookId: oid,
    revision: Number,
    format: String,
    storageKey: String,
    checksum: String,
    sizeBytes: Number,
    pageCount: Number,
    watermarked: { type: Boolean, default: true },
    jobId: Schema.Types.ObjectId,
    notes: [String],
    print: { type: Boolean, default: false },
    bleedMm: { type: Number, default: 0 },
  },
  opts,
);
exportSchema.index({ bookId: 1, createdAt: -1 });

const qualityReportSchema = new Schema(
  {
    workspaceId: oid,
    bookId: oid,
    revision: Number,
    issues: [
      {
        pageId: String,
        message: String,
        severity: { type: String, enum: ["INFO", "WARNING", "CRITICAL"] },
        code: String,
        evidence: Schema.Types.Mixed,
      },
    ],
    summary: Schema.Types.Mixed,
    jobId: Schema.Types.ObjectId,
    decision: { reviewer: Schema.Types.ObjectId, outcome: String, at: Date },
  },
  opts,
);
qualityReportSchema.index({ bookId: 1, revision: -1 });

export const Asset =
  mongoose.models.Asset ?? mongoose.model("Asset", assetSchema);
export const UsageLog =
  mongoose.models.UsageLog ?? mongoose.model("UsageLog", usageLogSchema);
export const Export =
  mongoose.models.Export ?? mongoose.model("Export", exportSchema);
export const QualityReport =
  mongoose.models.QualityReport ??
  mongoose.model("QualityReport", qualityReportSchema);
