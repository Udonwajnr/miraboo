import mongoose from "mongoose";
import { ROLES } from "@mirabo/contracts";

const { Schema } = mongoose;
const opts = { timestamps: true, versionKey: false };

const userSchema = new Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, default: "OWNER" },
  },
  opts,
);
userSchema.index({ email: 1 }, { unique: true });

const workspaceSchema = new Schema(
  {
    name: { type: String, required: true },
    ownerId: { type: Schema.Types.ObjectId, required: true, ref: "User" },
    members: [{ userId: Schema.Types.ObjectId, role: { type: String, enum: ROLES } }],
  },
  opts,
);
workspaceSchema.index({ ownerId: 1 });

// Browser sessions. Only a hash of the cookie value is stored, so a leaked database
// cannot be used to hijack a session. MongoDB deletes expired rows itself.
const sessionSchema = new Schema(
  {
    sidHash: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    workspaceId: { type: Schema.Types.ObjectId, required: true },
    csrfToken: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
sessionSchema.index({ sidHash: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const User = mongoose.models.User ?? mongoose.model("User", userSchema);
export const Workspace = mongoose.models.Workspace ?? mongoose.model("Workspace", workspaceSchema);
export const Session = mongoose.models.Session ?? mongoose.model("Session", sessionSchema);
