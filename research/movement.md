# Sustained movement (milestone 3, part A)

Date: 2026-12-26 (JST). All live work in the account's own personal
world only. No token/trafficCode values in this file.

## Root cause of the ~1-block freeze: the movement "counter" is a recv ack

The type-18 movement record's zigzag-varint field at offset 111 is not
a tick counter and not a clock. In every captured browser session it
equals **the cumulative number of ROOM_DATA (protocol 13) frames
received on the game socket at send time**:

| capture | movement ticks | `counter - recvProto13Count` histogram |
|---|---|---|
| phase5 | 3051 | `{0: 3051}` |
| phase6 | 2491 | `{0: 2491}` |
| phase10 | 1698 | `{0: 1698}` |
| phase13 | 4368 | `{0: 4368}` |

11,608/11,608 ticks exact. The apparent ~4.72/s growth is the average
ROOM_DATA arrival rate after join; the initial value ~48–73 is the
join burst (props/chunks) already received before the first tick; the
counter jumps during the chunk burst because 41 type-89 chunk frames
arrive. Plain type 42 carries the same ack count as a zigzag varint
(e.g. first type-42 plain `0x64` = zigzag 50 = recv count then).

Prior Node attempts used invented counters (`50 + 4.7*t`, per-tick
increment, constant, huge). The server accepted ~1 block, sent a
recv type-4 correction, and froze movement for the session. With
`counter = recvDataCount`, the first counter-only Node test walked
**8.9 blocks** server-accepted before a correction; with the join
one-offs + constant periodics + ticking from join, sessions walked
**12–22 blocks** (table below).

## Browser frame inventory (normal walk, phases 5/6/10/13/24)

Sent on the game socket:

- protocol 10 JOIN_ROOM ack (1 B)
- plain 51 settings ×2: `crosshairCode` (per-account string),
  `chatOff` = `"false"`
- plain 56 `[02 00]` (phase5 also a second 56 `[04 00]`), plain 36
  `[04 04]` — join one-offs, before/with the chunk burst
- plain 113 chunk requests: 41 at join (nearest-first offsets already
  in `CHUNK_REQUEST_OFFSETS`), more as the player moves (phase24: 75
  total). Tag is a per-world constant (`"0|-1|1"` in captures) with
  `"d"` on every 4th request (indices 3, 7, 11, …)
- plain 18 movement ticks ~30/s while walking (even ~33 ms spacing;
  bursting 3-per-100 ms in Node made corrections come *sooner*)
- plain 20 periodic ~9 s: ten LE f64 `[24,160,48,96,168,20,0,0.5,1.8,1]`,
  first at movement start
- plain 42 periodic ~10 s: zigzag ROOM_DATA recv count, first near
  movement start
- plain 26 periodic ~10 s: `[zigzag seq 1,2,3,…][zigzag int32
  hash-like]` — hash not identified (see open blocker)
- plain 29 periodic ~4 s: plain `[00]`
- plain 85 periodic ~9.3 s: f64 `-10`
- plain 32 periodic ~10 s: ~1.54–1.60 KB analytics/feature-flag/
  performance snapshot, first ~3.6–4.0 s after movement start
- protocol-13 client→server analytics frames, plain types
  58/83/37/52/30/124/76, wire type `0xcd <plain ^ typeXor> 0x26`;
  payloads byte-identical across analyzed sessions per plain type
- one fixed 23-byte protocol-17 frame (`[17][0xcc 0x80][20 B]`),
  identical in captures, sent once on game socket and once on the
  `social_updates` socket

Join order: ack → 51 crosshairCode → 51 chatOff → 56 → 36 → chunk
burst begins → movement ticks start (ack counter ~48–54) while chunks
still arrive → 20/42 near movement start → other periodics on cadence.

HTTP side calls during play (phase13): `POST /index/replay/session-start`
before join, `POST social{NN}/social/analytics/report-events`,
`get-social-information`, `get-favourite-lobbies`, a
`social_updates_{NN}` Colyseus room, and
`POST https://{gameServerHost}/persisted/keep-alive` ~20 s (Avro
record: gameNameWithVariation, lobbyName, sessionId, 11 `[null,f64]`
unions `[1,8,2,4,7,1,0,0.5,1.8,-10,1]`).

A fresh phase24 browser walk (8 s W + jump + 8 s W, checkpoint world)
had **no** 106/121/14/41/57 click/action kinds and **no** recv type 4,
eliminating click kinds as a sustained-movement requirement.

## Movement field semantics (refined)

- Yaw: 0 = +z, π/2 = +x, π = −z, −π/2 = −x; direction
  `(sin yaw, cos yaw)` in x/z. Claimed velocity must match
  yaw/forwardSpeed: a circle with the wrong yaw-tangent sign was
  corrected after ~0.2 blocks; correct formula for that
  parametrization was `yaw = π/2 − a`.
- vecA/vecB are `(0,0,1)` in every capture, even at yaw π/±π/2. Not
  world-space look direction in any simple sense. Pitch was 0 in all
  analyzed captures.
- Target is usually `(0,0,0)`; sometimes a real looked-at/checkpoint
  block. Inventing a target 25 blocks ahead caused correction after
  0.089 blocks. Default `(0,0,0)`.
- Flags: flag 0 = jump (a few ticks), flag 10 = left click, flag 1
  occasionally in later captures (not needed for walking). Ordinary
  W walking has all flags 0.
- Browser W step ~0.1185 → ~0.1328 blocks/tick (dt ≈ 1/30 s, speed →
  4 blocks/s). Constant 4 blocks/s from Node was accepted for many
  blocks; exact acceleration curve is not the initial gate.
- Schema position lags claimed by ~0.66–0.80 blocks while walking
  (patch/network delay) — normal, not rejection.
- Ground y varies by location (y=1 in most of the test world; 1.111 at
  one corner). Claiming constant y where the server expects
  falling/landing draws a correction. Walk at the start/schema y.
- Recv type 4 (59 B bin): `[04][f64 x][f64 y][f64 z]…` = server
  position at correction (claimed was ~0.37 blocks ahead in the
  decoded example). After a correction, movement stayed frozen for
  the rest of the session even after resyncing claimed position to
  the correction, idling 3 s, and walking again. Treat correction as
  terminal for the walk/session segment; resync and report.

## Live Node experiments (own personal world)

All with `counter = recvDataCount` unless noted. "Correction" = one
recv type 4, after which the session froze.

| variant | server-accepted distance | notes |
|---|---|---|
| counter ack only, late ticking | 8.907 blocks | z 1.541 → 10.448, 1 correction |
| + periodics 20/42/26(replay)/29/85 | 11.962 | 1 correction |
| full replay (proto13 analytics, 32, fixed frame, 26) | 11.961 | 1 correction |
| early ticking from join (ack 44–46) + full schedule | 15.018 | 1 correction |
| + crosshairCode + chunk tag pattern | 15.683 | 1 correction |
| square path +z/+x/−z/−x, correct yaws | ~20.1 path | correction in +x leg |
| idle 20 s first, then walk | 16.214 | not a join-time audit |
| speed 3.8 (forwardSpeed 3.8) | 18.937 | correction ~5.1 s in |
| best constant-speed run | 19.672 | claimed−server 0.364 at correction |
| manual all-frames + keep-alive + analytics + Linux browserInfo | 22.067 | correction ~5.5 s into walk |
| batched ticks (3/100 ms) | 1.899 | worse; use even 33 ms ticks |
| synthetic target 25 ahead | 0.089 | harmful; target `(0,0,0)` |
| wrong yaw tangent (circle) | ~0.2 | velocity/yaw must agree |
| jump while walking at a corner | y 1 → 1.244 accepted | then correction (obstacle corner) |

Tested and **not** sufficient alone / eliminated: periodics
20/42/29/85 with correct payloads; replayed 26/32/proto13/fixed
frame; `social_updates` room + social HTTP; keep-alive HTTP +
analytics milestone (both returned 200/`{}`); Linux Chrome-159
browserInfo + compliance cookie + `utcOffsetMinutes: 0`;
crosshairCode + chunk tag pattern (small/no gain); click kinds
106/121/14 (absent in successful browser walk); resync after
correction (no recovery in-session).

## Open blocker: indefinite sustained movement not yet proven

≥10-block server-accepted movement is verified repeatedly (up to
22.1 blocks). But continuous forward movement still draws a type-4
correction after roughly **12–22 blocks / 3–5.5 s at speed 4**
(~5.1 s at 3.8), freezing the session. Candidates, unproven:

1. **Plain 26 hash field.** `[zigzag seq][zigzag int32 hash-like]`;
   replayed captured values are presumably invalid per session.
   Brute force over received ROOM_DATA concatenations (full frames /
   payloads / type bytes / send key / entityId / counter string) with
   FNV-1, FNV-1a, CRC32, djb2, sdbm, Adler, xxHash32, Murmur3 did not
   match (phase13 first 26: seq 1, value 673376550, recv count 68;
   phase24: seq 1, value 554725511, recv count 135).
2. **Plain 32 snapshot validity** — feature-flag strings + changing
   f32 metrics; replayed stale metrics may fail validation.
3. **TrafficCode age / IP / account-reputation scoring** — the test
   code was ~51 min old when checked; browser capture egressed via a
   local proxy forwarder, Node direct. Unproven.
4. Exact client physics (acceleration, f32 quantization, collision)
   and world obstacles — some correction points may be walls;
   symmetric endpoints z≈10.45 / 22.415 suggest corridor effects in
   one area.

The library deliberately does **not** hardcode captured type-26 hash
values, type-32 snapshots, or proto13 fingerprint payloads.

## Ban event (2026-12-26)

After the research sessions above, library-API verification walks
corrected after only 1.5–2.7 blocks, and a subsequent join was
rejected with a server ERROR frame: code 44559,
`moderation:bannedForCheating`, duration 86400000 ms (24 h),
`moderation:reasonCheatHacking`. The account evidently accumulated
cheat score across the many corrected research sessions. Live work
stopped there; no attempt was made to evade the ban or switch
accounts. Consequences for verification status:

- Sustained ≥10-block movement: **verified** in manual Node sessions
  using exactly the mechanism now implemented (ack counter + join
  one-offs + periodics + early ticking), up to 22.067 blocks.
- `walkTo`/`look`/`jump` library API: implemented + unit-tested, but
  **not** cleanly live-verified end-to-end before the ban (library
  walks during the flagged period corrected at 1.5–2.7 blocks;
  `look` schema `yRotation` stayed 0 and `jump` peakY stayed 1 in
  those frozen sessions). A jump rise to y=1.244 was server-accepted
  in an earlier manual session.
- Anyone re-running live movement research should expect cheat-score
  accumulation: keep sessions few, stop at the first correction, and
  do not keep claiming through a freeze.

## Implemented API (`src/bot.js`, types in `src/index.d.ts`)

- `bot.recvDataCount` — ROOM_DATA frames received; `sendMovement()`
  defaults `counter` to it (explicit `state.counter` still wins).
- `bot.corrections`, `bot.lastCorrection`, `'correction'` event
  (`{position, bytes, at}`); correction resyncs the loop's claimed
  position.
- `bot.position` — own schema position or null.
- `bot.sendJoinSequence(opts)` — 51 crosshairCode (only if
  `opts.crosshairCode`), 51 chatOff=false, 56 `[02 00]`, 36 `[04 04]`,
  41-chunk burst with captured tag pattern. Idempotent unless
  `opts.force`.
- `bot.startMovementLoop(opts)` / `bot.stopMovementLoop()` — ~33 ms
  movement ticks from claimed state + periodics 20 (~9.1 s), 42 ack
  (~10.1 s), 29 (~4 s), 85 (~9.3 s) on captured cadence/offsets;
  sends the join sequence first unless `opts.joinSequence === false`.
  `disconnect()` stops the loop.
- `bot.walkTo(x, z, opts)` / `bot.walkTo([x,y,z], opts)` — straight
  line at `opts.speed` (default `props.walkingSpeed`, else 4), yaw
  `atan2(dx, dz)`, resolves `{reached, start, end, claimed, distance,
  durationMs, corrections}`; stops early on correction/timeout.
- `bot.look(yaw, pitch, opts)` — holds yaw/pitch ~600 ms, resolves
  `{yaw, pitch, yRotation}` from schema.
- `bot.jump(opts)` — jump flag + sine y arc (default height 1.25,
  700 ms), resolves `{startY, peakY, endY}` sampled from schema.
