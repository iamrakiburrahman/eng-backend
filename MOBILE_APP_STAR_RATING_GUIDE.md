# Mobile App Integration Guide: Dynamic Star Ratings

## Overview

Player Star Rating thresholds (1-Star to 5-Star based on ENG Coins) are no longer hardcoded. Admins can now update these thresholds anytime from the **Star Ratings** section in the Admin Dashboard.

The mobile app must fetch the active thresholds from the backend API and dynamically calculate both:
1. The player's current star rating (1 to 5 stars).
2. The range labels shown in the **Star Ratings** modal/bottom-sheet (including highlighting the `"YOU ARE HERE"` tier).

---

## 1. Backend API Endpoint

- **Method:** `GET`
- **Endpoint:** `/api/v1/star-rating`
- **Authentication:** Not required (public configuration endpoint)

### Example Response (`200 OK`)

```json
{
  "success": true,
  "statusCode": 200,
  "message": "Star rating configuration retrieved successfully",
  "data": {
    "twoStarMin": 500000,
    "threeStarMin": 1500000,
    "fourStarMin": 2000000,
    "fiveStarMin": 3000000,
    "levels": [
      {
        "star": 1,
        "label": "1-Star Player",
        "minCoins": 0,
        "maxCoins": 499999,
        "displayRange": "Under 500,000"
      },
      {
        "star": 2,
        "label": "2-Star Player",
        "minCoins": 500000,
        "maxCoins": 1499999,
        "displayRange": "500,000 - 1,499,999"
      },
      {
        "star": 3,
        "label": "3-Star Player",
        "minCoins": 1500000,
        "maxCoins": 1999999,
        "displayRange": "1,500,000 - 1,999,999"
      },
      {
        "star": 4,
        "label": "4-Star Player",
        "minCoins": 2000000,
        "maxCoins": 2999999,
        "displayRange": "2,000,000 - 2,999,999"
      },
      {
        "star": 5,
        "label": "5-Star Player",
        "minCoins": 3000000,
        "maxCoins": null,
        "displayRange": "3,000,000+"
      }
    ],
    "updatedAt": "2026-12-01T10:30:00.000Z"
  }
}
```

---

## 2. Step-by-Step Implementation in Mobile App

### Step 1: Create Model Classes

Parse `data` from `GET /api/v1/star-rating`:
- `twoStarMin` (`int`)
- `threeStarMin` (`int`)
- `fourStarMin` (`int`)
- `fiveStarMin` (`int`)
- `levels` (`List<StarLevel>`):
  - `star` (`int`: 1 to 5)
  - `label` (`String`, e.g., `"1-Star Player"`)
  - `minCoins` (`int`)
  - `maxCoins` (`int?`, `null` for 5-Star)
  - `displayRange` (`String`, ready to render directly in UI)

### Step 2: Fetch Configuration

- Call `GET /api/v1/star-rating` on app startup (or before opening the Star Ratings bottom-sheet / player profile) and store it in state/provider.
- Optionally re-fetch when the user opens the **Star Ratings** modal so any recent dashboard edits appear immediately.
- **Fallback:** Only if the network request fails and no cached data exists, fall back to the default values (`twoStarMin: 500000`, `threeStarMin: 1500000`, `fourStarMin: 2000000`, `fiveStarMin: 3000000`).

### Step 3: Calculate Player's Current Star Rating

Use the fetched thresholds (`twoStarMin`, `threeStarMin`, `fourStarMin`, `fiveStarMin`) against the player's current ENG Coins (`engCoine` / `coins`):

#### Dart / Flutter Example

```dart
int calculatePlayerStar(int engCoins, StarRatingConfig config) {
  final coins = engCoins < 0 ? 0 : engCoins;
  if (coins >= config.fiveStarMin) return 5;
  if (coins >= config.fourStarMin) return 4;
  if (coins >= config.threeStarMin) return 3;
  if (coins >= config.twoStarMin) return 2;
  return 1;
}
```

#### TypeScript / React Native Example

```ts
export function calculatePlayerStar(
  engCoins: number,
  config: {
    twoStarMin: number;
    threeStarMin: number;
    fourStarMin: number;
    fiveStarMin: number;
  }
): number {
  const coins = Math.max(0, Number(engCoins) || 0);
  if (coins >= config.fiveStarMin) return 5;
  if (coins >= config.fourStarMin) return 4;
  if (coins >= config.threeStarMin) return 3;
  if (coins >= config.twoStarMin) return 2;
  return 1;
}
```

### Step 4: Update the "Star Ratings" UI Modal

1. Remove all hardcoded coin range strings (e.g., `"Under 500,000"`, `"500,000 - 999,999"`, `"1,000,000 - 1,499,999"`, `"1,500,000 - 1,999,999"`, `"2,000,000+"`).
2. Render the 5 rows dynamically by iterating over `config.levels` (from `star: 1` to `star: 5`).
3. For each level row:
   - Render `level.star` filled stars (out of 5).
   - Title: `level.label` (e.g., `"3-Star Player"`).
   - Right-side range text: `level.displayRange` (e.g., `"1,500,000 - 1,999,999"`).
   - Highlight border and show `"YOU ARE HERE"` when `level.star == currentPlayerStar`.

---

## 3. Verification Checklist for App Developer

- [ ] App fetches `GET /api/v1/star-rating` without errors.
- [ ] Hardcoded star thresholds are completely removed from UI and star calculation logic.
- [ ] Changing any threshold in the Admin Dashboard (e.g., setting 3-Star to `1,600,000`) immediately reflects in the app's Star Ratings modal after refresh.
- [ ] `"YOU ARE HERE"` badge and filled star icons on the player's profile match the calculated star tier for their current `engCoine` balance.
