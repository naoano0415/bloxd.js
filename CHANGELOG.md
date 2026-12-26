# Changelog

All notable changes to bloxd.js are documented here. The format is based
on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
(pre-1.0: minor versions may break APIs, since the private Bloxd APIs
themselves can change without notice).

## [Unreleased]

### Added

- Export/schematic/publish helpers (static bundle evidence, dry-run by
  default, not live-verified): `bot.exportWorld()` (`//export` chat
  command, confirm-gated), `exportChatCommand()`, `SCHEMATIC_SCHEMAS`,
  `planSchematicRequest()` / `schematicRequest()` /
  `downloadSchematic()` / `saveSchematicToProfile()` /
  `loadSchematicFromProfile()` / `cancelSchematic()` /
  `uploadSchematic()`, `buildUpdateSchematicContents()` /
  `publishSchematic()` (cannot publish without `confirmPublish: true`),
  `PUBLISHING_POLICY_VERSION` (= 1, bundle constant) and
  `CLIENT_SIDE_SCHEMATIC_FIELDS` (the publish form's exact 21 fields).
  `client.publishGame()` now defaults the policy version and re-sends
  all 21 fields.
- `encodeChatPlain()` / `decodeChatPlain()` (string channel = union
  branch, inferred), `chunkTagForIndex()` (captured `"d"`-every-4th
  pattern; `requestChunksAround()` now uses it by default),
  `LOGICAL_SEND_TYPES` / `LOGICAL_SEND_ENCODERS` catalog,
  `COLLAB_PUSH_WS_MAX_LENGTH` (14000), `lobbyDocKey()` /
  `codeBlockDocKey()` / `isValidLobbyCodePath()` (collab file helpers
  validate paths), type-84 rekey tracking (`bot.sendKeyRotationMs`,
  `bot.rekeyCount`, `rekey` event).
- README guide for obtaining a `trafficCode` (exact DevTools steps,
  account-binding, and an honest lifetime note: reuse verified ~17 min
  after minting, 27.5-day client cache, server lifetime unmeasured) and
  step-by-step session import.
- Completed TypeScript declarations: Bot instance fields and event
  overloads, `BotJoinOptions` injection points, `MatchmakeResult`,
  parsed-frame union, code-collab option/result types,
  `msgpack.MsgpackExt`, corrected `avro.decode` return shape.
- `CHANGELOG.md`; package `files` whitelist (research notes and tests
  stay out of the tarball), `sideEffects: false`, `./package.json`
  export.

### Changed

- PROTOCOL.md movement section rewritten with the root cause: the
  movement counter is the cumulative ROOM_DATA recv count
  (11,608/11,608 ticks; type 42 carries the same ack), 12–22-block
  walks accepted before correction/freeze, and the 24 h
  `bannedForCheating` ban as anti-cheat evidence. README movement row
  updated to match. Binary-body transport corrected from protobuf to
  Avro (`{metricsCookies, contents}`).
- `TrafficCodeError` hint now names the correct
  `bloxd-trafficCode_cache` localStorage key everywhere.

### Changed

- Examples import from `'bloxd.js'` instead of a relative path, so they
  run unchanged from the checkout and from a consumer project.
  `examples/guest-bot.mjs` now accepts `BLOXD_SESSION_ID` alongside
  `BLOXD_TRAFFIC_CODE` (the code must belong to the imported account).

## [0.1.0] — unpublished

First packaged version. Everything below was built and verified against
the live game (own guest accounts / own personal worlds only) before
packaging; see PROTOCOL.md for the reverse-engineered protocol and the
verification status of each piece.

### Added

- **Guest sessions in pure Node** (zero runtime dependencies, no
  browser): generate a guest token, register it via
  `POST /index/metrics/cookies`, automatic session-proof refresh on 401
  and version re-encode on 420, hard stop on 403/429 until `resume()`.
- **Session import**: raw `___Secure-3PSIDMC` token (`sessionId`),
  whole Cookie header, or saved session JSON; `serializeSession()` /
  `saveSession()` (mode `0600`) to persist a guest across restarts.
  Guest import verified live; logged-in import unverified.
- **HTTP API**: convenience methods (search, game details, profile,
  social, studio publish/thumbnails, personal worlds, inventory,
  wallet, …) plus all **232 catalogued endpoints** on `client.api.*`
  with per-endpoint metadata and confidence flags. Typed errors
  (`BloxdError`, `AuthError`, `VersionError`, `RateLimitError`,
  `ForbiddenError`).
- **WebSocket bot** (`Bot`): matchmaking, seat reservation, Colyseus
  room join with browser-like handshake headers; receiving decoded
  schema state/patches (`bot.state` / `bot.entities` / `bot.players`,
  entity/item add-update-remove events), chat, props, inventory,
  chunks, collab presence, ping. Joining requires a user-supplied,
  account-bound `trafficCode` (pure Node cannot mint one); missing or
  mismatched codes surface as `TrafficCodeError` with guidance.
- **Pure-Node Colyseus schema decoder** (`SchemaDecoder`,
  `parseReflection`): verified by replaying captured sessions
  (10,506 patches, 0 decode errors).
- **Sending**: the client→server obfuscation is reversed (key from
  ROOM_DATA type 84), so `bot.sendChat()`, `bot.sendGameplay()`,
  `bot.requestChunksAround()` (41/41 chunks live), join/settings, and
  code-collab messages work from Node once joined.
- **World Code collab**: `bot.collabJoin()` opens the `/code/*` editor
  gate from Node (verified: 400 before, works after);
  `getLobbyCode` / `collabPull` / `collabPush` / `schematics` over
  HTTP, `bot.collabPushWs()` and `bot.codeSubmit()` over WS.
- **Movement** (`bot.move()` / `bot.sendMovement()`): plaintext schema
  mapped and encoder round-trips captures; live server accepted an
  initial ~1-block move and jump, then corrected/froze — sustained
  movement not yet verified (PROTOCOL.md §10).
- **Protocol documentation** (PROTOCOL.md): hosts, envelope, session
  model, endpoint catalog summary, error codes, WS join sequence,
  Colyseus framing, message catalogs, send obfuscation, code collab,
  known blockers, and how to re-extract pinned constants after a
  bundle update.
- Bundled TypeScript declarations and runnable examples
  (`examples/search.mjs`, `session.mjs`, `guest-bot.mjs`,
  `code-push.mjs`).

### Known limitations

- No `trafficCode` minting from Node (anti-bot gate by design).
- Logged-in (provider) session import is unverified.
- Sustained bot movement is only partly verified.
- 17 of 232 catalogued endpoints are live-verified; the rest are
  inferred from bundle call sites (check `endpoint.confidence`).
