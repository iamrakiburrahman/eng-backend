# Mobile App Integration Guide: Phase 2 (Trophy Room, My ENG Pass QR & Parental Consent)

This document covers the newly implemented backend APIs for **Phase 2**:
1. **Trophy Room & Profile Trophy Tiles** (6 trophy types, won/locked state, multiple wins)
2. **My ENG Pass (Dynamic 30-Second Rotating QR)**
3. **Admin 3-Step Trophy Awarding (QR Scan) + 24-Hour Undo + New Trophy Reveal**
4. **Safeguarding: Parental Consent Settings (Stories & Highlights)**

All endpoints require `Authorization: Bearer <accessToken>`.

---

## 1. Trophy Room

### A. Get Trophy Types Catalog
- **Method:** `GET`
- **Endpoint:** `/api/v1/trophy-room/types`
- **Auth:** Required (Any logged-in member)

Returns the 6 trophy definitions (`league`, `tournament`, `medal`, `star`, `boot`, `glove`), their metal (`gold` or `silver`), category (`title` or `award`), and how they are earned.

### B. Get Player Trophy Room (Self or Any Player)
- **Method:** `GET`
- **Endpoint:**
  - Logged-in player: `/api/v1/trophy-room/my-trophies` (or `?playerId=<childId>` for parents)
  - Any player's profile: `/api/v1/trophy-room/player/:playerId`
- **Auth:** Required

#### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Trophy room retrieved successfully",
  "data": {
    "totals": {
      "trophies": 3,
      "titles": 2,
      "awards": 1
    },
    "profileTiles": [
      { "key": "league", "name": "League Champions", "metal": "gold", "unlocked": true, "count": 2 },
      { "key": "tournament", "name": "Tournament Winners", "metal": "gold", "unlocked": false, "count": 0 },
      { "key": "medal", "name": "Runners-Up", "metal": "silver", "unlocked": false, "count": 0 },
      { "key": "star", "name": "Player of the Tournament", "metal": "gold", "unlocked": true, "count": 1 },
      { "key": "boot", "name": "Golden Boot", "metal": "gold", "unlocked": false, "count": 0 }
    ],
    "trophies": [
      {
        "key": "league",
        "name": "League Champions",
        "metal": "gold",
        "category": "title",
        "howEarned": "Automatically from league results, or awarded by an admin",
        "unlocked": true,
        "count": 2,
        "wins": [
          {
            "_id": "676...",
            "eventId": "673...",
            "eventName": "ENG Autumn League u9",
            "season": "2026/27",
            "teamName": "Performance Plus Academy u9",
            "coins": 50000,
            "source": "stats",
            "awardedAt": "2026-11-28T16:00:00.000Z"
          }
        ]
      }
    ]
  }
}
```

#### UI Mapping Notes:
- **Profile Screen (Trophies section):**
  - Show `totals.trophies` count and `"View all"` link.
  - Render `profileTiles` (5 tiles). Show gold/silver gradient when `unlocked === true`, grey outline + `"Locked"` when `false`, and a count badge (e.g. `"2"`) when `count > 1`.
  - Add `"Won something? Show my ENG Pass"` button.
- **Trophy Room Screen:**
  - Top totals row: `totals.trophies` (Trophies), `totals.titles` (Titles), `totals.awards` (Awards).
  - 2-column grid of `trophies`. Tapping a trophy opens the details panel showing every win in `trophy.wins` (competition, season/date, team, share button).

---

## 2. My ENG Pass (Dynamic 30-Second Rotating QR)

Screenshots of the QR stop working after 30 seconds because the signed token rotates every 30-second window.

- **Method:** `GET`
- **Endpoint:** `/api/v1/trophy-room/eng-pass` (optional `?playerId=<childId>` for parents)
- **Auth:** Required

#### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "ENG Pass generated successfully",
  "data": {
    "qrToken": "engpass:v1:674abc...:59881234:a1b2c3d4e5f6...",
    "windowSeconds": 30,
    "expiresInSeconds": 24,
    "validUntil": "2026-12-05T06:40:30.000Z",
    "player": {
      "_id": "674abc...",
      "name": "Alex Turner",
      "profile": "/images/...",
      "position": "MID",
      "jerseyNumber": "10",
      "ageGroup": "u9",
      "teamName": "Performance Plus Academy u9",
      "starLevel": 2
    }
  }
}
```

#### App Implementation:
1. Render `data.qrToken` directly as a QR code using your QR library (e.g., `qr_flutter` / `react-native-qrcode-svg`).
2. Start a countdown timer from `data.expiresInSeconds` down to `0`.
3. When the countdown reaches `0`, automatically re-call `GET /api/v1/trophy-room/eng-pass` to fetch the next 30-second token and update the QR code.

---

## 3. Admin Trophy Awarding (3-Step QR Scan Flow)

Only `ADMIN` and `SUPER_ADMIN` users can call these endpoints.

### Step 1 & 2: Choose Event & Trophy Type, Then Scan Players
When the admin scans a player's QR code, verify it immediately to add the player to the running list:

- **Method:** `POST`
- **Endpoint:** `/api/v1/trophy-room/admin/verify-pass`
- **Auth:** Required (`ADMIN` / `SUPER_ADMIN`)
- **Body:**
```json
{
  "qrToken": "engpass:v1:674abc...:59881234:a1b2c3d4e5f6...",
  "eventId": "673...",
  "eventModel": "Tournament",
  "trophyKey": "tournament"
}
```
*(Note: `eventModel` is optional — `"Event"`, `"Tournament"`, or `"League"`.)*

#### Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "ENG Pass verified successfully",
  "data": {
    "valid": true,
    "eligible": true,
    "alreadyAwarded": false,
    "reason": "",
    "player": {
      "_id": "674abc...",
      "name": "Alex Turner",
      "profile": "/images/...",
      "position": "MID",
      "jerseyNumber": "10",
      "ageGroup": "u9",
      "teamId": "672...",
      "teamName": "Performance Plus Academy u9",
      "starLevel": 2
    }
  }
}
```
If `eligible === false` (e.g., expired QR, wrong team/age group, or `alreadyAwarded === true`), show `reason` to the admin and do not add to the confirm list.

### Step 3: Confirm Coins & Award
- **Method:** `POST`
- **Endpoint:** `/api/v1/trophy-room/admin/award`
- **Auth:** Required (`ADMIN` / `SUPER_ADMIN`)
- **Body:**
```json
{
  "eventId": "673...",
  "eventModel": "Tournament",
  "trophyKey": "tournament",
  "coins": 40000,
  "season": "2026/27",
  "playerIds": ["674abc...", "674def..."]
}
```
*(You can also pass `qrTokens: [...]` directly if awarding immediately.)*

The server will:
- Record each `TrophyAward` (preventing duplicates).
- Credit `coins` to each player's `engCoine` balance and `CoinTransaction` ledger (which also automatically updates `starLevel` and `pendingLevelReveal` if they cross a threshold).
- Send a real-time notification (`metadata.action = "NEW_TROPHY_REVEAL"`).
- Write an entry to `AuditLog`.

### Undo an Award (Within 24 Hours)
- **Method:** `POST`
- **Endpoint:** `/api/v1/trophy-room/admin/award/:awardId/undo`
- **Auth:** Required (`ADMIN` / `SUPER_ADMIN`)
- **Body (Optional):**
```json
{
  "reason": "Scanned wrong player"
}
```
Reverses the trophy and deducts the awarded coins. Fails if more than 24 hours have passed.

### Auto-Award League Trophies (Stats-Based)
- **Method:** `POST`
- **Endpoint:** `/api/v1/trophy-room/admin/auto-award-league/:leagueId`
- **Auth:** Required (`ADMIN` / `SUPER_ADMIN`)
Automatically awards `league` (League Champions from `PointTable`), `boot` (Golden Boot from `PlayerStats`), and `glove` (Golden Glove from `PlayerStats`) with `source: "stats"`.

### Player: New Trophy Reveal Handling
Listen for notification payloads (via Socket.IO `notification` event or notifications list) where:
```json
{
  "metadata": {
    "action": "NEW_TROPHY_REVEAL",
    "awardId": "676...",
    "trophyKey": "tournament",
    "trophyName": "Tournament Winners",
    "metal": "gold",
    "eventName": "ENG Winter Cup",
    "coins": 40000
  }
}
```
When received, show the full-screen **New Trophy Reveal** animation with `"View Trophy Room"` and `"Share"` buttons.

---

## 4. Safeguarding: Parental Consent (Stories & Highlights)

Before an admin can approve a player's story or highlight, parental consent must be enabled.

### A. Get Consent Status
- **Method:** `GET`
- **Endpoint:** `/api/v1/safeguarding/consent/:playerId` (or `/api/v1/safeguarding/consent` for self)
- **Auth:** Required (Self, Parent of child, or Admin)

#### Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Parental consent status retrieved successfully",
  "data": {
    "playerId": "674abc...",
    "playerName": "Alex Turner",
    "consentStories": true,
    "consentHighlights": true,
    "consentedAt": "2026-12-05T06:30:00.000Z",
    "consentedBy": "674parent..."
  }
}
```

### B. Update Parental Consent (Settings)
- **Method:** `PATCH`
- **Endpoint:** `/api/v1/safeguarding/consent/:playerId`
- **Auth:** Required (Parent of the child or Admin only)
- **Body:**
```json
{
  "consentStories": true,
  "consentHighlights": true
}
```
Updates the consent flags, timestamps `consentedAt`, and records an `AuditLog` entry.
