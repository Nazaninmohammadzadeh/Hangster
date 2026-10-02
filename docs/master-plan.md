# Social Quiz & Party Game Platform — Master Implementation Plan

> **Source:** the product owner's master plan, recorded on 2026-10-02 as the
> reference specification for Hangster. Decisions that refine or deviate from
> it are recorded in [`decisions.md`](decisions.md). Phase status lives in the
> root [`README.md`](../README.md) and [`manual-test-checklist.md`](manual-test-checklist.md).

You are the senior full-stack engineer responsible for building this product from scratch.
Do not treat this as a toy demo or a simple UI prototype.
Build it as a real, maintainable, production-oriented social quiz and party-game platform with:

- React Native / Expo mobile application
- Web application for host/display/discovery/creator functionality
- Django backend
- PostgreSQL database
- Redis
- WebSocket-based real-time multiplayer game system

The product concept is: a worldwide social quiz and party-game platform inspired by the strengths
of Kahoot and Quizizz, but broader and more social.

Users should be able to:

- play quizzes alone
- play live games with friends
- create private rooms
- join using a short room code
- play different party/social game formats
- discover public quizzes
- create their own quizzes
- share quizzes
- maintain profiles
- earn XP/achievements
- eventually use AI to create quizzes

The product must NOT feel like a clone of Kahoot. The core positioning is:

> "One platform for quizzes, party games, friend quizzes, couple quizzes, and social games."

The long-term product should feel like a social game platform rather than an educational quiz application.

---

## 1. Important development rules

Follow these rules throughout the entire project.

### 1.1 Do not build everything at once

Implement the project in clearly separated phases. Do not create dozens of screens and mock APIs first.
Build one complete vertical slice at a time:

Backend → API → realtime → mobile UI → web UI if needed → automated tests → manual device testing →
bug fixing → only then continue.

### 1.2 Manual testing is mandatory

Automated tests are not enough. After every meaningful feature, provide a manual test checklist and
DO NOT consider the feature complete until it has been tested manually.

For example — FEATURE: Live multiplayer quiz

Device A:

1. Log in
2. Create game
3. Select Classic Quiz
4. Start room
5. Record room code

Device B:

1. Open app
2. Join room
3. Enter code
4. Enter nickname

Device C:

1. Join same room

Host:

1. Start game

Verify:

- all players see lobby
- player list is synchronized
- question appears on all clients
- timer behaves correctly
- answers are received
- answer is locked after deadline
- scores are synchronized
- leaderboard updates
- next question begins
- final results appear

Do not replace these tests with "unit tests passed".

### 1.3 Stop at manual test gates

After each major milestone:

1. Run automated tests.
2. Start required local services.
3. Build/run the application.
4. Give exact manual testing instructions.
5. Stop and let the feature be manually tested.
6. If issues are reported, fix them before proceeding.
7. Record the result in the project documentation.

Do NOT continue implementing unrelated features while a critical manual test gate is failing.

### 1.4 Never fake functionality

Do not hide missing backend functionality behind:

- hardcoded arrays
- fake API responses
- static leaderboard data
- fake room synchronization
- fake login success
- local-only game state

Mock data is allowed only for:

- initial UI development
- seed content
- automated tests

Once a backend feature exists, the real app must use the backend.

### 1.5 Do not over-engineer

Use a modular monolith initially. Do NOT create: microservices, Kubernetes, event-sourcing, Kafka,
complex distributed architecture.

The initial architecture should be: Mobile + Web + Django API/WebSocket backend + PostgreSQL + Redis.
This is enough. The architecture must still be clean enough to scale later.

### 1.6 Check current official documentation before installing libraries

Do not blindly use old tutorials or hardcoded package versions. Before initializing the project:

- check current Expo documentation
- check current React Native/Expo compatibility
- check current Django stable release
- check current Django Channels compatibility
- check current Next.js setup
- use package versions compatible with each other

Prefer official documentation. Never downgrade packages merely to match an outdated tutorial unless
absolutely necessary.

## 2. Product vision

The application should feel like: **Netflix of social quizzes + party games**.

The user opens the app and thinks "What should we play?" — not "What educational quiz should I solve?"
The platform should support several categories of experiences.

## 3. Game categories

### 3.1 Knowledge quizzes

Examples: General Knowledge, Geography, History, Science, Movies, Music, Sports, Gaming, Anime,
Technology, Food, Animals, Language, Pop Culture.

Game formats: Multiple Choice, True / False, Timed Trivia, Image Question, Guess the Country,
Guess the Movie, Guess the Logo.

### 3.2 Social games

**This or That** — e.g. "Beach or mountains?" Two choices. Everyone answers. Display percentage
distribution. No correct answer.

**Would You Rather** — e.g. "Would you rather travel the world but never live in one place for more
than a month, or live in your dream country but never travel again?" Everyone answers. Show group
distribution.

**Most Likely To** — e.g. "Who is most likely to become famous?" Players vote for another player.
Display vote distribution.

**Who Knows Me Better?** — One player becomes the target. e.g. "What would Nazanin choose?"
A: Pizza, B: Sushi, C: Burger, D: Tacos. Target answers privately. Other players guess. Correct
guesses receive points.

**Couple Match** — Two players are paired. Both answer privately. e.g. "What is our ideal vacation?"
Player A: Beach, Player B: Beach → MATCH ✅. The goal is to compare answers and calculate a
compatibility/match score. This is a social game, not a psychological diagnosis.

**True / False** — Simple fast multiplayer format.

### 3.3 Future party modes

Architect the system so additional modes can be added without rewriting the entire multiplayer
engine. Future formats can include: Never Have I Ever, Who Said It?, Guess the Person, Guess the
Movie, Wrong Answers Only, Finish the Sentence, Impostor-style social deduction, Ranking questions,
Image guessing, Sound guessing, Rapid Fire, Open Text, Prediction questions, Custom friend quizzes.

Do not implement all of these in the first milestone. Create a game-mode abstraction that allows
new modes to be added cleanly.

## 4. MVP scope

The first fully playable release should contain:

**Authentication** — Sign up, Login, Logout, Profile, Username/display name, Avatar, Password reset
foundation. Social sign-in can be added later.

**Main navigation** — Mobile bottom navigation: Home, Discover, Create, Games, Profile.
Do not overcrowd the first version.

**Home** — Show: Create Game, Join Game, Featured quizzes, Trending games, Recently played,
Categories, Friends activity, Continue playing / recent history.

**Join Game** — User enters a 6-digit room code, then nickname, avatar, join. Joining must be
extremely fast. A player should be able to join a game without going through a complicated
onboarding process. Guest players may initially be supported. If guest mode is implemented:

- guest receives a secure temporary player token
- guest is tied to the game session
- guest cannot modify another user's data
- authenticated account can be added later

## 5. Live multiplayer architecture

This is the most important technical part of the project. Use HTTP REST API + WebSockets.

REST should handle: authentication, creating quizzes, reading quiz metadata, creating games, joining
games, history, profiles, discovery, CRUD operations.

WebSockets should handle live gameplay: player joined, player left, lobby state changed, game
started, question started, answer submitted, question ended, scores updated, leaderboard updated,
game finished, reconnect synchronization.

Use Django Channels for WebSockets and Redis for the production channel layer.

## 6. Server-authoritative game engine

Never trust the client for scoring or timing. The backend is authoritative. For each game session,
maintain a state machine. Example states:

`LOBBY`, `COUNTDOWN`, `QUESTION_ACTIVE`, `QUESTION_ENDED`, `LEADERBOARD`, `FINISHED`

Potential lifecycle: LOBBY → COUNTDOWN → QUESTION_ACTIVE → QUESTION_ENDED → LEADERBOARD →
QUESTION_ACTIVE → ... → FINISHED

The frontend displays the state. The frontend does NOT decide whether a question is finished.
The backend does.

## 7. Timer design

Do NOT rely on `setTimeout()` as the source of truth. Each question should have something
equivalent to `started_at` and `ends_at`. The server determines whether an answer arrived before
the deadline. Clients render a countdown based on server time.

This prevents: different timers across devices, cheating, slow-device issues, inconsistent results.

Example: `question.started` contains `question_id`, `started_at`, `ends_at`. Clients calculate:
`remaining = ends_at - current_server_adjusted_time`. When an answer arrives, the backend validates
`current_time <= ends_at`. If not, reject the answer.

## 8. Answer validation

All scoring must happen server-side. For multiple choice — Client: submit answer. Backend:

- verify player belongs to game
- verify game is active
- verify current question
- verify player has not already answered
- verify answer arrived before deadline
- save answer
- calculate points
- broadcast answer status / results when appropriate

Never let mobile clients calculate their own scores and send them to the server.

## 9. Reconnect logic

A player may: lose Wi-Fi, switch network, background the app, close and reopen the app, temporarily
lose connection. Therefore WebSocket reconnect must be implemented.

On reconnect the client sends: game session ID, player token. The server returns the authoritative
current state. For example:

- LOBBY → player sees lobby
- QUESTION_ACTIVE → player receives current question and correct remaining time
- QUESTION_ENDED → player receives results
- FINISHED → player receives final results

A player should not remain permanently stuck after a temporary connection failure.

## 10. Game room rules

Room: 6-digit numeric code; unique among active sessions; expires after game completion / timeout;
configurable max players. Initial limit: 2–20 players. Design backend so the limit can be increased
later.

Host: creates game, chooses mode, chooses quiz, starts game.
Players: join, answer, view results.

Host disconnection behavior must be defined. Initial behavior: attempt host reconnection; if host
does not return within a defined timeout, allow host transfer or end session cleanly. Choose the
simpler reliable implementation first.

## 11. Game mode abstraction

Do not create six completely unrelated gameplay implementations. Create a common game-mode
architecture, something conceptually similar to:

```
GameMode
  - validate_configuration()
  - initialize_game()
  - start_question()
  - validate_answer()
  - calculate_score()
  - finish_question()
  - produce_results()
```

Then implementations: `ClassicQuizMode`, `ThisOrThatMode`, `WouldYouRatherMode`,
`MostLikelyToMode`, `WhoKnowsMeMode`, `CoupleMatchMode`.

Each mode can define: question structure, participant behavior, answer behavior, scoring rules,
results representation. This makes future game modes much easier to add.

## 12. Game types

Use a clear enum / registry rather than arbitrary strings scattered across the codebase. Examples:
`CLASSIC_QUIZ`, `THIS_OR_THAT`, `WOULD_YOU_RATHER`, `MOST_LIKELY_TO`, `WHO_KNOWS_ME`,
`COUPLE_MATCH`, `TRUE_FALSE`.

The frontend should render each mode according to a structured configuration received from the
backend.

## 13. Database design

Use PostgreSQL. Use UUID primary keys where appropriate. Important models should include
timestamps. Suggested initial entities:

User, Profile, Friendship, Category, Quiz, QuizQuestion, QuestionOption, QuizPack, GameSession,
GamePlayer, GameQuestion, PlayerAnswer, GameResult, Favorite, QuizPlay, Achievement,
UserAchievement, Report, Notification.

Potential future: Subscription, Purchase, AIJob, GeneratedQuestionSet.

## 14. Quiz model

A Quiz should contain approximately: id, author, title, description, cover_image, category,
language, game_mode, visibility, status, question_count, play_count, like_count, created_at,
updated_at.

Visibility: `PUBLIC`, `PRIVATE`, `UNLISTED`. Status: `DRAFT`, `PUBLISHED`, `ARCHIVED`.
Only published quizzes should appear publicly.

## 15. Question model

A Question should support different question types, e.g. `MULTIPLE_CHOICE`, `TRUE_FALSE`,
`THIS_OR_THAT`, `WOULD_YOU_RATHER`, `MOST_LIKELY_TO`, `OPEN_TEXT`, `PLAYER_SELECTION`.

Do not create separate databases for every question type. Use a structured configuration/data field
where appropriate, while keeping important searchable fields relational. Conceptual structure:

- question: id, quiz_id, type, text, image, explanation, time_limit, points, order, config
- options: id, question_id, text, image, order, is_correct

For social questions without a correct answer, `is_correct` may be null.

## 16. Friendship system

Implement a simple friendship model. States: `PENDING`, `ACCEPTED`, `REJECTED`, `BLOCKED`.
Features: send request, accept, reject, remove friend, block.

Do not build private messaging yet. A messaging system would significantly expand moderation and
backend complexity.

## 17. Profile

Profile should show: avatar, username, display name, XP, games played, quizzes created,
achievements, recent public activity, favorite categories. Privacy controls should exist at least at
a basic level.

## 18. Discovery

Public quiz discovery should include: Featured, Trending, New, Popular, Categories, Search.
Sorting signals can include: plays, likes, completion rate, recent activity.

Do NOT initially implement a sophisticated recommendation engine. Start with deterministic ranking.
Later add recommendation logic.

## 19. User-generated content

This is a major long-term feature. Users should be able to create "My Friends Quiz", "My Couple
Quiz", "My Travel Quiz", "Movie Night", etc.

Quiz creation flow: Create → choose game mode → title → category → questions → options → optional
images → preview → save draft → publish.

Publishing must validate: title, minimum question count, valid options, correct answers when
required, supported question types, valid time limits.

## 20. Quiz sharing

Every public/unlisted quiz should have a shareable identifier, conceptually `/quiz/{slug-or-id}`.
Allow native mobile share. The goal is that users can send a quiz to WhatsApp, Discord, Instagram,
friends.

Do not depend on deep linking in the first milestone if it creates unnecessary complexity. Create
the architecture so deep links can be added later.

## 21. Web application

Use Next.js. The web app has three important purposes:

### 21.1 Host screen

A laptop / browser / TV-friendly interface. Example large screen: "GAME NIGHT — Room Code: 483921 —
Question: 'Which city would you rather visit?' A: Paris, B: Tokyo". The host/display screen should
NOT show private player answers before the answer period ends.

### 21.2 Join page

A simple browser page can also allow a user to join a game: Enter code → nickname → join. This is
useful for users who do not yet have the mobile app.

### 21.3 Discovery / SEO

Public quizzes should have web pages, e.g. "50 Fun Couple Questions", "20 Geography Quiz
Questions". The public page shows: title, description, category, creator, number of questions,
play button. "Play" can redirect to the mobile app if installed, or the web game otherwise.
Implement proper metadata and SEO for public pages.

## 22. Web host mode

Host page should be optimized for laptop, desktop, TV browser. Do not design it like a mobile page
stretched across the screen. Large typography. Large question card. Visible timer. Player count.
Leaderboard. Question progress.

Use keyboard controls where useful, e.g. SPACE = start, ENTER = next, ESC = exit/confirm.
Do not depend solely on keyboard controls.

## 23. Mobile UI

Use React Native + Expo. Use Expo Router for navigation. Create a consistent design system:
spacing, typography, radius, shadows, cards, buttons, modal styles, colors, icon sizes.

The design should feel: modern, playful, social, premium, simple. Do NOT copy Kahoot branding.
Do NOT use an excessive number of colors.

Use animations where they improve gameplay: answer selection, score increase, correct/incorrect
feedback, leaderboard movement, countdown, game transitions. But prioritize reliability over flashy
animation.

## 24. Mobile state management

Use a clear separation:

- Server data: TanStack Query or equivalent
- Local UI state: Zustand or simple React state where sufficient

Do not duplicate the same server state into multiple stores unnecessarily. Realtime game state
should have a dedicated game session state layer.

## 25. Mobile storage

Use secure storage for: authentication credentials/tokens, guest player tokens where appropriate.
Use local storage only for: onboarding state, harmless preferences, temporary UI state.
Never put secrets in plain AsyncStorage.

## 26. Authentication

Recommended architecture: Django authentication + JWT access/refresh tokens.
Mobile: secure token storage. Web: prefer secure HTTP-only cookie strategy where appropriate.

The backend must enforce authorization. Never trust the client to determine: ownership,
permissions, admin status, quiz visibility, game host permissions.

## 27. Security

Implement: HTTPS in production, secure password hashing, JWT expiration, refresh token rotation
where appropriate, CORS configuration, CSRF protection where relevant, rate limiting for sensitive
endpoints, input validation, ownership checks, WebSocket authorization, room code validation,
anti-duplicate answer submission, server-authoritative scoring.

Never expose database credentials, secret keys, AI API keys, JWT secrets, storage credentials to the
mobile application.

## 28. Moderation

Because this platform supports user-generated questions, moderation is required. Build a basic
reporting system. Users can report: quiz, question, user. Report reasons: inappropriate content,
harassment, spam, misleading content, other.

Create Django admin support for reports. Admins should be able to: view report, disable quiz, hide
quiz, suspend user, restore content. Do not build an enormous moderation platform initially.

## 29. Django admin

Use Django Admin heavily for operational management. Admin should support: users, profiles,
categories, quizzes, questions, reports, game sessions, achievements. Admin is an internal tool, not
a customer-facing interface.

## 30. API design

Use Django REST Framework. Keep API endpoints structured, conceptually:

```
/api/auth/...
/api/users/...
/api/profiles/...
/api/friends/...
/api/quizzes/...
/api/questions/...
/api/categories/...
/api/games/...
/api/discover/...
/api/reports/...
```

Do not put all logic inside views. Use appropriate service/domain modules, e.g. views, serializers,
services, repositories/query helpers where justified, models, permissions, tests. Avoid creating
repositories purely for abstraction if Django ORM querysets/services are already sufficient.

## 31. Realtime events

Define a stable event protocol. Example events:

`player.joined`, `player.left`, `lobby.updated`, `game.countdown`, `question.started`,
`answer.submitted`, `answer.locked`, `question.ended`, `results.ready`, `leaderboard.updated`,
`game.finished`, `game.error`, `game.state_sync`.

Every event should have a clear payload schema. Document event payloads. Do not randomly invent
event names in different parts of the code.

## 32. Realtime error handling

The client must gracefully handle: disconnected socket, duplicate event, out-of-order event, expired
game, invalid answer, host disconnected, server error. Use event IDs / sequence numbers where useful.
The client should be able to ignore duplicate events safely.

## 33. Backend testing

Use pytest / pytest-django or Django's testing framework consistently. Test: Authentication,
Permissions, Quiz CRUD, Question validation, Room creation, Room joining, Player limits, Game
transitions, Answer validation, Score calculation, Time limits, Duplicate answers, Reconnect, Host
permissions, Friendship rules, Public/private quiz visibility, Reports.

For WebSockets, use Django Channels' testing tools. Test server-side game logic without a real
mobile app first. Then perform real-device manual testing.

## 34. Mobile automated testing

Use React Native Testing Library for important component behavior. Test: rendering, input,
navigation, button interactions, loading/error states, quiz answer selection, leaderboard rendering.
Do not try to simulate every real-time multiplayer scenario purely through component tests.
Real-device tests are required.

## 35. Web automated testing

Use Playwright for important flows. Test: landing page, quiz page, host page, join game, create
quiz, responsive layout where needed.

## 36. Mobile build strategy

Do NOT use Expo Go as the main testing environment for the entire project. Use Expo Go only for the
earliest UI/prototyping work when the project's dependencies are compatible. Once native
functionality/dependencies matter, the source of truth becomes a development build.

- Development build → day-to-day feature development
- Preview build → realistic QA / manual testing
- Production build → store/release

Use EAS Build for installable builds and internal distribution. Suggested profiles:
`development` (developmentClient = true, distribution = internal), `preview`
(distribution = internal), `production` (store distribution). Keep the exact configuration
compatible with the current Expo/EAS documentation.

## 37. Development build workflow

1. Run backend locally.
2. Run Redis/PostgreSQL locally.
3. Start Expo development server.
4. Install development build on physical Android device.
5. Run application through the development build.
6. Make JS/TS changes.
7. Reload quickly during development.
8. When native dependencies/configuration change: rebuild the development client.

Use the physical device early. Do not wait until the end to test on a phone.

## 38. Expo Go policy

Expo Go is acceptable only as a convenience for early UI work if everything used is supported. It is
NOT the release-validation environment. Never mark a feature as production-ready because it works in
Expo Go. Real QA should happen on: Android physical device, Android emulator where useful, iOS
simulator where available, real iPhone before release if possible, EAS preview build.

## 39. EAS preview build workflow

At every major milestone: build `preview` and install the resulting build on the physical Android
device. This build should behave like a release-style application: no Metro dependency, installed
app, real backend, real WebSocket, real storage, real navigation. Use this for regression testing.
Internal distribution can be used to share preview builds with testers.

## 40. EAS Update

Once the application is stable enough, use EAS Update for JavaScript-only updates where appropriate.
Native dependency/configuration changes require a new native build. Do not use OTA updates to hide
native build requirements.

## 41. Production build

Android: production AAB for Google Play. iOS: production build distributed through App Store /
TestFlight as appropriate. Do not use development builds in the production release flow.

## 42. Local development infrastructure

Use Docker Compose for PostgreSQL and Redis. Mobile and web can run on the host machine initially.
Do not containerize everything unnecessarily during early development.

## 43. Environment variables

Create `.env.example`. Never commit real secrets. Examples: `DATABASE_URL`, `REDIS_URL`,
`DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, `API_BASE_URL`,
`WS_BASE_URL`, storage configuration if later required. For mobile: `EXPO_PUBLIC_API_URL`.
Do not put secret credentials into `EXPO_PUBLIC_*` variables.

## 44. Project structure

Prefer a clear monorepo or organized root structure, e.g.:

```
/apps
  /mobile
  /web
/backend
  /config
  /apps
    /accounts
    /quizzes
    /games
    /social
    /reports
/docs
/docker-compose.yml
```

Potentially `/packages/shared-types`. Do not create shared packages until there is a practical
reason.

## 45. Documentation

Maintain: `README.md`, `docs/architecture.md`, `docs/game-engine.md`, `docs/realtime-protocol.md`,
`docs/testing.md`, `docs/manual-test-checklist.md`, `docs/decisions.md`. Keep documentation updated
as architecture changes. Create an ADR/decision record for important choices.

## 46. Manual test document

Create `docs/manual-test-checklist.md`. Each test should have: ID, Feature, Preconditions, Steps,
Expected result, Actual result, Pass/Fail, Notes. Example IDs:

MT-LOGIN-001 Login · MT-GAME-001 Create room · MT-GAME-002 Join room · MT-GAME-003 Three-player
quiz · MT-GAME-004 Wrong answer · MT-GAME-005 Timeout · MT-GAME-006 Reconnect · MT-GAME-007 Host
leaves · MT-GAME-008 Game finishes · MT-WOR-001 Would You Rather · MT-TOO-001 This or That ·
MT-MOST-001 Most Likely To · MT-WKM-001 Who Knows Me Better · MT-COUPLE-001 Couple Match ·
MT-CREATE-001 Create quiz · MT-DISCOVER-001 Discover public quiz

## 47. Test devices

At minimum, development should be tested on: (1) Android physical phone, (2) Android emulator.
Before public release: (3) iPhone physical device if available, (4) iOS simulator where useful.
Do not only test Android emulator. Physical-device behavior matters for: networking, keyboards, app
backgrounding, permissions, performance, WebSockets, animations, deep links, push notifications
later.

## 48. Multi-device testing

For every multiplayer feature, test at least: Device A: Host, Device B: Player, Device C: Second
Player. Best: A: Host laptop/web, B: Android phone, C: Second Android phone. This is especially
important for: room join, real-time updates, scoring, timers, reconnect, leaderboard.

## 49. Network testing

Do not only test on perfect Wi-Fi. Test: Wi-Fi, mobile data, switching from Wi-Fi to mobile data,
temporarily disconnecting internet, reconnecting, backgrounding app during a game. Expected
behavior must be documented.

## 50. Performance

For MVP: avoid unnecessary renders, paginate discovery, paginate quiz history, optimize images,
don't preload huge media, avoid enormous WebSocket payloads, do not send the entire game history
every second. For game state, send only necessary data.

## 51. Game payload design

Do not send the entire quiz, entire user profile, or entire game history with every event.
For `question.started` send only: question ID, text, options, image URL if needed, time limit,
server timestamps, question number, total questions, relevant mode configuration.

## 52. Scoring

For classic quiz, base score can depend on correctness and speed. Example conceptual formula:
`correctness × base_points + time_bonus`. Scoring logic must live on the backend. Make scoring
configurable per game mode. Do not hardcode scoring assumptions throughout the frontend.

## 53. Social game results

Not every mode has "correct answers". For This or That, Would You Rather, Most Likely To show: vote
distribution, player distribution, percentages, group statistics. For Who Knows Me Better and
Couple Match show: matches, score, answer comparison. Make result UI mode-specific.

## 54. Game result UX

After every question, provide a satisfying result moment, e.g. "Correct ✅ +820 points", then
Leaderboard (1. Nazanin — 4820, 2. Ali — 4210, 3. Sara — 3890). Do not make the result screen too
slow. The game should maintain momentum.

## 55. Discovery UX

Users should quickly understand: What can I play? What can I create? What is trending? What can I
play with friends? Create strong category cards, e.g. 🎮 Party, ❤️ Couples, 🧠 Trivia, 🎬 Movies,
🌎 Geography, 😂 Funny, 👥 Friends.

## 56. Create UX

"Create" should support: Create from scratch. Later: Create with AI, Create from template, Create
from imported text. Do not implement AI generation as a blocker for the first functioning platform.

## 57. AI architecture — prepare now, implement later

AI should NOT be the foundation of the multiplayer engine. The platform must work without AI.
Later, AI can help users generate content, e.g. "Create a 20-question Marvel quiz.", "Create a funny
quiz for my friends.", "Create a couple quiz.", "Create a geography quiz for beginners."

Architect AI as a replaceable provider layer, conceptually `AIProvider → generate_questions()`.
Possible implementations later: cloud provider, local model, another cloud provider. Do not hardcode
OpenAI/Gemini/etc. directly throughout the application.

## 58. Important AI cost architecture

AI question generation should normally be a content-generation operation, not something every player
triggers while playing. Generated quiz: AI → validate → human/user preview → save → play many times.
This prevents the entire multiplayer system from depending on live AI calls.

## 59. Analytics

Create an analytics abstraction. Track later: `app_opened`, `quiz_started`, `quiz_completed`,
`game_created`, `game_joined`, `question_answered`, `quiz_created`, `quiz_shared`, `friend_added`.
Do not spend excessive time building analytics dashboards during MVP. Keep analytics implementation
modular.

## 60. Error handling

Every network request needs: loading, success, empty, error, retry. Do not leave blank screens.
For realtime: disconnected banner, reconnecting indicator, retry, state resynchronization.

## 61. Accessibility

Implement basic accessibility: screen-reader labels, adequate touch target sizes, readable text,
don't rely only on color, clear selected state, reduced animation consideration where practical.
This is especially important for answer buttons.

## 62. Internationalization

Because this is worldwide, architect for i18n from the beginning. Start with English. Do not
hardcode user-facing strings throughout the code. Use translation keys. Potential future languages:
Turkish, Spanish, Portuguese, German, French, Arabic, etc. Quiz content itself can support language
metadata.

## 63. Time and date

Do not assume one timezone. Store backend timestamps in UTC. Convert to local timezone in clients
where required. Never use device local time as the authoritative game timer.

## 64. Image storage

For quiz images: use object storage; store URLs/references in PostgreSQL; do not store large image
binaries directly in PostgreSQL. Initially, quiz images can be optional. Do not make image upload
block the first multiplayer milestone.

## 65. Notifications

Later add: friend request, game invitation, quiz shared with you, achievement, new content. Do not
implement push notifications before the core game loop is stable.

## 66. Monetization

Do NOT make payments part of the first MVP. The product must first prove: people create games,
people join games, people replay games, people share quizzes, people create UGC. Later monetization
can include: premium templates, advanced creator tools, premium packs, subscription, advanced
customization. The architecture should not prevent adding billing later.

## 67. MVP user flow

Install app → Create account OR continue as guest → Home → Create Game → Choose Classic Quiz →
Choose a quiz → Create Room → Receive 6-digit code → Second device joins → Third device joins →
Host starts game → Question 1 → Answers → Results → Leaderboard → Question 2 → ... → Final
leaderboard → Game history.

This path must work completely before expanding aggressively.

## 68. Phase plan

**PHASE 0 — Project foundation.** Build: repository, Expo mobile, Next.js web, Django backend,
PostgreSQL, Redis, Docker Compose, environment configuration, linting, formatting, tests, Git
configuration, documentation. Manual test: backend starts, database connects, Redis connects,
mobile starts, web starts, health endpoint works, mobile can call backend, web can call backend.
DO NOT move on until foundation works.

**PHASE 1 — Auth + profile.** Implement: registration, login, logout, token refresh, profile,
username, avatar placeholder, secure mobile credential storage. Automated tests. Manual tests on
physical Android device. Test: create account, login, logout, wrong password, session persistence,
token expiration/refresh.

**PHASE 2 — Quiz data + discovery.** Implement: categories, quizzes, questions, options, seed
dataset, public/private/unlisted, discovery, quiz detail, search, basic filtering. Add enough seed
content to make the application feel real. Do not show empty categories. Seed multiple categories
and game modes. Manual test: open home, browse categories, open quiz, search, start quiz.

**PHASE 3 — Solo classic quiz.** Before multiplayer, implement a complete solo quiz. Flow: choose
quiz → question → answer → result → final score. Backend must record result/history. Manual device
test. This becomes the foundation for the multiplayer scoring logic.

**PHASE 4 — Room + realtime foundation.** Implement: create game, join game, room code, lobby,
WebSocket connection, player presence, start game, basic state synchronization, reconnect. Test with
3 devices. This is a CRITICAL manual test gate. Do not add more game modes until this is reliable.

**PHASE 5 — Classic live quiz.** Implement: question lifecycle, server timer, answer submission,
validation, scoring, results, leaderboard, final screen. Test: host web + 2–3 mobile devices. Test:
normal answers, wrong answers, timeout, duplicate tap, late answer, disconnect, reconnect, app
background, host disconnect. This phase must be very stable.

**PHASE 6 — This or That.** Implement social voting. No correct answer. Display: percentages, player
count, result animation. Manual multiplayer test.

**PHASE 7 — Would You Rather.** Implement same framework but different content structure. Test:
question, two choices, synchronized answer, vote distribution, result. Manual multiplayer test.

**PHASE 8 — Most Likely To.** Implement: player selection, vote submission, vote validation,
anonymous vote handling where desired, result distribution. Manual test with 3+ players.

**PHASE 9 — Who Knows Me Better.** Implement: select target player, target answer, other players
predict, compare, score correct predictions, show answer breakdown. Manual test.

**PHASE 10 — Couple Match.** Implement: pair players, assign same questions, private answers,
compare answers, match score, result page. Manual multiplayer test with 2+ pairs if possible.

**PHASE 11 — Social features.** Implement: friends, friend requests, profile, favorites, game
history, achievements, XP, basic leaderboard. Manual testing.

**PHASE 12 — User generated quizzes.** Implement: create quiz, edit quiz, reorder questions,
question editing, options, correct answer, time limit, draft, publish, private/public, preview.
Manual test from a physical phone.

**PHASE 13 — Sharing + discovery.** Implement: share quiz, share game, public quiz page, web quiz
detail page, basic SEO, join links where practical. Test from an external device/browser.

**PHASE 14 — Web host experience.** Build a polished large-screen host mode. Test: desktop browser,
laptop, Chrome, Firefox, Safari where available. Connect web host + mobile players and play a
complete game.

**PHASE 15 — Moderation.** Implement: reports, moderation state, admin controls, quiz hiding, user
suspension, basic abuse protection. Test through Django Admin.

**PHASE 16 — AI quiz creator.** Only after the platform works without AI. Implement AI provider
abstraction. Pipeline: User prompt → AI generation → schema validation → duplicate/sanity
validation → user preview → edit → publish. AI should not bypass validation.

## 69. Test gates

Do not say "Phase complete" merely because code compiles. A phase is complete only when:

1. code implemented
2. lint passes
3. automated tests pass
4. backend tests pass
5. build succeeds
6. application launches
7. manual test completed
8. known bugs documented
9. documentation updated

## 70. Required checklist after each phase

At the end of every phase, report exactly:

- **Changed** — Files/features changed.
- **Automated tests** — Commands run and results.
- **Manual test** — Exact steps.
- **Expected result** — What should happen.
- **Result** — PASS / FAIL / BLOCKED
- **Known issues** — Any known bugs.
- **Next phase** — What will be implemented next.

Do not provide vague statements like "Everything looks good."

## 71. Git workflow

Make small logical commits, e.g. `feat(auth): add registration`, `feat(quizzes): add quiz model`,
`feat(games): add room creation`, `feat(realtime): add websocket lobby`,
`feat(game): add classic scoring`, `fix(realtime): resync player after reconnect`.
Do not make one enormous commit containing the entire application.

## 72. Debugging rule

When a bug occurs: (1) reproduce, (2) identify layer, (3) inspect logs, (4) fix root cause, (5) add
regression test when practical, (6) manually reproduce again, (7) only then continue.
Do not patch symptoms with arbitrary delays/timeouts. Especially never "solve" realtime bugs by
adding random sleep values.

## 73. Important realtime principles

Never use: client-side scoring as authority, client clock as authority, polling every second for
game state, giant state payloads, duplicated game engines in mobile and web.
The backend owns the game state. Mobile and web are clients.

## 74. Design principle

The app should always minimize friction. Joining a friend's game should be:
Open app → Join → Code → Name → Done. Not: Open app → Register → Verify email → Fill profile → Find
friend → Search game → etc. Accounts can unlock more features, but party gameplay should be fast.

## 75. First version of the home screen

Conceptually: "Hey, Nazanin 👋 — What do you want to play?" [Create Game] [Join Game]. Trending:
Couple Quiz ❤️, Most Likely To 😂, General Knowledge 🧠, This or That 🤔, Movie Quiz 🎬.
Categories. Friends. Recent Games. Do not copy this exact visual layout blindly. Use it as product
direction.

## 76. Important product principle

The application should not feel like "Kahoot but with a different logo." It should feel like "A
social game hub where quiz night, couple games, friend games, trivia, and custom quizzes all live
together."

## 77. Final architecture target

```
                ┌──────────────────┐
                │   Next.js Web    │
                │ Host / Discover  │
                └────────┬─────────┘
                         │ HTTPS / WS
┌──────────────────┐     │
│ React Native App │─────┤
│ Expo             │     │
│ Players / Social │     │
└──────────────────┘     ▼
              ┌──────────────────────┐
              │        Django        │
              │ REST API             │
              │ Game Engine          │
              │ Authentication       │
              │ Quiz Services        │
              │ Social Services      │
              │ Moderation           │
              │ WebSocket / Channels │
              └──────────┬───────────┘
                ┌────────┴────────┐
                ▼                 ▼
         ┌─────────────┐   ┌──────────────┐
         │ PostgreSQL  │   │    Redis     │
         │ Persistent  │   │   Realtime   │
         │ data        │   │ channel layer│
         └─────────────┘   └──────────────┘

Later:
              ┌─────────────────┐
              │ AI Provider     │
              │ abstraction     │
              └────────┬────────┘
         Cloud AI / Local AI / Other
                       ▼
                Quiz generation
```

## 78. Starting instruction

Before writing significant code:

1. Inspect the repository.
2. Report whether it is empty or existing.
3. Check installed versions of Node, npm/pnpm, Python, Docker, Expo CLI / EAS CLI if present.
4. Determine the package manager.
5. Check current stable compatible versions from official documentation.
6. Propose the exact initial folder structure.
7. Initialize the project.
8. Start Phase 0 only.

Do not implement later phases prematurely. After Phase 0: run automated checks, run the
application, give the manual test checklist, stop at the manual test gate.

The highest priority is NOT the number of features. The priority is:

1. reliable multiplayer core
2. excellent user experience
3. clean architecture
4. fast joining
5. fun game loop
6. easy quiz creation
7. expandable game-mode system

Build the foundation correctly so that adding future game modes is straightforward. Do not optimize
prematurely for millions of users. Build a real MVP that can actually be installed, tested on
physical phones, played by multiple people simultaneously, and expanded into a serious global social
quiz platform.
