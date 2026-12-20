# Mobile App Guide: Age Group Sorting & Stats/Rankings Sync

This short guide covers the mobile app checks needed alongside the backend fixes for:
1. **Age Group Picker Sorting & Filtering** (Team Conduct Table & Stats)
2. **Player Stats vs Leaderboard Rankings Sync**
3. **Weekly Stats Empty State**

---

## 1. Select Age Group Modal (`Team Conduct Table` & `Stats`)

### What Was Fixed on Backend:
- `GET /api/v1/referee/conduct-table` now filters out invalid/league-name strings (like `"ENG SUNDAY PREMIERSHIP"`) from `data.ageGroups` and returns them sorted **numerically**:
  ```json
  "ageGroups": ["all", "u7", "u8", "u9", "u10", "u11", "u12", "u13"]
  ```

### What to Check in Mobile App:
1. **Do NOT re-sort `data.ageGroups` alphabetically** (`.sort()`) in the app, because alphabetical sorting puts `U10, U11, U12, U13` before `U7, U8, U9`. Render `data.ageGroups` in the exact order returned by the API (or sort numerically by extracting the integer after `u`).
2. **Also check `GET /api/v1/age-group-category`** (if the Stats screen uses that endpoint for its Age Group picker):
   - Filter to valid age groups (`/^u\d+$/i`) and sort numerically (`U7` → `U13`) before rendering, so league names never appear in the Age Group picker.

---

## 2. Player Stats vs Rankings Sync

### What Was Fixed on Backend:
- Division filtering (`playerStatsHelper.ts` & `statistic.service.ts`) now strictly scopes goals/assists/clean sheets to the selected league/division and excludes `friendly` matches.
- `GET /api/v1/player-stats/:playerId/overview?season=all` now syncs `engRecord` with `getPlayerStatsSummary` (matching Rankings).

### What to Check in Mobile App:
- When a user taps a division (e.g., `Premiership Saturday u10`) or an age group (e.g., `U10`), ensure the **same** `leagueId` / `ageGroup` / `timeframe` query parameters are passed to both the **Top Stats** cards and the **"View all >"** rankings screen so numbers always match.
- On the **Player Profile** → **Stats** screen, pass `?season=all` if comparing against "All" time rankings, or match the selected season.

---

## 3. Weekly Stats ("No stats recorded yet")

- `Weekly` filters strictly by the **current Monday–Sunday calendar week**.
- When no matches have been played/logged during the current week, `"No stats recorded yet"` is the expected empty state.
