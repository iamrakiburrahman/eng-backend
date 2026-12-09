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

const OPPONENT_COLORS = [
  "#1F6F78",
  "#8E2C3A",
  "#2F5BD3",
  "#2E8B57",
  "#7C4DDB",
  "#C99A37",
];

const pickTeamColor = (seed: string): string => {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return OPPONENT_COLORS[hash % OPPONENT_COLORS.length];
};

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

  const now = new Date();
  const periodEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999)
  );
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29, 0, 0, 0, 0)
  );

  const [transactions, total, userDoc, starCfg, periodTransactions] =
    await Promise.all([
      CoinTransaction.find(filter)
        .select(
          "_id title type amount balanceBefore balanceAfter category description match createdAt"
        )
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
      User.findById(userId)
        .select("engCoine starLevel selectTeam")
        .populate("selectTeam", "teamName shortName teamLogo")
        .lean(),
      StarRatingConfig.findOne().lean(),
      CoinTransaction.find({
        user: new mongoose.Types.ObjectId(userId),
        createdAt: { $gte: periodStart, $lte: periodEnd },
      })
        .select("type amount category createdAt")
        .lean(),
    ]);

  const userTeamObj: any = userDoc?.selectTeam || null;
  const userTeamId = userTeamObj?._id
    ? userTeamObj._id.toString()
    : userTeamObj
      ? userTeamObj.toString()
      : "";

  const enrichedData = transactions.map((tx: any) => {
    let playerTeam: any = null;
    let opponentTeam: any = null;
    let fixture: string | null = null;
    let matchObj: any = null;

    if (tx.match && typeof tx.match === "object") {
      const home = tx.match.homeTeam;
      const away = tx.match.awayTeam;

      const homeId = home?._id ? home._id.toString() : home?.toString() || "";
      const awayId = away?._id ? away._id.toString() : away?.toString() || "";

      if (userTeamId) {
        if (userTeamId === homeId) {
          playerTeam = home;
          opponentTeam = away;
        } else if (userTeamId === awayId) {
          playerTeam = away;
          opponentTeam = home;
        }
      }
      if (!opponentTeam) {
        playerTeam = home || userTeamObj || null;
        opponentTeam = away || home || null;
      }

      const oppName =
        opponentTeam?.teamName || opponentTeam?.shortName || "Opponent";
      fixture = `vs ${oppName}`;

      if (
        oppName &&
        tx.description &&
        !tx.description.toLowerCase().includes(" vs ") &&
        !tx.description.toLowerCase().includes(oppName.toLowerCase())
      ) {
        tx.description = `${tx.description} vs ${oppName}`;
      }

      const oppShort =
        opponentTeam?.shortName ||
        oppName
          .split(" ")
          .map((w: string) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase();

      const teamName =
        playerTeam?.teamName ||
        userTeamObj?.teamName ||
        playerTeam?.shortName ||
        "Team";
      const teamShort =
        playerTeam?.shortName ||
        userTeamObj?.shortName ||
        teamName
          .split(" ")
          .map((w: string) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase();

      matchObj = {
        _id: tx.match._id,
        matchDate: tx.match.matchDate,
        team: playerTeam || userTeamObj
          ? {
              _id: playerTeam?._id || userTeamObj?._id || null,
              name: teamName,
              shortName: teamShort,
            }
          : null,
        opponent: opponentTeam
          ? {
              _id: opponentTeam._id,
              name: oppName,
              shortName: oppShort,
              color: pickTeamColor(String(opponentTeam._id || oppName)),
              logo: opponentTeam.teamLogo || null,
            }
          : null,
      };
    }

    return {
      _id: tx._id,
      type: tx.type,
      amount: tx.amount,
      balanceBefore: tx.balanceBefore,
      balanceAfter: tx.balanceAfter,
      category: String(tx.category || "").toLowerCase(),
      title: tx.title,
      description: tx.description,
      fixture,
      match: matchObj,
      opponentTeam: opponentTeam
        ? {
            _id: opponentTeam._id,
            teamName: opponentTeam.teamName,
            shortName: opponentTeam.shortName,
            teamLogo: opponentTeam.teamLogo,
          }
        : null,
      createdAt: tx.createdAt,
    };
  });

  // Compute 30-day summary & dailyTotals
  let monthEarned = 0;
  let monthSpent = 0;
  const bucketTotals: Record<string, number> = {
    awards: 0,
    clean_sheet: 0,
    match_rating: 0,
    appearance: 0,
    goals: 0,
    assists: 0,
  };
  const dailyTotals: Record<string, number> = {};

  for (const ptx of periodTransactions as any[]) {
    const amt = Number(ptx.amount) || 0;
    const isCredit = ptx.type === "CREDIT";
    if (isCredit) {
      monthEarned += amt;
      const b = mapCategoryToBucket(ptx.category);
      if (b === "awards") bucketTotals.awards += amt;
      else if (b === "cleanSheets") bucketTotals.clean_sheet += amt;
      else if (b === "matchRating") bucketTotals.match_rating += amt;
      else if (b === "appearances") bucketTotals.appearance += amt;
      else if (b === "goals") bucketTotals.goals += amt;
      else if (b === "assists") bucketTotals.assists += amt;
    } else {
      monthSpent += amt;
    }

    const dk = new Date(ptx.createdAt).toISOString().slice(0, 10);
    dailyTotals[dk] = (dailyTotals[dk] || 0) + (isCredit ? amt : -amt);
  }

  // Ensure any date on current page is also present in dailyTotals
  for (const tx of enrichedData) {
    const dk = new Date(tx.createdAt).toISOString().slice(0, 10);
    if (dailyTotals[dk] === undefined) {
      dailyTotals[dk] = 0;
    }
  }

  const monthBreakdown = [
    {
      category: "awards",
      label: "Awards",
      amount: bucketTotals.awards,
      color: "#7C4DDB",
    },
    {
      category: "clean_sheet",
      label: "Clean sheets",
      amount: bucketTotals.clean_sheet,
      color: "#2E8B57",
    },
    {
      category: "match_rating",
      label: "Match rating",
      amount: bucketTotals.match_rating,
      color: "#D4A537",
    },
    {
      category: "appearance",
      label: "Appearances",
      amount: bucketTotals.appearance,
      color: "#2F5BD3",
    },
  ];
  if (bucketTotals.goals > 0) {
    monthBreakdown.push({
      category: "goals",
      label: "Goals",
      amount: bucketTotals.goals,
      color: "#1A1A1D",
    });
  }
  if (bucketTotals.assists > 0) {
    monthBreakdown.push({
      category: "assists",
      label: "Assists",
      amount: bucketTotals.assists,
      color: "#E3B341",
    });
  }

  const currentBalance = Number(userDoc?.engCoine) || 0;
  const thresholds = starCfg || DEFAULT_STAR_THRESHOLDS;
  const starInfo = getStarProgressInfo(currentBalance, thresholds);

  const tierMins: Record<number, number> = {
    1: 0,
    2: thresholds.twoStarMin,
    3: thresholds.threeStarMin,
    4: thresholds.fourStarMin,
    5: thresholds.fiveStarMin,
  };
  const currentMin = tierMins[starInfo.starLevel] ?? 0;
  const nextStarLevel = starInfo.starLevel < 5 ? starInfo.starLevel + 1 : null;
  const nextMin = nextStarLevel ? tierMins[nextStarLevel] : null;
  const pointsToNext =
    nextMin !== null ? Math.max(0, nextMin - currentBalance) : 0;
  const progress =
    nextMin !== null && nextMin > currentMin
      ? Number(
          Math.min(
            1,
            Math.max(0, (currentBalance - currentMin) / (nextMin - currentMin))
          ).toFixed(3)
        )
      : 1;

  const totalPage = Math.ceil(total / limit) || 1;

  return {
    summary: {
      currentBalance,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      month: now.toISOString().slice(0, 7),
      monthEarned,
      monthSpent,
      monthBreakdown,
      dailyTotals,
    },
    tier: {
      current: `${starInfo.starLevel}-STAR`,
      currentMin,
      next: nextStarLevel ? `${nextStarLevel}-STAR` : null,
      nextMin,
      pointsToNext,
      progress,
    },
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
  switch (String(category || "").toUpperCase()) {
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
