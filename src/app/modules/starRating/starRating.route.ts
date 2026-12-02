import express from "express";
import auth from "../../middlewares/auth";
import validateRequest from "../../middlewares/validateRequest";
import { ROLE_GROUPS, USER_ROLES } from "../../../enums/user";
import { StarRatingController } from "./starRating.controller";
import { StarRatingValidation } from "./starRating.validation";

const router = express.Router();

// Public / App endpoint: Fetch current star rating thresholds & formatted ranges
router.get("/", StarRatingController.getStarRatingConfig);

// Authenticated Player/Parent: Clear pending_level_reveal flag after pack animation
router.patch(
  "/acknowledge-reveal",
  auth(...ROLE_GROUPS.All),
  StarRatingController.acknowledgeLevelReveal
);

// Admin only: Update star rating thresholds
router.put(
  "/",
  auth(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  validateRequest(StarRatingValidation.updateStarRatingZodSchema),
  StarRatingController.updateStarRatingConfig
);

router.post(
  "/",
  auth(USER_ROLES.ADMIN, USER_ROLES.SUPER_ADMIN),
  validateRequest(StarRatingValidation.updateStarRatingZodSchema),
  StarRatingController.updateStarRatingConfig
);

export const StarRatingRoutes = router;
