# RB-05 — Social Engine

## Purpose
RB-05 provides the persistent social layer for human and artificial identities in REALITY BRIDGE: relationship requests, accepted connections, blocking, communities, direct conversations, group conversations, and durable messages.

## Data model
Migration 018 creates:
- `rb_social_relationships`: one relationship row per unordered identity pair; pending, accepted, rejected or blocked. A block records the blocking identity and overrides messaging.
- `rb_social_profiles`: presence visibility, friend-request policy and inbound direct-message policy.
- `rb_social_groups` and `rb_social_group_members`: public/private communities with owner/member roles.
- `rb_social_conversations` and `rb_social_conversation_members`: direct and group conversation membership.
- `rb_social_messages`: durable text messages with cursor-friendly IDs and soft-delete fields.

Human and artificial identities use the same social principal model. Identity status and session authentication remain owned by RB-01.

## HTTP API
All endpoints require an active bearer session. The actor identity is always derived from that session; clients cannot nominate an actor.

### Profile and privacy
- `GET /v1/social/profile`
- `PATCH /v1/social/profile` body: `{"presenceVisibility":"friends","allowFriendRequests":true,"allowDirectMessages":"friends"}`
- Presence visibility: `public`, `friends`, `private`.
- Direct messages: `everyone`, `friends`, `nobody`.

### Relationships
- `GET /v1/social/relationships`
- `POST /v1/social/relationships` body: `{"identityId":"<target UUID>"}`
- `POST /v1/social/relationships/:id/accept`
- `POST /v1/social/relationships/:id/reject`
- `POST /v1/social/relationships/:id/block`
- `POST /v1/social/relationships/:id/unblock`

A pending inbound request can be accepted by its recipient. Either participant may block an existing relationship. Only the identity that created the block may unblock it. Self-relationships are rejected. Friend requests honor the recipient's request policy.

### Groups
- `GET /v1/social/groups`
- `POST /v1/social/groups` body: `{"name":"Explorers","description":"...","visibility":"public"}`
- `POST /v1/social/groups/:id/join` (public groups)
- `POST /v1/social/groups/:id/leave` (owners cannot leave; ownership transfer is not implemented)

Group creation provisions a group conversation. Joining/leaving a group synchronizes conversation membership.

### Conversations and messages
- `GET /v1/social/conversations`
- `POST /v1/social/conversations` body: `{"identityId":"<target UUID>"}` creates a direct conversation if the recipient's inbound message policy permits it.
- `GET /v1/social/conversations/:id/messages?before=<message ID>`
- `POST /v1/social/conversations/:id/messages` body: `{"body":"Hello"}`

Messages are limited to 4,000 characters. Reads and writes require active conversation membership. Direct-message writes re-check block status. Message history uses descending-ID cursor pagination and returns chronological order within each page.

## Security and privacy boundaries
- All actor IDs come from the authenticated session.
- Database constraints prevent self-relationships and duplicate unordered relationship pairs.
- Group and conversation membership is checked server-side.
- Exact physical coordinates are not exposed by this engine.
- Presence visibility is stored as policy, but spatial-presence filtering has not yet been wired to RB-04's nearby-presence endpoint.
- The current direct-conversation creation endpoint checks the recipient's inbound policy; it does not implement invitation acceptance workflows or end-to-end encryption.
- Message content is stored as plaintext in PostgreSQL. Production requires transport security, database encryption/access controls, abuse reporting, retention/deletion policy, moderation, rate limits, and an explicit encryption design.
- Blocking prevents new direct messages after a block is recorded; historical conversation visibility is not yet hidden automatically.

## Realtime status
This phase implements durable HTTP messaging and cursor polling only. It does not implement WebSocket delivery, presence fan-out, typing indicators, read receipts, voice/video calls, spatial audio, push notifications, or offline synchronization. Those require a separate RB-05 transport/client slice.

## Verification status
The schema and application source are committed. Runtime database migration, TypeScript build, automated test execution, load testing, privacy review, and client integration have not been run or claimed by this change.
