import { StatusCodes } from "http-status-codes";
import ApiError from "../../../errors/ApiErrors";
import { User } from "../user/user.model";
import {
  IStarLevelRange,
  IStarRatingConfig,
  IStarRatingResponse,
} from "./starRating.interface";
import { StarRatingConfig } from "./starRating.model";

export const DEFAULT_STAR_THRESHOLDS: IStarRatingConfig = {
  twoStarMin: 500000,
  threeStarMin: 1500000,
  fourStarMin: 2000000,
  fiveStarMin: 3000000,
};

export const STAR_LEVEL_NAMES: Record<number, string> = {
  1: "Bronze",
  2: "Silver",
  3: "Gold",
  4: "Diamond",
  5: "ENG Legend",
};

const formatNum = (val: number): string => val.toLocaleString("en-US");

export const buildStarLevels = (config: IStarRatingConfig): IStarLevelRange[] => {
  const { twoStarMin, threeStarMin, fourStarMin, fiveStarMin } = config;
  return [
    {
      star: 1,
      label: "1-Star Player",
      minCoins: 0,
      maxCoins: twoStarMin - 1,
      displayRange: `Under ${formatNum(twoStarMin)}`,
    },
    {
      star: 2,
      label: "2-Star Player",
      minCoins: twoStarMin,
      maxCoins: threeStarMin - 1,
      displayRange: `${formatNum(twoStarMin)} - ${formatNum(threeStarMin - 1)}`,
    },
    {
      star: 3,
      label: "3-Star Player",
      minCoins: threeStarMin,
      maxCoins: fourStarMin - 1,
      displayRange: `${formatNum(threeStarMin)} - ${formatNum(fourStarMin - 1)}`,
    },
    {
      star: 4,
      label: "4-Star Player",
      minCoins: fourStarMin,
      maxCoins: fiveStarMin - 1,
      displayRange: `${formatNum(fourStarMin)} - ${formatNum(fiveStarMin - 1)}`,
    },
    {
      star: 5,
      label: "5-Star Player",
      minCoins: fiveStarMin,
      maxCoins: null,
      displayRange: `${formatNum(fiveStarMin)}+`,
    },
  ];
};

export const calculatePlayerStar = (
  coins: number,
  config: IStarRatingConfig = DEFAULT_STAR_THRESHOLDS
): number => {
  const safeCoins = Math.max(0, Number(coins) || 0);
  if (safeCoins >= config.fiveStarMin) return 5;
  if (safeCoins >= config.fourStarMin) return 4;
  if (safeCoins >= config.threeStarMin) return 3;
  if (safeCoins >= config.twoStarMin) return 2;
  return 1;
};

export const getStarProgressInfo = (
  coins: number,
  config: IStarRatingConfig = DEFAULT_STAR_THRESHOLDS
) => {
  const safeCoins = Math.max(0, Number(coins) || 0);
  const starLevel = calculatePlayerStar(safeCoins, config);
  const starName = STAR_LEVEL_NAMES[starLevel] || "Bronze";

  const thresholds = [
    0,
    config.twoStarMin,
    config.threeStarMin,
    config.fourStarMin,
    config.fiveStarMin,
  ];
  const currentFloor = thresholds[starLevel - 1] ?? 0;
  const nextStarTarget = starLevel < 5 ? thresholds[starLevel] : null;
  const toNextStar =
    nextStarTarget !== null ? Math.max(0, nextStarTarget - safeCoins) : 0;

  let progressPercent = 100;
  if (nextStarTarget !== null && nextStarTarget > currentFloor) {
    progressPercent = Math.min(
      100,
      Math.max(
        0,
        Math.round(
          ((safeCoins - currentFloor) / (nextStarTarget - currentFloor)) * 100
        )
      )
    );
  }

  return {
    starLevel,
    starName,
    currentCoins: safeCoins,
    nextStarTarget,
    toNextStar,
    progressPercent,
  };
};

const acknowledgeLevelRevealToDB = async (
  callerId: string,
  targetPlayerId?: string
) => {
  const targetId = targetPlayerId || callerId;
  const user = await User.findById(targetId);
  if (!user) {
    throw new ApiError(StatusCodes.NOT_FOUND, "User not found");
  }

  // If parent is clearing reveal for child, verify ownership
  if (
    targetPlayerId &&
    targetPlayerId.toString() !== callerId.toString() &&
    user.parentId?.toString() !== callerId.toString()
  ) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "You are not authorized to acknowledge level reveal for this player"
    );
  }

  user.pendingLevelReveal = false;
  await user.save();

  return {
    playerId: user._id,
    starLevel: user.starLevel || 1,
    pendingLevelReveal: false,
  };
};

const formatConfigResponse = (doc: any): IStarRatingResponse => {
  const config: IStarRatingConfig = {
    twoStarMin: doc.twoStarMin,
    threeStarMin: doc.threeStarMin,
    fourStarMin: doc.fourStarMin,
    fiveStarMin: doc.fiveStarMin,
  };

  return {
    ...config,
    levels: buildStarLevels(config),
    updatedAt: doc.updatedAt,
  };
};

const getStarRatingConfigFromDB = async (): Promise<IStarRatingResponse> => {
  let doc = await StarRatingConfig.findOne();
  if (!doc) {
    doc = await StarRatingConfig.create(DEFAULT_STAR_THRESHOLDS);
  }
  return formatConfigResponse(doc);
};

const updateStarRatingConfigToDB = async (
  payload: IStarRatingConfig,
  adminId?: string
): Promise<IStarRatingResponse> => {
  const { twoStarMin, threeStarMin, fourStarMin, fiveStarMin } = payload;

  if (
    !(
      twoStarMin > 0 &&
      twoStarMin < threeStarMin &&
      threeStarMin < fourStarMin &&
      fourStarMin < fiveStarMin
    )
  ) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "Star thresholds must be strictly increasing positive integers (2-Star < 3-Star < 4-Star < 5-Star)."
    );
  }

  const updateData: IStarRatingConfig = {
    twoStarMin,
    threeStarMin,
    fourStarMin,
    fiveStarMin,
    ...(adminId ? { updatedBy: adminId } : {}),
  };

  let doc = await StarRatingConfig.findOne();
  if (doc) {
    doc = await StarRatingConfig.findByIdAndUpdate(doc._id, updateData, {
      new: true,
      runValidators: true,
    });
  } else {
    doc = await StarRatingConfig.create(updateData);
  }

  return formatConfigResponse(doc);
};

export const StarRatingService = {
  getStarRatingConfigFromDB,
  updateStarRatingConfigToDB,
  acknowledgeLevelRevealToDB,
  buildStarLevels,
  calculatePlayerStar,
  getStarProgressInfo,
};
