# ENG Sports: Backend issues left in the statistics update

Date: 26 December 2026. Tested on the local backend, `http://10.10.13.4:5005/api/v1`, with read-only requests and in the app.

The app is ready for everything in [issue-frontend.md](../issues/issue-frontend.md). **Fix issues 1 and 2 and deploy the backend before the app is released.** The app already says that goals and assists count league matches only, which is not true yet.

| # | Issue | Priority |
|---|---|---|
| 1 | Friendlies are still counted when no league is selected | **High** |
| 2 | Player endpoints return 0 assists and 0 Player of the Day | **High** |
| 3 | `/point-table/league/:leagueId` does not exist | Medium |
| 4 | One manual table row does not add up | Low |

Example used below: player `6a892f93532fd5cc4bed39c9`, league WLPL Sunday u8 (`6a63b2ad5548bda44f6ca751`). This player has 10 finished matches: 9 league and 1 friendly.

---

## 1. Friendlies are still counted when no league is selected

**Endpoints.** `/statistic/top-goal-scorers`, `/statistic/top-assists`, `/statistic/leaderboards`.

**Problem.** Without `leagueId`, the example player's goals and assists equal their lifetime totals.

| Request | Goals | Assists |
|---|---|---|
| With `leagueId` | 31 | 8 |
| Without `leagueId` | **36** | **11** |
| `/player-dashboard/:id` (lifetime) | 36 | 11 |

Players whose total without a filter is higher than all their leagues added together:

| Board | Players affected | Extra |
|---|---|---|
| Goals | 56 of 1,197 | 131 goals |
| Assists | 35 of 1,081 | 66 assists |

No player has a lower total, so no league events are being lost.

**Likely cause.** The example player has goal events stored with the league ID `000000000000000000000000`. They belong to match `6abe19667d174b5a8bcf66d1`, which is `matchType: friendly`, `status: finished`. The `matchType` filter does not seem to be applied when `leagueId` is missing. The other players were counted, but their matches were not checked one by one.

**Required.** Only count events whose match has `matchType: "league"` and is not cancelled, with or without `leagueId`. Apply it to `weekly` and `monthly` too, and check `/statistic/league-summary`, which was not compared.

**Accepted when** the example player has 31 goals and 8 assists without `leagueId`, and no player's total is higher than their leagues added together.

**Please also confirm.** `/statistic/top-clean-sheets` is not in the list of changed endpoints. It has the same difference for 3 of 73 players. The app says that this board includes friendlies. If it should be league only as well, tell the app team so the text can change.

---

## 2. Player endpoints return 0 assists and 0 Player of the Day

**Endpoints.** `GET /user/player-details/:userId` and `GET /player-stats/:playerId/overview`.

**Problem.** Matches and goals are correct. Assists and Player of the Day are not. These are the values the app received for the example player:

| Source | Matches | Goals | Assists | Player of the Day |
|---|---|---|---|---|
| `player-details` → `overallStats` | 10 | 36 | 11 | 2 |
| `player-details` → `leagueStats` | 9 | 31 | **0** (should be 8) | **0** (please check) |
| `overview` → `engRecord`, `scope=overall` | 10 | 36 | **0** (should be 11) | **0** (should be 2) |
| `overview` → `engRecord`, `scope=league` | 9 | 31 | **0** (should be 8) | **0** (please check) |

The overview was requested for season 2026/27, which contains all 10 matches. This was checked for one player, so please test several.

**Likely cause.** `overallStats` is right and the other three are wrong in the same way. They may be calculated from match data that has goals but not assists or awards, instead of the match events that the leaderboards use.

**Required.** Calculate `leagueStats` and `engRecord` from the same match events as the leaderboards. Check `progression.goalsAssists` and `matches[].tags` as well.

**Accepted when** the example player has 8 league assists and 11 overall assists on both endpoints, and `leagueStats.assists` equals `/statistic/top-assists` for players who are in one league.

---

## 3. `/point-table/league/:leagueId` does not exist

**Problem.** `GET /point-table/league/6a63b2ad5548bda44f6ca751` returns 404 with the message `API DOESN'T EXIST`. The route seems not to be registered. `GET /point-table?leagueId=6a63b2ad5548bda44f6ca751` works.

**Effect on the app.** None. The app uses `/point-table?leagueId=`.

**Required.** Register the route, or remove it from the integration notes.

---

## 4. One manual table row does not add up

In WLPL Sunday u8, position 2 (FPF Sunday u8, `isManual: true`) has played 9, but 7 won + 0 drawn + 1 lost = 8.

**Required.** Correct the row, and check on saving that played = won + drawn + lost.

---

## Confirmed working on the local backend

- Players with equal goals or assists share a rank (`9, 9, 9, 9, 13`).
- `page` and `limit` work on `/statistic/top-goal-scorers` and `/statistic/top-assists`.
- League tables count finished league matches only. In 16 of the 17 leagues that have matches, games played equals the number of finished league matches exactly. The exception is issue 4. The three ENG Academy Cup tables are entered by hand and could not be compared.
- `scope=league` filters the form guide, points graph, match list and teams played.

## Not on production yet

On 26 December 2026, `https://api.engsportsevents.co.uk` still had the old behaviour: tied players had different ranks, `page` was ignored, and `leagueStats` and `scope` were missing. The app hides the League / Overall switches until the server sends these fields.
