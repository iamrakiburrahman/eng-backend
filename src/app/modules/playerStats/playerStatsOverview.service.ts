import { Types } from "mongoose";
import { StatusCodes } from "http-status-codes";
import ApiError from "../../../errors/ApiErrors";
import { User } from "../user/user.model";
import { Match } from "../match/match.model";
import { MatchResult } from "../matchResult/matchResult.model";
import { MatchPlayerSelection } from "../matchPlayerSelection/matchPlayerSelection.model";
import { MatchEvaluation } from "../refereeRating/refereeRating.model";
import { CoinTransaction } from "../coinTransaction/coinTransaction.model";
import { getPlayerStatsSummary } from "../../../helpers/playerStatsHelper";
import "../league/league.model";
import "../team/team.model";

export const getSeasonLabelFromDate = (date: Date): string => {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const startYear = month >= 8 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}/${endShort}`;
};

export const getSeasonDateRange = (
  season?: string
): { start: Date; end: Date } | null => {
  if (!season || season.toLowerCase() === "all") return null;
  const match = season.match(/^(\d{4})\/(\d{2})$/);
  if (!match) return null;
  const startYear = Number(match[1]);
  return {
    start: new Date(Date.UTC(startYear, 7, 1, 0, 0, 0)), // Aug 1
    end: new Date(Date.UTC(startYear + 1, 6, 31, 23, 59, 59, 999)), // Jul 31
  };
};

export const getPlayerStatsOverview = async (
  playerId: string,
  seasonQuery?: string,
  scopeQuery?: string
) => {
  if (!Types.ObjectId.isValid(playerId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid playerId");
  }

  const player = await User.findById(playerId)
    .select(
      "_id firstName lastName userName profile position jerseyNumber ageGroup selectTeam engCoine starLevel"
    )
    .populate("selectTeam", "teamName shortName teamLogo ageGroup")
    .lean();

  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const playerObjId = new Types.ObjectId(playerId);
  const playerTeam = player.selectTeam as any;
  const defaultTeamId = playerTeam?._id ? String(playerTeam._id) : "";

  // Find all match IDs where the player was selected, had a match event, assisted, or earned POTD/review
  const [selections, resultDocs, reviewedMatches, matchCoinTxs, evalMotmMatches, matchMotmMatches] =
    await Promise.all([
      MatchPlayerSelection.find({
        $or: [
          { startingXI: playerObjId },
          { substitutes: playerObjId },
          { players: playerObjId },
        ],
      })
        .select("match team")
        .lean(),
      MatchResult.find({
        $or: [{ player: playerObjId }, { "eventMeta.assist": playerObjId }],
      })
        .select("player match team eventType eventMeta createdAt")
        .lean(),
      Match.find({ "matchReview.player": playerObjId })
        .select("_id")
        .lean(),
      CoinTransaction.find({
        user: playerObjId,
        match: { $ne: null },
      })
        .select("match amount createdAt")
        .lean(),
      MatchEvaluation.find({ manOfTheMatch: playerObjId })
        .select("match")
        .lean(),
      Match.find({ manOfTheMatch: playerObjId })
        .select("_id")
        .lean(),
    ]);

  const matchTeamMap = new Map<string, string>();
  selections.forEach((s: any) => {
    if (s.match && s.team) matchTeamMap.set(String(s.match), String(s.team));
  });
  resultDocs.forEach((r: any) => {
    if (r.match && r.team && String(r.player) === playerId && !matchTeamMap.has(String(r.match))) {
      matchTeamMap.set(String(r.match), String(r.team));
    }
  });

  const potdMatchIds = new Set<string>([
    ...evalMotmMatches.map((e: any) => String(e.match)).filter(Boolean),
    ...matchMotmMatches.map((m: any) => String(m._id)).filter(Boolean),
    ...resultDocs
      .filter((r: any) => r.eventType === "player_of_the_day" && String(r.player) === playerId)
      .map((r: any) => String(r.match))
      .filter(Boolean),
  ]);

  const allMatchIds = new Set<string>([
    ...selections.map((s: any) => String(s.match)).filter(Boolean),
    ...resultDocs.map((r: any) => String(r.match)).filter(Boolean),
    ...reviewedMatches.map((m: any) => String(m._id)),
    ...matchCoinTxs.map((tx: any) => String(tx.match)).filter(Boolean),
    ...potdMatchIds,
  ]);

  const allFinishedMatches = await Match.find({
    _id: { $in: Array.from(allMatchIds) },
    status: "finished",
  })
    .sort({ matchDate: 1 })
    .populate("homeTeam", "teamName shortName teamLogo")
    .populate("awayTeam", "teamName shortName teamLogo")
    .populate("league", "leagueName title")
    .lean();

  // Build available seasons list
  const seasonSet = new Set<string>();
  seasonSet.add(getSeasonLabelFromDate(new Date()));
  allFinishedMatches.forEach((m: any) => {
    if (m.matchDate) seasonSet.add(getSeasonLabelFromDate(new Date(m.matchDate)));
  });
  const seasons = Array.from(seasonSet).sort().reverse();

  const selectedSeason = seasonQuery || seasons[0] || "all";
  const range = getSeasonDateRange(selectedSeason);
  const scope = String(scopeQuery || "overall").toLowerCase() === "league" ? "league" : "overall";

  const seasonMatchesAll = range
    ? allFinishedMatches.filter((m: any) => {
        const d = new Date(m.matchDate);
        return d >= range.start && d <= range.end;
      })
    : allFinishedMatches;

  const isOfficialLeagueMatch = (m: any): boolean =>
    m.matchType === "league" &&
    Boolean(m.league) &&
    String(m.league?._id || m.league) !== "000000000000000000000000";

  const seasonMatches =
    scope === "league"
      ? seasonMatchesAll.filter(isOfficialLeagueMatch)
      : seasonMatchesAll;

  // Group match results by matchId
  const resultsByMatch = new Map<string, any[]>();
  for (const r of resultDocs) {
    const mid = String(r.match);
    if (!resultsByMatch.has(mid)) resultsByMatch.set(mid, []);
    resultsByMatch.get(mid)!.push(r);
  }

  // Group coin transactions by matchId
  const coinsByMatch = new Map<string, number>();
  for (const tx of matchCoinTxs) {
    const mid = String(tx.match);
    coinsByMatch.set(mid, (coinsByMatch.get(mid) || 0) + (Number(tx.amount) || 0));
  }

  let won = 0;
  let drawn = 0;
  let lost = 0;
  let totalGoals = 0;
  let totalAssists = 0;
  let totalCleanSheets = 0;
  let totalPotd = 0;
  let yellowCards = 0;
  let sinBins = 0;
  let redCards = 0;

  const bookings: any[] = [];
  const matchRowsAsc: any[] = [];
  const opponentMap = new Map<string, any>();

  for (const m of seasonMatches as any[]) {
    const mid = String(m._id);
    const home = m.homeTeam as any;
    const away = m.awayTeam as any;
    const homeId = home?._id ? String(home._id) : "";
    const awayId = away?._id ? String(away._id) : "";

    let playerTeamId = matchTeamMap.get(mid) || defaultTeamId;
    if (playerTeamId !== homeId && playerTeamId !== awayId) {
      playerTeamId = homeId;
    }

    const isHome = playerTeamId === homeId;
    const opponent = isHome ? away : home;
    const scoreFor = isHome ? Number(m.homeScore) || 0 : Number(m.awayScore) || 0;
    const scoreAgainst = isHome ? Number(m.awayScore) || 0 : Number(m.homeScore) || 0;

    let result: "W" | "D" | "L" = "D";
    if (scoreFor > scoreAgainst) {
      result = "W";
      won++;
    } else if (scoreFor < scoreAgainst) {
      result = "L";
      lost++;
    } else {
      drawn++;
    }

    const events = resultsByMatch.get(mid) || [];
    let g = 0;
    let a = 0;
    let cs = 0;
    const potd = potdMatchIds.has(mid) ? 1 : 0;
    let yc = 0;
    let sb = 0;
    let rc = 0;

    for (const ev of events) {
      const isDirectPlayer = String(ev.player) === playerId;
      const isAssistProvider =
        ev.eventType === "goal" && String(ev.eventMeta?.assist) === playerId;

      if (isAssistProvider) {
        a++;
      }

      if (!isDirectPlayer) continue;

      switch (ev.eventType) {
        case "goal":
          g++;
          break;
        case "assist":
          a++;
          break;
        case "clean_sheet":
          cs++;
          break;
        case "player_of_the_day":
          break;
        case "yellow_card":
          yc++;
          bookings.push({
            matchId: mid,
            date: m.matchDate,
            opponentName: opponent?.teamName || "Opponent",
            type: "yellow_card",
            detail: "Caution",
            minutes: null,
          });
          break;
        case "sin_bin":
          sb++;
          bookings.push({
            matchId: mid,
            date: m.matchDate,
            opponentName: opponent?.teamName || "Opponent",
            type: "sin_bin",
            detail: `${ev.eventMeta?.minutes || 10} minutes`,
            minutes: ev.eventMeta?.minutes || 10,
          });
          break;
        case "red_card":
          rc++;
          bookings.push({
            matchId: mid,
            date: m.matchDate,
            opponentName: opponent?.teamName || "Opponent",
            type: "red_card",
            detail: "Sent off",
            minutes: null,
          });
          break;
      }
    }

    totalGoals += g;
    totalAssists += a;
    totalCleanSheets += cs > 0 ? 1 : 0;
    totalPotd += potd > 0 ? 1 : 0;
    yellowCards += yc;
    sinBins += sb;
    redCards += rc;

    const review = Array.isArray(m.matchReview)
      ? m.matchReview.find((r: any) => String(r.player) === playerId)
      : null;
    const rating = review?.rating ? Number(review.rating) : null;

    const pointsEarned =
      coinsByMatch.get(mid) ?? (review?.coinImpact ? Number(review.coinImpact) : 0);

    const competition =
      (m.league as any)?.leagueName ||
      (m.league as any)?.title ||
      (m.matchType ? String(m.matchType).toUpperCase() : "MATCH");

    const oppObj = {
      _id: opponent?._id || null,
      teamName: opponent?.teamName || "Opponent",
      shortName: opponent?.shortName || "",
      teamLogo: opponent?.teamLogo || "",
    };

    matchRowsAsc.push({
      matchId: mid,
      date: m.matchDate,
      competition,
      opponent: oppObj,
      result,
      scoreFor,
      scoreAgainst,
      scoreText: `${scoreFor} - ${scoreAgainst}`,
      rating,
      ratedAt: review?.createdAt || null,
      pointsEarned,
      tags: {
        goals: g,
        assists: a,
        cleanSheet: cs > 0,
        potd: potd > 0,
        yellowCards: yc,
        sinBins: sb,
        redCards: rc,
      },
    });

    const oppKey = String(oppObj._id || oppObj.teamName);
    if (!opponentMap.has(oppKey)) {
      opponentMap.set(oppKey, {
        opponent: oppObj,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goals: 0,
        assists: 0,
        goalsPlusAssists: 0,
      });
    }
    const oppEntry = opponentMap.get(oppKey)!;
    oppEntry.played++;
    if (result === "W") oppEntry.won++;
    else if (result === "D") oppEntry.drawn++;
    else oppEntry.lost++;
    oppEntry.goals += g;
    oppEntry.assists += a;
    oppEntry.goalsPlusAssists += g + a;
  }

  // Form guide: last 5 matches, oldest on left -> newest on right
  const last5Raw = matchRowsAsc.slice(-5);
  const last5 = last5Raw.map((m, idx) => ({
    matchId: m.matchId,
    date: m.date,
    result: m.result,
    scoreFor: m.scoreFor,
    scoreAgainst: m.scoreAgainst,
    scoreText: m.scoreText,
    opponent: m.opponent,
    isLatest: idx === last5Raw.length - 1,
  }));

  // Progression: Points
  let cumulative = 0;
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  let monthChange = 0;
  const pointsSeries = matchRowsAsc.map((m) => {
    cumulative += m.pointsEarned;
    if (new Date(m.date) >= monthStart) {
      monthChange += m.pointsEarned;
    }
    return {
      matchId: m.matchId,
      date: m.date,
      opponentName: m.opponent.teamName,
      pointsEarned: m.pointsEarned,
      cumulativePoints: cumulative,
    };
  });

  // Progression: Rating (only matches where club submitted rating)
  const ratedMatches = matchRowsAsc.filter((m) => m.rating !== null);
  const ratingSum = ratedMatches.reduce((acc, m) => acc + (m.rating || 0), 0);
  const seasonAverage =
    ratedMatches.length > 0
      ? Number((ratingSum / ratedMatches.length).toFixed(1))
      : null;

  let last3Trend: number | null = null;
  if (ratedMatches.length >= 2) {
    const last3 = ratedMatches.slice(-3);
    const prev = ratedMatches.slice(-6, -3);
    const avgLast3 = last3.reduce((s, m) => s + m.rating, 0) / last3.length;
    const avgPrev =
      prev.length > 0
        ? prev.reduce((s, m) => s + m.rating, 0) / prev.length
        : seasonAverage || avgLast3;
    last3Trend = Number((avgLast3 - avgPrev).toFixed(1));
  }

  const ratingSeries = ratedMatches.map((m) => ({
    matchId: m.matchId,
    date: m.date,
    opponentName: m.opponent.teamName,
    rating: m.rating,
    ratedAt: m.ratedAt,
  }));

  // Progression: Goals & Assists
  const goalsAssistsSeries = matchRowsAsc.map((m) => ({
    matchId: m.matchId,
    date: m.date,
    opponentName: m.opponent.teamName,
    goals: m.tags.goals,
    assists: m.tags.assists,
    total: m.tags.goals + m.tags.assists,
  }));

  // Clean-record streak (most recent consecutive matches without a booking)
  const matchesNewestFirst = [...matchRowsAsc].reverse();
  let cleanRecordStreak = 0;
  for (const m of matchesNewestFirst) {
    if (
      m.tags.yellowCards > 0 ||
      m.tags.sinBins > 0 ||
      m.tags.redCards > 0
    ) {
      break;
    }
    cleanRecordStreak++;
  }

  const totalMatches = seasonMatches.length;
  const winRate =
    totalMatches > 0 ? Math.round((won / totalMatches) * 100) : 0;

  // When viewing all seasons, keep totals synced with global getPlayerStatsSummary (includes manual PlayerStats)
  let syncedRecord = {
    matches: totalMatches,
    goals: totalGoals,
    assists: totalAssists,
    cleanSheets: totalCleanSheets,
    playerOfTheDay: totalPotd,
    winRate,
  };

  if (scope === "overall" && selectedSeason.toLowerCase() === "all") {
    const globalSummary = await getPlayerStatsSummary(playerId).catch(() => null);
    if (globalSummary) {
      syncedRecord = {
        matches: Math.max(totalMatches, globalSummary.matchesPlayed || 0),
        goals: Math.max(totalGoals, globalSummary.goals || 0),
        assists: Math.max(totalAssists, globalSummary.assists || 0),
        cleanSheets: Math.max(totalCleanSheets, globalSummary.cleanSheets || 0),
        playerOfTheDay: Math.max(totalPotd, globalSummary.playerOfTheDay || 0),
        winRate,
      };
    }
  }

  // Compute separate leagueStats vs overallStats for clear scope separation
  const computeScopeTotals = (matchesSubset: any[]) => {
    let mWon = 0;
    let mGoals = 0;
    let mAssists = 0;
    let mCS = 0;
    let mPotd = 0;
    let mYC = 0;
    let mSB = 0;
    let mRC = 0;

    for (const m of matchesSubset) {
      const mid = String(m._id);
      const homeId = m.homeTeam?._id ? String(m.homeTeam._id) : String(m.homeTeam || "");
      const awayId = m.awayTeam?._id ? String(m.awayTeam._id) : String(m.awayTeam || "");
      let pTeamId = matchTeamMap.get(mid) || defaultTeamId;
      if (pTeamId !== homeId && pTeamId !== awayId) pTeamId = homeId;
      const isHome = pTeamId === homeId;
      const gf = isHome ? Number(m.homeScore) || 0 : Number(m.awayScore) || 0;
      const ga = isHome ? Number(m.awayScore) || 0 : Number(m.homeScore) || 0;
      if (gf > ga) mWon++;

      const evs = resultsByMatch.get(mid) || [];
      let hasCS = false;
      const hasPotd = potdMatchIds.has(mid);
      for (const ev of evs) {
        const isDirectPlayer = String(ev.player) === playerId;
        if (ev.eventType === "goal" && String(ev.eventMeta?.assist) === playerId) {
          mAssists++;
        }
        if (!isDirectPlayer) continue;

        if (ev.eventType === "goal") mGoals++;
        else if (ev.eventType === "assist") mAssists++;
        else if (ev.eventType === "clean_sheet") hasCS = true;
        else if (ev.eventType === "yellow_card") mYC++;
        else if (ev.eventType === "sin_bin") mSB++;
        else if (ev.eventType === "red_card") mRC++;
      }
      if (hasCS) mCS++;
      if (hasPotd) mPotd++;
    }

    return {
      matchesPlayed: matchesSubset.length,
      goals: mGoals,
      assists: mAssists,
      cleanSheets: mCS,
      playerOfTheDay: mPotd,
      yellowCards: mYC,
      sinBins: mSB,
      redCards: mRC,
      winRate: matchesSubset.length > 0 ? Math.round((mWon / matchesSubset.length) * 100) : 0,
    };
  };

  const leagueStats = computeScopeTotals(seasonMatchesAll.filter(isOfficialLeagueMatch));
  const overallStats =
    scope === "overall" && selectedSeason.toLowerCase() === "all"
      ? {
          ...computeScopeTotals(seasonMatchesAll),
          matchesPlayed: syncedRecord.matches,
          goals: syncedRecord.goals,
          assists: syncedRecord.assists,
          cleanSheets: syncedRecord.cleanSheets,
          playerOfTheDay: syncedRecord.playerOfTheDay,
        }
      : computeScopeTotals(seasonMatchesAll);

  const teamsPlayed = Array.from(opponentMap.values()).sort(
    (a, b) => b.played - a.played
  );

  return {
    player: {
      _id: player._id,
      name:
        `${player.firstName || ""} ${player.lastName || ""}`.trim() ||
        player.userName ||
        "Player",
      profile: player.profile || "",
      position: player.position || "",
      jerseyNumber: player.jerseyNumber || "",
      ageGroup: player.ageGroup || playerTeam?.ageGroup || "",
      teamId: playerTeam?._id || null,
      teamName: playerTeam?.teamName || "",
      starLevel: player.starLevel || 1,
    },
    selectedSeason,
    scope,
    seasons,
    leagueStats,
    overallStats,
    formGuide: {
      last5,
      seasonRecord: {
        played: totalMatches,
        won,
        drawn,
        lost,
      },
    },
    progression: {
      points: {
        currentTotal: Number(player.engCoine) || 0,
        monthChange,
        series: pointsSeries,
      },
      rating: {
        seasonAverage,
        last3Trend,
        scaleMin: 1,
        scaleMax: 10,
        series: ratingSeries,
      },
      goalsAssists: {
        totalGoalsAssists: totalGoals + totalAssists,
        totalGoals,
        totalAssists,
        series: goalsAssistsSeries,
      },
    },
    engRecord: syncedRecord,
    discipline: {
      yellowCards,
      sinBins,
      redCards,
      cleanRecordStreak,
      bookings: [...bookings].reverse(), // newest first
    },
    matches: {
      totalCount: matchesNewestFirst.length,
      recent5: matchesNewestFirst.slice(0, 5),
      all: matchesNewestFirst,
    },
    teamsPlayed,
  };
};
