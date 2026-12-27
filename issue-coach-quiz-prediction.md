# Coach (`MANAGER`) cannot submit quizzes or score predictions

**Reported:** 2026-12-27 · **Server:** local backend `http://10.10.13.4:5005` · **Priority:** fix before the app release

## Summary

A signed-in coach can vote for Player of the Week, but quiz and score prediction submissions are rejected:

> Only registered players (or parents on behalf of their child player) can participate.

`issues/MOBILE_APP_STAFF_CONSENT_AND_COACH_FEATURES_GUIDE.md` says all three features already allow `MANAGER` through `ROLE_GROUPS.All`.

## Steps to reproduce

Sign in as a coach (role `MANAGER`, profile `APPROVED`), then:

### 1. Quiz

`POST /api/v1/quiz/6b30d55c1c62f09749fb6482/submit` ("ENG Football Rules Quiz (Coach Test 1)")

```json
{
  "timeTakenSeconds": 30,
  "answers": [
    { "questionIndex": 0, "selectedOptionIndex": 2 },
    { "questionIndex": 1, "selectedOptionIndex": 3 }
  ]
}
```

### 2. Score prediction

`POST /api/v1/score-prediction/6b30d55c1c62f09749fb6488/predict` ("Weekend Score Prediction (Coach Test)")

```json
{
  "predictions": [
    { "match": "<match id from /score-prediction/active>", "homeScore": 1, "awayScore": 0 }
  ]
}
```

The bodies above show the shape the app sends; times and scores are example values. A coach sends no `profileId`, because they take part as themselves.

## Expected

Both submissions are accepted, and the result and any points are recorded against the coach's own account.

## Actual

Both are rejected with the message above. The HTTP status code was not captured.

## What works

`POST /api/v1/player-voting/:id/vote` accepted the same coach's vote.

## Likely cause (not confirmed, backend code not checked)

The role guard may allow `MANAGER` while the quiz and score prediction services also require a registered player profile. Both places need checking.

## Please also check

1. **Points:** a coach has no player wallet. Decide where quiz and prediction points go.
2. **`my-attempts` and `my-predictions`:** they should return the coach's own records after the fix.
3. **Staff stories:** the app now lets staff (`REFEREE`, `MANAGER`, `ADMIN`, `SUPER_ADMIN`) add stories without a parent consent check. The admin approval queue must return `hasParentalConsent: true` for them, or the app will not allow approval. No staff story was uploaded during testing.
4. **Referees:** the app keeps quizzes and predictions locked for `REFEREE`, as the guide only opens them to coaches. Confirm that is intended.
