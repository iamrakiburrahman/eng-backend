import crypto from "crypto";
import { Types } from "mongoose";
import { StatusCodes } from "http-status-codes";
import ApiError from "../../../errors/ApiErrors";
import config from "../../../config";
import { USER_ROLES } from "../../../enums/user";
import { User } from "../user/user.model";
import { Event } from "../event/event.module";
import { Tournament } from "../tournament/tournament.model";
import { League } from "../league/league.model";
import { PointTable } from "../poientTable/poientTable.model";
import { PlayerStats } from "../playerStats/playerStats.model";
import { recordCoinTransaction } from "../../../helpers/coinLedgerHelper";
import { COIN_TRANSACTION_CATEGORY } from "../coinTransaction/coinTransaction.interface";
import { sendNotification } from "../../../helpers/notificationsHelper";
import {
  NOTIFICATION_CATEGORY,
  NOTIFICATION_TYPE,
} from "../notification/notification.interface";
import { AuditLog, AUDIT_ACTION } from "../safeguarding/auditLog.model";
import {
  TrophyAward,
  TrophyKey,
  TROPHY_META_MAP,
  TROPHY_TYPES_META,
} from "./trophyAward.model";
import { TrophyType, ensureDefaultTrophyTypes } from "./trophyType.model";

const QR_WINDOW_MS = 30_000; // 30 seconds rotating window
const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours

const getQrSecret = (): string => {
  return `${config.jwt.jwt_secret || "eng_secret"}_ENG_PASS_QR_V1`;
};

const signQrWindow = (playerId: string, windowIndex: number): string => {
  return crypto
    .createHmac("sha256", getQrSecret())
    .update(`${playerId}:${windowIndex}`)
    .digest("hex")
    .slice(0, 24);
};

const getCurrentSeasonLabel = (date = new Date()): string => {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const startYear = month >= 8 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}/${endShort}`;
};

const formatPlayerName = (u: any): string =>
  `${u?.firstName || ""} ${u?.lastName || ""}`.trim() ||
  u?.userName ||
  "Player";

// ─── 1. Trophy Types Metadata (Dynamic from DB, seeded with 6 defaults) ─────
const getTrophyTypes = async (includeInactive = false) => {
  await ensureDefaultTrophyTypes();
  const filter = includeInactive ? {} : { isActive: true };
  return TrophyType.find(filter).sort({ order: 1, createdAt: 1 }).lean();
};

const createTrophyType = async (payload: {
  key?: string;
  name: string;
  metal?: "gold" | "silver";
  category?: "title" | "award";
  iconKey?: "league" | "tournament" | "medal" | "star" | "boot" | "glove";
  howEarned?: string;
  autoAwardable?: boolean;
  defaultCoins?: number;
}) => {
  await ensureDefaultTrophyTypes();

  if (!payload.name?.trim()) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Award name is required");
  }

  const rawKey = (payload.key || payload.name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  if (!rawKey) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Valid award key is required");
  }

  const existing = await TrophyType.findOne({ key: rawKey }).lean();
  if (existing) {
    throw new ApiError(
      StatusCodes.CONFLICT,
      `An award with key "${rawKey}" already exists`
    );
  }

  const maxOrderDoc = await TrophyType.findOne().sort({ order: -1 }).lean();
  const nextOrder = maxOrderDoc ? (maxOrderDoc.order || 0) + 1 : 0;

  return TrophyType.create({
    key: rawKey,
    name: payload.name.trim(),
    metal: payload.metal === "silver" ? "silver" : "gold",
    category: payload.category === "title" ? "title" : "award",
    iconKey: payload.iconKey || "star",
    howEarned: payload.howEarned?.trim() || "Awarded by an admin",
    autoAwardable: Boolean(payload.autoAwardable),
    defaultCoins:
      typeof payload.defaultCoins === "number" && payload.defaultCoins >= 0
        ? payload.defaultCoins
        : 25000,
    isActive: true,
    order: nextOrder,
  });
};

const updateTrophyType = async (
  typeId: string,
  payload: Partial<{
    name: string;
    metal: "gold" | "silver";
    category: "title" | "award";
    iconKey: "league" | "tournament" | "medal" | "star" | "boot" | "glove";
    howEarned: string;
    autoAwardable: boolean;
    defaultCoins: number;
    isActive: boolean;
    order: number;
  }>
) => {
  if (!Types.ObjectId.isValid(typeId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid trophy type ID");
  }

  const doc = await TrophyType.findById(typeId);
  if (!doc) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Trophy type not found");
  }

  if (payload.name !== undefined) doc.name = payload.name.trim();
  if (payload.metal !== undefined) doc.metal = payload.metal;
  if (payload.category !== undefined) doc.category = payload.category;
  if (payload.iconKey !== undefined) doc.iconKey = payload.iconKey;
  if (payload.howEarned !== undefined) doc.howEarned = payload.howEarned.trim();
  if (payload.autoAwardable !== undefined)
    doc.autoAwardable = Boolean(payload.autoAwardable);
  if (payload.defaultCoins !== undefined)
    doc.defaultCoins = Math.max(0, Number(payload.defaultCoins) || 0);
  if (payload.isActive !== undefined) doc.isActive = Boolean(payload.isActive);
  if (payload.order !== undefined) doc.order = Number(payload.order) || 0;

  await doc.save();
  return doc;
};

const deleteTrophyType = async (typeId: string) => {
  if (!Types.ObjectId.isValid(typeId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid trophy type ID");
  }

  const doc = await TrophyType.findById(typeId);
  if (!doc) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Trophy type not found");
  }

  const hasAwards = await TrophyAward.exists({ trophyKey: doc.key });
  if (hasAwards) {
    doc.isActive = false;
    await doc.save();
    return { deactivated: true, deleted: false, key: doc.key };
  }

  await TrophyType.deleteOne({ _id: doc._id });
  return { deactivated: false, deleted: true, key: doc.key };
};

// ─── 2. Dynamic 30s ENG Pass QR Token ────────────────────────────────────────
const generateEngPass = async (
  requester: { id: string; role?: string },
  requestedPlayerId?: string
) => {
  const targetId = requestedPlayerId || requester.id;
  const player = await User.findById(targetId)
    .select("_id firstName lastName userName profile position jerseyNumber ageGroup selectTeam parentId starLevel")
    .populate("selectTeam", "teamName shortName teamLogo ageGroup")
    .lean();

  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const isSelf = String(player._id) === String(requester.id);
  const isParent =
    player.parentId && String(player.parentId) === String(requester.id);
  const isAdmin =
    requester.role === USER_ROLES.ADMIN ||
    requester.role === USER_ROLES.SUPER_ADMIN;

  if (!isSelf && !isParent && !isAdmin) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "You are not authorized to view this ENG Pass"
    );
  }

  const now = Date.now();
  const windowIndex = Math.floor(now / QR_WINDOW_MS);
  const windowEndMs = (windowIndex + 1) * QR_WINDOW_MS;
  const expiresInSeconds = Math.max(1, Math.ceil((windowEndMs - now) / 1000));

  const sig = signQrWindow(String(player._id), windowIndex);
  const qrToken = `engpass:v1:${player._id}:${windowIndex}:${sig}`;

  const team = player.selectTeam as any;

  return {
    qrToken,
    windowSeconds: 30,
    expiresInSeconds,
    validUntil: new Date(windowEndMs).toISOString(),
    player: {
      _id: player._id,
      name: formatPlayerName(player),
      profile: player.profile || "",
      position: player.position || "",
      jerseyNumber: player.jerseyNumber || "",
      ageGroup: player.ageGroup || team?.ageGroup || "",
      teamName: team?.teamName || "",
      starLevel: player.starLevel || 1,
    },
  };
};

// ─── 3. Verify Scanned ENG Pass Token ────────────────────────────────────────
const verifyEngPassToken = (qrToken: string): string => {
  if (!qrToken || typeof qrToken !== "string") {
    throw new ApiError(StatusCodes.BAD_REQUEST, "QR token is required");
  }

  const parts = qrToken.trim().split(":");
  if (parts.length !== 5 || parts[0] !== "engpass" || parts[1] !== "v1") {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid ENG Pass QR format");
  }

  const [, , playerId, windowStr, providedSig] = parts;
  if (!Types.ObjectId.isValid(playerId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid player ID in QR");
  }

  const windowIndex = Number(windowStr);
  if (!Number.isInteger(windowIndex) || windowIndex <= 0) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid time window in QR");
  }

  const expectedSig = signQrWindow(playerId, windowIndex);
  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new ApiError(StatusCodes.UNAUTHORIZED, "Invalid ENG Pass signature");
  }

  const nowMs = Date.now();
  const currentWindow = Math.floor(nowMs / QR_WINDOW_MS);
  const msIntoCurrentWindow = nowMs - currentWindow * QR_WINDOW_MS;

  // Accept current 30s window, or previous window only within a 10s boundary grace period
  const isCurrent = windowIndex === currentWindow;
  const isGracePrevious =
    windowIndex === currentWindow - 1 && msIntoCurrentWindow <= 10_000;

  if (!isCurrent && !isGracePrevious) {
    throw new ApiError(
      StatusCodes.UNAUTHORIZED,
      "ENG Pass QR has expired. Please ask the player to refresh their pass."
    );
  }

  return playerId;
};

// ─── Helper: Resolve Event (Event / Tournament / League) ───────────────────────
const resolveEventContext = async (
  eventId: string,
  explicitModel?: "Event" | "Tournament" | "League"
) => {
  if (!Types.ObjectId.isValid(eventId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid eventId");
  }

  if (!explicitModel || explicitModel === "Tournament") {
    const t = await Tournament.findById(eventId).lean();
    if (t) {
      return {
        eventId: t._id,
        eventModel: "Tournament" as const,
        eventName: (t as any).title || "Tournament",
        season: getCurrentSeasonLabel((t as any).startDate ? new Date((t as any).startDate) : new Date()),
        allowedTeamIds: [] as string[],
        allowedAgeGroups: [] as string[],
      };
    }
  }

  if (!explicitModel || explicitModel === "League") {
    const l = await League.findById(eventId).lean();
    if (l) {
      const allowedAgeGroups: string[] = [];
      if ((l as any).ageGroup) {
        allowedAgeGroups.push(String((l as any).ageGroup).toLowerCase());
      }
      return {
        eventId: l._id,
        eventModel: "League" as const,
        eventName: (l as any).leagueName || (l as any).title || "League",
        season: (l as any).season || getCurrentSeasonLabel(),
        allowedTeamIds: Array.isArray((l as any).teams)
          ? (l as any).teams.map((id: any) => String(id))
          : [],
        allowedAgeGroups,
      };
    }
  }

  if (!explicitModel || explicitModel === "Event") {
    const e = await Event.findById(eventId).lean();
    if (e) {
      return {
        eventId: e._id,
        eventModel: "Event" as const,
        eventName: (e as any).title || "Event",
        season: getCurrentSeasonLabel((e as any).eventDate ? new Date((e as any).eventDate) : new Date()),
        allowedTeamIds: [] as string[],
        allowedAgeGroups: [] as string[],
      };
    }
  }

  throw new ApiError(StatusCodes.NOT_FOUND, "Event / Tournament / League not found");
};

const verifyPlayerEligibleForEvent = (
  player: any,
  eventCtx: { allowedTeamIds: string[]; allowedAgeGroups: string[] }
): { eligible: boolean; reason?: string } => {
  const playerTeamId = player.selectTeam?._id
    ? String(player.selectTeam._id)
    : player.selectTeam
      ? String(player.selectTeam)
      : "";
  const playerAgeGroup = String(
    player.ageGroup || player.selectTeam?.ageGroup || ""
  ).toLowerCase();

  if (
    eventCtx.allowedTeamIds.length > 0 &&
    (!playerTeamId || !eventCtx.allowedTeamIds.includes(playerTeamId))
  ) {
    return {
      eligible: false,
      reason: "Player's team is not registered for this event",
    };
  }

  if (
    eventCtx.allowedAgeGroups.length > 0 &&
    playerAgeGroup &&
    !eventCtx.allowedAgeGroups.includes(playerAgeGroup)
  ) {
    return {
      eligible: false,
      reason: `Player age group (${playerAgeGroup}) does not match event age group`,
    };
  }

  return { eligible: true };
};

// ─── 4. Admin: Verify Scanned Pass Before Awarding ───────────────────────────
const adminVerifyPass = async (payload: {
  qrToken: string;
  eventId?: string;
  eventModel?: "Event" | "Tournament" | "League";
  trophyKey?: TrophyKey;
}) => {
  const playerId = verifyEngPassToken(payload.qrToken);

  const player = await User.findById(playerId)
    .select("_id firstName lastName userName profile position jerseyNumber ageGroup selectTeam starLevel")
    .populate("selectTeam", "teamName shortName teamLogo ageGroup")
    .lean();

  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  let eligible = true;
  let eligibilityReason = "";
  let alreadyAwarded = false;

  if (payload.eventId) {
    const eventCtx = await resolveEventContext(payload.eventId, payload.eventModel);
    const check = verifyPlayerEligibleForEvent(player, eventCtx);
    eligible = check.eligible;
    eligibilityReason = check.reason || "";

    if (payload.trophyKey) {
      const existing = await TrophyAward.findOne({
        player: player._id,
        trophyKey: payload.trophyKey,
        event: eventCtx.eventId,
        revokedAt: null,
      }).lean();
      alreadyAwarded = Boolean(existing);
    }
  }

  const team = player.selectTeam as any;

  return {
    valid: true,
    eligible: eligible && !alreadyAwarded,
    alreadyAwarded,
    reason: alreadyAwarded
      ? "Player has already received this trophy for this event"
      : eligibilityReason,
    player: {
      _id: player._id,
      name: formatPlayerName(player),
      profile: player.profile || "",
      position: player.position || "",
      jerseyNumber: player.jerseyNumber || "",
      ageGroup: player.ageGroup || team?.ageGroup || "",
      teamId: team?._id || null,
      teamName: team?.teamName || "",
      starLevel: player.starLevel || 1,
    },
  };
};

// ─── 5. Admin: Award Trophy (Batch or Single) ────────────────────────────────
const adminAwardTrophy = async (
  adminId: string,
  payload: {
    eventId?: string;
    eventModel?: "Event" | "Tournament" | "League";
    eventName?: string;
    trophyKey: TrophyKey;
    coins?: number;
    season?: string;
    qrTokens?: string[];
    playerIds?: string[];
    source?: "admin_scan" | "stats";
  }
) => {
  await ensureDefaultTrophyTypes();
  const normalizedKey = String(payload.trophyKey || "").trim().toLowerCase();
  const dbType = await TrophyType.findOne({ key: normalizedKey }).lean();
  const meta = dbType || TROPHY_META_MAP[normalizedKey];
  if (!meta) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid trophyKey");
  }

  const hasEventId = Boolean(payload.eventId && Types.ObjectId.isValid(payload.eventId));
  const eventCtx = hasEventId
    ? await resolveEventContext(payload.eventId!, payload.eventModel)
    : {
        eventId: new Types.ObjectId(),
        eventModel: "General" as const,
        eventName: String(payload.eventName || "").trim() || meta.name,
        season: payload.season || getCurrentSeasonLabel(),
        allowedTeamIds: [] as string[],
        allowedAgeGroups: [] as string[],
      };
  const season = payload.season || eventCtx.season;
  const coinsToAward =
    typeof payload.coins === "number" && payload.coins >= 0
      ? payload.coins
      : meta.defaultCoins;

  const targetPlayerIds = new Set<string>();

  if (Array.isArray(payload.qrTokens)) {
    for (const token of payload.qrTokens) {
      const pid = verifyEngPassToken(token);
      targetPlayerIds.add(pid);
    }
  }

  if (Array.isArray(payload.playerIds)) {
    for (const pid of payload.playerIds) {
      if (Types.ObjectId.isValid(pid)) {
        targetPlayerIds.add(String(pid));
      }
    }
  }

  if (targetPlayerIds.size === 0) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "Provide at least one valid qrToken or playerId"
    );
  }

  const source = payload.source || "admin_scan";
  const awarded: any[] = [];
  const skipped: Array<{ playerId: string; reason: string }> = [];

  for (const playerId of targetPlayerIds) {
    const player = await User.findById(playerId)
      .select("_id firstName lastName userName ageGroup selectTeam")
      .populate("selectTeam", "teamName ageGroup")
      .lean();

    if (!player) {
      skipped.push({ playerId, reason: "Player not found" });
      continue;
    }

    if (hasEventId) {
      const eligibility = verifyPlayerEligibleForEvent(player, eventCtx);
      if (!eligibility.eligible) {
        skipped.push({
          playerId,
          reason: eligibility.reason || "Not eligible for event",
        });
        continue;
      }

      const existing = await TrophyAward.findOne({
        player: player._id,
        trophyKey: payload.trophyKey,
        event: eventCtx.eventId,
        revokedAt: null,
      }).lean();

      if (existing) {
        skipped.push({
          playerId,
          reason: "Already awarded this trophy for this event",
        });
        continue;
      }
    }

    const team = player.selectTeam as any;
    const award = await TrophyAward.create({
      player: player._id,
      trophyKey: payload.trophyKey,
      event: eventCtx.eventId,
      eventModel: eventCtx.eventModel,
      eventName: eventCtx.eventName,
      season,
      team: team?._id || null,
      teamName: team?.teamName || "",
      coins: coinsToAward,
      source,
      awardedBy: source === "admin_scan" ? adminId : null,
      awardedAt: new Date(),
    });

    if (coinsToAward > 0) {
      await recordCoinTransaction({
        userId: player._id,
        amount: coinsToAward,
        category: COIN_TRANSACTION_CATEGORY.TOURNAMENT_PRIZE,
        title: `${meta.name} - ${eventCtx.eventName}`,
        description: `Trophy award (${meta.name})`,
        referenceId: String(award._id),
        createdBy: adminId,
      });
    }

    await sendNotification({
      receiver: String(player._id),
      title: `New Trophy Unlocked: ${meta.name}!`,
      message: `You won ${meta.name} at ${eventCtx.eventName}${coinsToAward > 0 ? ` (+${coinsToAward.toLocaleString()} coins)` : ""}`,
      type: NOTIFICATION_TYPE.GENERAL,
      category: NOTIFICATION_CATEGORY.PLAYER_OF_THE_WEEK,
      metadata: {
        action: "NEW_TROPHY_REVEAL",
        awardId: String(award._id),
        trophyKey: payload.trophyKey,
        trophyName: meta.name,
        metal: meta.metal,
        eventName: eventCtx.eventName,
        coins: coinsToAward,
      },
    });

    await AuditLog.create({
      action: AUDIT_ACTION.TROPHY_AWARDED,
      actor: adminId,
      targetUser: player._id,
      targetId: award._id,
      targetModel: "TrophyAward",
      metadata: {
        trophyKey: payload.trophyKey,
        eventId: String(eventCtx.eventId),
        eventName: eventCtx.eventName,
        coins: coinsToAward,
        source,
      },
    });

    awarded.push({
      awardId: award._id,
      playerId: player._id,
      playerName: formatPlayerName(player),
      trophyKey: award.trophyKey,
      eventName: award.eventName,
      coins: award.coins,
    });
  }

  return {
    eventName: eventCtx.eventName,
    trophyKey: payload.trophyKey,
    trophyName: meta.name,
    awardedCount: awarded.length,
    skippedCount: skipped.length,
    awarded,
    skipped,
  };
};

// ─── 6. Admin: Undo Trophy Award (Within 24 Hours) ───────────────────────────
const undoTrophyAward = async (
  adminId: string,
  awardId: string,
  reason = "Reversed by admin"
) => {
  if (!Types.ObjectId.isValid(awardId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid awardId");
  }

  const award = await TrophyAward.findById(awardId);
  if (!award) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Trophy award not found");
  }

  if (award.revokedAt) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Trophy award already revoked");
  }

  const elapsedMs = Date.now() - new Date(award.awardedAt).getTime();
  if (elapsedMs > UNDO_WINDOW_MS) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "Undo window expired. Trophy awards can only be reversed within 24 hours."
    );
  }

  award.revokedAt = new Date();
  award.revokedBy = adminId as any;
  award.revokeReason = reason;
  await award.save();

  const typeDoc = await TrophyType.findOne({ key: award.trophyKey }).lean();
  const trophyDisplayName =
    typeDoc?.name || TROPHY_META_MAP[award.trophyKey]?.name || award.trophyKey;

  if (award.coins > 0) {
    await recordCoinTransaction({
      userId: award.player,
      amount: -Math.abs(award.coins),
      category: COIN_TRANSACTION_CATEGORY.TOURNAMENT_PRIZE,
      title: `Trophy Reversed: ${trophyDisplayName}`,
      description: reason,
      referenceId: `undo:${award._id}`,
      createdBy: adminId,
    });
  }

  await AuditLog.create({
    action: AUDIT_ACTION.TROPHY_REVOKED,
    actor: adminId,
    targetUser: award.player,
    targetId: award._id,
    targetModel: "TrophyAward",
    metadata: {
      trophyKey: award.trophyKey,
      eventName: award.eventName,
      coinsReversed: award.coins,
      reason,
    },
  });

  return {
    awardId: award._id,
    revokedAt: award.revokedAt,
    coinsReversed: award.coins,
  };
};

// ─── 7. Player Trophy Room ───────────────────────────────────────────────────
const getPlayerTrophyRoom = async (playerId: string) => {
  if (!Types.ObjectId.isValid(playerId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid playerId");
  }

  const [allTypes, awards] = await Promise.all([
    getTrophyTypes(false),
    TrophyAward.find({
      player: playerId,
      revokedAt: null,
    })
      .sort({ awardedAt: -1 })
      .lean(),
  ]);

  const typeMetaMap = new Map<string, any>();
  allTypes.forEach((t: any) => typeMetaMap.set(t.key, t));
  TROPHY_TYPES_META.forEach((t) => {
    if (!typeMetaMap.has(t.key)) {
      typeMetaMap.set(t.key, { ...t, iconKey: t.key });
    }
  });

  const grouped: Record<string, any[]> = {};
  for (const t of allTypes) {
    grouped[t.key] = [];
  }

  let titlesCount = 0;
  let awardsCount = 0;

  for (const a of awards) {
    const key = String(a.trophyKey).toLowerCase();
    if (!grouped[key]) grouped[key] = [];

    const meta = typeMetaMap.get(key);
    if (meta?.category === "title") titlesCount++;
    else awardsCount++;

    grouped[key].push({
      _id: a._id,
      eventId: a.event,
      eventName: a.eventName,
      season: a.season,
      teamName: a.teamName || "",
      coins: a.coins,
      source: a.source,
      awardedAt: a.awardedAt,
    });
  }

  const trophies = Array.from(typeMetaMap.values()).map((meta: any) => {
    const wins = grouped[meta.key] || [];
    return {
      key: meta.key,
      name: meta.name,
      metal: meta.metal,
      category: meta.category,
      iconKey: meta.iconKey || meta.key || "star",
      howEarned: meta.howEarned,
      unlocked: wins.length > 0,
      count: wins.length,
      wins,
    };
  });

  return {
    totals: {
      trophies: awards.length,
      titles: titlesCount,
      awards: awardsCount,
    },
    trophies,
    profileTiles: trophies.slice(0, 5).map((t) => ({
      key: t.key,
      name: t.name,
      metal: t.metal,
      iconKey: t.iconKey,
      unlocked: t.unlocked,
      count: t.count,
    })),
  };
};

// ─── 8. Auto-Award League Trophies (League Champions, Golden Boot, Golden Glove) ─
const autoAwardLeagueTrophies = async (
  adminId: string,
  leagueId: string
) => {
  if (!Types.ObjectId.isValid(leagueId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid leagueId");
  }

  const league = await League.findById(leagueId).lean();
  if (!league) {
    throw new ApiError(StatusCodes.NOT_FOUND, "League not found");
  }

  const results: Record<string, any> = {
    leagueChampions: null,
    goldenBoot: null,
    goldenGlove: null,
  };

  // 1. League Champions (top team in PointTable)
  const topRow = await PointTable.findOne({ league: leagueId })
    .sort({ points: -1, goalDifference: -1, goalsFor: -1 })
    .lean();

  if (topRow?.team) {
    const championPlayers = await User.find({
      selectTeam: topRow.team,
      status: "APPROVED",
    })
      .select("_id")
      .lean();

    if (championPlayers.length > 0) {
      results.leagueChampions = await adminAwardTrophy(adminId, {
        eventId: leagueId,
        eventModel: "League",
        trophyKey: "league",
        playerIds: championPlayers.map((p) => String(p._id)),
        source: "stats",
      });
    }
  }

  // 2. Golden Boot (top goal scorer(s) in PlayerStats)
  const topScorer = await PlayerStats.findOne({
    league: leagueId,
    goals: { $gt: 0 },
  })
    .sort({ goals: -1 })
    .lean();

  if (topScorer) {
    const bootWinners = await PlayerStats.find({
      league: leagueId,
      goals: topScorer.goals,
    })
      .select("player")
      .lean();

    if (bootWinners.length > 0) {
      results.goldenBoot = await adminAwardTrophy(adminId, {
        eventId: leagueId,
        eventModel: "League",
        trophyKey: "boot",
        playerIds: bootWinners.map((w) => String(w.player)),
        source: "stats",
      });
    }
  }

  // 3. Golden Glove (top clean sheets in PlayerStats)
  const topKeeper = await PlayerStats.findOne({
    league: leagueId,
    cleanSheets: { $gt: 0 },
  })
    .sort({ cleanSheets: -1 })
    .lean();

  if (topKeeper) {
    const gloveWinners = await PlayerStats.find({
      league: leagueId,
      cleanSheets: topKeeper.cleanSheets,
    })
      .select("player")
      .lean();

    if (gloveWinners.length > 0) {
      results.goldenGlove = await adminAwardTrophy(adminId, {
        eventId: leagueId,
        eventModel: "League",
        trophyKey: "glove",
        playerIds: gloveWinners.map((w) => String(w.player)),
        source: "stats",
      });
    }
  }

  return results;
};

// ─── 9. Admin: List Recent Awards (for 24h Undo in Dashboard) ─────────────────
const getRecentAwardsAdmin = async (query: { page?: string; limit?: string }) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const [awards, total] = await Promise.all([
    TrophyAward.find({})
      .sort({ awardedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("player", "firstName lastName userName profile")
      .populate("awardedBy", "firstName lastName userName")
      .lean(),
    TrophyAward.countDocuments(),
  ]);

  const nowMs = Date.now();
  const items = awards.map((a: any) => ({
    ...a,
    canUndo:
      !a.revokedAt &&
      nowMs - new Date(a.awardedAt).getTime() <= UNDO_WINDOW_MS,
  }));

  return {
    meta: { page, limit, total, totalPage: Math.ceil(total / limit) },
    items,
  };
};

export const TrophyRoomService = {
  getTrophyTypes,
  createTrophyType,
  updateTrophyType,
  deleteTrophyType,
  generateEngPass,
  adminVerifyPass,
  adminAwardTrophy,
  undoTrophyAward,
  getPlayerTrophyRoom,
  autoAwardLeagueTrophies,
  getRecentAwardsAdmin,
};
