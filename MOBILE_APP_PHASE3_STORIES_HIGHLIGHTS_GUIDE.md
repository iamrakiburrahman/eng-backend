# Mobile App Integration Guide: Phase 3 (24h Stories, Parent Highlights & Admin Approval Queue)

This document covers the newly implemented backend APIs for **Phase 3**:
1. **24-Hour Stories** (upload with overlays, homepage story row ordering, watched tracking)
2. **Parent-Uploaded Highlights** (3-column profile grid, permanent until removed)
3. **Reactions & Reporting** (4 emoji reactions, no comments/DMs, report to admins)
4. **Admin Approval Queue** (admin-only approve/decline/undo, blocked without parental consent)

All endpoints require `Authorization: Bearer <accessToken>` (nothing is public; members-only per UK ICO Children's Code).
All uploaded photos & videos have EXIF/GPS location metadata stripped automatically on the server.

---

## 1. Stories (24-Hour, Instagram-Style)

### A. Upload a Story
- **Method:** `POST`
- **Endpoint:** `/api/v1/media/stories`
- **Auth:** Required
- **Content-Type:** `multipart/form-data`
- **Form Fields:**
  - `file` (file): Photo or Video (max 30 seconds)
  - `durationSeconds` (optional number): `5` for photo, up to `30` for video
  - `playerId` (optional string): Child player ID if uploaded by parent
  - `overlays` (optional JSON string): e.g. `{"text":"Matchday!","stickers":["trophy"],"addPlayerCard":true}`

> Newly uploaded stories enter `status: "pending"` in the Admin Approval Queue. Once approved, `expiresAt` is set to **24 hours** from approval.

### B. Homepage Story Row Feed
- **Method:** `GET`
- **Endpoint:** `/api/v1/media/stories/feed`
- **Auth:** Required

#### Ordering Returned by Server:
1. Unwatched accounts first; watched accounts (`hasUnwatched: false`) move to the end.
2. Within each group: **ENG Official** first → **Viewer's own team** → **Others** (newest first).

#### Example Response (`200 OK`):
```json
{
  "success": true,
  "statusCode": 200,
  "message": "Stories feed retrieved successfully",
  "data": {
    "accounts": [
      {
        "accountId": "674...",
        "name": "ENG Official",
        "profile": "/images/...",
        "isOfficial": true,
        "isOwnTeam": false,
        "teamName": "",
        "starLevel": 5,
        "hasUnwatched": true,
        "stories": [
          {
            "_id": "677...",
            "mediaType": "photo",
            "url": "https://d3pjzcl7g4mmqb.cloudfront.net/stories/...",
            "durationSeconds": 5,
            "overlays": { "text": "Cup Final Day", "addPlayerCard": false },
            "reactionCounts": { "fire": 4, "clap": 2, "star": 1, "love": 5 },
            "myReaction": null,
            "watched": false,
            "createdAt": "2026-12-05T06:00:00.000Z",
            "expiresAt": "2026-12-06T06:00:00.000Z"
          }
        ]
      }
    ]
  }
}
```

#### UI Mapping Notes:
- First circle in the row is always `"Your story"` (user's photo + gold `+` badge) opening the upload screen.
- Render `accounts` next:
  - `hasUnwatched === true` → gold gradient ring + bold name.
  - `hasUnwatched === false` → thin grey ring + grey name.

### C. Mark Story as Viewed
Call when the viewer opens/finishes a story item:
- **Method:** `POST`
- **Endpoint:** `/api/v1/media/stories/:mediaId/view`
- **Auth:** Required

---

## 2. Highlights (Parent Uploads)

### A. Upload Highlight (Parent-Only)
- **Method:** `POST`
- **Endpoint:** `/api/v1/media/highlights`
- **Auth:** Required (Parent of `playerId`, or Admin)
- **Content-Type:** `multipart/form-data`
- **Form Fields:**
  - `file` (video file)
  - `playerId` (required string): Child's user ID
  - `title` (required string): Highlight title
  - `category` (required): `"Match"`, `"Skills"`, or `"Training"`
  - `parentConsentConfirmed` (required boolean/string): Must be `true` (`"I'm this player's parent or guardian, and anyone else in the video is OK with it being shared."`)
  - `durationSeconds` (optional number)

### B. Get Player Highlights (Profile 3-Column Grid)
- **Method:** `GET`
- **Endpoint:** `/api/v1/media/highlights/player/:playerId`
- **Auth:** Required (Members-only)

Returns approved highlights (permanent until deleted by parent or admin), including `title`, `category`, `durationSeconds`, `uploadedByName`, `reactionCounts`, and `myReaction`.

---

## 3. Reactions, Reporting & Deletion

*(No comments and no DMs are supported.)*

### A. React to Story or Highlight
- **Method:** `POST`
- **Endpoint:** `/api/v1/media/:mediaId/react`
- **Body:** `{ "emojiKey": "fire" }` (`"fire"` | `"clap"` | `"star"` | `"love"`)
- Calling again with the same `emojiKey` toggles it off; calling with a different key switches the reaction.

### B. Report Story or Highlight
- **Method:** `POST`
- **Endpoint:** `/api/v1/media/:mediaId/report`
- **Body:** `{ "reason": "Inappropriate content" }`
- Immediately notifies admins and writes an `AuditLog` entry.

### C. Delete Story or Highlight
- **Method:** `DELETE`
- **Endpoint:** `/api/v1/media/:mediaId`
- Parents can remove any of their child's content at any time; Admins can also remove any content.

---

## 4. Admin Approval Queue (Admin / SuperAdmin Only)

Coaches cannot approve content.

- **List Queue:** `GET /api/v1/media/admin/queue?status=pending&kind=story`
  - Each item includes `hasParentalConsent` and `canApprove`. **Disable the Approve button in UI when `canApprove === false`.**
- **Approve:** `POST /api/v1/media/admin/:mediaId/approve`
  - Blocked (`400`) if parental consent (`consentStories` / `consentHighlights`) is not granted.
- **Decline:** `POST /api/v1/media/admin/:mediaId/decline` (`{ "reason": "..." }`)
- **Undo Decision:** `POST /api/v1/media/admin/:mediaId/undo` (reverts back to `pending`)
- **View Reports:** `GET /api/v1/media/admin/reports?status=open`
