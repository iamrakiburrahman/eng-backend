import express from "express";
import auth from "../../middlewares/auth";
import { searchLimiter } from "../../middlewares/rateLimiter";
import { ROLE_GROUPS } from "../../../enums/user";
import { SearchController } from "./search.controller";

const router = express.Router();

// Member-only unified search for Players & Teams (rate limited)
router.get(
  "/",
  searchLimiter,
  auth(...ROLE_GROUPS.All),
  SearchController.searchPlayersAndTeams
);

export const SearchRoutes = router;
