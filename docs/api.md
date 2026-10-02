# REST API

Base path `/api/`. JSON only (`Content-Type: application/json`). Field names are snake_case;
timestamps are UTC ISO-8601 ending in `Z`. **Every path ends with a slash.** Unknown `/api/`
paths return a JSON 404.

Authenticated endpoints expect `Authorization: Bearer <access token>`.

## Error envelope

Every error has the same shape. Clients branch on `code` (stable) and translate it; `message`
is English fallback text.

```json
{
  "error": {
    "code": "validation_error",
    "message": "Invalid input.",
    "fields": {
      "email": [{ "code": "email_taken", "message": "An account with this email already exists." }]
    }
  }
}
```

- Validation errors: `code: "validation_error"` with per-field errors. A single form-level
  problem is returned as its own code instead (e.g. `invalid_token`).
- Throttled (429): `code: "throttled"`, `retry_after` seconds, plus a `Retry-After` header.
- Other codes: `not_authenticated`, `authentication_failed`, `permission_denied`, `not_found`,
  `method_not_allowed`, `parse_error`, `unsupported_media_type`.

### Codes used by auth and profiles

| Code | Where | Meaning |
| --- | --- | --- |
| `invalid_credentials` | login (401) | wrong identifier or password, or disabled account (one generic answer) |
| `email_taken`, `username_taken` | register | already used (case-insensitive) |
| `invalid_username`, `username_reserved` | register | 3–20 of `A–Z a–z 0–9 _`; reserved names refused |
| `password_too_short`, `password_too_common`, `password_entirely_numeric`, `password_too_similar` | register, reset | Django password validators |
| `display_name_blank`, `display_name_too_long` | register, profile | 1–30 characters after trimming |
| `invalid_avatar` | profile | not one of `/api/profiles/avatars/` |
| `token_expired`, `token_invalid`, `token_revoked`, `user_inactive` | any authenticated call (401), refresh | see token lifecycle |
| `invalid_token` | password reset confirm | link invalid, expired or already used |

## Auth — `/api/auth/`

All are public (no access token needed) and rate limited per client IP.

| Method & path | Body | Success | Rate limit (default) |
| --- | --- | --- | --- |
| `POST register/` | `email`, `username`, `password`, `display_name?` | 201 `{user, tokens}` (signed in) | 20/hour |
| `POST login/` | `identifier` (email or username), `password` | 200 `{user, tokens}` | 10/min |
| `POST refresh/` | `refresh` | 200 `{tokens}` (rotated pair) | 60/min |
| `POST logout/` | `refresh` | 204 (session revoked; unknown tokens ignored) | 60/min |
| `POST password-reset/` | `email` | 202 always (no account enumeration) | 5/hour |
| `POST password-reset/confirm/` | `uid`, `token`, `new_password` | 204 (all sessions revoked) | 5/hour |

`tokens`:

```json
{
  "access": "<JWT>",
  "access_expires_at": "2026-10-02T12:15:00Z",
  "access_expires_in": 900,
  "refresh": "<opaque>",
  "refresh_expires_at": "2026-11-01T12:00:00Z",
  "token_type": "Bearer"
}
```

## Profiles — `/api/profiles/`

| Method & path | Auth | Body | Response |
| --- | --- | --- | --- |
| `GET me/` | yes | — | `Me` |
| `PATCH me/` | yes | `display_name?`, `avatar?` | `Me` (username and email are not editable here) |
| `GET avatars/` | no | — | `[{key, emoji, color}]` |

`Me`:

```json
{
  "id": "9c1f…",
  "username": "nazanin",
  "email": "nazanin@example.com",
  "display_name": "Nazanin",
  "avatar": { "key": "fox", "emoji": "🦊", "color": "#F97316" },
  "date_joined": "2026-10-02T12:00:00.123456Z"
}
```

## Catalog — categories, discovery, quizzes

Public, read-only, no access token needed (`/api/categories/`, `/api/discover/` and the list
ignore an `Authorization` header, so a stale token never breaks browsing). Questions and answers
are **never** part of these responses; they reach clients only through gameplay (Phase 3+).

| Method & path | Response |
| --- | --- |
| `GET categories/` | `[Category]` — active categories that have at least one listed quiz |
| `GET discover/` | `{featured, party, trending, new: [QuizCard], categories: [Category]}` |
| `GET quizzes/` | paginated `QuizCard`s (search, filters, ordering — below) |
| `GET quizzes/<slug>/` | `QuizDetail` |

**Visibility.** Listed = `published` + `public` + active category. `unlisted` quizzes open by
their link (slug) but never appear in lists. `private`, `draft` and `archived` quizzes are visible
to their author only (send the access token); everyone else gets `404 not_found`, so their
existence is not revealed.

**Discover sections** (up to 10 each): `featured` (newest first), `party` (social modes:
this or that, would you rather, most likely to, who knows me, couple match), `trending` (only
quizzes that were actually played — empty until people play), `new`.

**`GET quizzes/` query parameters** (all optional; invalid values → 400 `validation_error`
with the field in `fields`):

| Param | Values |
| --- | --- |
| `q` | ≤ 100 chars; every word (max 5) must appear in the title, description or category name (case-insensitive) |
| `category` | category slug |
| `mode` | `classic_quiz`, `true_false`, `this_or_that`, `would_you_rather`, `most_likely_to`, `who_knows_me`, `couple_match` |
| `language` | content language, e.g. `en` |
| `ordering` | `trending` (default: plays, likes, newest, title), `popular` (likes, plays, newest, title), `new` (newest, title) |
| `page`, `page_size` | page number (out of range → 404), page size 20 by default, max 50 |

Paginated responses: `{"count": 15, "next": "<url>|null", "previous": "<url>|null", "results": […]}`.
Search is rate limited per client: `THROTTLE_CATALOG_SEARCH`, default 120/min.

`Category`:

```json
{ "slug": "geography", "name": "Geography", "emoji": "🌍", "color": "#0EA5E9",
  "description": "Countries, capitals and the world map.", "quiz_count": 1 }
```

`QuizCard` (`author` is null for official Hangster content; `cover` falls back to the category's
emoji and color; counters are real — a new quiz has `play_count: 0`):

```json
{
  "id": "6aa1b963-…", "slug": "world-capitals", "title": "World Capitals",
  "game_mode": "classic_quiz", "language": "en",
  "category": { "slug": "geography", "name": "Geography", "emoji": "🌍", "color": "#0EA5E9" },
  "cover": { "emoji": "🗺️", "color": "#0EA5E9", "image_url": "" },
  "question_count": 10, "play_count": 0, "is_official": true, "author": null
}
```

`QuizDetail` = `QuizCard` plus:

```json
{
  "description": "From Ottawa to Canberra: …", "like_count": 0,
  "estimated_duration_seconds": 200,
  "is_social": false, "is_solo_playable": true, "min_players": 1,
  "status": "published", "visibility": "public", "is_owner": false,
  "published_at": "2026-10-02T20:41:07.512345Z"
}
```

`estimated_duration_seconds` is the sum of the question time limits; `is_social`,
`is_solo_playable` and `min_players` come from the game mode registry
([game-engine.md](game-engine.md#game-mode-registry)).

## Token lifecycle

```
login/register ──▶ access (JWT, 15 min) + refresh (opaque, 30 days, single use)
      │
      ├─ API call with access ──▶ 401 token_expired ──▶ POST refresh/ ──▶ new pair; old refresh revoked ("rotated")
      │                                                       │
      │                       old refresh presented again ────┘──▶ 401 token_revoked + WHOLE session revoked ("reuse_detected")
      ├─ POST logout/ ──▶ session revoked ("logout")
      └─ password reset ──▶ every session of the user revoked ("password_changed")
```

- Access tokens are HS256 JWTs (`iss=hangster`, `sub`=user id, `sid`=session id, `typ=access`)
  signed with `JWT_SIGNING_KEY` (separate from `DJANGO_SECRET_KEY`). They are not revocable
  and therefore short-lived.
- Refresh tokens are random strings; the database stores only their SHA-256 hash. Each sign-in
  starts a token *family* (one device/session). Admins can revoke sessions in Django admin.
- Clients must refresh **single-flight** (one request even if several calls get 401 at once),
  otherwise a legitimate second refresh looks like reuse and signs the device out.
- Lifetimes: `JWT_ACCESS_TOKEN_LIFETIME_SECONDS` (default 900), `JWT_REFRESH_TOKEN_LIFETIME_DAYS`
  (default 30, sliding: each refresh extends it).

## Health (not DRF)

`GET /api/health/` and `GET /api/health/live/` — see [architecture.md](architecture.md#health-checks).
