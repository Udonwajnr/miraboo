import mongoose from "mongoose";
import { CATEGORY_KEYS } from "@mirabo/contracts";

const { Schema } = mongoose;
const opts = { timestamps: true, versionKey: false };

const categorySchema = new Schema(
  {
    key: { type: String, enum: CATEGORY_KEYS, required: true },
    version: { type: Number, default: 1 },
    name: { type: String, required: true },
    priority: String,
    ageMin: Number,
    ageMax: Number,
    enabled: { type: Boolean, default: false },
    schemaKey: String,
    promptVersion: String,
    pageTypes: [String],
    rules: String,
  },
  opts,
);
categorySchema.index({ key: 1, version: 1 }, { unique: true });

const templateSchema = new Schema(
  {
    key: { type: String, required: true },
    version: { type: Number, default: 1 },
    name: String,
    categories: [String],
    pageTypes: [String],
    sizes: [String],
    widthMm: Number,
    heightMm: Number,
    slots: [Schema.Types.Mixed],
    rendererKey: String,
    overflow: String,
  },
  opts,
);
templateSchema.index({ key: 1, version: 1 }, { unique: true });

const themeSchema = new Schema(
  { key: { type: String, required: true }, version: { type: Number, default: 1 }, name: String, tokens: Schema.Types.Mixed },
  opts,
);
themeSchema.index({ key: 1, version: 1 }, { unique: true });

export const Category = mongoose.models.Category ?? mongoose.model("Category", categorySchema);
export const Template = mongoose.models.Template ?? mongoose.model("Template", templateSchema);
export const Theme = mongoose.models.Theme ?? mongoose.model("Theme", themeSchema);
