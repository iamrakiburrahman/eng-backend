import { Schema, model, Types } from "mongoose";

export type MediaKind = "story" | "highlight";
export type MediaFileType = "photo" | "video";
export type MediaStatus = "pending" | "approved" | "declined";
export type HighlightCategory = "Match" | "Skills" | "Training" | "";

export interface IMedia {
  _id?: Types.ObjectId;
  player: Types.ObjectId;
  team?: Types.ObjectId | null;
  kind: MediaKind;
  mediaType: MediaFileType;
  url: string;
  thumbnailUrl?: string;
  durationSeconds?: number | null;
  title?: string;
  category?: HighlightCategory;
  overlays?: Record<string, any>;
  parentConsentConfirmed?: boolean;
  uploadedBy: Types.ObjectId;
  status: MediaStatus;
  approvedBy?: Types.ObjectId | null;
  approvedAt?: Date | null;
  declinedBy?: Types.ObjectId | null;
  declinedAt?: Date | null;
  declineReason?: string;
  expiresAt?: Date | null;
  deletedAt?: Date | null;
  viewers: Types.ObjectId[];
  reactionCounts: {
    fire: number;
    clap: number;
    star: number;
    love: number;
  };
  createdAt?: Date;
  updatedAt?: Date;
}

const mediaSchema = new Schema<IMedia>(
  {
    player: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    team: {
      type: Schema.Types.ObjectId,
      ref: "Team",
      default: null,
      index: true,
    },
    kind: {
      type: String,
      enum: ["story", "highlight"],
      required: true,
      index: true,
    },
    mediaType: {
      type: String,
      enum: ["photo", "video"],
      required: true,
    },
    url: {
      type: String,
      required: true,
    },
    thumbnailUrl: {
      type: String,
      default: "",
    },
    durationSeconds: {
      type: Number,
      default: null,
    },
    title: {
      type: String,
      default: "",
      trim: true,
    },
    category: {
      type: String,
      enum: ["Match", "Skills", "Training", ""],
      default: "",
    },
    overlays: {
      type: Schema.Types.Mixed,
      default: {},
    },
    parentConsentConfirmed: {
      type: Boolean,
      default: false,
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    status: {
      type: String,
      enum: ["pending", "approved", "declined"],
      default: "pending",
      index: true,
    },
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    declinedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    declinedAt: {
      type: Date,
      default: null,
    },
    declineReason: {
      type: String,
      default: "",
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    deletedAt: {
      type: Date,
      default: null,
      index: true,
    },
    viewers: {
      type: [Schema.Types.ObjectId],
      ref: "User",
      default: [],
    },
    reactionCounts: {
      fire: { type: Number, default: 0 },
      clap: { type: Number, default: 0 },
      star: { type: Number, default: 0 },
      love: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

mediaSchema.index({ kind: 1, status: 1, expiresAt: 1, deletedAt: 1, createdAt: -1 });
mediaSchema.index({ player: 1, kind: 1, status: 1, deletedAt: 1, createdAt: -1 });

export const Media = model<IMedia>("Media", mediaSchema);
