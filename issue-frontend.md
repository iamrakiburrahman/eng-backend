# Frontend / Mobile App Integration Notes: Statistics, Leaderboards & League Table

All backend fixes from `issue-backend 1.md` have been implemented with **100% backwards compatibility** — no existing endpoints or response keys were removed or renamed.

---

## 1. What Changed on Backend (Automatic Fixes — No App Change Required)
- **All Leagues (`GET /api/v1/statistic/leaderboards`, `/top-goal-scorers`, `/top-assists`, `/league-summary`):**
  - Now strictly count **official `league` matches only** (`matchType: "league"`, `status !== "cancelled"`), excluding `friendly` and `cup` matches even when no `leagueId` filter is passed.
- **Tied Rankings & Pagination:**
  - Players with identical goal/assist counts now share the same `rank` (standard competition ranking: `1, 2, 2, 4`).
  - `GET /api/v1/statistic/top-goal-scorers` and `/top-assists` now also support `?page=1&limit=20` pagination.
- **League Table / Standings (`GET /api/v1/point-table` & `/api/v1/point-table/league/:leagueId`):**
  - Strictly excludes `friendly`, `cup`, `cancelled`, and unfinished matches across both single-league and all-leagues endpoints.

---

## 2. Optional Mobile App Enhancements (New Additive Fields)

### A. Separate League Stats vs Overall Career Stats on Player Profile
Both endpoints now return **`leagueStats`** (official league matches only) AND **`overallStats`** (all finished matches including cup & friendly), alongside existing `stats` / `engRecord`:

1. **`GET /api/v1/user/player-details/:userId`**
   - `data.leagueStats`: `{ matchesPlayed, goals, assists, cleanSheets, playerOfTheDay, yellowCards, sinBins, redCards, winRate }`
   - `data.overallStats`: `{ matchesPlayed, goals, assists, cleanSheets, playerOfTheDay, yellowCards, sinBins, redCards, winRate }`
2. **`GET /api/v1/player-stats/:playerId/overview?season=all&scope=overall`**
   - Optional `?scope=league` or `?scope=overall` (default `overall`) to filter `formGuide`, `progression`, `engRecord`, `discipline`, and `matches`.
   - Also returns both `data.leagueStats` and `data.overallStats` in every response.

> **App Recommendation:** On the Player Profile **ENG Record** section, show a `"League" / "Overall"` toggle (or label `"Overall Career (incl. friendlies)"` vs `"League Only"`) using `leagueStats` and `overallStats` so players/parents immediately understand why League Leaderboard totals exclude friendlies.

---

## 3. Sample API Responses

### A. Player Stats Overview (`GET /api/v1/player-stats/:playerId/overview?season=all`)
```json
{
  "success": true,
  "message": "Player stats overview retrieved successfully",
  "data": {
    "selectedSeason": "all",
    "scope": "overall",
    "leagueStats": {
      "matchesPlayed": 8,
      "goals": 10,
      "assists": 2,
      "cleanSheets": 0,
      "playerOfTheDay": 1,
      "yellowCards": 0,
      "sinBins": 0,
      "redCards": 0,
      "winRate": 63
    },
    "overallStats": {
      "matchesPlayed": 11,
      "goals": 14,
      "assists": 2,
      "cleanSheets": 0,
      "playerOfTheDay": 1,
      "yellowCards": 0,
      "sinBins": 0,
      "redCards": 0,
      "winRate": 64
    },
    "engRecord": {
      "matches": 11,
      "goals": 14,
      "assists": 2,
      "cleanSheets": 0,
      "playerOfTheDay": 1,
      "winRate": 64
    }
  }
}
```

### B. Goals / Assists Leaderboard (`GET /api/v1/statistic/leaderboards?leagueId=<id>&timeframe=overall`)
```json
{
  "success": true,
  "message": "Leaderboards retrieved successfully",
  "data": {
    "timeframe": "overall",
    "topGoalScorers": [
      {
        "rank": 1,
        "previousRank": 1,
        "rankChange": "same",
        "rankDelta": 0,
        "arrow": "neutral",
        "_id": "6a7c...",
        "firstName": "Gabriele",
        "lastName": "VIR u10",
        "profile": "/images/...",
        "goals": 13,
        "team": { "_id": "6a6...", "teamName": "Virtu Academy u10", "teamLogo": "/images/..." }
      }
    ],
    "topAssists": []
  }
}
```

### C. League Standings (`GET /api/v1/point-table/league/:leagueId`)
```json
{
  "success": true,
  "message": "Point table retrieved successfully",
  "data": [
    {
      "position": 1,
      "teamId": "6a6...",
      "teamName": "Virtu Academy u10",
      "teamLogo": "/images/...",
      "played": 9,
      "win": 8,
      "draw": 0,
      "loss": 1,
      "goalsFor": 32,
      "goalsAgainst": 8,
      "goalDifference": 24,
      "points": 24
    }
  ]
}
```
