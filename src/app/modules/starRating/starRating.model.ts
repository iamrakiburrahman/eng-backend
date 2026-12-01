import { Schema, model } from "mongoose";
import { IStarRatingConfig, StarRatingConfigModel } from "./starRating.interface";

const starRatingConfigSchema = new Schema<IStarRatingConfig>(
  {
    twoStarMin: {
      type: Number,
      required: true,
      default: 500000,
      min: 1,
    },
    threeStarMin: {
      type: Number,
      required: true,
      default: 1500000,
      min: 2,
    },
    fourStarMin: {
      type: Number,
      required: true,
      default: 2000000,
      min: 3,
    },
    fiveStarMin: {
      type: Number,
      required: true,
      default: 3000000,
      min: 4,
    },
    updatedBy: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

export const StarRatingConfig = model<IStarRatingConfig, StarRatingConfigModel>(
  "StarRatingConfig",
  starRatingConfigSchema
);
