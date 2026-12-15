import { Schema, model, Types } from "mongoose";
import { TROPHY_TYPES_META } from "./trophyAward.model";

export interface ITrophyType {
  _id?: Types.ObjectId;
  key: string;
  name: string;
  metal: "gold" | "silver";
  category: "title" | "award";
  iconKey: "league" | "tournament" | "medal" | "star" | "boot" | "glove";
  howEarned: string;
  autoAwardable: boolean;
  defaultCoins: number;
  isActive: boolean;
  order: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const trophyTypeSchema = new Schema<ITrophyType>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    metal: {
      type: String,
      enum: ["gold", "silver"],
      default: "gold",
    },
    category: {
      type: String,
      enum: ["title", "award"],
      default: "award",
    },
    iconKey: {
      type: String,
      enum: ["league", "tournament", "medal", "star", "boot", "glove"],
      default: "star",
    },
    howEarned: {
      type: String,
      default: "Awarded by an admin",
      trim: true,
    },
    autoAwardable: {
      type: Boolean,
      default: false,
    },
    defaultCoins: {
      type: Number,
      default: 25000,
      min: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    order: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

trophyTypeSchema.index({ isActive: 1, order: 1 });

export const TrophyType = model<ITrophyType>("TrophyType", trophyTypeSchema);

export const ensureDefaultTrophyTypes = async (): Promise<void> => {
  const count = await TrophyType.countDocuments();
  if (count > 0) return;

  const docs = TROPHY_TYPES_META.map((t, idx) => ({
    key: t.key,
    name: t.name,
    metal: t.metal,
    category: t.category,
    iconKey: t.key,
    howEarned: t.howEarned,
    autoAwardable: t.autoAwardable,
    defaultCoins: t.defaultCoins,
    isActive: true,
    order: idx,
  }));

  await TrophyType.insertMany(docs, { ordered: false }).catch(() => {});
};
