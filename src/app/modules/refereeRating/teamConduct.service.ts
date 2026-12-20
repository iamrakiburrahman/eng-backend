import { User } from "../user/user.model";
import { Match } from "../match/match.model";
import { MatchResult } from "../matchResult/matchResult.model";
import { Team } from "../team/team.model";
import { MatchEvaluation } from "./refereeRating.model";
import {
  getSeasonDateRange,
  getSeasonLabelFromDate,
} from "../playerStats/playerStatsOverview.service";

const getScoreColor = (score: number): "green" | "grey" | "red" => {
  if (score >= 9) return "green";
  if (score >= 7) return "grey";
  return "red";
};

const isValidAgeGroup = (val: string): boolean => /^u\d+$/i.test(val.trim());

const sortAgeGroupsNumerically = (groups: string[]): string[] => {
  return [...groups].sort((a, b) => {
    const numA = parseInt(a.replace(/\D+/g, ""), 10) || 0;
    const numB = parseInt(b.replace(/\D+/g, ""), 10) || 0;
    return numA - numB;
  });
};

export const getTeamConductTable = async (
  viewerId: string | undefined,
  query: {
    season?: string;
    ageGroup?: string;
    minMatches?: string;
  }
) => {
  let viewerTeamId = "";
  if (viewerId) {
    const viewer = await User.findById(viewerId).select("selectTeam").lean();
    if (viewer?.selectTeam) viewerTeamId = String(viewer.selectTeam);
  }

  const minMatches = Math.max(1, Number(query.minMatches) || 3);
  const ageGroupFilter = (query.ageGroup || "all").toLowerCase().trim();

  // Load all evaluations with match info
  const evaluations = await MatchEvaluation.find({})
    .populate("match", "matchDate ageGroup status")
    .lean();

  // Collect seasons & ageGroups
  const seasonSet = new Set<string>();
  seasonSet.add(getSeasonLabelFromDate(new Date()));
  const ageGroupSet = new Set<string>();

  for (const ev of evaluations as any[]) {
    const mDate = ev.match?.matchDate || ev.createdAt;
    if (mDate) seasonSet.add(getSeasonLabelFromDate(new Date(mDate)));
    if (ev.match?.ageGroup && isValidAgeGroup(String(ev.match.ageGroup))) {
      ageGroupSet.add(String(ev.match.ageGroup).trim().toLowerCase());
    }
  }

  const seasons = Array.from(seasonSet).sort().reverse();
  const selectedSeason = query.season || seasons[0] || "all";
  const range = getSeasonDateRange(selectedSeason);
  const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  // Filter evaluations by season & ageGroup
  const filteredMatchIds: any[] = [];
  const teamScoresMap = new Map<
    string,
    Array<{ matchId: string; date: Date; score: number }>
  >();

  for (const ev of evaluations as any[]) {
    const m = ev.match;
    const mDate = new Date(m?.matchDate || ev.createdAt);
    if (range && (mDate < range.start || mDate > range.end)) continue;

    const mAge = String(m?.ageGroup || "").toLowerCase();
    if (ageGroupFilter !== "all" && mAge !== ageGroupFilter) continue;

    const matchId = m?._id ? String(m._id) : String(ev.match);
    filteredMatchIds.push(m?._id || ev.match);

    if (ev.homeTeam && typeof ev.homeTeamRating === "number" && ev.homeTeamRating > 0) {
      const tid = String(ev.homeTeam);
      if (!teamScoresMap.has(tid)) teamScoresMap.set(tid, []);
      teamScoresMap.get(tid)!.push({
        matchId,
        date: mDate,
        score: ev.homeTeamRating,
      });
    }

    if (ev.awayTeam && typeof ev.awayTeamRating === "number" && ev.awayTeamRating > 0) {
      const tid = String(ev.awayTeam);
      if (!teamScoresMap.has(tid)) teamScoresMap.set(tid, []);
      teamScoresMap.get(tid)!.push({
        matchId,
        date: mDate,
        score: ev.awayTeamRating,
      });
    }
  }

  // Also get all matches in the selected season/ageGroup for card totals
  const matchQuery: Record<string, any> = { status: "finished" };
  if (range) {
    matchQuery.matchDate = { $gte: range.start, $lte: range.end };
  }
  if (ageGroupFilter !== "all") {
    matchQuery.ageGroup = new RegExp(`^${ageGroupFilter}$`, "i");
  }
  const seasonMatchIds = await Match.find(matchQuery).distinct("_id");

  const cardEvents = await MatchResult.find({
    match: { $in: seasonMatchIds },
    eventType: { $in: ["yellow_card", "sin_bin", "red_card"] },
  })
    .select("team eventType")
    .lean();

  const teamCardsMap = new Map<
    string,
    { yellow: number; sinBin: number; red: number }
  >();
  for (const ce of cardEvents as any[]) {
    const tid = String(ce.team);
    if (!teamCardsMap.has(tid)) {
      teamCardsMap.set(tid, { yellow: 0, sinBin: 0, red: 0 });
    }
    const c = teamCardsMap.get(tid)!;
    if (ce.eventType === "yellow_card") c.yellow++;
    else if (ce.eventType === "sin_bin") c.sinBin++;
    else if (ce.eventType === "red_card") c.red++;
  }

  const teamIds = Array.from(teamScoresMap.keys());
  const teams = await Team.find({ _id: { $in: teamIds } })
    .select("_id teamName shortName teamLogo ageGroup")
    .lean();

  const teamLookup = new Map<string, any>();
  teams.forEach((t: any) => {
    teamLookup.set(String(t._id), t);
    if (t.ageGroup && isValidAgeGroup(String(t.ageGroup))) {
      ageGroupSet.add(String(t.ageGroup).trim().toLowerCase());
    }
  });

  const rows: any[] = [];

  for (const [tid, scores] of teamScoresMap.entries()) {
    const club = teamLookup.get(tid);
    if (!club) continue;

    if (
      ageGroupFilter !== "all" &&
      club.ageGroup &&
      String(club.ageGroup).toLowerCase() !== ageGroupFilter
    ) {
      continue;
    }

    scores.sort((a, b) => a.date.getTime() - b.date.getTime());

    const sum = scores.reduce((acc, s) => acc + s.score, 0);
    const avg = Number((sum / scores.length).toFixed(1));

    // Weekly trend compared to scores up to 7 days ago
    const prevScores = scores.filter((s) => s.date <= oneWeekAgo);
    let trend: "up" | "same" | "down" = "same";
    if (prevScores.length > 0 && prevScores.length < scores.length) {
      const prevAvg = Number(
        (
          prevScores.reduce((acc, s) => acc + s.score, 0) / prevScores.length
        ).toFixed(1)
      );
      if (avg > prevAvg) trend = "up";
      else if (avg < prevAvg) trend = "down";
    }

    const numericScores = scores.map((s) => s.score);
    const cards = teamCardsMap.get(tid) || { yellow: 0, sinBin: 0, red: 0 };

    rows.push({
      club: {
        _id: club._id,
        teamName: club.teamName,
        shortName: club.shortName || "",
        teamLogo: club.teamLogo || "",
        ageGroup: club.ageGroup || "",
      },
      isYourClub: Boolean(viewerTeamId && tid === viewerTeamId),
      matchesRated: scores.length,
      cards,
      score: avg,
      trend,
      expanded: {
        highestScore: Math.max(...numericScores),
        lowestScore: Math.min(...numericScores),
        matchesRated: scores.length,
        last5Scores: scores.slice(-5).map((s) => ({
          matchId: s.matchId,
          date: s.date,
          score: s.score,
          color: getScoreColor(s.score),
        })),
      },
    });
  }

  // Sort: highest score -> fewer red -> fewer sin bins -> fewer yellow
  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.cards.red !== b.cards.red) return a.cards.red - b.cards.red;
    if (a.cards.sinBin !== b.cards.sinBin)
      return a.cards.sinBin - b.cards.sinBin;
    return a.cards.yellow - b.cards.yellow;
  });

  const rankedTable = rows.map((r, idx) => ({
    rank: idx + 1,
    ...r,
  }));

  const qualifiedForPodium = rankedTable.filter(
    (r) => r.matchesRated >= minMatches
  );
  const podiumSource =
    qualifiedForPodium.length >= 3 ? qualifiedForPodium : rankedTable;
  const podium = podiumSource.slice(0, 3).map((r, idx) => ({
    position: idx + 1,
    medal: idx === 0 ? "gold" : idx === 1 ? "silver" : "bronze",
    ...r,
  }));

  return {
    selectedSeason,
    seasons,
    selectedAgeGroup: ageGroupFilter,
    ageGroups: ["all", ...sortAgeGroupsNumerically(Array.from(ageGroupSet))],
    minMatchesForPodium: minMatches,
    podium,
    table: rankedTable,
  };
};
