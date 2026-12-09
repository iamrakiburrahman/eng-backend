# Mobile App Integration Guide: Phase 4 (Player Profile, Player Stats Redesign & Team Conduct Table)

This document covers the newly implemented backend APIs for **Phase 4** (plus the `playerId`-based Player Profile updates):
1. **Player Profile by `playerId`** (Gold story ring, compact Player Card, Trophy tiles)
2. **Player Stats Page Redesign** (Season picker, Form guide, 3 Progression graphs, ENG Record, Discipline & Streak, Recent/All Matches, Teams Played)
3. **Team Conduct Table / Fair Play** (Top-3 podium, season & age-group filters, trend arrows, tie-breaker sorting, expandable last 5 match scores)

All endpoints require `Authorization: Bearer <accessToken>` (Members-only).

---

## 1. Player Profile (by `playerId`)

### Endpoint
- **Method:** `GET`
- **Endpoint:** `/api/v1/user/player-details/:userId`
- **Auth:** Required (Members-only)

### New Fields Added to `data`:
```json
{
  "starLevel": 2,
  "pendingLevelReveal": false,
  "starProgress": {
    "starLevel": 2,
    "starName": "Silver",
    "currentCoins": 520000,
    "nextStarTarget": 1500000,
    "toNextStar": 980000,
    "progressPercent": 2
  },
  "hasLiveStory": true,
  "consentStories": true,
  "consentHighlights": true,
  "trophySummary": {
    "totals": { "trophies": 2, "titles": 1, "awards": 1 },
    "profileTiles": [
      { "key": "league", "name": "League Champions", "metal": "gold", "unlocked": true, "count": 1 }
    ]
  }
}
```

### UI Mapping (Section Order):
1. **Header:** Show gold story ring around photo if `hasLiveStory === true`. Show gold `+` button (for own/child profile) and `"Featured on @engsportsevents"` link (`https://www.instagram.com/engsportsevents/`). No personal social links.
2. **My Player Card (Compact ~47%):** Use `starLevel`, `starProgress`, `engCoine`, `position`, `jerseyNumber`, `teamDetails`, `profile`. Tapping card replays pack reveal.
3. **Trophies:** Use `trophySummary.totals.trophies`, `trophySummary.profileTiles` (5 tiles), `"View all"` -> Trophy Room, `"Won something? Show my ENG Pass"` -> ENG Pass QR.
4. **Highlights:** Call `GET /api/v1/media/highlights/player/:playerId` for the 3-column grid. Show `"Add video"` button to parent only.
5. **Personal Details:** Existing section.

---

## 2. Player Stats Page Redesign

### Endpoint
- **Method:** `GET`
- **Endpoint:** `/api/v1/player-stats/:playerId/overview`
- **Auth:** Required
- **Query Parameters:**
  - `season` (optional): e.g. `"2026/27"` or `"all"` (defaults to latest season)

### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Player stats overview retrieved successfully",
  "data": {
    "player": {
      "_id": "674...",
      "name": "Alex Turner",
      "profile": "/images/...",
      "position": "MID",
      "jerseyNumber": "10",
      "ageGroup": "u13",
      "teamId": "6a6...",
      "teamName": "Performance Plus Academy u13",
      "starLevel": 2
    },
    "selectedSeason": "2026/27",
    "seasons": ["2026/27", "2025/26"],
    "formGuide": {
      "last5": [
        {
          "matchId": "6a9...",
          "date": "2026-09-12T08:00:00.000Z",
          "result": "W",
          "scoreFor": 4,
          "scoreAgainst": 1,
          "scoreText": "4 - 1",
          "opponent": { "_id": "6a6...", "teamName": "JD Development", "shortName": "JD", "teamLogo": "" },
          "isLatest": true
        }
      ],
      "seasonRecord": { "played": 10, "won": 7, "drawn": 2, "lost": 1 }
    },
    "progression": {
      "points": {
        "currentTotal": 520000,
        "monthChange": 60000,
        "series": [
          { "matchId": "6a9...", "date": "2026-09-12T08:00:00.000Z", "opponentName": "JD Development", "pointsEarned": 30000, "cumulativePoints": 30000 }
        ]
      },
      "rating": {
        "seasonAverage": 8.0,
        "last3Trend": 0.5,
        "scaleMin": 1,
        "scaleMax": 10,
        "series": [
          { "matchId": "6a9...", "date": "2026-09-12T08:00:00.000Z", "opponentName": "JD Development", "rating": 8, "ratedAt": "2026-09-12T18:06:59.049Z" }
        ]
      },
      "goalsAssists": {
        "totalGoalsAssists": 12,
        "totalGoals": 8,
        "totalAssists": 4,
        "series": [
          { "matchId": "6a9...", "date": "2026-09-12T08:00:00.000Z", "opponentName": "JD Development", "goals": 1, "assists": 1, "total": 2 }
        ]
      }
    },
    "engRecord": {
      "matches": 10,
      "goals": 8,
      "assists": 4,
      "cleanSheets": 3,
      "playerOfTheDay": 2,
      "winRate": 70
    },
    "discipline": {
      "yellowCards": 1,
      "sinBins": 0,
      "redCards": 0,
      "cleanRecordStreak": 4,
      "bookings": [
        {
          "matchId": "6a9...",
          "date": "2026-09-05T09:00:00.000Z",
          "opponentName": "Apex FC",
          "type": "yellow_card",
          "detail": "Caution",
          "minutes": null
        }
      ]
    },
    "matches": {
      "totalCount": 10,
      "recent5": [],
      "all": []
    },
    "teamsPlayed": [
      {
        "opponent": { "_id": "6a6...", "teamName": "JD Development", "shortName": "JD", "teamLogo": "" },
        "played": 2,
        "won": 1,
        "drawn": 1,
        "lost": 0,
        "goals": 2,
        "assists": 1,
        "goalsPlusAssists": 3
      }
    ]
  }
}
```

### UI Mapping Notes:
- **Form Guide:** `formGuide.last5` is already ordered **oldest on the left -> newest on the right**. Highlight the item with `isLatest === true` with a gold ring.
- **Progression Tabs:**
  - Tab 1 (`Points`): Line + gold area fill using `progression.points.series`. Headline = `currentTotal` + `monthChange`.
  - Tab 2 (`Rating`): Line using `progression.rating.series` (only contains matches where club submitted rating). Headline = `seasonAverage` + `last3Trend`.
  - Tab 3 (`Goals & Assists`): Stacked bars (`goals` + `assists`).
- **Discipline:** Show counts (`yellowCards`, `sinBins`, `redCards` — red text if `> 0`), green pill `"${cleanRecordStreak} matches without a booking"`, and `bookings` list (newest first).
- **Matches & Teams Played:** Show `matches.recent5` with `"All ${matches.totalCount}"` button; render `teamsPlayed` sorted by `played`.

---

## 3. Team Conduct Table (Fair Play)

### Endpoint
- **Method:** `GET`
- **Endpoint:** `/api/v1/referee/conduct-table`
- **Auth:** Required
- **Query Parameters:**
  - `season` (optional): e.g. `"2026/27"` or `"all"`
  - `ageGroup` (optional): `"all"` (default), `"u9"`, `"u10"`, `"u13"`, etc.
  - `minMatches` (optional): Minimum rated matches to qualify for Top-3 podium (default `3`)

### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Team conduct table retrieved successfully",
  "data": {
    "selectedSeason": "2026/27",
    "seasons": ["2026/27"],
    "selectedAgeGroup": "all",
    "ageGroups": ["all", "u10", "u13"],
    "minMatchesForPodium": 3,
    "podium": [
      {
        "position": 1,
        "medal": "gold",
        "rank": 1,
        "club": { "_id": "6a6...", "teamName": "Performance Plus Academy", "shortName": "PPA", "teamLogo": "", "ageGroup": "u13" },
        "isYourClub": true,
        "matchesRated": 5,
        "cards": { "yellow": 1, "sinBin": 0, "red": 0 },
        "score": 9.6,
        "trend": "up",
        "expanded": {
          "highestScore": 10,
          "lowestScore": 9,
          "matchesRated": 5,
          "last5Scores": [
            { "matchId": "6a9...", "date": "2026-09-12T08:00:00.000Z", "score": 10, "color": "green" }
          ]
        }
      }
    ],
    "table": []
  }
}
```

### UI Mapping Notes:
- **Podium:** Render `podium` (positions 1, 2, 3 with gold/silver/bronze).
- **Table:** Render `table`. Highlight row where `isYourClub === true` with `"Your club"` badge.
- **Trend Arrow:** `trend` is `"up"`, `"same"`, or `"down"` compared with last week's average.
- **Expanded Row:** On tap, show `expanded.highestScore`, `expanded.lowestScore`, `expanded.matchesRated`, and `expanded.last5Scores` pills (`green` at 9–10, `grey` at 7–8, `red` at 6 or below).

---

## 4. Single Club Dashboard (Conduct Score & Club Stats)

### Endpoint
- **Method:** `GET`
- **Endpoint:** `/api/v1/team-dashboard/:teamId`
- **Auth:** Required

### New Fields Added to `data`:
```json
{
  "conductScore": 9.4,
  "conduct": {
    "score": 9.4,
    "matchesRated": 5,
    "highestScore": 10,
    "lowestScore": 8,
    "last5Scores": [
      { "matchId": "6a9...", "date": "2026-09-12T08:00:00.000Z", "score": 10, "color": "green" }
    ]
  },
  "clubStats": {
    "played": 12,
    "won": 8,
    "drawn": 2,
    "lost": 2,
    "goalsFor": 28,
    "goalsAgainst": 11,
    "goalDifference": 17,
    "cleanSheets": 5,
    "winRate": 67,
    "yellowCards": 4,
    "sinBins": 1,
    "redCards": 0
  }
}
```
Use `conductScore` / `conduct` and `clubStats` directly on the Club Profile / Team Dashboard screen.
