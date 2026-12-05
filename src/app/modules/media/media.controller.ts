import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { MediaService } from "./media.service";

const createStory = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.createStory(
    req.user as any,
    req.body,
    req.file
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: "Story submitted for admin approval",
    data: result,
  });
});

const createHighlight = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.createHighlight(
    req.user as any,
    req.body,
    req.file
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: "Highlight submitted for admin approval",
    data: result,
  });
});

const getHomepageStoriesFeed = catchAsync(
  async (req: Request, res: Response) => {
    const result = await MediaService.getHomepageStoriesFeed(
      (req.user as any).id
    );

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "Stories feed retrieved successfully",
      data: result,
    });
  }
);

const markStoryViewed = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.markStoryViewed(
    (req.user as any).id,
    req.params.mediaId as string
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Story marked as viewed",
    data: result,
  });
});

const getPlayerHighlights = catchAsync(
  async (req: Request, res: Response) => {
    const result = await MediaService.getPlayerHighlights(
      (req.user as any).id,
      req.params.playerId as string
    );

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "Player highlights retrieved successfully",
      data: result,
    });
  }
);

const reactToMedia = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.reactToMedia(
    (req.user as any).id,
    req.params.mediaId as string,
    req.body.emojiKey
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Reaction updated successfully",
    data: result,
  });
});

const reportMedia = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.reportMedia(
    (req.user as any).id,
    req.params.mediaId as string,
    req.body.reason
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.CREATED,
    message: "Report submitted to admins",
    data: result,
  });
});

const deleteMedia = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.deleteMedia(
    req.user as any,
    req.params.mediaId as string
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Media removed successfully",
    data: result,
  });
});

const getAdminApprovalQueue = catchAsync(
  async (req: Request, res: Response) => {
    const result = await MediaService.getAdminApprovalQueue(req.query as any);

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "Approval queue retrieved successfully",
      pagination: result.meta,
      data: result.items,
    });
  }
);

const adminApproveMedia = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.adminApproveMedia(
    (req.user as any).id,
    req.params.mediaId as string
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Media approved successfully",
    data: result,
  });
});

const adminDeclineMedia = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.adminDeclineMedia(
    (req.user as any).id,
    req.params.mediaId as string,
    req.body?.reason
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Media declined successfully",
    data: result,
  });
});

const adminUndoMediaDecision = catchAsync(
  async (req: Request, res: Response) => {
    const result = await MediaService.adminUndoMediaDecision(
      (req.user as any).id,
      req.params.mediaId as string
    );

    sendResponse(res, {
      success: true,
      statusCode: StatusCodes.OK,
      message: "Media decision reverted to pending",
      data: result,
    });
  }
);

const getAdminReports = catchAsync(async (req: Request, res: Response) => {
  const result = await MediaService.getAdminReports(req.query as any);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Media reports retrieved successfully",
    data: result,
  });
});

export const MediaController = {
  createStory,
  createHighlight,
  getHomepageStoriesFeed,
  markStoryViewed,
  getPlayerHighlights,
  reactToMedia,
  reportMedia,
  deleteMedia,
  getAdminApprovalQueue,
  adminApproveMedia,
  adminDeclineMedia,
  adminUndoMediaDecision,
  getAdminReports,
};
