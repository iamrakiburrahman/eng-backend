import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { SafeguardingService } from "./safeguarding.service";

const getConsent = catchAsync(async (req: Request, res: Response) => {
  const result = await SafeguardingService.getConsentStatus(
    req.user as any,
    req.params.playerId as string | undefined
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Parental consent status retrieved successfully",
    data: result,
  });
});

const updateConsent = catchAsync(async (req: Request, res: Response) => {
  const playerId = (req.params.playerId as string) || (req.user as any).id;
  const result = await SafeguardingService.updateConsent(
    req.user as any,
    playerId,
    req.body
  );

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Parental consent updated successfully",
    data: result,
  });
});

const getAuditLogs = catchAsync(async (req: Request, res: Response) => {
  const result = await SafeguardingService.getAuditLogs(req.query as any);

  sendResponse(res, {
    success: true,
    statusCode: StatusCodes.OK,
    message: "Audit logs retrieved successfully",
    pagination: result.meta,
    data: result.logs,
  });
});

export const SafeguardingController = {
  getConsent,
  updateConsent,
  getAuditLogs,
};
