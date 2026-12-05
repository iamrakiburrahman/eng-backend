import { Schema, model, Types } from "mongoose";

export type EmojiReactionKey = "fire" | "clap" | "star" | "love";

export interface IMediaReaction {
  _id?: Types.ObjectId;
  media: Types.ObjectId;
  user: Types.ObjectId;
  emojiKey: EmojiReactionKey;
  createdAt?: Date;
  updatedAt?: Date;
}

const mediaReactionSchema = new Schema<IMediaReaction>(
  {
    media: {
      type: Schema.Types.ObjectId,
      ref: "Media",
      required: true,
      index: true,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    emojiKey: {
      type: String,
      enum: ["fire", "clap", "star", "love"],
      required: true,
    },
  },
  { timestamps: true }
);

mediaReactionSchema.index({ media: 1, user: 1 }, { unique: true });

export const MediaReaction = model<IMediaReaction>(
  "MediaReaction",
  mediaReactionSchema
);
