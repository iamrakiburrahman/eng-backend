import express from "express";
import auth from "../../middlewares/auth";
import { ROLE_GROUPS } from "../../../enums/user";
import { TrophyRoomController } from "./trophyRoom.controller";

const router = express.Router();

// Trophy types catalog
router.get(
  "/types",
  auth(...ROLE_GROUPS.All),
  TrophyRoomController.getTrophyTypes
);

// Admin: Manage Trophy / Award Types (Create, Update, Delete)
router.post(
  "/admin/types",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.createTrophyType
);

router.patch(
  "/admin/types/:typeId",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.updateTrophyType
);

router.delete(
  "/admin/types/:typeId",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.deleteTrophyType
);

// Admin: List recent trophy awards (for 24h undo)
router.get(
  "/admin/awards",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.getRecentAwardsAdmin
);

// Player Trophy Room (self or another member's profile)
router.get(
  "/my-trophies",
  auth(...ROLE_GROUPS.All),
  TrophyRoomController.getMyTrophies
);

router.get(
  "/player/:playerId",
  auth(...ROLE_GROUPS.All),
  TrophyRoomController.getMyTrophies
);

// Dynamic 30-second rotating QR ("My ENG Pass")
router.get(
  "/eng-pass",
  auth(...ROLE_GROUPS.All),
  TrophyRoomController.getEngPass
);

// Admin: Verify scanned ENG Pass QR
router.post(
  "/admin/verify-pass",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.adminVerifyPass
);

// Admin: Award trophy to scanned players (or stats-based award)
router.post(
  "/admin/award",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.adminAwardTrophy
);

// Admin: Undo trophy award within 24 hours
router.post(
  "/admin/award/:awardId/undo",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.undoTrophyAward
);

// Admin: Auto-award League Champions, Golden Boot & Golden Glove from league stats
router.post(
  "/admin/auto-award-league/:leagueId",
  auth(...ROLE_GROUPS.ADMINS),
  TrophyRoomController.autoAwardLeagueTrophies
);

export const TrophyRoomRoutes = router;
