import express from "express";
import multer from "multer";
import auth from "../../middlewares/auth";
import { ROLE_GROUPS } from "../../../enums/user";
import { MediaController } from "./media.controller";

const router = express.Router();

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max for stories/highlights
});

// ─── Stories (24h, Members-Only) ──────────────────────────────────────────────
router.post(
  "/stories",
  auth(...ROLE_GROUPS.All),
  uploadMemory.single("file"),
  MediaController.createStory
);

router.get(
  "/stories/feed",
  auth(...ROLE_GROUPS.All),
  MediaController.getHomepageStoriesFeed
);

router.post(
  "/stories/:mediaId/view",
  auth(...ROLE_GROUPS.All),
  MediaController.markStoryViewed
);

// ─── Highlights (Parent-Uploaded, Permanent until removed) ───────────────────
router.post(
  "/highlights",
  auth(...ROLE_GROUPS.All),
  uploadMemory.single("file"),
  MediaController.createHighlight
);

router.get(
  "/highlights/player/:playerId",
  auth(...ROLE_GROUPS.All),
  MediaController.getPlayerHighlights
);

// ─── Reactions, Reports & Removal (No comments, no DMs) ──────────────────────
router.post(
  "/:mediaId/react",
  auth(...ROLE_GROUPS.All),
  MediaController.reactToMedia
);

router.post(
  "/:mediaId/report",
  auth(...ROLE_GROUPS.All),
  MediaController.reportMedia
);

router.delete(
  "/:mediaId",
  auth(...ROLE_GROUPS.All),
  MediaController.deleteMedia
);

// ─── Admin Approval Queue & Reports (Admin Only — Coaches cannot approve) ───
router.get(
  "/admin/queue",
  auth(...ROLE_GROUPS.ADMINS),
  MediaController.getAdminApprovalQueue
);

router.post(
  "/admin/:mediaId/approve",
  auth(...ROLE_GROUPS.ADMINS),
  MediaController.adminApproveMedia
);

router.post(
  "/admin/:mediaId/decline",
  auth(...ROLE_GROUPS.ADMINS),
  MediaController.adminDeclineMedia
);

router.post(
  "/admin/:mediaId/undo",
  auth(...ROLE_GROUPS.ADMINS),
  MediaController.adminUndoMediaDecision
);

router.get(
  "/admin/reports",
  auth(...ROLE_GROUPS.ADMINS),
  MediaController.getAdminReports
);

export const MediaRoutes = router;
