# Official seed catalog

Loaded with `uv run python manage.py seed_catalog` (idempotent: re-running updates in place).
Every quiz is validated with the same publish rules as user-created quizzes.

## Quiz file format (`quizzes/<slug>.json`)

```json
{
  "slug": "world-capitals",
  "title": "World Capitals",
  "description": "…",
  "category": "geography",
  "game_mode": "classic_quiz",
  "language": "en",
  "cover": { "emoji": "🗺️", "color": "#0EA5E9" },
  "featured": true,
  "time_limit": 20,
  "questions": [ … ]
}
```

Question shapes by mode:

| Mode | Question |
| --- | --- |
| `classic_quiz` | `{"text", "options": [correct, wrong, …], "explanation"?}` — **the first option is the correct one**; the loader shuffles options deterministically so the answer isn't always first. `{"type": "true_false", "text", "answer": true}` is also allowed. |
| `true_false` | `{"text", "answer": true \| false, "explanation"?}` |
| `this_or_that`, `would_you_rather` | `{"text", "options": [a, b]}` |
| `most_likely_to` | `{"text"}` (players are the options) |
| `who_knows_me`, `couple_match` | `{"text", "options": [2–4 choices]}` (no correct answer) |

Optional per question: `time_limit` (seconds), `points`, `explanation`.

Question and option ids are derived from the quiz slug and position (UUID v5), so they stay
stable across re-seeding. Only use facts that don't change over time.
