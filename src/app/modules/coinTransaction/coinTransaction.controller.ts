import catchAsync from "../../../shared/catchAsync";
import sendResponse from "../../../shared/sendResponse";
import { StatusCodes } from "http-status-codes";
import { CoinTransactionService } from "./coinTransaction.service";

const getMyCoinHistory = catchAsync(async (req, res) => {
  const loggedInUserId = (req.user as any)?._id || (req.user as any)?.id;
  // If parent passes child player ID via ?playerId=..., use that child's ID
  const targetUserId = (req.query.playerId as string) || loggedInUserId;
  const result = await CoinTransactionService.getMyCoinHistoryFromDB(
    targetUserId,
    req.query
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Coin history retrieved successfully",
    pagination: result.meta,
    data: {
      summary: result.summary,
      tier: result.tier,
      transactions: result.data,
    },
  });
});

const getMyCoinHistorySummary = catchAsync(async (req, res) => {
  const loggedInUserId = (req.user as any)?._id || (req.user as any)?.id;
  const targetUserId = (req.query.playerId as string) || loggedInUserId;
  const result = await CoinTransactionService.getMyCoinHistorySummaryFromDB(
    targetUserId,
    req.query
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Coin history summary retrieved successfully",
    data: {
      summary: result.summary,
      groupedFeed: result.groupedFeed,
      transactions: result.transactions,
    },
    pagination: result.pagination,
  });
});

const getPlayerCoinHistoryForAdmin = catchAsync(async (req, res) => {
  const playerId = req.params.playerId as string;
  const result = await CoinTransactionService.getPlayerCoinHistoryForAdminFromDB(
    playerId,
    req.query
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Player coin transaction history retrieved successfully",
    data: result,
  });
});

const adminAdjustCoins = catchAsync(async (req, res) => {
  const adminId = (req.user as any)?._id || (req.user as any)?.id;
  const playerId = req.params.playerId as string;

  const result = await CoinTransactionService.adminAdjustCoinsInDB(
    adminId,
    playerId,
    req.body
  );

  sendResponse(res, {
    statusCode: StatusCodes.OK,
    success: true,
    message: "Player coins adjusted successfully",
    data: result,
  });
});

export const CoinTransactionController = {
  getMyCoinHistory,
  getMyCoinHistorySummary,
  getPlayerCoinHistoryForAdmin,
  adminAdjustCoins,
};
