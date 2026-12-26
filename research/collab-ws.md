# Code-collab / chunk-request / movement plaintexts — mapped + live-verified

Milestone 2 follow-up, 2026-12-26. Captured frames from own guest
personal worlds (phases 5–15) were decoded with `decodeGameplayFrame`
(type-84 key per session); action/field names cross-checked against the
public web bundle (editor chunk + main-bundle collab module). Live
verification was pure Node (`Bot` + imported guest session +
browser-minted trafficCode) in the guest's own personal world only; no
public chat. Token values are not recorded here.

Encoder round-trip check over all captures: **88 collab, 451 chunk
requests, 21,189 movement plains re-encode byte-identically** from
their decoded fields. Implemented in `src/bot.js` with unit tests using
captured vectors.

## Code collab, client → server (plain type 89)

9-field Avro record (bundle positional encoder
`[kU, jU, nU, EU, KU, cU, RS, WS, mS]`). `[null, T]` unions: branch 0
= `00`, branch 1 = `02` + value.

| # | Field | Type | Used by |
|---:|---|---|---|
| 0 | action | enum long | all (below) |
| 1 | docKey | string | `lobby:<path>` or `codeBlock:x,y,z` |
| 2 | version | `[null, long]` | Push base version; Run runId |
| 3 | updates | `[null, string]` | Push updates JSON; Submit `"keepOpen"`; ReloadAsVariation variation; SetEngine engine |
| 4 | anchor | `[null, long]` | Cursor selection anchor |
| 5 | head | `[null, long]` | Cursor selection head |
| 6 | flag | `[null, boolean]` | Leave only (bundle `RS = !!arg \|\| null`) |
| 7 | pathA | `[null, string]` | CreateFile/RenameFile/DeleteFile/RenameFolder path |
| 8 | pathB | `[null, string]` | RenameFile/RenameFolder destination |

Actions (bundle enum, capture-confirmed for 0–3):
`Join 0, Leave 1, Push 2, Cursor 3, Submit 4, ReloadAsVariation 5,
CreateFile 6, RenameFile 7, DeleteFile 8, SetEngine 9, RenameFolder 10,
Run 11`.

Captured shapes (`lobby:index.js`, 14 chars):

- Join: `00 1c "lobby:index.js" 00×7` (23 B) on editor open.
- Leave: `02 … 00×7` (23 B) on editor close.
- Cursor: `06 … 00 00 02 <anchor> 02 <head> 00 00 00` (25 B), ~every
  2 s; anchor=head=cursor offset (0 idle, 25 after typing 25 chars).
- Push: `04 … 02 <version> 02 <updates JSON string> 00×5`; updates is
  `[{clientID, changes: <CM6 ChangeSet JSON>}]`, version is the base
  doc version (0, then 1, 4, 6… as updates accumulate). The web client
  pushes over WS below a size threshold (`Oi.f`, value not extracted)
  and falls back to HTTP `/code/collab-push` above it.

## Code collab, server → client (ROOM_DATA type 56)

14-field Avro record (field names from the bundle's `codeCollab` event
mapping): action, docKey, version `[null,long]`, editorCount
`[null,long]`, peers `[null,string JSON]`, updates `[null,string
JSON]`, playerId, playerName, colour (all `[null,string]`), anchor,
head (`[null,long]`), existingCursors, files, engineSettings (all
`[null,string JSON]`).

Recv actions: `Joined 0, Updates 1, Presence 2, RemoteCursor 3,
ForceClose 4, LobbyFilesChanged 5, EngineSettings 6`.

Observed: Join → `Joined` (version, editorCount 1, peers
`[{playerId,playerName,isEditor,colour}]`, existingCursors `[]`) plus
a separate `EngineSettings` for docKey `"lobby"`
(`{worldCodeEngine:"ses",engineLocked:true,fallback:null}`). Each Push
(HTTP or WS) echoes `Updates` with the new version and the updates
JSON verbatim. Submit answers `ForceClose` with updates `"keptOpen"`.

## Live verification (pure Node, own world)

```
join (trafficCode) -> getLobbyCode            HTTP 400 (gate closed)
bot.collabJoin()   -> collab Joined + EngineSettings
getLobbyCode       -> {code: 1925 chars}      (gate opened by Node)
collabPull         -> {updates:"[]", version:0}
HTTP collabPush append "\n// comment\n" -> {success:true}, version 1,
                      marker in code, Updates echo received
HTTP revert push   -> version 2, code byte-identical to original
bot.collabPushWs   -> Updates version 3, marker in code
WS revert          -> version 4, code byte-identical to original
bot.codeSubmit(keepOpen) on unchanged code
                   -> ForceClose "keptOpen"; gate closed again (400)
bot.collabJoin()   -> Joined version 0 (version resets); code unchanged
bot.collabLeave()  -> gate closed (400)
```

So the full editor loop — open gate, read, push (HTTP or WS), submit —
works from pure Node given a joined session. Submit closing the gate
is the one surprise: re-Join after submitting.

## Chunk requests (plain type 113) and chunk data (recv type 89)

Request record: `[string chunkKey][null][null][string tag][null]`,
where `chunkKey = "chunkX|chunkY|chunkZ|dimension"` (32-block chunks;
this corrects the earlier `entity|chunkX|chunkZ` reading — the first
component varies with player x, not entity id). At join the client
requests 41 chunks around its chunk, nearest first: squared-offset
shells 0–4 in full plus the 8 squared-offset-5 chunks with `|dy|=1`
(`CHUNK_REQUEST_OFFSETS` in `src/bot.js`, captured order).

`tag` is opaque: `"d"` on every 4th request of the burst (indices
3, 7, 11, …), otherwise a per-world constant (`"0|-1|1"` in early
captures, `"wh:in#…"` in later ones). Meaning unknown.

Live: `bot.requestChunksAround()` with tag `"d"` for all 41 requests
returned **41/41 chunk frames**, headers matching the requested keys.
Recv chunk payload is `[Avro string header][terrain bytes]`.

## Join/settings (plain type 51) and periodic kinds

- 51: Avro string pair, e.g. `["crosshairCode", "<code>"]`,
  `["chatOff", "false"]` at join. Implemented as `bot.sendSetting()`.
- 20: 80 B, ten LE f64s `[24, 160, 48, 96, 168, 20, 0, 0.5, 1.8, 1]`
  (render/settings snapshot, ~9 s).
- 26: 6 B, `02` + 5 varying bytes (~10 s; first byte is a counter
  2, 4, 6… zigzag).
- 29: 1 B `[00]` (~4 s keepalive).
- 32: ~1.54 KB analytics/feature-flag snapshot (strings like
  `rust_webgl2`, `mouseOnly`, `unexposed`, `control`, `wasm`; ~10 s).
- 36 / 56: join one-offs `[04 04]` / `[02 00]` (56 sent right before
  the chunk-request burst; possibly a ready/spawn ack).
- 41 / 57: `"SpecialAction1"` string records (17 B / 15 B) around
  editor interactions.
- 42: zigzag-varint counter, 2 B (~10 s).
- 85: 8 B f64 `-10` (~9.5 s).
- 106: 4 B (`08 00 00 00`, then `0a 00 00 00`) around clicks.
- 121: 21 B around clicks (contains f32 1.0 at offset 10).

None of the periodic kinds are sent by bloxd.js automatically; they
are documented here and reachable via `bot.sendGameplay()`.

## Movement (plain type 18)

144–145 B record (counter varint length varies). Field map from
captures (idle / W / Space / mouse-move / click in own world):

| Offset | Field | Notes |
|---:|---|---|
| 0, 8, 16 | f64 x, y, z | client position |
| 24 | f64 yaw | 0 facing +z; π/2 after camera turn (inferred) |
| 32 | f64 pitch | 0 in captures (inferred) |
| 40 | f64 forwardSpeed | 4 while W held (walking speed), else 0 |
| 48–58 | 11 boolean bytes | `[0]` = jump (Space, 3 ticks); `[10]` set one tick on left click; rest unmapped |
| 59 | vecA: `06` + 3×f64 + `00` | `(0,0,1)` in captures (union branch 3 + record) |
| 85 | vecB: `06` + 3×f64 + `00` | `(0,0,1)` in captures |
| 111 | counter zigzag varint | increments ~4.72/s (not per tick; 54–73 at first captured tick) |
| var | target: `06` + 3×f64 | `(0,0,0)` idle; block coords looked at after mouse move, e.g. `(-1,1,24)` |
| +25 | 4 zero bytes | unmapped null/boolean fields |
| +29 | string `"v2"` | protocol version tag |

The web client sends ~26 ticks/s. `encodeMovementPlain` /
`decodeMovementPlain` round-trip all 21,189 captured plains;
`bot.move()` / `bot.sendMovement()` send one tick.

Live behaviour (own world, joined + join one-offs 51/36/56 + chunk
burst, ~26 ticks/s, position stepped at 4 blocks/s with matching
yaw/vec/forwardSpeed): the server **accepted an initial ~1-block
move** (z 2.5 → 3.61 at speed 4; separately z 3.67 → 2.55 with
yaw π / vec `(0,0,-1)`) and a jump rise (y 1 → 1.244 with the jump
flag), then sent a recv **type-4 correction** (`[04][f64 x][f64 y]
[f64 z]…`, 59 B) and froze further movement for the rest of the
session. Replaying a captured browser W sequence (positions shifted
to spawn) was likewise rejected, as were counter-rate/start variants
and replaying periodic kinds 20/26/32/42/85. Sustained movement
therefore needs a session requirement not yet identified (candidates:
proto-13 analytics frames, the fixed type-128 frame, crosshairCode
setting, or an anti-cheat check on the periodic snapshot). This is
documented honestly in the API: `move()` sends a correct tick, but
sustained locomotion is **not** verified.

## Remaining gaps

- Sustained movement (above); movement flag bytes 1–9, pitch/vecA/vecB
  semantics, counter origin.
- Chunk-request `tag` meaning; whether the non-`"d"` constant matters
  for other worlds/dimensions.
- Collab `flag` (RS) semantics on Leave; WS→HTTP push size threshold;
  CreateFile/RenameFile/DeleteFile/SetEngine/Run live behaviour
  (encoders implemented from bundle call sites, not live-tested —
  deliberately not exercised against the guest world).
- Periodic kinds' semantics; proto-13 analytics; fixed type-128 frame.
