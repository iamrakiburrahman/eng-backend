import { USER_ROLES } from "../../../enums/user";
import { Team } from "../team/team.model";
import { User } from "../user/user.model";
import { StarRatingConfig } from "../starRating/starRating.model";
import {
  calculatePlayerStar,
  DEFAULT_STAR_THRESHOLDS,
  STAR_LEVEL_NAMES,
} from "../starRating/starRating.service";

const escapeRegex = (str: string): string =>
  str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getPopularTeams = async (limit = 6) => {
  const playerCounts = await User.aggregate([
    {
      $match: {
        role: { $in: [USER_ROLES.PLAYER, USER_ROLES.TOURNAMENT_PLAYER] },
        parentId: { $exists: true, $ne: null },
        status: "APPROVED",
        selectTeam: { $ne: null },
      },
    },
    { $group: { _id: "$selectTeam", playerCount: { $sum: 1 } } },
    { $sort: { playerCount: -1 } },
    { $limit: limit },
  ]);

  const teamIds = playerCounts.map((p) => p._id);
  const countMap = new Map<string, number>(
    playerCounts.map((p) => [String(p._id), p.playerCount])
  );

  const teams = await Team.find(
    teamIds.length ? { _id: { $in: teamIds } } : {}
  )
    .select("_id teamName shortName teamLogo ageGroup")
    .limit(limit)
    .lean();

  return teams
    .map((t: any) => ({
      _id: t._id,
      teamName: t.teamName,
      shortName: t.shortName,
      teamLogo: t.teamLogo || null,
      ageGroup: t.ageGroup || null,
      playerCount: countMap.get(String(t._id)) || 0,
    }))
    .sort((a, b) => b.playerCount - a.playerCount);
};

const searchPlayersAndTeamsFromDB = async (query: Record<string, any>) => {
  const rawQuery = String(query.q || query.searchTerm || "").trim();
  const type = String(query.type || "all").toLowerCase();
  const limit = Math.min(30, Math.max(1, Number(query.limit) || 15));

  if (rawQuery.length < 2) {
    const popularTeams = await getPopularTeams(6);
    return {
      query: rawQuery,
      teams: [],
      players: [],
      popularTeams,
    };
  }

  const safePattern = escapeRegex(rawQuery);
  const searchRegex = new RegExp(safePattern, "i");

  const includeTeams = type === "all" || type === "teams";
  const includePlayers = type === "all" || type === "players";

  let formattedTeams: any[] = [];
  let formattedPlayers: any[] = [];

  if (includeTeams) {
    const matchedTeams = await Team.find({
      $or: [
        { teamName: searchRegex },
        { shortName: searchRegex },
        { ageGroup: searchRegex },
      ],
    })
      .select("_id teamName shortName teamLogo ageGroup")
      .limit(limit)
      .lean();

    if (matchedTeams.length > 0) {
      const teamIds = matchedTeams.map((t: any) => t._id);
      const counts = await User.aggregate([
        {
          $match: {
            selectTeam: { $in: teamIds },
            role: { $in: [USER_ROLES.PLAYER, USER_ROLES.TOURNAMENT_PLAYER] },
            parentId: { $exists: true, $ne: null },
            status: "APPROVED",
          },
        },
        { $group: { _id: "$selectTeam", count: { $sum: 1 } } },
      ]);
      const countMap = new Map<string, number>(
        counts.map((c: any) => [String(c._id), c.count])
      );

      formattedTeams = matchedTeams.map((t: any) => ({
        _id: t._id,
        teamName: t.teamName,
        shortName: t.shortName,
        teamLogo: t.teamLogo || null,
        ageGroup: t.ageGroup || null,
        playerCount: countMap.get(String(t._id)) || 0,
      }));
    }
  }

  if (includePlayers) {
    const words = rawQuery.split(/\s+/).filter(Boolean).map(escapeRegex);
    const nameConditions: any[] = [
      { firstName: searchRegex },
      { lastName: searchRegex },
      { userName: searchRegex },
    ];

    // Support full-name searches like "John Smith"
    if (words.length >= 2) {
      nameConditions.push({
        $and: [
          { firstName: new RegExp(words[0], "i") },
          { lastName: new RegExp(words.slice(1).join("\\s+"), "i") },
        ],
      });
    }

    const [matchedPlayers, starCfg] = await Promise.all([
      User.find({
        role: { $in: [USER_ROLES.PLAYER, USER_ROLES.TOURNAMENT_PLAYER] },
        parentId: { $exists: true, $ne: null },
        status: "APPROVED",
        isSearchable: { $ne: false },
        $or: nameConditions,
      })
        .select(
          "_id firstName lastName userName profile position jerseyNumber selectTeam engCoine starLevel"
        )
        .populate("selectTeam", "teamName shortName teamLogo ageGroup")
        .limit(limit)
        .lean(),
      StarRatingConfig.findOne().lean(),
    ]);

    const thresholds = starCfg || DEFAULT_STAR_THRESHOLDS;

    formattedPlayers = matchedPlayers.map((p: any) => {
      const fullName = p.firstName
        ? `${p.firstName} ${p.lastName || ""}`.trim()
        : p.userName || "Player";
      const starLevel =
        p.starLevel || calculatePlayerStar(p.engCoine || 0, thresholds);
      const teamObj =
        p.selectTeam && typeof p.selectTeam === "object" ? p.selectTeam : null;

      return {
        _id: p._id,
        name: fullName,
        profile: p.profile || null,
        position: p.position || null,
        jerseyNumber: p.jerseyNumber || null,
        teamId: teamObj?._id || null,
        teamName: teamObj?.teamName || null,
        teamLogo: teamObj?.teamLogo || null,
        starLevel,
        starName: STAR_LEVEL_NAMES[starLevel] || "Bronze",
      };
    });
  }

  return {
    query: rawQuery,
    teams: formattedTeams,
    players: formattedPlayers,
  };
};

export const SearchService = {
  searchPlayersAndTeamsFromDB,
};
