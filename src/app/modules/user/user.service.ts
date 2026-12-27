import { Types } from "mongoose";
import { USER_ROLES } from "../../../enums/user";
import { IUser } from "./user.interface";
import { JwtPayload } from "jsonwebtoken";
import { User } from "./user.model";
import { StatusCodes } from "http-status-codes";
import ApiError from "../../../errors/ApiErrors";
import generateOTP from "../../../util/generateOTP";
import { EmailQueueHelper } from "../../../helpers/bullMQ/bullHelper";
import unlinkFile from "../../../shared/unlinkFile";
import { Subscription } from "../subscription/subscription.model";
import { sendNotificationToAdmins } from "../../../helpers/notificationsHelper";
import { NOTIFICATION_TYPE } from "../notification/notification.interface";
import { PlayerEconomy } from "../coinAndBudget/playerEconomySchema.model";
import { ManagerTeam } from "../managerTeam/managerTeam.model";
import { getPlayerStatsSummary } from "../../../helpers/playerStatsHelper";
import { isPremiumPlayerPackage, isUserPremiumPlayer } from "../../../helpers/packageHelper";
import { recordCoinTransaction } from "../../../helpers/coinLedgerHelper";
import { COIN_TRANSACTION_CATEGORY } from "../coinTransaction/coinTransaction.interface";
import { carryForwardPlayerStats } from "../../../helpers/playerTransferStatsHelper";
import { LiveTransferMarket } from "../liveTransferMarket/liveTransferMarket.model";
import pick, { USER_SELF_EDITABLE_FIELDS } from "../../../shared/pick";
import { StarRatingConfig } from "../starRating/starRating.model";
import { Media } from "../media/media.model";
import { TrophyRoomService } from "../trophyRoom/trophyRoom.service";
import { getPlayerStatsOverview } from "../playerStats/playerStatsOverview.service";
import {
  DEFAULT_STAR_THRESHOLDS,
  getStarProgressInfo,
} from "../starRating/starRating.service";

const ALLOWED_PUBLIC_SIGNUP_ROLES: USER_ROLES[] = [
  USER_ROLES.PLAYER,
  USER_ROLES.MANAGER,
  USER_ROLES.REFEREE,
  USER_ROLES.OTHER_CLUBS,
  USER_ROLES.TOURNAMENT_PLAYER,
];

const createAdminToDB = async (payload: any): Promise<IUser> => {
  const requestedRole = String(payload?.role || USER_ROLES.ADMIN)
    .trim()
    .toUpperCase();
  if (requestedRole !== USER_ROLES.ADMIN) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "Only ADMIN accounts can be created via this endpoint",
    );
  }

  // check admin is exist or not;
  const isExistAdmin = await User.findOne({ email: payload.email });
  if (isExistAdmin) {
    throw new ApiError(StatusCodes.CONFLICT, "This Email already taken");
  }

  // create admin to db using explicit allowlisted fields
  const createAdmin = await User.create({
    email: payload.email,
    password: payload.password,
    firstName: payload.firstName,
    lastName: payload.lastName,
    userName: payload.userName,
    role: USER_ROLES.ADMIN,
    verified: true,
    status: "APPROVED",
  });
  if (!createAdmin) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Failed to create Admin");
  }

  const sanitizedAdmin = createAdmin.toObject();
  delete (sanitizedAdmin as any).password;
  return sanitizedAdmin as any;
};

const createUserToDB = async (payload: Partial<IUser>): Promise<IUser> => {
  const requestedRole = (payload.role
    ? String(payload.role).trim().toUpperCase()
    : USER_ROLES.PLAYER) as USER_ROLES;

  if (!ALLOWED_PUBLIC_SIGNUP_ROLES.includes(requestedRole)) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "You are not allowed to register with this role",
    );
  }

  // Strip privileged system fields on public signup
  delete (payload as any).verified;
  delete (payload as any).engCoine;
  delete (payload as any).marketValue;
  delete (payload as any).rewardPoint;
  delete (payload as any).isSubscribed;
  delete (payload as any).hasAccess;
  delete (payload as any).permissions;
  delete (payload as any).authentication;
  delete (payload as any).accountInformation;
  delete (payload as any).blueTick;
  delete (payload as any).parentId;

  payload.role = requestedRole;
  payload.verified = false;

  if (payload.role === USER_ROLES.OTHER_CLUBS) {
    payload.marketValue = 0;
  }

  // Roles requiring Admin Approval: PLAYER, MANAGER, REFEREE, OTHER_CLUBS
  const rolesRequiringApproval = [
    USER_ROLES.PLAYER,
    USER_ROLES.MANAGER,
    USER_ROLES.REFEREE,
    USER_ROLES.OTHER_CLUBS,
  ];

  if (rolesRequiringApproval.includes(payload.role as any)) {
    payload.status = "PENDING";
  } else {
    payload.status = "APPROVED";
  }

  const createUser = await User.create(payload);
  if (!createUser) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Failed to create user");
  }

  const otp = generateOTP();
  const recipientName = createUser.firstName
    ? `${createUser.firstName} ${createUser.lastName || ""}`.trim()
    : createUser.userName || createUser.email || "User";
  await EmailQueueHelper.sendWelcomeEmail(
    createUser.email!,
    recipientName,
    otp.toString(),
  );

  //save to DB
  const authentication = {
    oneTimeCode: otp,
    expireAt: new Date(Date.now() + 3 * 60000),
  };

  await User.findOneAndUpdate(
    { _id: createUser._id },
    { $set: { authentication } },
  );

  // Notify all admins: new user registered
  // await sendNotificationToAdmins({
  //   title: "New User Registered",
  //   message: `A new user (${createUser.email}) has registered on the platform.`,
  //   type: NOTIFICATION_TYPE.USER_REGISTERED,
  //   metadata: {
  //     userId: createUser._id,
  //     email: createUser.email,
  //     role: createUser.role,
  //   },
  // });

  return createUser;
};

export const checkIsProfileCompleted = (user: any): boolean => {
  if (!user) return false;

  const role = user.role;

  if (role === USER_ROLES.MANAGER) {
    // Screen 2 details for Manager: Date of Birth, Team, DBS / 1st Aid Certificate Document
    const hasDob = Boolean(user.dateOfBirth);
    const hasTeam = Boolean(user.selectTeam);
    const hasDoc = Array.isArray(user.document)
      ? user.document.length > 0
      : Boolean(user.document);
    return hasDob && hasTeam && hasDoc;
  }

  if (role === USER_ROLES.REFEREE) {
    // Screen 2 details for Referee: Date of Birth, DBS / 1st Aid Certificate Document
    const hasDob = Boolean(user.dateOfBirth);
    const hasDoc = Array.isArray(user.document)
      ? user.document.length > 0
      : Boolean(user.document);
    return hasDob && hasDoc;
  }

  // if (role === USER_ROLES.PLAYER) {
  //   // Screen 2 details for Player: Date of Birth, selectTeam or position
  //   const hasDob = Boolean(user.dateOfBirth);
  //   const hasTeamOrPos = Boolean(user.selectTeam || user.position);
  //   return hasDob && hasTeamOrPos;
  // }

  return Boolean(user.firstName && user.lastName && user.email);
};

const getUserProfileFromDB = async (user: JwtPayload) => {
  const id = user?._id;

  if (!id) {
    return null;
  }

  const isExistUser = await User.findById(id);

  if (!isExistUser) {
    return null;
  }

  // user details are merged into user
  const userDetails = isExistUser;

  // active subscription (always latest active)
  const subscription = await Subscription.findOne({
    user: id,
    status: "active",
  })
    .sort({ createdAt: -1 })
    .populate("package");

  const isDetailsSubmitted = checkIsProfileCompleted(isExistUser);
  const pkg: any = subscription?.package;
  const isPremium = await isPremiumPlayerPackage(pkg);

  let isListedOnMarket = false;
  if (
    isExistUser.role === USER_ROLES.PLAYER ||
    isExistUser.role === USER_ROLES.OTHER_CLUBS ||
    isExistUser.role === USER_ROLES.TOURNAMENT_PLAYER
  ) {
    const activeListing = await LiveTransferMarket.findOne({
      player: id,
      status: "ACTIVE",
    }).lean();
    isListedOnMarket = Boolean(activeListing || isExistUser.isLiveTransferListed);
  }

  return {
    _id: isExistUser._id,
    email: isExistUser.email,
    userName: isExistUser.userName,
    profile: isExistUser.profile,
    role: isExistUser.role,
    jerseyNumber: isExistUser.jerseyNumber || null,
    firstName: userDetails?.firstName || null,
    lastName: userDetails?.lastName || null,
    dateOfBirth: isExistUser.dateOfBirth || null,
    selectTeam: isExistUser.selectTeam || null,
    document: isExistUser.document || [],
    phone: isExistUser.phone || null,
    status: userDetails?.status || "PENDING",
    permissions: isExistUser.permissions || [],
    isListedOnMarket,
    isLiveTransferListed: isListedOnMarket,

    // Coin, Reward Points & Wallet Balance
    engCoine: isExistUser.engCoine || 0,
    coins: isExistUser.engCoine || 0,
    rewardPoint: isExistUser.rewardPoint || 0,
    rewardPoints: isExistUser.rewardPoint || 0,
    walletBalance: isExistUser.engCoine || 0,
    marketValue: isPremium ? (isExistUser.marketValue || 0) : null,
    starLevel: (() => {
      return isExistUser.starLevel || 1;
    })(),
    pendingLevelReveal: Boolean(isExistUser.pendingLevelReveal),
    isSearchable: isExistUser.isSearchable !== false,
    consentStories:
      isExistUser.role === USER_ROLES.REFEREE ||
      isExistUser.role === USER_ROLES.MANAGER ||
      isExistUser.role === USER_ROLES.ADMIN ||
      isExistUser.role === USER_ROLES.SUPER_ADMIN
        ? true
        : Boolean(isExistUser.consentStories),
    consentHighlights:
      isExistUser.role === USER_ROLES.REFEREE ||
      isExistUser.role === USER_ROLES.MANAGER ||
      isExistUser.role === USER_ROLES.ADMIN ||
      isExistUser.role === USER_ROLES.SUPER_ADMIN
        ? true
        : Boolean(isExistUser.consentHighlights),
    starProgress: await (async () => {
      const cfg = await StarRatingConfig.findOne().lean();
      return getStarProgressInfo(isExistUser.engCoine || 0, cfg || DEFAULT_STAR_THRESHOLDS);
    })(),
    isPremium,
    isSubscribed: Boolean(subscription || isExistUser.isSubscribed),
    hasAccess: Boolean(subscription || isExistUser.hasAccess),

    // Screen 2 profile details completion status
    isDetailsSubmitted,

    subscription: subscription
      ? {
          _id: subscription._id,
          price: subscription.price,
          trxId: subscription.trxId,
          subscriptionId: subscription.subscriptionId,
          currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd,
          remaining: subscription.remaining,
          status: subscription.status,

          package: subscription.package,
        }
      : false,
  };
};

const updateChieldInfoToDB = async (id: string, payload: any, currentUser?: any) => {
  const isExistUser = await User.findById(id);
  if (!isExistUser) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Child user not found");
  }

  // IDOR / BOLA Prevention: Verify caller is the child's parent or an Administrator
  if (currentUser) {
    const callerId = currentUser._id?.toString() || currentUser.id?.toString();
    const isParent =
      isExistUser.parentId?.toString() === callerId ||
      isExistUser._id?.toString() === callerId;
    const isAdmin =
      currentUser.role === USER_ROLES.SUPER_ADMIN ||
      currentUser.role === USER_ROLES.ADMIN;

    if (!isParent && !isAdmin) {
      throw new ApiError(
        StatusCodes.FORBIDDEN,
        "Access denied: You do not have permission to modify this child's profile."
      );
    }
  }

  const safePayload: any = pick(payload, USER_SELF_EDITABLE_FIELDS);

  // Clean up empty string / invalid ObjectId fields like selectTeam
  if ("selectTeam" in safePayload) {
    if (
      !safePayload.selectTeam ||
      safePayload.selectTeam === "" ||
      safePayload.selectTeam === "null" ||
      !Types.ObjectId.isValid(safePayload.selectTeam)
    ) {
      safePayload.selectTeam = null;
    }

    // Prevent unauthorized club switching: If already registered to a team, must use Transfer Market
    const callerRole = currentUser?.role;
    const isSuperOrAdmin =
      callerRole === USER_ROLES.SUPER_ADMIN || callerRole === USER_ROLES.ADMIN;
    if (
      !isSuperOrAdmin &&
      isExistUser.selectTeam &&
      safePayload.selectTeam &&
      safePayload.selectTeam.toString() !== isExistUser.selectTeam.toString()
    ) {
      throw new ApiError(
        StatusCodes.BAD_REQUEST,
        "Player is already affiliated with a club. Club changes must be processed through the Transfer Market."
      );
    }
  }

  // If document files were uploaded in this request:
  // If safePayload.document is empty (no new file uploaded), keep existing documents.
  // If new files were uploaded, replace old documents and unlink old files from disk.
  if (Array.isArray(safePayload.document)) {
    if (safePayload.document.length === 0) {
      delete safePayload.document;
    } else if (
      safePayload.document.length > 0 &&
      Array.isArray(isExistUser.document)
    ) {
      isExistUser.document.forEach((oldDoc: string) => {
        if (oldDoc && !safePayload.document.includes(oldDoc)) {
          unlinkFile(oldDoc);
        }
      });
    }
  }

  if (safePayload.profile && isExistUser.profile) {
    unlinkFile(isExistUser.profile);
  }

  // If user status is REJECTED, change back to PENDING and clear rejectionReason
  if (isExistUser.status === "REJECTED") {
    safePayload.status = "PENDING";
    safePayload.rejectionReason = "";
  }

  const result = await User.findByIdAndUpdate(
    id,
    { $set: safePayload },
    { new: true, runValidators: true },
  );

  if (safePayload.selectTeam) {
    await carryForwardPlayerStats(id, safePayload.selectTeam);
  }

  return result;
};

const updateProfileToDB = async (
  user: JwtPayload,
  payload: Partial<IUser>,
): Promise<Partial<IUser | null>> => {
  const { _id } = user;
  const isExistUser = await User.isExistUserById(_id);
  if (!isExistUser) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "User doesn't exist!");
  }

  const safePayload: any = pick(payload as any, USER_SELF_EDITABLE_FIELDS);

  // Prevent unauthorized club switching: If already registered to a team, must use Transfer Market
  if (
    isExistUser.selectTeam &&
    safePayload.selectTeam &&
    safePayload.selectTeam.toString() !== isExistUser.selectTeam.toString()
  ) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      "Player is already affiliated with a club. Club changes must be processed through the Transfer Market."
    );
  }

  //unlink file here
  if (safePayload.profile) {
    unlinkFile(isExistUser.profile);
  } else {
    delete safePayload.profile;
  }

  const updateDoc = await User.findOneAndUpdate(
    { _id: _id },
    { $set: safePayload },
    { new: true, runValidators: true },
  );
  return updateDoc;
};

const createPlayerToDB = async (payload: any) => {
  // Find the user to get their role
  const user = await User.findById(payload.userId);
  if (!user) throw new ApiError(StatusCodes.NOT_FOUND, "User not found");

  const safePayload: any = pick(payload, USER_SELF_EDITABLE_FIELDS);

  if (user.role === USER_ROLES.OTHER_CLUBS) {
    safePayload.marketValue = 0;
  } else {
    const pe = await PlayerEconomy.findOne();
    if (!user.marketValue) {
      safePayload.marketValue = pe ? pe.startingMarketValue : 100000;
    }
    if (!user.engCoine) {
      const rate = Number(pe?.conversionRate) || 10;
      const startMV = Number(pe?.startingMarketValue) || 100000;
      safePayload.engCoine = Number(pe?.startingCoins) || (rate > 0 ? Math.round(startMV / rate) : 10000);
    }
  }

  const result = await User.findOneAndUpdate(
    { _id: payload.userId },
    { $set: safePayload },
    {
      new: true,
      runValidators: true,
    },
  );

  if (!result) {
    throw new ApiError(StatusCodes.BAD_REQUEST, "Failed to create player");
  }

  const role = user?.role || "USER";

  // Notify all admins: new player/referee/manager/club profile created
  await sendNotificationToAdmins({
    title: `New ${role} Profile Submitted`,
    message: `A ${role.toLowerCase()} (${result.firstName} ${result.lastName}) has submitted their profile for review.`,
    type: NOTIFICATION_TYPE.PLAYER_PROFILE_CREATED,
    metadata: {
      userId: payload.userId,
      role: role,
    },
  });

  return result;
};

const updatePlayerByUserId = async (userId: string, payload: any) => {
  const isExist = await User.findById(userId);

  if (!isExist) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const safePayload: any = pick(payload, USER_SELF_EDITABLE_FIELDS);

  if ("selectTeam" in safePayload) {
    if (
      !safePayload.selectTeam ||
      safePayload.selectTeam === "" ||
      safePayload.selectTeam === "null" ||
      !Types.ObjectId.isValid(safePayload.selectTeam)
    ) {
      safePayload.selectTeam = null;
    }

    // Prevent unauthorized club switching: If already registered to a team, must use Transfer Market
    if (
      isExist.selectTeam &&
      safePayload.selectTeam &&
      safePayload.selectTeam.toString() !== isExist.selectTeam.toString()
    ) {
      throw new ApiError(
        StatusCodes.BAD_REQUEST,
        "Player is already affiliated with a club. Club changes must be processed through the Transfer Market."
      );
    }
  }

  // If document files were uploaded in this request:
  // If safePayload.document is empty (no new file uploaded), keep existing documents.
  // If new files were uploaded, replace old documents and unlink old files from disk.
  if (Array.isArray(safePayload.document)) {
    if (safePayload.document.length === 0) {
      delete safePayload.document;
    } else if (safePayload.document.length > 0 && Array.isArray(isExist.document)) {
      isExist.document.forEach((oldDoc: string) => {
        if (oldDoc && !safePayload.document.includes(oldDoc)) {
          unlinkFile(oldDoc);
        }
      });
    }
  }

  // If user status is REJECTED, change back to PENDING and clear rejectionReason
  if (isExist.status === "REJECTED") {
    safePayload.status = "PENDING";
    safePayload.rejectionReason = "";
  }

  const result = await User.findByIdAndUpdate(
    userId,
    { $set: safePayload },
    {
      new: true,
      runValidators: true,
    },
  );

  if (safePayload.selectTeam) {
    await carryForwardPlayerStats(userId, safePayload.selectTeam);
  }

  return result;
};

const getPlayerByUserId = async (userId: string) => {
  const [result, activeSub, stats, activeListing] = await Promise.all([
    User.findById(userId)
      .populate({
        path: "selectTeam",
        select: "teamName shortName teamLogo",
      })
      .lean(),
    Subscription.findOne({
      user: userId,
      status: "active",
    })
      .sort({ createdAt: -1 })
      .populate("package")
      .lean(),
    getPlayerStatsSummary(userId),
    LiveTransferMarket.findOne({
      player: userId,
      status: "ACTIVE",
    }).lean(),
  ]);

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player not found");
  }

  const isDetailsSubmitted = checkIsProfileCompleted(result);
  const pkg: any = activeSub?.package;
  const isPremium = await isPremiumPlayerPackage(pkg);
  const isListedOnMarket = Boolean(
    activeListing || (result as any).isLiveTransferListed
  );

  return {
    ...result,
    userId: result._id,
    jerseyNumber: result.jerseyNumber || null,
    isListedOnMarket,
    isLiveTransferListed: isListedOnMarket,
    activeSubscription: activeSub || null,
    activePackage: activeSub?.package || null,
    isPremium,
    isSubscribed: Boolean(activeSub || result.isSubscribed),
    hasAccess: Boolean(activeSub || result.hasAccess),
    isPaid: Boolean(activeSub || result.isSubscribed || result.hasAccess),
    engCoine: result.engCoine || 0,
    coins: result.engCoine || 0,
    rewardPoint: result.rewardPoint || 0,
    rewardPoints: result.rewardPoint || 0,
    walletBalance: result.engCoine || 0,
    marketValue: isPremium ? (result.marketValue || 0) : null,

    stats: {
      goals: stats.goals,
      assists: stats.assists,
      cleanSheets: stats.cleanSheets,
      playerOfTheDay: stats.playerOfTheDay,
      yellowCards: stats.yellowCards,
      redCards: stats.redCards,
      totalMatches: stats.totalMatches,
      matchesPlayed: stats.matchesPlayed,
    },
    isDetailsSubmitted,
    isProfileCompleted: isDetailsSubmitted,
    isCompleted: isDetailsSubmitted,
    isDetailsCompleted: isDetailsSubmitted,
  };
};

const getManagerByUserId = async (userId: string) => {
  const [result, managerTeams] = await Promise.all([
    User.findById(userId)
      .populate("selectTeam", "teamName shortName teamLogo ageGroup")
      .lean(),
    ManagerTeam.find({ manager: userId })
      .populate("team", "teamName shortName teamLogo ageGroup city")
      .lean(),
  ]);

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Manager not found");
  }

  const isDetailsSubmitted = checkIsProfileCompleted(result);
  const managedTeams = managerTeams.map((mt: any) => mt.team).filter(Boolean);

  return {
    ...result,
    userId: result._id,
    managedTeams,
    totalManagedTeams: managedTeams.length,
    selectTeam: managedTeams[0] || result.selectTeam || null,
    isDetailsSubmitted,
    isProfileCompleted: isDetailsSubmitted,
    isCompleted: isDetailsSubmitted,
    isDetailsCompleted: isDetailsSubmitted,
  };
};

const getRefereeByUserId = async (userId: string) => {
  const result = await User.findById(userId).lean();

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Referee not found");
  }

  const isDetailsSubmitted = checkIsProfileCompleted(result);

  return {
    ...result,
    userId: result?._id,
    isDetailsSubmitted,
    isProfileCompleted: isDetailsSubmitted,
    isCompleted: isDetailsSubmitted,
    isDetailsCompleted: isDetailsSubmitted,
  };
};

const getOtherClubByUserId = async (userId: string) => {
  const result = await User.findById(userId).select("-authentication -password").lean();

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Other club not found");
  }

  delete (result as any).authentication;
  delete (result as any).password;

  return { ...result, userId: result?._id };
};

const getPlayerDetailsByUserId = async (userId: string) => {
  const [result, activeSub, stats, overviewData, starCfg, liveStoryDoc, trophyRoom] = await Promise.all([
    User.findById(userId)
      .select("-authentication -password")
      .populate({
        path: "selectTeam",
        select: "teamName shortName teamLogo _id",
      })
      .lean(),
    Subscription.findOne({
      user: userId,
      status: "active",
    })
      .sort({ createdAt: -1 })
      .populate("package")
      .lean(),
    getPlayerStatsSummary(userId),
    getPlayerStatsOverview(userId, "all", "overall").catch(() => null),
    StarRatingConfig.findOne().lean(),
    Media.exists({
      player: userId,
      kind: "story",
      status: "approved",
      deletedAt: null,
      expiresAt: { $gt: new Date() },
    }),
    TrophyRoomService.getPlayerTrophyRoom(userId).catch(() => null),
  ]);

  if (!result) {
    throw new ApiError(StatusCodes.NOT_FOUND, "Player/User not found");
  }

  delete (result as any).authentication;
  delete (result as any).password;

  const teamData: any = result.selectTeam;
  const pkg: any = activeSub?.package;
  const isPremium = await isPremiumPlayerPackage(pkg);

  return {
    ...result,
    userId: result._id,
    selectTeam: teamData?.teamName || null,
    selectTeamId: teamData?._id || null,
    teamDetails: teamData || null,
    activeSubscription: activeSub || null,
    activePackage: activeSub?.package || null,
    isPremium,
    isSubscribed: Boolean(activeSub || result.isSubscribed),
    hasAccess: Boolean(activeSub || result.hasAccess),
    isPaid: Boolean(activeSub || result.isSubscribed || result.hasAccess),
    engCoine: result.engCoine || 0,
    coins: result.engCoine || 0,
    rewardPoint: result.rewardPoint || 0,
    rewardPoints: result.rewardPoint || 0,
    walletBalance: result.engCoine || 0,
    marketValue: isPremium ? (result.marketValue || 0) : null,
    starLevel: result.starLevel || 1,
    pendingLevelReveal: Boolean(result.pendingLevelReveal),
    starProgress: getStarProgressInfo(
      result.engCoine || 0,
      starCfg || DEFAULT_STAR_THRESHOLDS
    ),
    hasLiveStory: Boolean(liveStoryDoc),
    consentStories:
      result.role === USER_ROLES.REFEREE ||
      result.role === USER_ROLES.MANAGER ||
      result.role === USER_ROLES.ADMIN ||
      result.role === USER_ROLES.SUPER_ADMIN
        ? true
        : Boolean(result.consentStories),
    consentHighlights:
      result.role === USER_ROLES.REFEREE ||
      result.role === USER_ROLES.MANAGER ||
      result.role === USER_ROLES.ADMIN ||
      result.role === USER_ROLES.SUPER_ADMIN
        ? true
        : Boolean(result.consentHighlights),
    trophySummary: trophyRoom
      ? {
          totals: trophyRoom.totals,
          profileTiles: trophyRoom.profileTiles,
        }
      : {
          totals: { trophies: 0, titles: 0, awards: 0 },
          profileTiles: [],
        },
    stats: {
      goals: stats.goals,
      assists: stats.assists,
      cleanSheets: stats.cleanSheets,
      playerOfTheDay: stats.playerOfTheDay,
      yellowCards: stats.yellowCards,
      redCards: stats.redCards,
      totalMatches: stats.totalMatches,
      matchesPlayed: stats.matchesPlayed,
    },
    leagueStats: overviewData?.leagueStats || {
      matchesPlayed: 0,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      playerOfTheDay: 0,
      yellowCards: 0,
      sinBins: 0,
      redCards: 0,
      winRate: 0,
    },
    overallStats: overviewData?.overallStats || {
      matchesPlayed: stats.matchesPlayed,
      goals: stats.goals,
      assists: stats.assists,
      cleanSheets: stats.cleanSheets,
      playerOfTheDay: stats.playerOfTheDay,
      yellowCards: stats.yellowCards,
      sinBins: 0,
      redCards: stats.redCards,
      winRate: 0,
    },
  };
};

const getOtherClubByUserIdUserId = getPlayerDetailsByUserId;

// UPDATE USER COIN OR MARKET VALUE (Admin only)
const updateUserCoinOrMarketValue = async (
  userId: string,
  payload: { engCoine?: number; marketValue?: number },
) => {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError(StatusCodes.NOT_FOUND, "User not found");
  }

  const updateData: Record<string, number> = {};
  const isPlayer = user.role === USER_ROLES.PLAYER || Boolean(user.parentId);
  const isPro = isPlayer ? await isUserPremiumPlayer(userId) : true;

  // Dynamic player economy configuration from DB
  const pe = await PlayerEconomy.findOne();
  const conversionRate = pe?.conversionRate ?? 10;
  const minFloorMV = Number(pe?.startingMarketValue) || 10000000;
  const minFloorCoin = Number(pe?.startingCoins) || (conversionRate > 0 ? Math.round(minFloorMV / conversionRate) : 10000);

  if (payload.engCoine !== undefined) {
    if (typeof payload.engCoine !== "number" || payload.engCoine < 0) {
      throw new ApiError(
        StatusCodes.BAD_REQUEST,
        "engCoine must be a non-negative number",
      );
    }

    let targetCoin = payload.engCoine;
    if (isPlayer) {
      if (isPro) {
        // Professional player floor: dynamic from PlayerEconomy config
        targetCoin = Math.max(minFloorCoin, payload.engCoine);
      } else {
        // Non-professional players have no coin access, force 0
        targetCoin = 0;
      }
    }

    const currentCoin = Number(user.engCoine) || 0;
    const delta = targetCoin - currentCoin;
    if (delta !== 0) {
      await recordCoinTransaction({
        userId,
        amount: delta,
        category: COIN_TRANSACTION_CATEGORY.ADMIN_ADJUSTMENT,
        title: "Admin Coin Adjustment",
        description:
          delta > 0
            ? `Admin credited ${delta.toLocaleString()} ENG Coins`
            : `Admin deducted ${Math.abs(delta).toLocaleString()} ENG Coins`,
        syncMarketValue: payload.marketValue === undefined,
      });
    }

    if (payload.marketValue === undefined) {
      updateData.marketValue = targetCoin * conversionRate;
    }
  }

  if (payload.marketValue !== undefined) {
    if (typeof payload.marketValue !== "number" || payload.marketValue < 0) {
      throw new ApiError(
        StatusCodes.BAD_REQUEST,
        "marketValue must be a non-negative number",
      );
    }

    if (isPlayer) {
      if (isPro) {
        updateData.marketValue = Math.max(minFloorMV, payload.marketValue);
      } else {
        updateData.marketValue = 0;
      }
    } else {
      updateData.marketValue = payload.marketValue;
    }
  }

  if (Object.keys(updateData).length > 0) {
    return await User.findByIdAndUpdate(
      userId,
      { $set: updateData },
      { new: true, runValidators: true },
    );
  }

  return await User.findById(userId);
};

// APPROVE OR REJECT USER (Admin only)
const approveOrRejectUser = async (
  adminRole: string,
  userId: string,
  status: "APPROVED" | "REJECTED",
  rejectionReason?: string,
) => {
  // Only ADMIN and SUPER_ADMIN can perform this
  const allowedAdminRoles = ["ADMIN", "SUPER_ADMIN"];
  if (!allowedAdminRoles.includes(adminRole)) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "Only admins can approve or reject users",
    );
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(StatusCodes.NOT_FOUND, "User not found");
  }

  // Only these roles need approval
  const rolesRequiringApproval = [
    USER_ROLES.PLAYER,
    USER_ROLES.OTHER_CLUBS,
    USER_ROLES.MANAGER,
    USER_ROLES.REFEREE,
    USER_ROLES.TOURNAMENT_PLAYER,
  ];
  if (!rolesRequiringApproval.includes(user.role)) {
    throw new ApiError(
      StatusCodes.BAD_REQUEST,
      `Only PLAYER, MANAGER, REFEREE and OTHER_CLUBS accounts require approval. This user is a ${user.role}.`,
    );
  }

  const updateFields: Record<string, any> = { status };
  if (status === "REJECTED") {
    updateFields.rejectionReason =
      rejectionReason || "Profile did not meet verification criteria.";
  } else if (status === "APPROVED") {
    updateFields.rejectionReason = "";
  }

  const updated = await User.findByIdAndUpdate(
    userId,
    { $set: updateFields },
    { new: true },
  );

  // AUTO-ASSIGN MANAGER TO TEAM ON APPROVAL
  if (
    status === "APPROVED" &&
    user.role === USER_ROLES.MANAGER &&
    user.selectTeam
  ) {
    await ManagerTeam.findOneAndUpdate(
      { team: user.selectTeam },
      {
        manager: user._id,
        team: user.selectTeam,
      },
      {
        new: true,
        upsert: true,
        runValidators: true,
      },
    );
  }

  // Fetch active subscription for user
  const activeSub = await Subscription.findOne({
    user: user._id,
    status: "active",
  } as any)
    .sort({ createdAt: -1 })
    .populate("package");

  const updatedObj = updated?.toObject ? updated.toObject() : updated;

  return {
    ...updatedObj,
    activeSubscription: activeSub || null,
    activePackage: activeSub?.package || null,
    isPaid: Boolean(activeSub),
  };
};

// TOGGLE BLUE TICK VERIFICATION FOR USER (Admin only)
const toggleBlueTickUser = async (userId: string, blueTick: boolean) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new ApiError(StatusCodes.NOT_FOUND, "User not found");
  }

  const updated = await User.findByIdAndUpdate(
    userId,
    { $set: { blueTick } },
    { new: true },
  );

  return updated;
};

// TOGGLE SEARCH VISIBILITY (Parent for child, Self, or Admin)
const updateSearchVisibilityToDB = async (
  callerId: string,
  callerRole: string,
  targetUserId: string,
  isSearchable: boolean
) => {
  const user = await User.findById(targetUserId);
  if (!user) {
    throw new ApiError(StatusCodes.NOT_FOUND, "User not found");
  }

  const isAdmin =
    callerRole === USER_ROLES.ADMIN || callerRole === USER_ROLES.SUPER_ADMIN;
  const isSelf = targetUserId.toString() === callerId.toString();
  const isParent = user.parentId?.toString() === callerId.toString();

  if (!isAdmin && !isSelf && !isParent) {
    throw new ApiError(
      StatusCodes.FORBIDDEN,
      "You are not authorized to update search visibility for this player"
    );
  }

  user.isSearchable = isSearchable;
  await user.save();

  return {
    playerId: user._id,
    isSearchable: user.isSearchable,
  };
};

export const UserService = {
  createUserToDB,
  getUserProfileFromDB,
  updateProfileToDB,
  createAdminToDB,
  createPlayerToDB,
  updatePlayerByUserId,
  getPlayerByUserId,
  getManagerByUserId,
  getRefereeByUserId,
  getOtherClubByUserId,
  getOtherClubByUserIdUserId,
  getPlayerDetailsByUserId,
  updateUserCoinOrMarketValue,
  approveOrRejectUser,
  toggleBlueTickUser,
  updateSearchVisibilityToDB,
  updateChieldInfoToDB,
};
