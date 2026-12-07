import mongoose from "mongoose";
import { JOB_STATE, PIPELINE_STAGES } from "@mirabo/contracts";

const { Schema } = mongoose;
const opts = { timestamps: true, versionKey: false };
const oid = { type: Schema.Types.ObjectId, required: true };

const jobSchema = new Schema(
  {
    workspaceId: oid,
    bookId: { ...oid, ref: "Book" },
    revision: { type: Number, required: true },
    kind: { type: String, default: "generate" },
    options: { type: Schema.Types.Mixed, default: null },
    state: { type: String, enum: JOB_STATE, default: "QUEUED" },
    stage: { type: String, enum: PIPELINE_STAGES, default: null },
    stages: [{ type: String, enum: PIPELINE_STAGES }],
    progress: {
      done: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
    },
    idempotencyKey: { type: String, required: true },
    estimatedMicros: { type: Number, default: 0 },
    reservedMicros: { type: Number, default: 0 },
    retryCount: { type: Number, default: 0 },
    cancelRequested: { type: Boolean, default: false },
    error: { type: Schema.Types.Mixed, default: null },
    finishedAt: Date,
  },
  opts,
);
jobSchema.index({ workspaceId: 1, idempotencyKey: 1 }, { unique: true });
jobSchema.index({ bookId: 1, state: 1 });

const jobStepSchema = new Schema(
  {
    jobId: oid,
    workspaceId: oid,
    bookId: oid,
    revision: { type: Number, required: true },
    stage: { type: String, enum: PIPELINE_STAGES, required: true },
    pageId: { type: String, default: "" }, // empty for whole-book stages
    state: { type: String, enum: JOB_STATE, default: "QUEUED" },
    attempts: { type: Number, default: 0 },
    error: { type: Schema.Types.Mixed, default: null },
    output: { type: Schema.Types.Mixed, default: null },
    reservedMicros: { type: Number, default: 0 },
    startedAt: Date,
    finishedAt: Date,
  },
  opts,
);
jobStepSchema.index({ jobId: 1, stage: 1, pageId: 1 }, { unique: true });
jobStepSchema.index({ state: 1 });

export const Job = mongoose.models.Job ?? mongoose.model("Job", jobSchema);
export const JobStep =
  mongoose.models.JobStep ?? mongoose.model("JobStep", jobStepSchema);
