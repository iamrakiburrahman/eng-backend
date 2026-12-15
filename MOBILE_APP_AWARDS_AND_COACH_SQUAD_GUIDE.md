# Mobile App Integration Guide: Dynamic Awards & Coach Squad Actions

This guide covers the two latest updates for the mobile app:
1. **Dynamic Awards / Trophy Types (Created from Admin Dashboard)**
2. **Coach Squad Players Modal: View Player Profile & Add to Transfer Market**

All endpoints require `Authorization: Bearer <accessToken>`.

---

## 1. Dynamic Awards & Trophy Room

Admins can now create, edit, and deactivate custom Trophy/Award types from the **Trophies & Awards** page in the Admin Dashboard.
Because of this, **do not hardcode** the list of 6 trophy types in the mobile app.

### A. Fetch Active Award Types
- **Method:** `GET`
- **Endpoint:** `/api/v1/trophy-room/types`
- **Auth:** Required

#### Example Response (`200 OK`):
```json
{
  "success": true,
  "message": "Trophy types retrieved successfully",
  "data": [
    {
      "_id": "678...",
      "key": "league",
      "name": "League Champions",
      "metal": "gold",
      "category": "title",
      "iconKey": "league",
      "howEarned": "Automatically from league results, or awarded by an admin",
      "defaultCoins": 50000,
      "isActive": true
    },
    {
      "_id": "679...",
      "key": "most_improved_player",
      "name": "Most Improved Player",
      "metal": "gold",
      "category": "award",
      "iconKey": "star",
      "howEarned": "Awarded by an admin (QR scan)",
      "defaultCoins": 25000,
      "isActive": true
    }
  ]
}
```

### B. Player Trophy Room Response
`GET /api/v1/trophy-room/my-trophies` and `GET /api/v1/trophy-room/player/:playerId` now automatically include all active custom awards, each with `iconKey` (`"league" | "tournament" | "medal" | "star" | "boot" | "glove"`).

### App UI Notes:
1. **Icon Rendering:** Map `trophy.iconKey` (with fallback to `trophy.key` or `"star"`) to your 6 SVG trophy icons so any new custom award created in the dashboard renders cleanly!
2. **Admin QR Award Flow:** When an Admin opens the **Award a Trophy** screen in the app, fetch the trophy type picker dynamically from `GET /api/v1/trophy-room/types` so newly added dashboard awards appear immediately.

---

## 2. Coach Squad Players Modal: View Profile & Add to Transfer Market

In the Coach's **Squad Players** popup (`Coach Player Info` modal), coaches should be able to:
1. **View Player Profile**
2. **Add / Remove their own player on the Live Transfer Market**

### A. Squad Players Data
Both endpoints include `isLiveTransferListed` / `isListedOnMarket`:
- `GET /api/v1/team-dashboard/:teamId` → `data.players[]` includes `userId` (`_id`), `firstName`, `lastName`, `profile`, `position`, `jerseyNumber`, and `isLiveTransferListed` (`boolean`).
- `GET /api/v1/live-transfer/my-team-players` → returns the coach's squad with `isListedOnMarket` and `listing`.

### B. Button 1: "View Player Profile"
- Tapping **View Profile** navigates to the Player Profile screen using `player._id` (calls `GET /api/v1/user/player-details/:userId`).

### C. Button 2: "Add to Transfer Market" / "Remove from Transfer Market"
*(Only show when logged-in user is the Coach/`MANAGER` of that team)*

- **Add Player to Transfer Market:**
  - **Method:** `POST`
  - **Endpoint:** `/api/v1/live-transfer/join`
  - **Body:**
    ```json
    {
      "playerId": "<player._id>",
      "preferredPositions": ["MID"],
      "notes": "Available for transfer"
    }
    ```
- **Remove Player from Transfer Market:**
  - **Method:** `POST`
  - **Endpoint:** `/api/v1/live-transfer/leave`
  - **Body:**
    ```json
    {
      "playerId": "<player._id>"
    }
    ```

> **Security:** The backend verifies via `ManagerTeam` that `playerId` belongs to the coach's own team. Attempting to list another club's player returns `403 Forbidden`.
