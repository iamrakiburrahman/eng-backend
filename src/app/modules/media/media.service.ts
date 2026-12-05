import { Types } from "mongoose";
import { StatusCodes } from "http-status-codes";
import ApiError from "../../../errors/ApiErrors";
import { USER_ROLES } from "../../../enums/user";
import { User } from "../user/user.model";
import { stripFileMetadata } from "../../../helpers/stripMetadataHelper";
import { uploadToS3 } from "../../../helpers/uploadToS3";
import { sendNotificationToAdmins } from "../../../helpers/notificationsHelper";
import { NOTIFICATION_TYPE } from "../notification/notification.interface";
import { AuditLog, AUDIT_ACTION } from "../safeguarding/auditLog.model";
import {
  Media,
  MediaFileType,
  HighlightCategory,
} from "./media.model";
import { MediaReaction, EmojiReactionKey } from "./mediaReaction.model";
import { MediaReport } from "./mediaReport.model";

const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_STORY_DURATION_SECONDS = 30;

const isAdminRole = (role?: string): boolean =>
  role === USER_ROLES.ADMIN || role === USER_ROLES.SUPER_ADMIN;

const formatPlayerName = (u: any): string =>
  `${u?.firstName || ""} ${u?.lastName || ""}`.trim() ||
  u?.userName ||
  "ENG Member";

// ─── 1. Upload Story (24h, goes to Admin Approval Queue) ─────────────────────
const createStory = async (
  requester: { id: string; role?: string },
  payload: {
    playerId?: string;
    mediaType?: MediaFileType;
    url?: string;
    durationSeconds?: number;
    overlays?: Record<string, any> | string;
  },
  file?: Express.Multer.File
) => {
  const targetPlayerId = payload.playerId || requester.id;
  const player = await User.findById(targetPlayerId)
    .select("_id firstName lastName userName parentId selectTeam")
    .lean();

  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const isSelf = String(player._id) === String(requester.id);
  const isParent =
    player.parentId && String(player.parentId) === String(requester.id);
  const isAdmin = isAdminRole(requester.role);

  if (!isSelf && !isParent && !isAdmin) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "You are not authorized to post a story for this account"
    );
  }

  const duration = payload.durationSeconds ? Number(payload.durationSeconds) : null;
  if (duration !== null && duration > MAX_STORY_DURATION_SECONDS) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      `Story video duration cannot exceed ${MAX_STORY_DURATION_SECONDS} seconds`
    );
  }

  let mediaUrl = payload.url || "";
  let resolvedMediaType: MediaFileType = payload.mediaType || "photo";

  if (file) {
    resolvedMediaType = file.mimetype.startsWith("video/") ? "video" : "photo";
    const stripped = await stripFileMetadata(file);
    mediaUrl = await uploadToS3(stripped, "stories");
  }

  if (!mediaUrl) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "A photo/video file or media URL is required"
    );
  }

  let parsedOverlays: Record<string, any> = {};
  if (typeof payload.overlays === "string") {
    try {
      parsedOverlays = JSON.parse(payload.overlays);
    } catch {
      parsedOverlays = {};
    }
  } else if (payload.overlays && typeof payload.overlays === "object") {
    parsedOverlays = payload.overlays;
  }

  const story = await Media.create({
    player: player._id,
    team: player.selectTeam || null,
    kind: "story",
    mediaType: resolvedMediaType,
    url: mediaUrl,
    durationSeconds: resolvedMediaType === "video" ? duration || 30 : 5,
    overlays: parsedOverlays,
    uploadedBy: requester.id,
    status: "pending",
  });

  await sendNotificationToAdmins({
    title: "New Story Pending Approval",
    message: `${formatPlayerName(player)} submitted a story for review.`,
    type: NOTIFICATION_TYPE.GENERAL,
    metadata: {
      action: "MEDIA_APPROVAL_QUEUE",
      mediaId: String(story._id),
      kind: "story",
    },
  });

  return story;
};

// ─── 2. Upload Highlight (Parent-Only, Permanent until removed) ──────────────
const createHighlight = async (
  requester: { id: string; role?: string },
  payload: {
    playerId: string;
    title: string;
    category: HighlightCategory;
    parentConsentConfirmed: boolean | string;
    url?: string;
    durationSeconds?: number;
  },
  file?: Express.Multer.File
) => {
  if (!payload.playerId || !Types.ObjectId.isValid(payload.playerId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Valid playerId is required");
  }

  const player = await User.findById(payload.playerId)
    .select("_id firstName lastName userName parentId selectTeam")
    .lean();

  if (!player) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const isParent =
    player.parentId && String(player.parentId) === String(requester.id);
  const isAdmin = isAdminRole(requester.role);

  if (!isParent && !isAdmin) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "Only the player's parent/guardian can upload highlights"
    );
  }

  const consentConfirmed =
    payload.parentConsentConfirmed === true ||
    payload.parentConsentConfirmed === "true";

  if (!consentConfirmed) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "You must confirm parental/guardian consent before uploading a highlight"
    );
  }

  if (!payload.title?.trim()) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Highlight title is required");
  }

  if (!["Match", "Skills", "Training"].includes(payload.category)) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "Category must be Match, Skills, or Training"
    );
  }

  let mediaUrl = payload.url || "";
  if (file) {
    const stripped = await stripFileMetadata(file);
    mediaUrl = await uploadToS3(stripped, "highlights");
  }

  if (!mediaUrl) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "A video file or URL is required"
    );
  }

  const highlight = await Media.create({
    player: player._id,
    team: player.selectTeam || null,
    kind: "highlight",
    mediaType: "video",
    url: mediaUrl,
    durationSeconds: payload.durationSeconds ? Number(payload.durationSeconds) : null,
    title: payload.title.trim(),
    category: payload.category,
    parentConsentConfirmed: true,
    uploadedBy: requester.id,
    status: "pending",
    expiresAt: null,
  });

  await sendNotificationToAdmins({
    title: "New Highlight Pending Approval",
    message: `A highlight "${highlight.title}" was uploaded for ${formatPlayerName(player)}.`,
    type: NOTIFICATION_TYPE.GENERAL,
    metadata: {
      action: "MEDIA_APPROVAL_QUEUE",
      mediaId: String(highlight._id),
      kind: "highlight",
    },
  });

  return highlight;
};

// ─── 3. Homepage Story Row (Members-Only, Ordered & Watched-Aware) ───────────
const getHomepageStoriesFeed = async (viewerId: string) => {
  const viewer = await User.findById(viewerId)
    .select("_id selectTeam")
    .lean();
  const viewerTeamId = viewer?.selectTeam ? String(viewer.selectTeam) : "";
  const now = new Date();

  const liveStories = await Media.find({
    kind: "story",
    status: "approved",
    deletedAt: null,
    expiresAt: { $gt: now },
  })
    .sort({ createdAt: -1 })
    .populate(
      "player",
      "firstName lastName userName profile role blueTick selectTeam starLevel"
    )
    .populate("team", "teamName shortName teamLogo")
    .lean();

  const storyIds = liveStories.map((s) => s._id);
  const viewerReactions = await MediaReaction.find({
    media: { $in: storyIds },
    user: viewerId,
  }).lean();
  const reactionMap = new Map<string, string>();
  viewerReactions.forEach((r) =>
    reactionMap.set(String(r.media), r.emojiKey)
  );

  // Group stories by account (player)
  const accountMap = new Map<
    string,
    {
      accountId: string;
      name: string;
      profile: string;
      isOfficial: boolean;
      isOwnTeam: boolean;
      teamName: string;
      starLevel: number;
      latestAt: number;
      hasUnwatched: boolean;
      stories: any[];
    }
  >();

  for (const s of liveStories) {
    const p = s.player as any;
    if (!p?._id) continue;

    const accId = String(p._id);
    const isWatched = Array.isArray(s.viewers)
      ? s.viewers.some((vid: any) => String(vid) === String(viewerId))
      : false;
    const isOfficial =
      p.role === USER_ROLES.ADMIN ||
      p.role === USER_ROLES.SUPER_ADMIN ||
      Boolean(p.blueTick);
    const pTeamId = p.selectTeam ? String(p.selectTeam) : "";
    const isOwnTeam = Boolean(viewerTeamId && pTeamId === viewerTeamId);

    if (!accountMap.has(accId)) {
      accountMap.set(accId, {
        accountId: accId,
        name: formatPlayerName(p),
        profile: p.profile || "",
        isOfficial,
        isOwnTeam,
        teamName: (s.team as any)?.teamName || "",
        starLevel: p.starLevel || 1,
        latestAt: new Date(s.createdAt!).getTime(),
        hasUnwatched: !isWatched,
        stories: [],
      });
    } else if (!isWatched) {
      accountMap.get(accId)!.hasUnwatched = true;
    }

    accountMap.get(accId)!.stories.push({
      _id: s._id,
      mediaType: s.mediaType,
      url: s.url,
      durationSeconds: s.durationSeconds || (s.mediaType === "photo" ? 5 : 30),
      overlays: s.overlays || {},
      reactionCounts: s.reactionCounts,
      myReaction: reactionMap.get(String(s._id)) || null,
      watched: isWatched,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
    });
  }

  // Sort stories within each account oldest -> newest for sequential playback
  const accounts = Array.from(accountMap.values()).map((acc) => {
    acc.stories.reverse();
    return acc;
  });

  // Order:
  // 1. Unwatched before watched (watched move to end)
  // 2. Within same watched status: ENG official first -> viewer's own team -> others, newest first
  accounts.sort((a, b) => {
    if (a.hasUnwatched !== b.hasUnwatched) {
      return a.hasUnwatched ? -1 : 1;
    }
    if (a.isOfficial !== b.isOfficial) {
      return a.isOfficial ? -1 : 1;
    }
    if (a.isOwnTeam !== b.isOwnTeam) {
      return a.isOwnTeam ? -1 : 1;
    }
    return b.latestAt - a.latestAt;
  });

  return {
    accounts,
  };
};

// ─── 4. Mark Story as Viewed ─────────────────────────────────────────────────
const markStoryViewed = async (viewerId: string, mediaId: string) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }

  await Media.updateOne(
    { _id: mediaId, kind: "story" },
    { $addToSet: { viewers: viewerId } }
  );

  return { viewed: true };
};

// ─── 5. Get Player Highlights (3-column grid on profile) ──────────────────────
const getPlayerHighlights = async (viewerId: string, playerId: string) => {
  if (!Types.ObjectId.isValid(playerId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid playerId");
  }

  const highlights = await Media.find({
    player: playerId,
    kind: "highlight",
    status: "approved",
    deletedAt: null,
  })
    .sort({ createdAt: -1 })
    .populate("uploadedBy", "firstName lastName userName")
    .lean();

  const ids = highlights.map((h) => h._id);
  const viewerReactions = await MediaReaction.find({
    media: { $in: ids },
    user: viewerId,
  }).lean();
  const reactionMap = new Map<string, string>();
  viewerReactions.forEach((r) =>
    reactionMap.set(String(r.media), r.emojiKey)
  );

  return highlights.map((h) => ({
    _id: h._id,
    url: h.url,
    thumbnailUrl: h.thumbnailUrl || "",
    durationSeconds: h.durationSeconds,
    title: h.title,
    category: h.category,
    uploadedByName: formatPlayerName(h.uploadedBy),
    reactionCounts: h.reactionCounts,
    myReaction: reactionMap.get(String(h._id)) || null,
    createdAt: h.createdAt,
  }));
};

// ─── 6. Reactions (Fire, Clap, Star, Love — No Comments) ─────────────────────
const reactToMedia = async (
  userId: string,
  mediaId: string,
  emojiKey: EmojiReactionKey
) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }
  if (!["fire", "clap", "star", "love"].includes(emojiKey)) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "emojiKey must be fire, clap, star, or love"
    );
  }

  const media = await Media.findOne({
    _id: mediaId,
    status: "approved",
    deletedAt: null,
  });

  if (!media) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Media not found");
  }

  const existing = await MediaReaction.findOne({ media: mediaId, user: userId });
  let myReaction: EmojiReactionKey | null = emojiKey;

  if (existing) {
    if (existing.emojiKey === emojiKey) {
      // Toggle off
      await MediaReaction.deleteOne({ _id: existing._id });
      media.reactionCounts[emojiKey] = Math.max(
        0,
        (media.reactionCounts[emojiKey] || 0) - 1
      );
      myReaction = null;
    } else {
      // Switch emoji
      const prev = existing.emojiKey;
      media.reactionCounts[prev] = Math.max(
        0,
        (media.reactionCounts[prev] || 0) - 1
      );
      media.reactionCounts[emojiKey] =
        (media.reactionCounts[emojiKey] || 0) + 1;
      existing.emojiKey = emojiKey;
      await existing.save();
    }
  } else {
    await MediaReaction.create({
      media: mediaId,
      user: userId,
      emojiKey,
    });
    media.reactionCounts[emojiKey] =
      (media.reactionCounts[emojiKey] || 0) + 1;
  }

  await media.save();

  return {
    mediaId: media._id,
    myReaction,
    reactionCounts: media.reactionCounts,
  };
};

// ─── 7. Report Media (Sent to Admins + Audit Log) ────────────────────────────
const reportMedia = async (
  reporterId: string,
  mediaId: string,
  reason: string
) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }
  if (!reason?.trim()) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Report reason is required");
  }

  const media = await Media.findOne({ _id: mediaId, deletedAt: null }).lean();
  if (!media) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Media not found");
  }

  const report = await MediaReport.create({
    media: media._id,
    reportedBy: reporterId,
    reason: reason.trim(),
  });

  await AuditLog.create({
    action: AUDIT_ACTION.MEDIA_REPORTED,
    actor: reporterId,
    targetUser: media.player,
    targetId: media._id,
    targetModel: "Media",
    metadata: {
      reportId: String(report._id),
      kind: media.kind,
      reason: reason.trim(),
    },
  });

  await sendNotificationToAdmins({
    title: `Reported ${media.kind === "story" ? "Story" : "Highlight"}`,
    message: `A member reported content: "${reason.trim()}"`,
    type: NOTIFICATION_TYPE.GENERAL,
    metadata: {
      action: "MEDIA_REPORTED",
      reportId: String(report._id),
      mediaId: String(media._id),
    },
  });

  return report;
};

// ─── 8. Delete Media (Parent of child or Admin anytime) ──────────────────────
const deleteMedia = async (
  requester: { id: string; role?: string },
  mediaId: string
) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }

  const media = await Media.findOne({ _id: mediaId, deletedAt: null });
  if (!media) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Media not found");
  }

  const player = await User.findById(media.player).select("parentId").lean();
  const isAdmin = isAdminRole(requester.role);
  const isParent =
    player?.parentId && String(player.parentId) === String(requester.id);
  const isSelfStory =
    media.kind === "story" && String(media.player) === String(requester.id);

  if (!isAdmin && !isParent && !isSelfStory) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "Only the player's parent/guardian or an admin can remove this content"
    );
  }

  media.deletedAt = new Date();
  await media.save();

  return { deleted: true, mediaId: media._id };
};

// ─── 9. Admin Approval Queue ─────────────────────────────────────────────────
const getAdminApprovalQueue = async (query: {
  status?: string;
  kind?: string;
  page?: string;
  limit?: string;
}) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const skip = (page - 1) * limit;

  const filter: Record<string, any> = { deletedAt: null };
  filter.status = query.status || "pending";
  if (query.kind && ["story", "highlight"].includes(query.kind)) {
    filter.kind = query.kind;
  }

  const [items, total] = await Promise.all([
    Media.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate(
        "player",
        "firstName lastName userName profile ageGroup consentStories consentHighlights"
      )
      .populate("uploadedBy", "firstName lastName userName role")
      .populate("team", "teamName")
      .lean(),
    Media.countDocuments(filter),
  ]);

  const enriched = items.map((item: any) => {
    const p = item.player || {};
    const hasParentalConsent =
      item.kind === "story"
        ? Boolean(p.consentStories)
        : Boolean(p.consentHighlights);

    return {
      ...item,
      hasParentalConsent,
      canApprove: hasParentalConsent,
    };
  });

  return {
    meta: {
      page,
      limit,
      total,
      totalPage: Math.ceil(total / limit),
    },
    items: enriched,
  };
};

const adminApproveMedia = async (adminId: string, mediaId: string) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }

  const media = await Media.findOne({ _id: mediaId, deletedAt: null });
  if (!media) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Media not found");
  }

  const player = await User.findById(media.player)
    .select("consentStories consentHighlights")
    .lean();

  const hasConsent =
    media.kind === "story"
      ? Boolean(player?.consentStories)
      : Boolean(player?.consentHighlights);

  if (!hasConsent) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      `Approval blocked: Parental consent for ${media.kind === "story" ? "stories" : "highlights"} has not been granted for this player.`
    );
  }

  const now = new Date();
  media.status = "approved";
  media.approvedBy = adminId as any;
  media.approvedAt = now;
  media.declinedBy = null;
  media.declinedAt = null;
  media.declineReason = "";
  if (media.kind === "story") {
    media.expiresAt = new Date(now.getTime() + STORY_TTL_MS);
  }
  await media.save();

  await AuditLog.create({
    action: AUDIT_ACTION.MEDIA_APPROVED,
    actor: adminId,
    targetUser: media.player,
    targetId: media._id,
    targetModel: "Media",
    metadata: { kind: media.kind, expiresAt: media.expiresAt },
  });

  return media;
};

const adminDeclineMedia = async (
  adminId: string,
  mediaId: string,
  reason = ""
) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }

  const media = await Media.findOne({ _id: mediaId, deletedAt: null });
  if (!media) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Media not found");
  }

  media.status = "declined";
  media.declinedBy = adminId as any;
  media.declinedAt = new Date();
  media.declineReason = reason;
  media.expiresAt = null;
  await media.save();

  await AuditLog.create({
    action: AUDIT_ACTION.MEDIA_DECLINED,
    actor: adminId,
    targetUser: media.player,
    targetId: media._id,
    targetModel: "Media",
    metadata: { kind: media.kind, reason },
  });

  return media;
};

const adminUndoMediaDecision = async (adminId: string, mediaId: string) => {
  if (!Types.ObjectId.isValid(mediaId)) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Invalid mediaId");
  }

  const media = await Media.findOne({ _id: mediaId, deletedAt: null });
  if (!media) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Media not found");
  }

  media.status = "pending";
  media.approvedBy = null;
  media.approvedAt = null;
  media.declinedBy = null;
  media.declinedAt = null;
  media.declineReason = "";
  media.expiresAt = null;
  await media.save();

  await AuditLog.create({
    action: AUDIT_ACTION.MEDIA_UNDO,
    actor: adminId,
    targetUser: media.player,
    targetId: media._id,
    targetModel: "Media",
    metadata: { kind: media.kind },
  });

  return media;
};

const getAdminReports = async (query: { status?: string }) => {
  const filter: Record<string, any> = {};
  if (query.status) filter.status = query.status;

  return MediaReport.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .populate("media")
    .populate("reportedBy", "firstName lastName userName role")
    .lean();
};

export const MediaService = {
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
