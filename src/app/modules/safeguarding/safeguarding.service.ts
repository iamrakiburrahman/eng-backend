import { StatusCodes } from "http-status-codes";
import ApiError from "../../../errors/ApiErrors";
import { USER_ROLES } from "../../../enums/user";
import { User } from "../user/user.model";
import { AuditLog, AUDIT_ACTION } from "./auditLog.model";

const isAdminRole = (role?: string): boolean =>
  role === USER_ROLES.ADMIN || role === USER_ROLES.SUPER_ADMIN;

const isAdultStaffRole = (role?: string): boolean =>
  role === USER_ROLES.REFEREE ||
  role === USER_ROLES.MANAGER ||
  role === USER_ROLES.ADMIN ||
  role === USER_ROLES.SUPER_ADMIN;

const resolvePlayerForConsent = async (
  requester: { id: string; role?: string },
  targetPlayerId?: string
) => {
  const playerId = targetPlayerId || requester.id;
  const player = await User.findById(playerId).select(
    "_id firstName lastName userName role parentId consentStories consentHighlights consentedAt consentedBy"
  );

  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const isAdmin = isAdminRole(requester.role);
  const isParent =
    player.parentId && String(player.parentId) === String(requester.id);
  const isSelf = String(player._id) === String(requester.id);

  return { player, isAdmin, isParent, isSelf };
};

const getConsentStatus = async (
  requester: { id: string; role?: string },
  targetPlayerId?: string
) => {
  const { player, isAdmin, isParent, isSelf } = await resolvePlayerForConsent(
    requester,
    targetPlayerId
  );

  if (!isAdmin && !isParent && !isSelf) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "You are not authorized to view consent status for this player"
    );
  }

  const autoConsented = isAdultStaffRole((player as any).role);

  return {
    playerId: player._id,
    playerName:
      `${player.firstName || ""} ${player.lastName || ""}`.trim() ||
      player.userName ||
      "Player",
    consentStories: autoConsented ? true : Boolean(player.consentStories),
    consentHighlights: autoConsented ? true : Boolean(player.consentHighlights),
    autoConsented,
    consentedAt: player.consentedAt || null,
    consentedBy: player.consentedBy || null,
  };
};

const updateConsent = async (
  requester: { id: string; role?: string },
  targetPlayerId: string,
  payload: { consentStories?: boolean; consentHighlights?: boolean }
) => {
  const { player, isAdmin, isParent } = await resolvePlayerForConsent(
    requester,
    targetPlayerId
  );

  if (!isAdmin && !isParent) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "Only the player's parent/guardian or an admin can update safeguarding consent"
    );
  }

  if (
    typeof payload.consentStories !== "boolean" &&
    typeof payload.consentHighlights !== "boolean"
  ) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "Provide consentStories and/or consentHighlights as booleans"
    );
  }

  if (typeof payload.consentStories === "boolean") {
    player.consentStories = payload.consentStories;
  }
  if (typeof payload.consentHighlights === "boolean") {
    player.consentHighlights = payload.consentHighlights;
  }

  player.consentedAt = new Date();
  player.consentedBy = requester.id as any;
  await player.save();

  await AuditLog.create({
    action: AUDIT_ACTION.CONSENT_UPDATED,
    actor: requester.id,
    targetUser: player._id,
    targetId: player._id,
    targetModel: "User",
    metadata: {
      consentStories: player.consentStories,
      consentHighlights: player.consentHighlights,
    },
  });

  return {
    playerId: player._id,
    consentStories: player.consentStories,
    consentHighlights: player.consentHighlights,
    consentedAt: player.consentedAt,
    consentedBy: player.consentedBy,
  };
};

const getAuditLogs = async (query: {
  page?: string;
  limit?: string;
  action?: string;
}) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, any> = {};
  if (query.action) {
    filter.action = query.action;
  }

  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("actor", "firstName lastName userName role")
      .populate("targetUser", "firstName lastName userName role")
      .lean(),
    AuditLog.countDocuments(filter),
  ]);

  return {
    meta: {
      page,
      limit,
      total,
      totalPage: Math.ceil(total / limit),
    },
    logs,
  };
};

export const SafeguardingService = {
  getConsentStatus,
  updateConsent,
  getAuditLogs,
};
