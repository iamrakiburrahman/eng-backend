import express from "express";
import auth from "../../middlewares/auth";
import { ROLE_GROUPS } from "../../../enums/user";
import { SafeguardingController } from "./safeguarding.controller";

const router = express.Router();

// Get consent status (self, parent, or admin)
router.get(
  "/consent",
  auth(...ROLE_GROUPS.All),
  SafeguardingController.getConsent
);

router.get(
  "/consent/:playerId",
  auth(...ROLE_GROUPS.All),
  SafeguardingController.getConsent
);

// Update consent (parent of child or admin only)
router.patch(
  "/consent/:playerId",
  auth(...ROLE_GROUPS.All),
  SafeguardingController.updateConsent
);

// Audit log viewer (admin only)
router.get(
  "/audit-logs",
  auth(...ROLE_GROUPS.ADMINS),
  SafeguardingController.getAuditLogs
);

export const SafeguardingRoutes = router;
