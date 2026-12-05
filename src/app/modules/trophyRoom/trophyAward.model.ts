import { Schema, model, Types } from "mongoose";

export type TrophyKey =
  | "league"
  | "tournament"
  | "medal"
  | "star"
  | "boot"
  | "glove";

export type TrophySource = "admin_scan" | "stats";

export interface ITrophyTypeMeta {
  key: TrophyKey;
  name: string;
  metal: "gold" | "silver";
  category: "title" | "award";
  howEarned: string;
  autoAwardable: boolean;
  defaultCoins: number;
}

export const TROPHY_TYPES_META: ITrophyTypeMeta[] = [
  {
    key: "league",
    name: "League Champions",
    metal: "gold",
    category: "title",
    howEarned: "Automatically from league results, or awarded by an admin",
    autoAwardable: true,
    defaultCoins: 50000,
  },
  {
    key: "tournament",
    name: "Tournament Winners",
    metal: "gold",
    category: "title",
    howEarned: "Awarded by an admin (QR scan)",
    autoAwardable: false,
    defaultCoins: 40000,
  },
  {
    key: "medal",
    name: "Runners-Up",
    metal: "silver",
    category: "title",
    howEarned: "Awarded by an admin (QR scan)",
    autoAwardable: false,
    defaultCoins: 25000,
  },
  {
    key: "star",
    name: "Player of the Tournament",
    metal: "gold",
    category: "award",
    howEarned: "Awarded by an admin (QR scan)",
    autoAwardable: false,
    defaultCoins: 35000,
  },
  {
    key: "boot",
    name: "Golden Boot",
    metal: "gold",
    category: "award",
    howEarned: "Automatically from goal stats, or awarded by an admin",
    autoAwardable: true,
    defaultCoins: 30000,
  },
  {
    key: "glove",
    name: "Golden Glove",
    metal: "gold",
    category: "award",
    howEarned: "Automatically from clean sheets, or awarded by an admin",
    autoAwardable: true,
    defaultCoins: 30000,
  },
];

export const TROPHY_META_MAP: Record<TrophyKey, ITrophyTypeMeta> =
  TROPHY_TYPES_META.reduce((acc, item) => {
    acc[item.key] = item;
    return acc;
  }, {} as Record<TrophyKey, ITrophyTypeMeta>);

export interface ITrophyAward {
  _id?: Types.ObjectId;
  player: Types.ObjectId;
  trophyKey: TrophyKey;
  event: Types.ObjectId;
  eventModel: "Event" | "Tournament" | "League";
  eventName: string;
  season: string;
  team?: Types.ObjectId | null;
  teamName?: string;
  coins: number;
  source: TrophySource;
  awardedBy?: Types.ObjectId | null;
  awardedAt: Date;
  revokedAt?: Date | null;
  revokedBy?: Types.ObjectId | null;
  revokeReason?: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const trophyAwardSchema = new Schema<ITrophyAward>(
  {
    player: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    trophyKey: {
      type: String,
      enum: ["league", "tournament", "medal", "star", "boot", "glove"],
      required: true,
      index: true,
    },
    event: {
      type: Schema.Types.ObjectId,
      required: true,
      refPath: "eventModel",
      index: true,
    },
    eventModel: {
      type: String,
      enum: ["Event", "Tournament", "League"],
      required: true,
    },
    eventName: {
      type: String,
      required: true,
      trim: true,
    },
    season: {
      type: String,
      default: "",
      trim: true,
    },
    team: {
      type: Schema.Types.ObjectId,
      ref: "Team",
      default: null,
    },
    teamName: {
      type: String,
      default: "",
    },
    coins: {
      type: Number,
      default: 0,
      min: 0,
    },
    source: {
      type: String,
      enum: ["admin_scan", "stats"],
      required: true,
    },
    awardedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    awardedAt: {
      type: Date,
      default: Date.now,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    revokeReason: {
      type: String,
      default: "",
    },
  },
  { timestamps: true }
);

// Prevent awarding the same trophy for the same event to the same player twice (unless revoked)
trophyAwardSchema.index(
  { player: 1, trophyKey: 1, event: 1 },
  {
    unique: true,
    partialFilterExpression: { revokedAt: null },
  }
);

trophyAwardSchema.index({ player: 1, revokedAt: 1, awardedAt: -1 });

export const TrophyAward = model<ITrophyAward>(
  "TrophyAward",
  trophyAwardSchema
);
