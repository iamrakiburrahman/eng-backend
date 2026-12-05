import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { TrophyRoomService } from "./trophyRoom.service";

const getTrophyTypes = catchAsync(async (_req: Request, res: Response) => {
  const result = TrophyRoomService.getTrophyTypes();

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Trophy types retrieved successfully",
    data: result,
  });
});

const getMyTrophies = catchAsync(async (req: Request, res: Response) => {
  const playerId =
    (req.params.playerId as string) ||
    (req.query.playerId as string) ||
    (req.user as any).id;
  const result = await TrophyRoomService.getPlayerTrophyRoom(playerId);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Trophy room retrieved successfully",
    data: result,
  });
});

const getEngPass = catchAsync(async (req: Request, res: Response) => {
  const playerId = req.query.playerId as string | undefined;
  const result = await TrophyRoomService.generateEngPass(
    req.user as any,
    playerId
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "ENG Pass generated successfully",
    data: result,
  });
});

const adminVerifyPass = catchAsync(async (req: Request, res: Response) => {
  const result = await TrophyRoomService.adminVerifyPass(req.body);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "ENG Pass verified successfully",
    data: result,
  });
});

const adminAwardTrophy = catchAsync(async (req: Request, res: Response) => {
  const result = await TrophyRoomService.adminAwardTrophy(
    (req.user as any).id,
    req.body
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: "Trophy award processed successfully",
    data: result,
  });
});

const undoTrophyAward = catchAsync(async (req: Request, res: Response) => {
  const result = await TrophyRoomService.undoTrophyAward(
    (req.user as any).id,
    req.params.awardId as string,
    req.body?.reason
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Trophy award reversed successfully",
    data: result,
  });
});

const autoAwardLeagueTrophies = catchAsync(
  async (req: Request, res: Response) => {
    const result = await TrophyRoomService.autoAwardLeagueTrophies(
      (req.user as any).id,
      req.params.leagueId as string
    );

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "League auto-awards processed successfully",
      data: result,
    });
  }
);

export const TrophyRoomController = {
  getTrophyTypes,
  getMyTrophies,
  getEngPass,
  adminVerifyPass,
  adminAwardTrophy,
  undoTrophyAward,
  autoAwardLeagueTrophies,
};
