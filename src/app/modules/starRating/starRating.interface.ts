import { Model } from "mongoose";

export interface IStarRatingConfig {
  twoStarMin: number;
  threeStarMin: number;
  fourStarMin: number;
  fiveStarMin: number;
  updatedBy?: string;
}

export interface IStarLevelRange {
  star: number;
  label: string;
  minCoins: number;
  maxCoins: number | null;
  displayRange: string;
}

export interface IStarRatingResponse {
  twoStarMin: number;
  threeStarMin: number;
  fourStarMin: number;
  fiveStarMin: number;
  levels: IStarLevelRange[];
  updatedAt?: Date;
}

export type StarRatingConfigModel = Model<IStarRatingConfig>;
