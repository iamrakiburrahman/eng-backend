# Mobile App Integration Guide: Coach / Manager Live Transfer Market Listing

Coaches (`role: "MANAGER"`) can now add and remove **their own team's players only** on the Live Transfer Market.
If a coach tries to list or manage a player from another team, the server strictly rejects it with `403 Forbidden`.

All endpoints require `Authorization: Bearer <accessToken>` (Coach/Manager token).

---

## 1. Fetch Coach's Own Team Players (with Market Status)

Use this endpoint to display the coach's squad and show which players are already listed (`isListedOnMarket: true`) vs available to list.

- **Method:** `GET`
- **Endpoint:** `/api/v1/live-transfer/my-team-players`
- **Query Params (Optional):**
  - `searchTerm` (string): Filter squad by player name
- **Auth:** Required (`MANAGER`, `ADMIN`, `SUPER_ADMIN`)

### Example Response (`200 OK`):
```json
{
  "success": true,
  "message": "Team players for transfer market retrieved",
  "data": [
    {
      "_id": "674...",
      "firstName": "Alex",
      "lastName": "Turner",
      "profile": "/images/...",
      "position": "MID",
      "jerseyNumber": "10",
      "ageGroup": "u13",
      "engCoine": 520000,
      "marketValue": 5200000,
      "starLevel": 2,
      "selectTeam": {
        "_id": "6a6...",
        "teamName": "Performance Plus Academy u13",
        "shortName": "PPA",
        "teamLogo": "/images/..."
      },
      "isListedOnMarket": true,
      "listing": {
        "_id": "6b1...",
        "status": "ACTIVE",
        "preferredPositions": ["MID"],
        "notes": "Open to u13 academy loans/transfers",
        "listedAt": "2026-12-09T05:00:00.000Z"
      }
    }
  ]
}
```

---

## 2. Add Own Player to Live Transfer Market

- **Method:** `POST`
- **Endpoint:** `/api/v1/live-transfer/join`
- **Auth:** Required (`MANAGER`)
- **Body:**
```json
{
  "playerId": "674...",
  "preferredPositions": ["MID", "FWD"],
  "notes": "Available for transfer"
}
```
*(Note: `playerId` is **required** for `MANAGER` role. `preferredPositions` and `notes` are optional.)*

### Server Checks:
- Verifies `playerId` belongs to a team managed by this coach (`ManagerTeam`).
- Prevents duplicate active listings (`409 Conflict`).
- Automatically notifies the player and parent.

---

## 3. Remove Own Player from Live Transfer Market

- **Method:** `POST`
- **Endpoint:** `/api/v1/live-transfer/leave`
- **Auth:** Required (`MANAGER`)
- **Body:**
```json
{
  "playerId": "674..."
}
```
*(Note: Blocked if a transfer has already been approved by both player and manager and is awaiting final Admin approval.)*

---

## 4. Check Single Player Listing Status

- **Method:** `GET`
- **Endpoint:** `/api/v1/live-transfer/my-listing?playerId=<playerId>`
- **Auth:** Required (`MANAGER`)

---

## App UI Flow for Coach Role:
1. In the **Coach / Manager** view of the Transfer Market screen, add an **"Add My Player"** / **"Manage My Squad Listings"** button (only visible when `user.role === "MANAGER"`).
2. Open a bottom-sheet / screen calling `GET /api/v1/live-transfer/my-team-players`.
3. For each player:
   - If `isListedOnMarket === false`, show **"List on Market"** button → optionally enter `preferredPositions` & `notes` → call `POST /api/v1/live-transfer/join` with `{ playerId }`.
   - If `isListedOnMarket === true`, show **"Listed"** badge and **"Remove"** button → call `POST /api/v1/live-transfer/leave` with `{ playerId }`.
4. Refresh the squad list and the Live Transfer Market list after success.
