import mongoose from "mongoose";
import { User, Workspace, Session } from "./models/identity.js";
import { Category, Template, Theme } from "./models/catalog.js";
import { Book, Page, BookVersion, Character } from "./models/books.js";
import { Asset, UsageLog, Export, QualityReport } from "./models/assets.js";
import { Job, JobStep } from "./models/jobs.js";

export const models = { User, Workspace, Session, Category, Template, Theme, Book, Page, BookVersion, Character, Asset, UsageLog, Export, QualityReport, Job, JobStep };

export async function connectDb(uri) {
  mongoose.set("strictQuery", true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  return mongoose.connection;
}

export async function disconnectDb() {
  await mongoose.disconnect();
}

/** Create every index declared in the models. Safe to run repeatedly. */
export async function ensureIndexes() {
  for (const model of Object.values(models)) await model.syncIndexes();
}
