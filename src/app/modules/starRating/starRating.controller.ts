import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { StarRatingService } from "./starRating.service";

const getStarRatingConfig = catchAsync(async (req: Request, res: Response) => {
  const result = await StarRatingService.getStarRatingConfigFromDB();

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Star rating configuration retrieved successfully",
    data: result,
  });
});

const updateStarRatingConfig = catchAsync(async (req: Request, res: Response) => {
  const adminId = (req.user as any)?._id || (req.user as any)?.id;
  const result = await StarRatingService.updateStarRatingConfigToDB(req.body, adminId);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Star rating configuration updated successfully",
    data: result,
  });
});

const acknowledgeLevelReveal = catchAsync(
  async (req: Request, res: Response) => {
    const callerId = (req.user as any)?._id || (req.user as any)?.id;
    const targetPlayerId = req.body?.playerId as string | undefined;
    const result = await StarRatingService.acknowledgeLevelRevealToDB(
      callerId,
      targetPlayerId
    );

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "Level reveal acknowledged successfully",
      data: result,
    });
  }
);

export const StarRatingController = {
  getStarRatingConfig,
  updateStarRatingConfig,
  acknowledgeLevelReveal,
};
