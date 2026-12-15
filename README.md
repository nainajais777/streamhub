# StreamHub API (in progress)

A backend API for a hybrid video/live-streaming/creator-monetization platform,
built as a hands-on project to work through real authentication architecture,
database constraint design, and payment-gateway integration.

This is a learning-focused project: the sections below distinguish what is
actually implemented and tested from what is designed in the schema but not
yet built.

## Tech stack

- **Node.js / Express** — REST API
- **TypeScript**
- **PostgreSQL** via **Drizzle ORM** (schema-as-code, type-safe queries)
- **Better Auth** — session-based authentication (database-backed sessions, not
  JWT, chosen specifically so platform bans/suspensions can revoke access
  immediately rather than waiting for a token to expire)
- **Razorpay** — payment gateway integration (order creation + webhook-based
  confirmation)
- **BullMQ + Redis** — background queue for video transcoding, with **ffmpeg**
- **Docker Compose** — local Postgres and Redis (Redis currently backs the
  BullMQ video-transcoding queue; caching and real-time features are not yet built)

## What's implemented and tested

- **Auth** — signup/login via Better Auth, database-backed sessions,
  cookie-based session verification on every protected route. Suspended users
  are rejected (`403`) by the auth middleware.
- **Authorization** — two-layer model:
  - `role` (`user` / `admin`) on the `users` table for platform-operations access
  - "Is this user a creator?" is answered by the *existence* of a row in
    `creator_profiles`, not a role value. This is deliberate: being a creator
    is a capability, not an access-control tier.
- **Videos** — cursor-paginated public listing (`GET /api/videos`), single-video
  fetch (`GET /api/videos/:id`), and creator-only video record creation
  (`POST /api/videos`) with `creatorId` always taken from the authenticated
  session, never trusted from the request body.
- **Video upload & transcoding** — creator-only, ownership-checked file upload
  (`POST /api/videos/:id/upload`) via multer. Transcoding runs asynchronously
  via a BullMQ worker backed by Redis, invoking `ffmpeg` to re-encode the
  upload; `status` flips from `processing` to `ready` once the background job
  completes. Storage is currently local disk; swapping to S3/R2 would change
  only the upload/worker file paths, not the queue architecture. Multi-resolution
  HLS output (for adaptive streaming) is not yet built. The worker currently
  produces a single re-encoded file per video.
- **Categories & tags** — admin-only category creation
  (`POST /api/admin/categories`) and a public category list
  (`GET /api/categories`). Creators can tag their own videos
  (`POST /api/videos/:id/tags`, max 5 per video, normalized to lowercase),
  using `ON CONFLICT DO NOTHING` inside a transaction so concurrent tagging
  cannot create duplicates.
- **Follows** — creator-only follow targets (`POST /api/follows`), public
  followers list, ownership-checked private following list, and
  race-condition-safe duplicate handling (returns `409`, backed by a real
  Postgres `UNIQUE` constraint rather than an application-level check alone).
- **Subscriptions** — creation with duplicate protection via a database-level
  unique constraint (`subscriber_id`, `creator_id`).
- **Payments (Razorpay)** — order creation (`POST /api/subscriptions/checkout`),
  a `pending_checkouts` tracking table reconciling checkout attempts to
  subscriber/creator pairs, and a webhook handler
  (`POST /api/webhooks/razorpay`) verifying HMAC-SHA256 signatures against
  the raw request body before trusting any payload. On a verified event,
  subscription creation, payment recording, and the creator's earnings
  update all happen inside a single database transaction, so a partial
  failure can never leave the data inconsistent. Idempotency
  (`payments.gateway_event_id` unique) and duplicate-safe processing
  (missing/already-processed orders return `404`, never a false success)
  are both handled.
- **Live streams** — creator-only stream creation (`POST /api/livestreams`)
  and ending (`PATCH /api/livestreams/:id/end`), with a Postgres partial
  unique index physically preventing a creator from having two simultaneous
  live streams, and an ownership check ensuring only the stream's own
  creator can end it. `live_streams.peakViewerCount` remains at its default (0):
  populating it requires real-time viewer tracking via Redis, which depends on
  the WebSocket/chat feature (not yet built).
- **Comments** — public listing per video (`GET /api/comments?videoId=`),
  authenticated creation, and soft-delete with ownership checks (deleted
  comments are hidden from listings but remain in the database for
  moderation history, not permanently purged).
- **Reactions** — one reaction per user per target (video or live stream),
  enforced via two separate database-level unique constraints rather than
  one combined constraint, since Postgres treats `NULL` as never equal
  to another `NULL` in uniqueness checks. Reacting again replaces the
  existing reaction (upsert via `ON CONFLICT DO UPDATE`) instead of
  creating a duplicate.
- **Moderation** — any logged-in user can report another user
  (`POST /api/reports`). Admins (checked by `requireAdmin`) can list and
  review reports (`GET /api/admin/reports`, `PATCH /api/admin/reports/:id`)
  and ban or unban users (`POST /api/admin/bans`,
  `PATCH /api/admin/bans/:id/lift`). A ban runs in a single transaction: it
  inserts the ban, sets `users.is_suspended`, and deletes all of the user's
  sessions, so access ends immediately. A partial unique index allows only one
  active ban per user, and lifting a ban keeps the history row.

## Designed but not yet implemented

The schema also includes `chat_messages`, with a documented design, but there
are no API routes for it yet. Real-time chat (Socket.io) and multi-resolution
HLS output are also not built.

## Notable design decisions

- **`follows`/`subscriptions` uniqueness is enforced at the database level**,
  not just in application code. This closes a real double-submit race condition
  that a server-side "check then insert" alone can't fully prevent.
- **Money is never trusted from the client.** Session-derived IDs
  (`creatorId`, `payerId`, etc.) are always taken from the authenticated
  session, never from request body fields, to prevent identity-forgery
  attacks.
- **Idempotency for payment webhooks** — `payments.gateway_event_id` is
  unique, so a retried webhook delivery (a documented, expected behavior of
  payment gateways) can never create a duplicate charge.
- **The webhook handler bypasses Express's default JSON body parser** for
  this one route, since signature verification requires the exact raw
  request bytes. A re-serialized copy of the same JSON is not guaranteed
  to be byte-identical.

## Tests
Automated integration tests (Vitest) currently cover admin access control
(`401` for anonymous, `403` for a normal user, `200` for an admin) and the
public categories listing. All other features were verified manually with
`curl` against a local database.

To run them, start the dev server (`npm run dev`), then `npm test`. The tests hit
the running API and expect the local dev accounts used in `tests/admin.test.ts`
to exist.

## Setup

Requires Node.js, Docker, and `ffmpeg` on your PATH (for transcoding).

```bash
git clone https://github.com/nainajais777/streamhub.git
cd streamhub
npm install
```
Create a `.env` file in the project root with these variables (use your own values):

```
DATABASE_URL=
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
RAZORPAY_WEBHOOK_SECRET=
BETTER_AUTH_URL=
BETTER_AUTH_SECRET=
```

Then:

```bash
git clone https://github.com/nainajais777/streamhub.git
cd streamhub
npm install
docker compose up -d          # Postgres + Redis
npx drizzle-kit migrate       # apply schema
npm run dev                   # API on http://localhost:4000
npm run worker                # in a second terminal: video transcoding worker
```
## Author

Built by [Naina Jaiswal](https://github.com/nainajais777) as a hands-on
backend project.