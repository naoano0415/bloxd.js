# Bloxd WebSocket game protocol — capture + analysis (2026-12-26)

Method: guest-only headless Chromium (chrome-headless-shell 159 + puppeteer-core,
`tools/local-proxy.mjs` egress forwarder) with CDP `Network.webSocketFrame*`
capture, plus bundle analysis of `4rici8.main.*.js` and lazy chunks
(wasmPlay / playGameSources / wasmClientJoin / code-editor chunk 267 / chunk 332).
All gameplay capture was in a **self-created guest personal world**
(`stark_brink_619986`, creative/flat, "My World"); no public lobby was joined,
no chat was posted anywhere public. Raw frames + redacted HTTP captures are in
`/tmp/ws-research/cap/` (phase5 = join+move+chat+inventory, phase9/12 = code
editor; ephemeral). Token values are never recorded here.

## TL;DR

- Game transport is **Colyseus** (same matchmake + room protocol as
  `social_updates`), with a WASM game core. Server→client is mostly plain
  Colyseus schema state/patches + msgpack `ROOM_DATA`. Client→server gameplay
  messages are `ROOM_DATA_BYTES` with **per-session randomized type ids and
  obfuscated payloads** — a pure-Node bot cannot speak gameplay/chat/code-collab
  over WS until that obfuscation layer (inside the WASM core) is reversed.
- **Code read/write does not need the WS**: editor open uses plain HTTP on the
  game server (`/code/get-lobby-code`, `/code/collab-pull`, `/code/schematics`,
  `/code/collab-push`) with Avro-encoded request bodies wrapped in the usual
  metricsCookies envelope. This is the practical bloxd.js path for World Code.
- Joining a lobby from pure Node is blocked mainly by the **anti-bot traffic
  code** (Turnstile/reCAPTCHA token → `POST /index/traffic-code`), not by WS
  transport: Node 24 global `WebSocket` connects fine (verified).

## 1. Server discovery / join sequence (all verified live)

Guest session first (see `cli/API.md`): `POST bloxd.io/index/metrics/cookies`
→ name, `3PSIDMCPP`, whamm shard (this guest: `social28`).

Personal world creation (guest, verified):

```
POST https://bloxd.io/index/lobby/create-personal-world
contents: {setup:{defaultGamemode:"creative", mapType:"flat",
           plugins:{dayNight:true, fallDamage:false, survivalGuns:false}}}
→ {personalWorldLobbyName:"stark_brink_619986"}
```

Play URL: `https://bloxd.io/play/worlds?lobby=<lobbyName>`. On play:

```
POST https://social{NN}.bloxd.io/social/lobby-known-players
contents: {gameNameWithVariation:"classic", lobbyName} → {knownPlayers:[]}

POST https://social{NN}.bloxd.io/social/bloxd-matchmake
contents: {gameNameWithVariation:"classic", languages:["en-US","En-GB"],
           inputClass:"pc", lobbyNameOrDiscordContext:"stark_brink_619986"}
           (+ optional partyCode, review:true; retries:3 in client)
→ {succeeded:true, lobbyName, gameNameWithVariation,
   gameServerHost:"game-server-<random>.bloxd.io"}
```

`gameServerHost` is the `gsUrl` host (https for HTTP, wss for WS). A fresh
host/room is assigned per join attempt; the room persists while occupied.

Anti-bot gate (before seat reservation, "Checking your browser" screen):

```
Turnstile token (method A, cData=whamm) or reCAPTCHA token (method B)
POST https://bloxd.io/index/traffic-code   contents:{x:{a:<turnstile>,b:<recaptcha>,w:<widgetId>}}
→ {trafficCode:"<~700 chars>"}   (cached in localStorage trafficCode_cache)
```

In headless capture the Turnstile script failed to load and the client fell
back to reCAPTCHA (invisible) successfully — no checkbox click was needed.
`live-flags` showed `recaptcha_at_join_v1` off / `connect_retry_v1` on at
capture time; which method is required is flag-dependent.

Seat reservation = stock Colyseus matchmake on the game server:

```
POST https://{gameServerHost}/matchmake/joinOrCreate/{gameNameWithVariation}
body (NOT the metricsCookies envelope; plain JSON):
{
  cookies:{origin:"classic"},
  isMobile:false, isUsingCustomGameTexturePack:false,
  generalCookies:{joinDiscord:false, newGo:"c",
                  ...metricsCookies (3PAPISID..3PSIDMCSP),
                  trafficCode:"<from above>",
                  compliance:"..._non-eu_secure=true", chatOff:"false"},
  browserInfo:{ua, name:"Chrome", version, platform, platformType:"desktop",
               deviceType:"mouseOnly"},
  isLoggedIn:false, lobbyName:"stark_brink_619986",
  languages:["en-US","En-GB"], version:897,
  siteUsed:"bloxd", subsiteUsed:"bloxd",
  playSessionId:"<21 chars>", visitSessionId:"<21 chars>",
  clientReason:"share", budgetBasis:"memory-8", utcOffsetMinutes:0,
  inputClass:"pc", wasmClient:true, renderBackend:"rust_webgl2",
  joinAdHold:false
}
→ {room:{clients:1, locked:false, private:false, maxClients:50,
         unlisted:false, createdAt, name:"classic", processId:"cqFLbpO_N",
         lobbyName, metadata:{lightingOverride:null}, roomId:"ahKDBEjNF"},
   sessionId:"<9 chars>"}
```

Room name = `gameNameWithVariation` (`classic` for personal worlds; custom
games presumably their variation name). There is no separate join token:
auth = metricsCookies + trafficCode inside the reservation body.

WebSocket: `wss://{gameServerHost}/{processId}/{roomId}?sessionId={sessionId}`
(standard Colyseus). Handshake is a plain 101 upgrade, no subprotocol, no
auth headers. First frames:

| Dir | Frame | Meaning |
|---|---|---|
| ← | `[10][09 "<reconnectionToken>"][06 "schema"][schema bytes]` (~1.3KB) | Colyseus JOIN_ROOM + schema reflection |
| → | `[10]` (1 byte) | JOIN_ROOM ack |
| ← | `[14][schema state]` (~133B) | ROOM_STATE (entities/items maps, own Player) |
| ← | `[15][patch]` ~19.7/s | ROOM_STATE_PATCH |
| ← | `[13][msgpack type][msgpack payload]` | ROOM_DATA (see catalog) |
| → | `[17][cd <typeByte> 26][obfuscated payload]` | ROOM_DATA_BYTES (gameplay) |
| → | `[13][cd <hi> <lo>][msgpack payload]` (rare) | ROOM_DATA (analytics/fingerprint-ish) |

Social updates room is the same Colyseus stack:
`POST social{NN}/matchmake/joinOrCreate/social_updates_{NN}`
`{metricsCookies, hidden:false}` → `{room:{...name:"social_updates_28",
clients:~900-990}, sessionId}`, WS `wss://social{NN}.bloxd.io/{processId}/{roomId}?sessionId=…`,
JOIN_ROOM ack, then server `[13][02]`-style ROOM_DATA every ~10s and one
client `[17]…` 23B frame shortly after join.

## 2. Framing / encoding

- **Colyseus protocol bytes**: 10 JOIN_ROOM, 13 ROOM_DATA, 14 ROOM_STATE,
  15 ROOM_STATE_PATCH, 17 ROOM_DATA_BYTES. No extra compression observed
  (chunk payloads are raw binary inside msgpack `bin`; WS permessage-deflate
  not negotiated in capture).
- **Schema state** (14/15): Colyseus schema encoding. Schema (from JOIN_ROOM
  reflection strings): root `{entities:map, items:map, tickCounter:number}`;
  entity fields incl. `type,name,x/y/z (number), xRotation/yRotation/zRotation
  (float32), followingEId, followingOffset, shouldMatchFollowingEntityRotation,
  scale, speed, jumping, crouching, cameraPitch, armSwinging, heldItemName,
  heldItemEnchantmentTier, pose, ridingVehicleEId, meshOffset,
  baseRenderHeading, armour:map, variation, ownerDbId, metaInfo, aiState:uint8,
  itemName, enchantmentTier, meshKind, meshOpts, leaderboardTop, soundName,
  volume, refDistance, maxHearDist, rate, amount, size, attributes`.
  Own player entity id was `"-1"`, type `"Player"`, pose `"standing"`.
  A stock `@colyseus/schema` decoder + the reflected schema should decode
  state/patches (player list, positions/rotations, held item, pose) in Node.
- **Server→client ROOM_DATA (13)**: `[13][msgpack int type][msgpack payload]`.
  Payload is a msgpack map, or msgpack `bin` wrapping a custom binary layout
  (chunk/entity/cosmetics/collab). Types are **stable across sessions**
  (verified in 3 sessions). Msgpack ext type `0xd4 0x72 …` appears inside some
  type-17 payloads (Infinity values, e.g. skyBox distances) — decoder must
  handle fixext.
- **Client→server ROOM_DATA_BYTES (17)**: `[17][0xcd][typeByte][0x26][payload]`
  i.e. msgpack uint16 type id `(typeByte<<8)|0x26`. **typeByte is randomized
  per session** (movement: 7 in session A, 177 in B, 143 in C; code-collab:
  250 in B, 196 in C) and payloads are obfuscated (deterministic-looking:
  idle movement frames are byte-identical except a few counter/position bytes;
  chat text is not plaintext). This is the WASM core's anti-bot layer
  (bundle contains an `"OBFSUCATED"` marker check near the Avro schemas).
  The mapping/key must be delivered or derived at join (candidates: JOIN_ROOM
  payload, early type-84/23/111 bin messages, sessionId/trafficCode seed) —
  not yet identified. Until reversed, **sending** gameplay/chat/collab over
  WS from Node is not feasible; **receiving** state/chat/chunks is.
- Client→server ROOM_DATA (13) is rare (7 frames/session, msgpack payloads
  with random-looking string ids — inferred analytics/fingerprint), also with
  randomized type ids.
- **Keepalive**: no WS ping/pong frames observed. Periodic app messages:
  server type 126 (5B, ~10s) and several client periodic types (below).
  Colyseus server ping is presumably handled inside the WASM core via these.

## 3. Message catalog

### Server → client, ROOM_DATA type ids (verified payloads, personal world)

| Type | Dir | Encoding | Fields / meaning | Status |
|---|---|---|---|---|
| 17 | ← | msgpack map | Client options / player props partial updates. Join burst: full options (`playerZoom, initialHealth, blockReach, walkingSpeed, jumpAmount, skyBox, fogColourOverride, secsToRespawn, canFly, _health, _shield, _totalMaxHealth, maxHealth, maxShield, _pendingSpawn:[x,y,z], creative, canEditCode, _canSeeWorldCode, shopInfo, lobbyManage, chatChannels, customButtons, headerChips, …` ~140 keys); then small updates (headerChips day progress ~2/s, seasonPassLiveXp, currencyAmounts, music) | verified |
| 35 | ← | msgpack `{messageType, data}` | Named plugin/system messages: `refetchCode`, `freeCamPerms {key:creative/canEditCode/owner, value:true}`, `Plugin\|Achievements {achKind:snapshot/unlock/progress,…}` | verified |
| 37 | ← | msgpack `{content:[{str,style:{colour}},…], chatMsgId?}` | Chat/system messages. Own chat echoed with crown icon + `entityName`; join/welcome/day-night system lines; `str` may be `{translationKey, params}` | verified |
| 43 | ← | msgpack `{craftingRecipeItemName, recipesForItem:[{requires:[{items,amt}],produces,station}]}` | Crafting recipes (join burst) | verified |
| 56 | ← | msgpack bin, custom | Code collab server→client: contains docKey `"lobby:index.js"`, editor presence JSON `[{playerId:"-1",playerName,isEditor:true,colour}]`, and after an edit an updates JSON `[{…}]` (ack/echo). JS event name in bundle: `codeCollabRejoin {docKey, doc, version, clientID}` | verified (layout partial) |
| 84 | ← | bin 40B | Join; contains own entity id `"-1"` + binary (inferred: local player init / obfuscation seed candidate) | inferred |
| 23 | ← | bin 5B zeros | Join | unknown |
| 111 | ← | bin | Join ×4; contains player name + binary (inferred player identity/profile) | inferred |
| 45 | ← | bin 348B | Cosmetics: `hat/hat_none, head/head_0, back, body, legs, shoes, eyebrows, …` key/value strings | verified |
| 63 | ← | bin 25B | Join (zeros + floats; inferred spawn/position) | inferred |
| 64 | ← | bin 12B | Join | unknown |
| 89 | ← | bin, up to ~35KB | **Chunk data**: header string `"-1\|0\|0\|overworld"` (entity\|chunkX\|chunkZ\|dimension) + binary terrain. 41 chunks at join | verified |
| 100 | ← | msgpack `{index,name,amount,attributes,setSlotAckSeq}` | Inventory slot set (Torch, Cyan Torch at join) | verified |
| 117 | ← | bin wrapping JSON | Full inventory: JSON array of 36 slots `[{name,amount,attributes:{customAttributes:{}}},null,…]` + trailing data | verified |
| 116 | ← | msgpack `{eId, settings:{opacity,canAttack,zIndex,canSee,showDamageAmounts,meshScaling,nameTagInfo,_isAlive,_invincible,…}}` | Entity settings (own + mobs) | verified |
| 11 | ← | bin 57B | Entity spawn/event; contains sound name (`sheepBaa`) + floats (mob spawn) | inferred |
| 126 | ← | bin 1B | Periodic ~10s (ping/keepalive; value increments) | verified |

Health: `_health/_shield/maxHealth/maxShield/_totalMaxHealth` via type 17;
alive/pose/position via schema state/patches. Respawn: `_pendingSpawn`,
`secsToRespawn`, `useRespawnButton` options (type 17); no death captured.
Block change: not captured as a distinct recv type in own world (clicks while
not pointer-locked didn't break/place); terrain updates presumably arrive as
type 89 chunk re-sends or schema `items` — **unverified**.

### Client → server (typeByte randomized per session; kinds by timing/size)

| Kind | Size / rate | Notes | Status |
|---|---|---|---|
| Movement/input tick | 148–149B, ~26/s, from ~1s after join, even idle | Full input+position state, obfuscated | verified |
| Periodic A | 84B, ~9s | byte-identical when idle | verified |
| Periodic B | 5B, ~4s | | verified |
| Periodic C | 5–6B, ~10s | | verified |
| Periodic D | 10B, ~10s | | verified |
| Periodic E | 12B, ~9.5s | | verified |
| Periodic F | ~1.55KB, ~10s | inferred chunk ack / terrain interest / anti-cheat snapshot | inferred |
| Join burst | 41× 25–33B + few 6B/46B/18B | inferred chunk requests + settings | inferred |
| Chat send | 34B once, at Enter-send | text obfuscated; logical type `Chat:49` in JS enum (below) | verified |
| Inventory open / hotbar / click | 25B+8B pairs, 5B, 11B at action times | kinds by correlation only | inferred |
| Code collab | 27–29B presence ~2s while editor open; 92B+223B on edit | Join/Push (below) | verified |
| Leave | not captured (browser close = socket drop) | Colyseus LEAVE_ROOM=12 presumably | inferred |

JS-side logical message enum (chunk 332, module 43931; these ids are what JS
passes to the WASM core, **not** wire typeBytes):
`Chat:49, UiRequestResponded:91, CodeCollab:89, SetCustomLobbyBlock:60,
UpdateBook:56, UpdateBoard:33, UpdateMyCosmetic:45, PlayEmote:90,
ReqDiscordReportKey:9, UserReport:11, LobbyReport:12, CustomGameReport:13,
IgnoreUser:34, ShopMenuChanged:26, GeneralCookieSet:72, CompleteTask:69,
OpenIronChest:80, ChangeIronChestPasskey:81, StopSleeping:78,
AnalyticsUpdate:3, AchievementRequest:97, GameCodeMessage:98,
CreatorPurchaseAnswer:99, UiRequestResp:15, QteResponse:16, ItemBought:25,
LeaderboardRequest:40, UpdateNameTag:53, LobbyManage:96`.
Encoders convert objects to positional arrays, e.g. CodeCollab:
`[kU, jU, nU, EU, KU, cU, RS, WS, mS]`, Chat payload `{Bv:text, channelName}`.

## 4. World Code collab

Editor opens with F8 (`OpenCodeEditor` keybind) or Esc-menu → Code Editor.
On open (verified HTTP, all `POST https://{gameServerHost}/code/…` with the
standard `{metricsCookies, contents}` envelope; `contents` for Avro endpoints
is `{type:"Cx", data:[…avro bytes as JSON number array]}`):

```
POST /code/get-lobby-code   avro{gameNameWithVariation, lobbyName, path:["null","string"]="index.js"}
  → {code:"<full current index.js source>"}        ← server DOES send current code
POST /code/schematics       avro{gameNameWithVariation, lobbyName, request}
  → {assets:{}, revision:0}
POST /code/collab-pull      avro{gameNameWithVariation, lobbyName, docKey:"lobby:index.js", fromVersion:0}
  → {updates:"[]", version:0}
```

Avro schemas are in the main bundle (`avsc` `Type.forSchema`, **not protobuf**):
`collab-push {gameNameWithVariation, lobbyName, docKey, version:int, updates:string}`,
`collab-pull {…, docKey, fromVersion:int}`,
`get-lobby-code {…, path:[null,string]}`,
`get-code-block {…, pos}`, `schematics {…, request:string}`, plus
`upload-schematic/download-schematic/cancel/save-to-profile/load-from-profile`
for export. Verified byte layout, e.g. collab-pull data =
`0e "classic" 24 "stark_brink_619986" 1c "lobby:index.js" 00`.

WS collab (logical `sendCodeCollab`, editor chunk 267):
`{kU:<action>, jU:<docKey>, nU:<version>, EU:<updates>, RS, WS}` with actions
`Join, Leave, Push, Submit, CreateFile, RenameFile, DeleteFile, SetEngine`.
Push: `EU = JSON.stringify([{clientID, changes:<CodeMirror ChangeSet.toJSON>}])`,
sent over WS if `EU.length <= gi.f` (threshold, value not extracted), else
`POST {gsUrl}/code/collab-push` with the Avro body above. Submit runs the code
(`EU:"keepOpen"` variant); export is Submit + `//export` flow.
Wire form is the obfuscated ROOM_DATA_BYTES kind above; server replies are
recv type 56 (presence + update echo/ack). docKey for lobby files:
`"lobby:<path>"` (e.g. `lobby:index.js`); code blocks use a pos-based key.

**Feasibility**: reading code = pure HTTP, no WS, no obfuscation (needs
metricsCookies + gsUrl from matchmake; trafficCode not needed for these calls
in capture — they only carried metricsCookies). Writing code via
`collab-push` HTTP is very likely feasible the same way (construct CM6
ChangeSet JSON, version from collab-pull), but a live push from Node was not
tested (avoided corrupting the doc with a guessed ChangeSet encoding).
Submit/run and export still go through the obfuscated WS `sendCodeCollab`
(or `//export` chat command, itself obfuscated) — that part is blocked until
the client→server obfuscation is reversed or a browser drives it.

## 5. Pure-Node feasibility

Verified in this VM (Node 24.22):
- `fetch` to bloxd.io works via proxy env (`NODE_USE_ENV_PROXY=1`).
- Global `WebSocket` connects to `wss://social28.bloxd.io/…` (server closed
  4002 for a bogus sessionId) — egress/proxy is not a blocker here; on a user
  machine it's a direct connection. `ws` package would also work and gives
  header control.
- So transport is fine; the blockers are protocol-level:
  1. **Guest session generation** (3PSIDMC/PP) — parallel research.
  2. **Traffic code**: join reservation requires a Turnstile/reCAPTCHA token
     exchanged at `/index/traffic-code`. A pure-Node client cannot mint one;
     options: accept a user-supplied trafficCode (cached, ~? lifetime),
     drive a browser once to obtain it, or check whether some join paths
     (logged-in, Discord/CrazyGames contexts, `app-traffic-code` with Firebase
     App Check) skip it. Note reCAPTCHA invisible passed in headless Chromium.
  3. **Client→server obfuscation** (randomized type ids + payload transform
     in WASM core): blocks sending movement/chat/collab-Submit from Node.
     Receiving (state, chat, chunks, inventory, health) is plain
     Colyseus+msgpack and implementable now.
  4. Code read (and likely write) via `/code/*` HTTP avoids 3, and in capture
     needed only metricsCookies + matchmake for gsUrl — but matchmake itself
     was done by the browser session; whether `bloxd-matchmake` +
     `get-lobby-code` work from Node with a guest session and **no**
     trafficCode is the next test once guest generation lands.

Exact join sequence for implementation: §1 (metrics/cookies → [create-personal-world]
→ lobby-known-players → bloxd-matchmake → traffic-code → joinOrCreate/{game}
→ WS `/{processId}/{roomId}?sessionId=` → ack `[10]` → decode 14/15/13).

## 6. Open questions

- Where the per-session client→server type mapping / obfuscation key comes
  from, and the payload transform (XOR keystream? byte substitution?).
  Candidates: JOIN_ROOM trailing bytes, recv 84/111 bin payloads, derivation
  from sessionId/trafficCode. This is the key unlock for a gameplay bot.
- `gi.f` collab-push WS→HTTP size threshold; `gi.c` action numeric values;
  docKey format for code blocks.
- Block-change recv type; death/respawn frames; leave frame.
- trafficCode lifetime/reuse across joins and IPs.
- Whether custom-game lobbies use the same room name = variation and the
  same `/code/*` endpoints (source-world lobby via
  `POST /index/lobby/get-source-world {schematicId}`).
