# Mobile App Integration Guide: Phase 1 (Player Card Reveal, Global Search & Points History)

This document covers the new and updated backend APIs ready for mobile app integration:
1. **Player Card & Level-Up Reveal**
2. **Global Search (Players & Teams) + Parent Search Privacy Toggle**
3. **Redesigned Points History (Monthly Summary + Date/Match Grouping)**

All authenticated endpoints require the standard `Authorization: Bearer <accessToken>` header.

---

## 1. Player Card & Level-Up Reveal

### A. Profile Endpoint (Updated)
- **Method:** `GET`
- **Endpoint:** `/api/v1/user/profile`
- **Auth:** Required

#### New Fields in `data`:
```json
{
  "starLevel": 2,
  "pendingLevelReveal": true,
  "isSearchable": true,
  "starProgress": {
    "starLevel": 2,
    "starName": "Silver",
    "currentCoins": 520000,
    "nextStarTarget": 1500000,
    "toNextStar": 980000,
    "progressPercent": 2
  }
}
```

### B. Acknowledge Level-Up Reveal
Call this endpoint right after playing the 6-second pack-opening animation on the app so the reveal does not replay automatically on the next app launch.

- **Method:** `PATCH`
- **Endpoint:** `/api/v1/star-rating/acknowledge-reveal`
- **Auth:** Required
- **Body (Optional):**
  - If clearing for the logged-in player: `{}` (empty body)
  - If a parent is clearing for their child: `{ "playerId": "<childPlayerId>" }`

#### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Level reveal acknowledged successfully",
  "data": {
    "playerId": "674...",
    "starLevel": 2,
    "pendingLevelReveal": false
  }
}
```

### C. Star Rating Thresholds
- **Method:** `GET`
- **Endpoint:** `/api/v1/star-rating`
- **Auth:** Not required (see `MOBILE_APP_STAR_RATING_GUIDE.md` for full details).

### App Integration Flow:
1. On app open / profile load, check `user.pendingLevelReveal === true`.
2. If `true` (and device reduce-motion is off, play full 6s pack-opening animation; if reduce-motion is on, jump to final card state).
3. Immediately call `PATCH /api/v1/star-rating/acknowledge-reveal` so `pendingLevelReveal` becomes `false`.
4. Use `starProgress` to render the profile progress bar (`toNextStar`, `progressPercent`, `starName`).

---

## 2. Global Search (Players & Teams)

### A. Search Endpoint
- **Method:** `GET`
- **Endpoint:** `/api/v1/search`
- **Auth:** Required (Member-only; guests/unauthenticated users receive `401 Unauthorized` per safeguarding rules)
- **Rate Limit:** 60 requests per minute per IP (use a ~250ms debounce in the app while typing)

#### Query Parameters:
- `q` (string): Search text. Must be at least 2 characters to search; if `< 2` chars, returns `popularTeams` for the empty state.
- `type` (optional): `"all"` (default), `"players"`, or `"teams"`.
- `limit` (optional): Max results per category (default `15`, max `30`).

#### Example Request (Empty State / `< 2` chars):
`GET /api/v1/search?q=`

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Search results retrieved successfully",
  "data": {
    "query": "",
    "teams": [],
    "players": [],
    "popularTeams": [
      {
        "_id": "673...",
        "teamName": "Performance Plus Academy u9",
        "shortName": "PPA",
        "teamLogo": "/images/...",
        "ageGroup": "u9",
        "playerCount": 14
      }
    ]
  }
}
```

#### Example Request (Active Search):
`GET /api/v1/search?q=alex&type=all`

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Search results retrieved successfully",
  "data": {
    "query": "alex",
    "teams": [
      {
        "_id": "673...",
        "teamName": "Alexandria FC u10",
        "shortName": "AFC",
        "teamLogo": "/images/...",
        "ageGroup": "u10",
        "playerCount": 12
      }
    ],
    "players": [
      {
        "_id": "674...",
        "name": "Alex Turner",
        "profile": "/images/...",
        "position": "MID",
        "jerseyNumber": "10",
        "teamId": "673...",
        "teamName": "Performance Plus Academy u9",
        "teamLogo": "/images/...",
        "starLevel": 2,
        "starName": "Silver"
      }
    ]
  }
}
```

> **Safeguarding Note:** Personal details (`dateOfBirth`, `email`, `phone`) are never returned, and players hidden by their parents (`isSearchable: false`) are automatically excluded.

### B. Parent Search Visibility Toggle (Settings)
Parents can hide or show their child in member search results.

- **Method:** `PATCH`
- **Endpoint:**
  - For self: `/api/v1/user/search-visibility`
  - For parent toggling child: `/api/v1/user/search-visibility/:playerId`
- **Auth:** Required
- **Body:**
```json
{
  "isSearchable": false
}
```

---

## 3. Redesigned Points History

### A. Summary + Grouped Feed Endpoint
- **Method:** `GET`
- **Endpoint:** `/api/v1/coins/my-history/summary`
- **Auth:** Required
- **Note:** Existing `GET /api/v1/coins/my-history` remains unchanged for backwards compatibility.

#### Query Parameters:
- `page` (default `1`) — Use for `"Show earlier"` pagination
- `limit` (default `20`, max `100`)
- `category` (optional) — Comma-separated filter chips (e.g. `GOAL,ASSIST`, `CLEAN_SHEET`, `MATCH_RATING`)
- `type` (optional) — `CREDIT` or `DEBIT`
- `playerId` (optional) — For parent viewing a child's points history

#### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Coin history summary retrieved successfully",
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 45,
    "totalPage": 3
  },
  "data": {
    "summary": {
      "balance": 344000,
      "starLevel": 1,
      "starName": "Bronze",
      "currentCoins": 344000,
      "nextStarTarget": 500000,
      "toNextStar": 156000,
      "progressPercent": 69,
      "earnedThisMonth": 110000,
      "monthlyBreakdown": {
        "awards": 50000,
        "cleanSheets": 20000,
        "matchRating": 20000,
        "appearances": 20000,
        "goals": 0,
        "assists": 0,
        "other": 0
      }
    },
    "groupedFeed": [
      {
        "dateKey": "2026-11-21",
        "dayTotal": 30000,
        "cards": [
          {
            "cardId": "match:675...",
            "cardType": "match",
            "matchId": "675...",
            "matchDate": "2026-11-21T15:53:00.000Z",
            "opponentTeam": {
              "_id": "672...",
              "teamName": "JD Development u9",
              "shortName": "JD",
              "teamLogo": "/images/..."
            },
            "fixture": "Performance Plus Academy u9 vs JD Development u9",
            "teamName": "Performance Plus Academy u9",
            "title": "Match appearance",
            "totalAmount": 30000,
            "balanceAfter": 274000,
            "createdAt": "2026-11-21T15:53:00.000Z",
            "items": [
              {
                "_id": "676a...",
                "type": "CREDIT",
                "amount": 10000,
                "signedAmount": 10000,
                "balanceAfter": 254000,
                "category": "PLAYING_MATCH",
                "bucket": "appearances",
                "title": "Match appearance",
                "description": "Played in this match",
                "createdAt": "2026-11-21T15:53:00.000Z"
              },
              {
                "_id": "676b...",
                "type": "CREDIT",
                "amount": 20000,
                "signedAmount": 20000,
                "balanceAfter": 274000,
                "category": "CLEAN_SHEET",
                "bucket": "cleanSheets",
                "title": "Clean sheet",
                "description": "Auto-awarded",
                "createdAt": "2026-11-21T15:53:00.000Z"
              }
            ]
          }
        ]
      }
    ],
    "transactions": []
  }
}
```

### UI Mapping Notes for Points History:
1. **Top Balance Card:** Use `summary.balance`, `summary.starLevel`, `summary.earnedThisMonth`, `summary.toNextStar`, `summary.progressPercent`.
2. **Earned This Month Stacked Bar & 2x2 Legend:** Use `summary.monthlyBreakdown` (`awards`, `cleanSheets`, `matchRating`, `appearances`, `goals`, `assists`).
3. **Date Groups & Cards:** Iterate over `groupedFeed`:
   - Date header shows `dateKey` formatted nicely + `dayTotal`.
   - `cardType === "match"`: One card with opponent badge/name, `teamName`, `totalAmount`, `balanceAfter`, and each item in `card.items` rendered as a compact line with its icon based on `item.bucket`.
   - `cardType === "rating"`: Delayed rating posted on a later date (`Rating for [matchDate] match`).
   - `cardType === "award"`: Single-row card with purple trophy icon.
   - `cardType === "deduction"`: Show negative amount in red.
4. **Pagination ("Show earlier"):** Increment `page` and merge incoming `groupedFeed` days/cards.
