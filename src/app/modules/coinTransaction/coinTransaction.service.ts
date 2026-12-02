import mongoose from "mongoose";
import { CoinTransaction } from "./coinTransaction.model";
import { User } from "../user/user.model";
import { COIN_TRANSACTION_CATEGORY } from "./coinTransaction.interface";
import { recordCoinTransaction } from "../../../helpers/coinLedgerHelper";
import ApiError from "../../../errors/ApiErrors";
import { StatusCodes } from "http-status-codes";
import { StarRatingConfig } from "../starRating/starRating.model";
import {
  DEFAULT_STAR_THRESHOLDS,
  getStarProgressInfo,
} from "../starRating/starRating.service";

const getMyCoinHistoryFromDB = async (
  userId: string,
  query: Record<string, any>
) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.max(1, Math.min(100, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter: any = { user: new mongoose.Types.ObjectId(userId) };

  // Category filter: case-insensitive, alias support (e.g., 'goal', 'clean_sheet', 'yellow_card', or comma-separated 'goal,assist')
  if (query.category) {
    const rawCat = String(query.category).trim();
    if (rawCat) {
      const catList = rawCat.split(",").map((c) => c.trim()).filter(Boolean);
      const regexPatterns = catList.map((cat) => {
        const pattern = cat.replace(/[-_ ]+/g, ".*");
        return new RegExp(`^.*${pattern}.*$`, "i");
      });
      filter.category = regexPatterns.length === 1 ? regexPatterns[0] : { $in: regexPatterns };
    }
  }

  // Type filter: CREDIT or DEBIT (case-insensitive)
  if (query.type) {
    const typeUpper = String(query.type).trim().toUpperCase();
    if (typeUpper === "CREDIT" || typeUpper === "DEBIT") {
      filter.type = typeUpper;
    }
  }

  // Search filter
  if (query.searchTerm || query.search) {
    const searchStr = String(query.searchTerm || query.search).trim();
    if (searchStr) {
      filter.$or = [
        { title: { $regex: searchStr, $options: "i" } },
        { description: { $regex: searchStr, $options: "i" } },
      ];
    }
  }

  const [transactions, total, userDoc] = await Promise.all([
    CoinTransaction.find(filter)
      .select("_id title type amount balanceBefore balanceAfter category description match createdAt")
      .populate({
        path: "match",
        select: "homeTeam awayTeam matchDate venueName matchType",
        populate: [
          { path: "homeTeam", select: "teamName shortName teamLogo" },
          { path: "awayTeam", select: "teamName shortName teamLogo" },
        ],
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    CoinTransaction.countDocuments(filter),
    User.findById(userId).select("selectTeam").lean(),
  ]);

  const userTeamId = userDoc?.selectTeam ? (userDoc.selectTeam._id || userDoc.selectTeam).toString() : "";

  const enrichedData = transactions.map((tx: any) => {
    let opponentTeam: any = null;
    let fixture: string | null = null;

    if (tx.match && typeof tx.match === "object") {
      const home = tx.match.homeTeam;
      const away = tx.match.awayTeam;
      const homeName = home?.teamName || home?.shortName || "Home Team";
      const awayName = away?.teamName || away?.shortName || "Away Team";
      fixture = `${homeName} vs ${awayName}`;

      const homeId = home?._id ? home._id.toString() : (home?.toString() || "");
      const awayId = away?._id ? away._id.toString() : (away?.toString() || "");

      if (userTeamId) {
        if (userTeamId === homeId) {
          opponentTeam = away;
        } else if (userTeamId === awayId) {
          opponentTeam = home;
        }
      }
      if (!opponentTeam) {
        opponentTeam = away || home || null;
      }

      // If description doesn't already indicate the opponent, dynamically append it
      const oppName = opponentTeam?.teamName || opponentTeam?.shortName;
      if (
        oppName &&
        tx.description &&
        !tx.description.toLowerCase().includes(" vs ") &&
        !tx.description.toLowerCase().includes(oppName.toLowerCase())
      ) {
        tx.description = `${tx.description} vs ${oppName}`;
      }
    }

    return {
      ...tx,
      opponentTeam: opponentTeam
        ? {
            _id: opponentTeam._id,
            teamName: opponentTeam.teamName,
            shortName: opponentTeam.shortName,
            teamLogo: opponentTeam.teamLogo,
          }
        : null,
      fixture,
    };
  });

  const totalPage = Math.ceil(total / limit) || 1;

  return {
    meta: {
      page,
      limit,
      total,
      totalPage,
    },
    data: enrichedData,
  };
};

const getPlayerCoinHistoryForAdminFromDB = async (
  playerId: string,
  query: Record<string, any>
) => {
  return await getMyCoinHistoryFromDB(playerId, query);
};

const adminAdjustCoinsInDB = async (
  adminId: string,
  playerId: string,
  payload: {
    amount: number;
    reason: string;
    title?: string;
  }
) => {
  const { amount, reason, title = "Admin Adjustment" } = payload;

  if (amount === undefined || isNaN(Number(amount)) || Number(amount) === 0) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "A non-zero numeric amount is required");
  }

  if (!reason || reason.trim().length === 0) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "A reason note is required for admin coin adjustments");
  }

  const player = await User.findById(playerId);
  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const result = await recordCoinTransaction({
    userId: player._id,
    amount: Number(amount),
    category: COIN_TRANSACTION_CATEGORY.ADMIN_ADJUSTMENT,
    title,
    description: reason.trim(),
    createdBy: adminId,
  });

  return result;
};

const mapCategoryToBucket = (category: string): string => {
  switch (category) {
    case COIN_TRANSACTION_CATEGORY.CLEAN_SHEET:
      return "cleanSheets";
    case COIN_TRANSACTION_CATEGORY.MATCH_RATING:
      return "matchRating";
    case COIN_TRANSACTION_CATEGORY.ATTEND_MATCH:
    case COIN_TRANSACTION_CATEGORY.PLAYING_MATCH:
    case COIN_TRANSACTION_CATEGORY.WIN_MATCH:
    case COIN_TRANSACTION_CATEGORY.DRAW_MATCH:
      return "appearances";
    case COIN_TRANSACTION_CATEGORY.GOAL:
      return "goals";
    case COIN_TRANSACTION_CATEGORY.ASSIST:
      return "assists";
    case COIN_TRANSACTION_CATEGORY.TOURNAMENT_PRIZE:
    case COIN_TRANSACTION_CATEGORY.ADMIN_ADJUSTMENT:
    case COIN_TRANSACTION_CATEGORY.PLAYER_OF_THE_DAY:
    case COIN_TRANSACTION_CATEGORY.SUBSCRIPTION_BONUS:
    case COIN_TRANSACTION_CATEGORY.COFFEE_REWARD:
    case COIN_TRANSACTION_CATEGORY.SCORE_PREDICTION_REWARD:
    case COIN_TRANSACTION_CATEGORY.QUIZ_REWARD:
      return "awards";
    default:
      return "other";
  }
};

const getMyCoinHistorySummaryFromDB = async (
  userId: string,
  query: Record<string, any>
) => {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  const [historyResult, userDoc, starCfg, monthTransactions] = await Promise.all([
    getMyCoinHistoryFromDB(userId, query),
    User.findById(userId)
      .select("engCoine starLevel selectTeam")
      .populate("selectTeam", "teamName shortName")
      .lean(),
    StarRatingConfig.findOne().lean(),
    CoinTransaction.find({
      user: new mongoose.Types.ObjectId(userId),
      type: "CREDIT",
      createdAt: { $gte: monthStart },
    })
      .select("amount category")
      .lean(),
  ]);

  const balance = Number(userDoc?.engCoine) || 0;
  const starProgress = getStarProgressInfo(
    balance,
    starCfg || DEFAULT_STAR_THRESHOLDS
  );

  const monthlyBreakdown: Record<string, number> = {
    awards: 0,
    cleanSheets: 0,
    matchRating: 0,
    appearances: 0,
    goals: 0,
    assists: 0,
    other: 0,
  };

  let earnedThisMonth = 0;
  for (const tx of monthTransactions) {
    const amt = Number(tx.amount) || 0;
    earnedThisMonth += amt;
    const bucket = mapCategoryToBucket(String(tx.category || ""));
    monthlyBreakdown[bucket] = (monthlyBreakdown[bucket] || 0) + amt;
  }

  // Group paginated items by dateKey (YYYY-MM-DD), then by matchId
  const dateMap = new Map<
    string,
    {
      dateKey: string;
      dayTotal: number;
      cardsMap: Map<string, any>;
    }
  >();

  const userTeamName =
    (userDoc?.selectTeam as any)?.teamName ||
    (userDoc?.selectTeam as any)?.shortName ||
    null;

  for (const tx of historyResult.data) {
    const createdAt = tx.createdAt ? new Date(tx.createdAt) : new Date();
    const dateKey = createdAt.toISOString().slice(0, 10);
    const signedAmt = tx.type === "DEBIT" ? -Math.abs(tx.amount) : Math.abs(tx.amount);

    if (!dateMap.has(dateKey)) {
      dateMap.set(dateKey, {
        dateKey,
        dayTotal: 0,
        cardsMap: new Map(),
      });
    }
    const dayBucket = dateMap.get(dateKey)!;
    dayBucket.dayTotal += signedAmt;

    const matchObj = tx.match && typeof tx.match === "object" ? tx.match : null;
    const matchId = matchObj?._id ? String(matchObj._id) : null;
    const matchDateKey = matchObj?.matchDate
      ? new Date(matchObj.matchDate).toISOString().slice(0, 10)
      : null;

    const isDelayedRating =
      tx.category === COIN_TRANSACTION_CATEGORY.MATCH_RATING &&
      matchDateKey &&
      matchDateKey !== dateKey;

    const cardKey =
      matchId && !isDelayedRating ? `match:${matchId}` : `tx:${String(tx._id)}`;

    if (!dayBucket.cardsMap.has(cardKey)) {
      dayBucket.cardsMap.set(cardKey, {
        cardId: cardKey,
        cardType: isDelayedRating
          ? "rating"
          : matchId
            ? "match"
            : tx.type === "DEBIT"
              ? "deduction"
              : "award",
        matchId,
        matchDate: matchObj?.matchDate || null,
        opponentTeam: tx.opponentTeam || null,
        fixture: tx.fixture || null,
        teamName: userTeamName,
        title: tx.title,
        totalAmount: 0,
        balanceAfter: tx.balanceAfter,
        createdAt: tx.createdAt,
        items: [],
      });
    }

    const card = dayBucket.cardsMap.get(cardKey)!;
    card.totalAmount += signedAmt;
    card.items.push({
      _id: tx._id,
      type: tx.type,
      amount: tx.amount,
      signedAmount: signedAmt,
      balanceAfter: tx.balanceAfter,
      category: tx.category,
      bucket: mapCategoryToBucket(String(tx.category || "")),
      title: tx.title,
      description: tx.description,
      createdAt: tx.createdAt,
    });
  }

  const groupedFeed = Array.from(dateMap.values()).map((day) => ({
    dateKey: day.dateKey,
    dayTotal: day.dayTotal,
    cards: Array.from(day.cardsMap.values()),
  }));

  return {
    summary: {
      balance,
      ...starProgress,
      earnedThisMonth,
      monthlyBreakdown,
    },
    groupedFeed,
    transactions: historyResult.data,
    pagination: historyResult.meta,
  };
};

export const CoinTransactionService = {
  getMyCoinHistoryFromDB,
  getMyCoinHistorySummaryFromDB,
  getPlayerCoinHistoryForAdminFromDB,
  adminAdjustCoinsInDB,
};
