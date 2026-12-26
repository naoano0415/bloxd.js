# Bloxd.io protocol — HTTP API + WebSocket

Reverse-engineered protocol documentation for **bloxd.js**, an unofficial
Node.js client library. This is the "almost all of the API + the WS protocol"
document: hosts, session model, the 232-endpoint HTTP catalog, the Colyseus
game-room protocol, World Code collab, and the known blockers.

> **Unofficial.** Not affiliated with Bloxd. Everything here was derived from
> static analysis of the public web bundles and live captures with
> self-created guest accounts (2026-12-26, client version 897, main bundle
> `static/js/4rici8.main.5a649d89.js`). Bloxd can change any of this at any
> time; pinned constants and how to re-extract them are in
> [§14](#14-pinned-constants-and-re-extraction).
>
> Use at your own risk, respect Bloxd's Terms of Service and rate limits,
> and only automate accounts/worlds you own.

## Confidence marks

Every claim below is marked, in the text or in tables:

| Mark | Meaning |
|---|---|
| **V** (verified) | Observed in a live capture or replayed successfully from Node |
| **I** (inferred) | Read from a bundle call site / constant; not live-tested |
| **I?** | Endpoint/frame exists for certain, but its contents/payload were not resolved |
| **unknown** | Seen on the wire, meaning not identified |

Where research notes disagree, the later live capture wins and the conflict
is called out explicitly (notably the `/code/*` encoding, §11).

Source notes this document merges (in `research/`):
`endpoints.md` (232-endpoint catalog from all 706 webpack chunks),
`guest-session.md` (pure-Node guest generation, verified live),
`ws-protocol.md` (headless-Chromium CDP capture in a self-created guest
personal world; no public lobby was joined).

---

## 1. Hosts

| Host | Role | Conf |
|---|---|---|
| `https://bloxd.io/index/...` | Index API: auth/session, lobby creation, payments, studio analytics. `indexUrl` = `https://bloxd.io` in prod (preprod / local / Discord-proxy variants exist in the bundle) | V |
| `https://social{NN}.bloxd.io/social/...` | Social API. `NN` = per-account shard, 1–29 in prod, derived from the account id (§3.5). Discord-proxy variant: `https://{discordDomain}/social/{NN}` | V |
| `https://{gameServerHost}/...` ("gsUrl") | Game-server HTTP: `/code/*`, `/schematic/*`, `/studio-ai/ask`, and Colyseus `/matchmake/*`. `gameServerHost` looks like `game-server-<random>.bloxd.io` and comes from matchmaking (§6). `https` for HTTP, `wss` for the room socket, same host | V |
| `https://static{1..8}.bloxd.io` | Static assets. Index chosen per client, health-probed via `GET /version`, persisted. Preprod: `static{N}.preprod.bloxd.io` | I |
| `https://cdn.bloxd.io` | S3/CDN (thumbnails, media). Discord-proxy `/s3`, local-dev `/local-s3/bloxdhop` | I |
| `https://jotunn.bloxd.io/r` | Grafana Faro telemetry ingest | I |
| `https://preprod.bloxd.io`, `social{NN}.preprod.bloxd.io` | Preprod environment | I |
| `https://bloxdhub.com` | Linked community site, not an API | I |

Third-party endpoints seen in the bundles (not Bloxd APIs, not catalogued):
PostHog (`us.i.posthog.com`), Firebase installations + Firebase Auth
(tokens feed the provider logins), Discord OAuth
(`discord.com/oauth2/authorize?...redirect_uri=https://bloxd.io/auth-callback/discord`),
Xsolla checkout (URL constructed at purchase time), BYOK AI providers for
the World Code AI helper (OpenAI/Anthropic/Google/OpenRouter with
user-supplied keys), texture packs on GitHub, and ad script hosts.

## 2. Transport and the request envelope

Almost every Bloxd HTTP call is the same shape (**V**):

```http
POST https://bloxd.io/index/<path>            (or social{NN} / game server)
Accept: application/json
Origin: https://bloxd.io
Referer: https://bloxd.io/
Content-Type: application/json                (index + game-server calls)
Content-Type: text/plain                      (social calls — see below)

{"metricsCookies": { ...session object, §3... }, "contents": { ... }}
```

- `contents` is **omitted when empty** (no `contents: {}` on the wire).
- No `Cookie` header is sent and no `Set-Cookie` is returned for guests:
  the session token travels inside `metricsCookies` in the body.
- Social calls use `Content-Type: text/plain` in the web client to avoid a
  CORS preflight. Node doesn't need that, but matching the client is safest.
- Responses are JSON (or `null`, e.g. a social 401). Errors: §5.

Bundle call helpers (names unminified in the main bundle) (**I**, behaviour
cross-checked live where noted):

- `postJsonWithMetricsCookiesAndJsonResponse(url, contents, opts, metricsCookies?, extraHeaders?)`
  — the envelope above. On 401 it refreshes the user context and retries;
  420 means "updated, reloading"; 435 carries a user-facing error (§5).
- `SocialApi.makeSocialApiRequest(path, userContext, contents = {}, opts = {retries: 0, minTimeout: 3000}, cacheKey?)`
  — POSTs to `getSocialUrl(shard) + path` as `text/plain`. Optional response
  cache keyed by `path + JSON.stringify(contents)`.
- `makeStudioApiRequest(path, userContext, contents)` — same envelope to
  `indexUrl + path` for `/index/studio/*` analytics.

### Transport variants (the exceptions)

| Variant | Where | Shape | Conf |
|---|---|---|---|
| Raw GET, no envelope | `/index/live-flags`, `/index/latest-update-log`, `GET /version` on static/game-server hosts | plain `fetch` GET, JSON response | V (`live-flags`, `/version`), I (update log) |
| Raw POST, no envelope | `/index/account-deletion/delete-now`, `/index/account-deletion/restore` | JSON body `{restoreToken}` only | I |
| Plain-JSON Colyseus matchmake | `POST {gs}/matchmake/joinOrCreate/{game}`, `POST social{NN}/matchmake/joinOrCreate/social_updates_{NN}` | **Not** the metricsCookies envelope; session fields are nested inside the join options (§6, §12) | V |
| Avro-in-envelope (`Cx`) | `/code/get-lobby-code`, `/code/get-code-block`, `/code/collab-pull`, `/code/collab-push`, `/code/schematics` | Normal envelope, but `contents = {type: "Cx", data: [...Avro-encoded bytes as a JSON number array]}` (§11) | V (capture) |
| Binary body | `/schematic/upload-schematic`; also `/code/schematics` in the bundle (chunk 267) | `postBinaryWithMetricsCookiesAndCustomResponse`: body is base64 of Avro `{metricsCookies: map<string>, contents: bytes}` (bundle chunk 212 `encodeBinaryMessageWithMetricsCookies` — Avro `toBuffer`, **not** protobuf; earlier protobuf reading superseded), sent as the raw body | I — not live-verified. Note `/code/schematics` answered the Cx envelope live (**V** for `state`), so the server accepts Cx there despite the bundle using the binary variant |
| Binary response | `/social/get-match-replay` | response is a blob (`Uint8Array`), `HttpPayloadType.blob` in the client | I |

## 3. Session model

A session is the `metricsCookies` object sent in every envelope:

```json
{
  "3PAPISID": "N/A", "1PAPISID": "N/A",
  "3PSID": "N/A",    "1PSID": "N/A",
  "3PSIDMC":   "<250-char guest token — the credential>",
  "3PSIDMCPP": "<526-char proof, or \"N/A\" before first metrics call>",
  "3PSIDMCSP": "<60-char client-version encoding>"
}
```

For guests the four provider fields are `"N/A"` (**V**). The server does
**not** issue a guest token: all-`"N/A"` metricsCookies gets
**400** `{"error":"Request rejected. ..."}` and no `Set-Cookie` (**V**).
Guest tokens are generated client-side — which is exactly what makes
pure-Node guests possible.

### 3.1 Random ids

Nanoid-style (bundle module 1125) (**V**): `crypto.getRandomValues` bytes,
each `b &= 63`, mapped `0–9 → '0'-'9'`, `10–35 → 'a'-'z'`,
`36–61 → 'A'-'Z'`, `62 → '_'`, `63 → '-'`. Slight modulo bias, same as the
real client. Default length 21.

### 3.2 `3PSIDMC` guest token

250 chars = a fixed **187-char template** interleaved with three random
21-char ids (`x`, `y`, `z`) at fixed positions: `187 + 63 = 250` (**V**).

- `x` — the **account id**, a.k.a. **`whamm`**. Public: used for shard
  derivation and friend/profile lookups. The token does **not** encode a
  shard; the shard is hashed from `x` client-side (§3.5).
- `y`, `z` — secrets. The server records them at first registration:
  replaying the same `x` with different `y`/`z` gets **401** (**V**). The
  full token is the credential; knowing `x` alone is not enough.
- The template is a fixed bundle constant, **not a signature** — there is
  no checksum/HMAC anywhere. The server validates it exactly: flipping one
  template char on a fresh token gets **400** (**V**). If Bloxd rotates the
  template/permutation, pinned tables break with 400s (§14).
- Charset of the whole token: `[A-Za-z0-9_-]`.

Exact template + position tables live in `src/session.js`
(`TEMPLATE`, `TEMPLATE_POS`, `X_POS`, `Y_POS`, `Z_POS`), extracted
mechanically from the bundle AST; encode→decode round-trips and the
bundle's own decode order matches the encode tables (**V**).

Web-client lifecycle (**I**, bundle module 1119): token read from cookie
`___Secure-3PSIDMC`, else partitioned cookie `___Secure-3PSIDMCPT`, else
localStorage `bloxd-guestTokenBackup` (JSON-stringified); if none, generate
fresh and store. Cookie attrs `SameSite=None; Secure`, 395-day expiry.

### 3.3 `3PSIDMCSP` — client version

60 chars = fixed 28-char template interleaved with the 32-char binary
representation of the client version,
`(version >>> 0).toString(2).padStart(32, '0')`. Deterministic per version
(**V**). Tables: `SP_TEMPLATE`, `SP_TEMPLATE_POS`, `SP_BIT_POS` in
`src/session.js`.

- Current version: `GET https://static7.bloxd.io/version` →
  `{"version":897}` at research time (`static1` also works) (**V**). Fetch
  at session creation and on 420; do not hardcode.
- Enforcement (**V**): SP `"N/A"` → **400**; SP encoding an old version
  (896, 1) → **420** (the web client shows "updated, reloading").

### 3.4 `3PSIDMCPP` — proof

526-char opaque proof issued by `POST /index/metrics/cookies` (3
dot-separated base64url segments, 36/402/86 chars; not a JWT — segments
don't decode to JSON) (**V**).

- Required on social calls: missing/`"N/A"` PP → **401** with body `null`
  (**V**).
- Every metrics call issues a fresh PP. The web client treats its user
  context as expired after 50 min (hard expiry 58 min) and refreshes;
  refresh PP via metrics before ~50 min or on any 401, then retry once.

### 3.5 Social shard

```js
h = 0; for (c of accountId) h = (h << 5) - h + c.charCodeAt(0) | 0; // Java hash
shard = 1 + Math.abs(h) % 29;                                        // prod: 1..29
host  = `https://social${shard}.bloxd.io`;
```

(**V** for the formula; shard count 29 comes from the bundle's
`socialServerPorts` keys — another pinned constant, §14. Whether a wrong
shard still routes or 401s was not tested.)

### 3.6 Registering / refreshing a guest (exact sequence, **V**)

1. `GET https://static7.bloxd.io/version` → `{version}`.
2. Generate `x`/`y`/`z`, the token, and SP; build the metricsCookies object
   above with `"3PSIDMCPP": "N/A"`.
3. `POST https://bloxd.io/index/metrics/cookies` (no `contents`; Discord
   embeds pass `contents: {instanceId}`). The first call **registers** the
   guest (server assigns name/cosmetics); later calls with the same token
   return the same account with a fresh PP. Response (redacted example):

   ```json
   {"3PSIDMCPP":"<526 chars>","name":"CarefulGoose3408502",
    "cosmetics":{"head":"head_2_0","skin":"skin_0_2","body":"...","legs":"...",
                 "shoes":"...","eyebrows":"...","eyes":"...","emote":"wave,clap,..."},
    "ranks":[],"availableUserContextTypes":[],"superRankInfo":null,
    "ranksMayChange":false,"showSuperRankWelcome":false,
    "ownedCosmeticPacks":[],"personalWorldLobbyName":null,
    "recentlyPlayedGames":[],"totalPlayMinutes":0,"countryCode":"US",
    "dailyDrop":null,"dailyDropArm":null,"newPlayerDeal":null,
    "gifting":null,"appTrafficCode":true,"accountRecovery":true,
    "deleted":false}
   ```

   Note: for a guest this response does **not** contain `whamm` (only
   provider logins return it) — the client computes whamm by decoding its
   own token. Default guest names are `<Adjective><Noun><7 digits>`
   (server-assigned here).
4. Put the returned PP into `metricsCookies["3PSIDMCPP"]` and use that
   object for every subsequent call.

There is no separate whoami endpoint; metrics/cookies is it (**V**).

Client recovery behaviour worth mirroring (**I**, bundle module 1399): on
401 from metrics with a stored token, the web client generates a **fresh
guest** and retries (the `guest_token_fallback` path). A library should
only do this for explicitly-ephemeral guests, never silently for a
persisted session. bloxd.js mirrors this behind `{ephemeralGuest: true}`
(default off).

### 3.7 Session import from a browser

What a user copies from DevTools → Application → Cookies for
`https://bloxd.io` (guest case) (**V** for the guest path):

| Cookie | Needed? | Notes |
|---|---|---|
| `___Secure-3PSIDMC` | **Yes** | The 250-char guest token. The only essential value — this is what bloxd.js calls a "sessionId". |
| `___Secure-3PSIDMCPT` | fallback | Partitioned-cookie copy of the same token (embedded contexts). |
| `___Secure-3PSIDMCPP` | optional | If present; otherwise mint via metrics. |
| `___Secure-3PSIDMCSP` | optional | Re-encodable from the client version. |
| `__Secure-3PAPISID`, `__Secure-1PAPISID`, `__Secure-3PSID`, `__Secure-1PSID` | optional | Read into metricsCookies by the client; `"N/A"` works for guests. |
| `recoveredGuestId` | no | Recovery bookkeeping only. |

Alternative source: localStorage `bloxd-guestTokenBackup` (JSON-stringified
token) on bloxd.io.

**Logged-in caveat (unverified, needs its own pass):** when logged in, the
client marks its metricsCookies so the body sends `"3PSIDMC":"N/A"` — the
PP becomes the credential, and `whamm` (account id) comes from the login
response, not from a guest token. So importing a logged-in session needs
at minimum PP + whamm (the shard derives from whamm), and how PP refresh
works without re-running provider login is unknown. Guest import is fully
verified; account import is not. Provider login endpoints themselves are
catalogued in §4 (`/index/google/login`, `/index/discord/login`,
`/index/crazy-games/login`, …) but bloxd.js does not drive OAuth flows.

### 3.8 Serialized session shape (bloxd.js)

```jsonc
{
  "type": "guest",                 // or "account" for imported logins
  "accountId": "<x, 21 chars>",    // = whamm; derivable from token, kept for convenience
  "name": "SpicyWorm9708841",      // last known; refresh via metrics
  "metricsCookies": {              // the exact object sent in every body
    "3PAPISID": "N/A", "1PAPISID": "N/A", "3PSID": "N/A", "1PSID": "N/A",
    "3PSIDMC": "<250-char token — the credential>",
    "3PSIDMCPP": "<526-char proof, refreshable>",
    "3PSIDMCSP": "<60-char, re-encode on version change>"
  },
  "ppIssuedAt": 1766700000000,     // refresh PP when > ~45 min old or on 401
  "clientVersion": 897             // SP was encoded for this; re-encode + refresh on 420
}
```

Store mode `0600`; the token is a full credential for the guest account.
On load: if PP is stale/missing, `POST /index/metrics/cookies` to refresh
(also revalidates the token, returns the current name). On 420, fetch
`/version`, re-encode SP, retry. On 400 with a previously-working token,
suspect template rotation → tell the user to update bloxd.js. The shard is
always derived from `accountId`, never stored.

## 4. HTTP API catalog (232 endpoints)

Extracted from the homepage HTML + main bundle + **all 706 webpack lazy
chunks** grepped for endpoint literals and call sites, merged with prior
live-capture findings. The full per-endpoint table (path, host, contents
fields, returns, confidence) is `research/endpoints.md`; the
machine-readable version is `ENDPOINTS` in `src/endpoints.js`
(also `ENDPOINTS_BY_NAME`, `ENDPOINTS_BY_PATH`, `ENDPOINT_CATEGORIES`).

**Total: 232 endpoints** — 17 verified, 173 inferred (contents read from
the call site), 42 inferred with unresolved contents (endpoint literal
certain, contents object passed as a variable / constant only / caller in
WASM). By host type: 90 index, 132 social, 8 game-server, 2 other.

| Category | Count | What's in it (examples) |
|---|---:|---|
| auth / session | 29 | `/index/metrics/cookies` (V), `/index/traffic-code` (V), provider logins (`google`/`apple`/`microsoft`/`discord`/`crazy-games`/`game-center`/`play-games`/`msn`), `/index/name/update`, `/index/name/random`, account recovery/deletion, app attestation |
| games / search | 14 | `/social/get-published-game-previews` (V, search), `/social/get-game-ccus` (V), `/social/get-favourite-games` (V), featured/top/youtube-homepage rows, favourite/unfavourite, ranked standing, team-race |
| studio / schematic | 39 | `/social/get-game` (V), `/social/get-owned-unpublished-games` (V), `/social/update-schematic`, shader packs, `/index/studio/*` analytics (CCU, events, heatmaps, replays, …), studio-AI server lookup |
| thumbnail | 4 | upload (base64 JPEG) / set / delete / list owned thumbnails |
| code-editor / game-server (gsUrl) | 7 | `/code/get-lobby-code`, `/code/get-code-block`, `/code/collab-pull`, `/code/collab-push`, `/code/schematics`, `/schematic/upload-schematic`, `/studio-ai/ask` (§11) |
| social / friends | 37 | `/social/get-social-information` (V), friends/requests, block/ignore, profile, achievements, outfits, cosmetics, reports, privacy settings |
| inventory / currency | 34 | `/social/inventory/get` (V), `/index/premium-currency/wallet` (V), `/index/payment/history` (V), `/social/streak-check` (V), ranks, season pass, daily drop, gift cards, membercores |
| creator / monetisation | 25 | `/social/get-creator-moderation-notices` (V), creator products/sales/payout, game approval/boost, featured-game slots |
| lobby / matchmake | 23 | `/index/lobby/create-personal-world`, `/social/bloxd-matchmake`, `/matchmake/{method}/{room}`, `/matchmake/joinOrCreate/social_updates_{NN}`, parties, invites, lobby social settings |
| misc / diag | 20 | `/index/live-flags` (V), `/version` (V), replay upload/session, push notifications, match history/replay/report, telemetry |

### Calling any endpoint

Raw: build the envelope (§2) with your session's metricsCookies, POST to
the right host (`bloxd.io` for `/index/*`, `social{NN}.bloxd.io` for
`/social/*`, the matchmade game-server host for `/code/*` etc.).

With bloxd.js, every catalog endpoint is a method on `client.api`
(camelCase name derived from the path; the endpoint metadata is on
`fn.endpoint`):

```js
await client.api.getPublishedGamePreviews({ searchQuery: 'party', /* … */ });
await client.api.metricsCookies();                       // contents optional
await client.api.codeGetLobbyCode(contents, { gsUrl }); // game-server: pass gsUrl
await client.api.matchmake(contents, { pathParams: { method: 'joinOrCreate', room: 'classic' } });
```

Or by name/path through the generic callers, which also handle host
selection, PP refresh on 401, and SP re-encode on 420 (one retry each):

```js
await client.callIndex('name/update', { name });          // or '/index/name/update'
await client.callSocial('get-game', { schematicId });     // shard host, text/plain
await client.callGs(gsUrl, '/code/get-lobby-code', contents);
await client.callEndpoint('getGame', { schematicId });    // catalog name or path
await client.studioCall('get-game-stats', { gameAnalyticsId });
client.studio.getGameStats({ gameAnalyticsId });         // studio namespace
```

Caveats: catalog presence means "the web client calls this", not "a guest
may call this" — many endpoints need a logged-in account, a joined room,
or contents fields that are still unresolved (I?). Check the endpoint's
`confidence`/`contents` in `ENDPOINTS` before relying on it. GET endpoints
in the catalog (`authCallbackDiscord`, `latestUpdateLog`, `liveFlags`,
`version`) are fetched without the envelope.

### Notable verified endpoints (pure-Node guest)

- **Search** — `POST social{NN}/social/get-published-game-previews` (**V**).
  `pageNumber` is **1-based**, `searchCategories` is required (computed
  from the query by the client; `[]` works), `platformScope` ∈
  `all|mobile|tablet|desktop`:
  ```json
  {"searchQuery":"party","searchCategories":[],"pageNumber":1,"pageSize":5,
   "onlyFavouriteGames":false,"onlyOwnedGames":false,"onlyApprovedGames":false,
   "schematicIdsToExclude":[],"gameCategories":[],"upAndComing":false,
   "platformScope":"desktop"}
  ```
  → `{results:[{type:"customGame",preview:{schematicId,urlId,name,description,
  gamePublished,gameCategory,ccu,favourites,customThumbnailId,
  customThumbnailVariants,imageBlurhash,rankCategories,engagementScore_*},
  owner}]}`. `pageNumber:0` or missing `searchCategories` → 400 (**V**).
- **Game details** — `POST /social/get-game` `{schematicId}` or `{urlId}`
  → full schematic settings object (22 settings fields + owner/ccu/…);
  435 `{takenDownSchematicId}` if taken down (**V**).
- **Owned drafts** — `POST /social/get-owned-unpublished-games`
  (no contents) → `[]` for a fresh guest (**V**).
- **Profile** — `POST /social/get-player-profile`
  `{"playerLowerCaseName":"<lowercase name>"}` (or `{"playerUrlId":"…"}`)
  → `{player:{name,urlId,ranks,cosmetics,nameColour},releasedGames,
  totalPlayMinutes,matchesPlayed,privacy,lastOnline,playDays,…,
  accountCreatedAt}`. `urlId` is the numeric profile id
  (`bloxd.io/player/<urlId>/<name>`) (**V**).
- **Social info** — `POST /social/get-social-information` →
  `{requests,friends,sameNetwork,hideSocialLocationFrom,…}` (**V**).
- **Rename** — `POST /index/name/update` `{"name":"…"}` →
  `{"nameExists":false}` on success, `{"nameExists":true}` if taken,
  `{"err":"…"}` if refused (429 = too fast) (**V** on own guest). Name
  rules (client): 4–21 chars, letters/numbers/`_` only.
  `POST /index/name/random` (no contents) → `{name}` assigns a random name
  (bundle-verified, not live-tested) (**I**).
- **CCUs / favourites** — `POST /social/get-game-ccus` → CCU map incl.
  customGames total (**V**); `POST /social/get-favourite-games` →
  favourite games list (**V**).

## 5. Error codes

| Status | Meaning | Recovery | Conf |
|---|---|---|---|
| 400 | Malformed/rejected request: bad token template, SP `"N/A"`, all-`"N/A"` metricsCookies, bad search contents, `/code/*` before joining (§11). Body often `{"error":"Request rejected. ..."}` | Fix the request. With a previously-working token, suspect template rotation (§14). Do not blind-retry | V |
| 401 | Stale/missing PP proof (social call with PP `"N/A"`/missing → 401, body `null`), or token secrets don't match the account (same `x`, different `y`/`z`) | Refresh PP via `/index/metrics/cookies`, retry **once**. If metrics itself 401s, the session is dead (web client falls back to a fresh guest; libraries should not, silently) | V |
| 403 | Forbidden | **Stop.** Do not retry; surface to the user | I (client semantics) |
| 420 | Client version stale: SP encodes an old version | `GET /version`, re-encode SP, refresh, retry **once** | V |
| 429 | Rate limited (e.g. renaming too fast) | **Stop.** Do not retry; back off substantially | V (rename), I (general) |
| 435 | User-facing error: body carries `{errorMessageForUser, errorMessageTranslationParams, ...}` plus endpoint-specific fields (e.g. `{takenDownSchematicId}` from get-game) | Show `errorMessageForUser`; not a transport failure | I (bundle helper), V (taken-down shape via catalog) |

bloxd.js mapping (`src/http.js`, `src/client.js`): non-2xx throws
`BloxdError` (subclasses `AuthError` 401, `VersionError` 420,
`RateLimitError` 429, `ForbiddenError` 403) with `.status`, `.body`,
`.url`, `.stop` (403/429), `.retryable` (401/420). The client auto-refreshes
PP once on 401 and re-encodes SP once on 420, then retries once. On
403/429 it latches a stop: further calls throw until `client.resume()` is
called explicitly.

## 6. Joining a lobby: discovery sequence

All steps **V** (guest, own personal world) unless noted. bloxd.js
implements this as `Bot.discover()` (steps 1–3) + `Bot.join()` (4–5).

```
1. [optional] POST https://bloxd.io/index/lobby/create-personal-world
   contents: {setup:{defaultGamemode:"creative", mapType:"flat",
              plugins:{dayNight:true, fallDamage:false, survivalGuns:false}}}
   → {personalWorldLobbyName:"stark_brink_619986"}
   Play URL form: https://bloxd.io/play/worlds?lobby=<lobbyName>

2. POST https://social{NN}.bloxd.io/social/lobby-known-players
   contents: {gameNameWithVariation:"classic", lobbyName}
   → {knownPlayers:[]}
   (The web client asks this before matchmaking; failure is non-fatal.)

3. POST https://social{NN}.bloxd.io/social/bloxd-matchmake
   contents: {gameNameWithVariation:"classic", languages:["en-US","En-GB"],
              inputClass:"pc", lobbyNameOrDiscordContext:"stark_brink_619986"}
              (+ optional partyCode, review:true; client retries:3)
   → {succeeded:true, lobbyName, gameNameWithVariation,
      gameServerHost:"game-server-<random>.bloxd.io"}
```

`gameServerHost` is the gsUrl host (https for HTTP, wss for WS). A fresh
host/room is assigned per join attempt; the room persists while occupied.
In the JS bundles `/social/bloxd-matchmake` appears only as a perf-timing
constant (the caller is WASM matchmaking); the contents above are from
live capture, not the bundle.

### 6.1 Anti-bot gate: trafficCode

Before seat reservation the web client mints a **traffic code** from a
Turnstile (method A) or invisible reCAPTCHA (method B) token. Scripts
load at page boot (reCAPTCHA anchor preloaded; a boot Turnstile token is
prefetched when no fresh cached code exists, accepted for 240 s), but
minting happens at join time, after matchmaking (**V**, fresh-guest
capture 2026-12-26; full write-up in `research/traffic-code.md`):

```
POST https://bloxd.io/index/traffic-code
contents: {x:{b:"<2553-char reCAPTCHA token>"}}     (method B, captured)
       or {x:{a:"<turnstile token>", w:<widgetId>}} (method A)
→ {trafficCode:"<730 chars, segments 36/606/86>"}
```

- Method A: Turnstile sitekey `0x4AAAAAAAa4cz8QxEw-M2SE` (bloxd.io;
  mirrors have their own), `action:"Greenlight"`, **`cData = whamm`**,
  retry/refresh-expired never. Method B: invisible reCAPTCHA sitekey
  `6LcPavIpAAAAANyg3LnQvmaWqESD8DUTRgQ7TRDk`. In headless capture
  Turnstile produced no token and B passed with no click. Null fields
  are deleted from `x`. After a B mint, localStorage
  `bloxd-trafficCode_b_until = now + 7 days` skips Turnstile. Flags at
  capture: `recaptcha_at_join_v1` off, `connect_retry_v1` on. App
  contexts use `/index/app-traffic-code {appCheckToken}` (**I**).
- Cache: localStorage **`bloxd-trafficCode_cache`** = JSON string of
  `{"whamm_<base64(whamm)>_<base64(type)>": {trafficCode, createdAt}}`
  (`type:"anonymous"` for guests). Client drops entries older than
  2376e5 ms (**27.5 days**).

A pure-Node client **cannot mint** a trafficCode, but a browser-minted
one is **reusable from Node for the same account** (**V**): repeated
Node joins with the same code succeeded (ages ~13–17 min, after browser
and Node joins had already used it; egress IPs rotated per connection,
so no strict IP binding), while a different fresh guest with the same
code was rejected — codes are **account-bound**. Supply flow: join once
in a browser as the account you import, copy `bloxd-trafficCode_cache`,
pass it as `Bot.join({trafficCode})` (raw cache JSON accepted;
`extractTrafficCode()` parses it). Server-side lifetime beyond the
test window is unmeasured; 27.5 days is the client's cache policy.

Two join pitfalls pinned live (**V**):

- Without a trafficCode: matchmake + seat reservation succeed, then the
  room rejects the WS join with ERROR `[11][msgpack 53007][msgpack "#IV"]`
  and drops the socket (close 1006). bloxd.js: `TrafficCodeError`.
- The WS handshake must carry browser-like **`Origin: https://bloxd.io`
  and `User-Agent`** headers: without them even a valid code is rejected
  with ERROR code **52239** (empty message). Node's global `WebSocket`
  accepts a non-standard `{headers}` option; `Bot` uses it (with a
  plain-constructor fallback). HTTP UA / `compliance` cookie on the
  reservation are not required.

### 6.2 Seat reservation (stock Colyseus matchmake)

```
POST https://{gameServerHost}/matchmake/joinOrCreate/{gameNameWithVariation}
body (plain JSON, NOT the metricsCookies envelope):
{
  cookies:{origin:"classic"},
  isMobile:false, isUsingCustomGameTexturePack:false,
  generalCookies:{joinDiscord:false, newGo:"c",
                  ...metricsCookies (3PAPISID..3PSIDMCSP),
                  trafficCode:"<from §6.1>",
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
games presumably their variation name — **I**). There is no separate join
token: auth = metricsCookies + trafficCode inside the reservation body.
(The captured body included a `compliance` cookie; bloxd.js omits it and
the reservation still succeeded in the no-trafficCode live test, so it is
not required at this step.)

### 6.3 WebSocket

```
wss://{gameServerHost}/{processId}/{roomId}?sessionId={sessionId}
```

Standard Colyseus. Plain 101 upgrade, no subprotocol, no auth headers.
Node's global `WebSocket` connects fine (**V**, Node 24). First frames:

| Dir | Frame | Meaning |
|---|---|---|
| ← | `[10][len "<reconnectionToken>"][len "schema"][schema bytes]` (~1.3 KB) | JOIN_ROOM + schema reflection |
| → | `[10]` (1 byte) | JOIN_ROOM ack |
| ← | `[14][schema state]` (~133 B) | ROOM_STATE (entities/items maps, own Player) |
| ← | `[15][patch]` ~19.7/s | ROOM_STATE_PATCH |
| ← | `[13][msgpack type][msgpack payload]` | ROOM_DATA (§9) |
| → | `[17][0xcd <typeByte> 0x26][obfuscated payload]` | ROOM_DATA_BYTES (gameplay, §10) |
| → | `[13][0xcd <hi> <lo>][msgpack payload]` (rare) | ROOM_DATA (analytics/fingerprint-ish, **I**) |
| ← | `[11][msgpack code][msgpack message]` | ERROR (e.g. 53007 `"#IV"` on trafficCode-less join, **V**) |

No WS ping/pong frames observed; keepalive is application-level (§9,
type 126). No extra compression observed (chunk payloads are raw binary
inside msgpack `bin`; permessage-deflate not negotiated in capture).

Exact implementation sequence: metrics/cookies → [create-personal-world]
→ lobby-known-players → bloxd-matchmake → traffic-code → joinOrCreate/{game}
→ WS `/{processId}/{roomId}?sessionId=` → ack `[10]` → decode 14/15/13.

## 7. Colyseus framing

Game transport is **Colyseus** (same matchmake + room protocol as
`social_updates`, §12) with a WASM game core. Protocol bytes:

| Byte | Name | Dir | Payload |
|---:|---|---|---|
| 10 | JOIN_ROOM | ← server, → ack | Server: `[len reconnectionToken][len serializerId="schema"][schema reflection bytes]`. Client acks with bare `[10]` |
| 11 | ERROR | ← | `[msgpack code][msgpack message]`, e.g. code 53007, message `"#IV"` (**V**) |
| 12 | LEAVE_ROOM | → | Bare `[12]` presumed; leave was not captured (browser close = socket drop) (**I**). bloxd.js `disconnect()` sends it before closing |
| 13 | ROOM_DATA | ← mostly, → rare | `[msgpack int type][msgpack payload]` (§9). Client→server instances have randomized type ids (§10) |
| 14 | ROOM_STATE | ← | Colyseus schema-encoded full state (§8) |
| 15 | ROOM_STATE_PATCH | ← | Colyseus schema-encoded patch, ~19.7/s in capture |
| 17 | ROOM_DATA_BYTES | → | `[0xcd][typeByte][0x26][obfuscated payload]` — msgpack uint16 type id `(typeByte << 8) \| 0x26`, typeByte/payload transform reversed, keyed by recv type 84 (§10) |

bloxd.js: `PROTOCOL` constants + `parseFrame(frame)` → `{kind, protocol, …}`
with kind `join|error|state|patch|data|dataBytes|leave|unknown`; `Bot`
events `raw`, `join`, `state`, `patch`, `message`, `error`, `close` plus
the typed events in §9.

## 8. Schema state (frames 14/15)

Colyseus schema encoding, **decoded by bloxd.js** (`src/schema.js`, zero
deps, own implementation; notes in `research/schema-state.md`). Verified
by replaying all captured sessions (phase5–12): 8 ROOM_STATE + 10,506
patches, 124,895 changes, **0 decode errors** (**V**).

### Reflection (in JOIN_ROOM)

The reflection payload (~1.3 KB) is itself schema-encoded state of
`Reflection{types: array<ReflectionType>, rootType: number}`,
`ReflectionType{id, extendsId, fields: array<ReflectionField>}`,
`ReflectionField{name, type, referencedType, childPrimitive, quantized}`.
Fields flatten parent-first along `extendsId` — that order is the field
index space. Collection elements are `referencedType` (schema type) or
`childPrimitive` (with `referencedType: -1`). Bloxd's types (**V**):

| Type | Extends | Fields |
|---:|---:|---|
| 0 root | — | `entities: map<1>`, `items: map<7>`, `tickCounter: number` |
| 1 entity base | — | `type, name, x/y/z (number), x/y/zRotation (float32), followingEId, followingOffset: array<number>, shouldMatchFollowingEntityRotation` |
| 2 player/mob | 1 | `scale, speed, jumping, crouching, cameraPitch, armSwinging, heldItemName, heldItemEnchantmentTier, pose, ridingVehicleEId, meshOffset: array<number>, baseRenderHeading, armour: map<4>` |
| 3 mob | 2 | `variation, ownerDbId, metaInfo, aiState: uint8` |
| 4 armour piece | — | `itemName, enchantmentTier` |
| 5 mesh entity | 1 | `meshKind, meshOpts, pose, leaderboardTop` |
| 6 sound entity | 1 | `soundName, volume, refDistance, maxHearDist, rate` |
| 7 dropped item | — | `id, amount, x, y, z, size, attributes` |

### Wire format

- Payload = structures; `0xff` + `number` refId switches structure, ops
  before the first switch apply to the root (refId 0). E.g. ROOM_STATE:
  `82 0f` tickCounter=15, `ff 00 80 01 81 02` entities/items maps,
  `ff 01 80 00 a2 "-1" 03 d5 02` entity ADD (index 0, key `"-1"`,
  refId 3, `0xd5` TYPE_ID, concrete type 2), `ff 03 80 a6 "Player" …`.
- Schema field op byte: top two bits operation (0 REPLACE, 64 DELETE,
  128 ADD, 192 DELETE_AND_ADD), low bits field index. DELETE carries no
  value. Map/array ops: operation byte + `number` index (map ADD then
  carries the string key; later ops use the index only — the one captured
  entity delete is `ff 01 40 07`). Array ADD on an occupied index
  inserts; CLEAR=10, REVERSE=15, MOVE family and `*_BY_REFID` exist in
  the format (**I**, bundle decoder; never seen in captures).
- Schema/collection values are `number` refIds, optionally followed on
  ADD by `0xd5` + concrete type id (polymorphism).
- Primitives use MessagePack-style tags with **little-endian** payloads:
  `number` fixint/`0xca` f32/`0xcb` f64/`0xcc..0xcf` uint/`0xd0..0xd3`
  int; `string` `0xa0|len`/`0xd9`/`0xda`/`0xdb`; `boolean` one byte 0/1;
  fixed-width `float32`/`uint8`/… untagged LE.
- The server encodes even field updates as ADD (124,894 ADD + 1 DELETE
  in captures; REPLACE never seen). The first patch resends the own
  player wholesale — re-ADD of the same ref/key is an update.

### Observed values (**V**)

Own player: typeId 2, `type:"Player"`, `pose:"standing"`, id `"-1"` in a
fresh world (other ids when rejoining), spawn (0,0,0) → movement patches
update x/y/z (phase5: (-0.5, 1, 3.5) by patch 3, 84 distinct positions).
`tickCounter` monotonic (phase5 15 → 2329). Mobs typeId 3
(Sheep/Cow/Pig, `variation:"default"`, `aiState` 2–5), up to 14
entities. `items` and `armour` were always empty and types 5/6 never
appeared in captures — decoder handles them generically, covered by
synthetic tests only (**I** for those paths).

bloxd.js: `bot.state` (live root), `bot.entities` / `bot.items` (Maps),
`bot.players` (Player subset by id), events `entityAdd`/`entityRemove`
(id, entity), `entityUpdate` (id, entity, changedFields), `item*`
likewise, `schemaChange` (raw change list); raw `state`/`patch` byte
events kept. Standalone: `SchemaDecoder`, `parseReflection`,
`defineSchema` exports. Alive/pose/position live here; health lives in
ROOM_DATA type 17 (§9).

## 9. Server → client ROOM_DATA message catalog

Frame: `[13][msgpack int type][msgpack payload]`. Payload is a msgpack
map, or msgpack `bin` wrapping a custom binary layout
(chunk/entity/cosmetics/collab). **Type ids are stable across sessions**
(verified in 3 sessions). Msgpack ext type `0xd4 0x72 …` appears inside
some type-17 payloads (Infinity values, e.g. skyBox distances) — a decoder
must handle fixext.

| Type | Encoding | Fields / meaning | Status |
|---:|---|---|---|
| 17 | msgpack map | Client options / player props partial updates. Join burst: full options (~140 keys: `playerZoom, initialHealth, blockReach, walkingSpeed, jumpAmount, skyBox, fogColourOverride, secsToRespawn, canFly, _health, _shield, _totalMaxHealth, maxHealth, maxShield, _pendingSpawn:[x,y,z], creative, canEditCode, _canSeeWorldCode, shopInfo, lobbyManage, chatChannels, customButtons, headerChips, …`); then small updates (headerChips day progress ~2/s, seasonPassLiveXp, currencyAmounts, music). Health: `_health/_shield/maxHealth/maxShield/_totalMaxHealth`; respawn: `_pendingSpawn`, `secsToRespawn`, `useRespawnButton` (no death captured) | V |
| 35 | msgpack `{messageType, data}` | Named plugin/system messages: `refetchCode`, `freeCamPerms {key: creative/canEditCode/owner, value: true}`, `Plugin\|Achievements {achKind: snapshot/unlock/progress, …}` | V |
| 37 | msgpack `{content:[{str, style:{colour}},…], chatMsgId?}` | Chat/system messages. Own chat echoed with crown icon + `entityName`; join/welcome/day-night system lines; `str` may be `{translationKey, params}` | V |
| 43 | msgpack `{craftingRecipeItemName, recipesForItem:[{requires:[{items,amt}],produces,station}]}` | Crafting recipes (join burst) | V |
| 56 | msgpack bin, Avro | Code collab server→client, 14-field record (§11.2): action (`Joined/Updates/Presence/RemoteCursor/ForceClose/LobbyFilesChanged/EngineSettings`), docKey, version, editorCount, peers JSON, updates JSON, playerId/name/colour, anchor/head, existingCursors/files/engineSettings JSON | V |
| 89 | bin, up to ~35 KB | **Chunk data**: Avro string header `"chunkX\|chunkY\|chunkZ\|dimension"` (32-block chunks) + binary terrain. 41 chunks at join | V |
| 4 | bin 59 B | Movement correction: `[04][f64 x][f64 y][f64 z]…` server position after rejecting/freezing client movement (§10) | V (layout partial) |
| 100 | msgpack `{index, name, amount, attributes, setSlotAckSeq}` | Inventory slot set (Torch, Cyan Torch at join) | V |
| 117 | bin wrapping JSON | Full inventory: JSON array of 36 slots `[{name,amount,attributes:{customAttributes:{}}},null,…]` + trailing data | V |
| 116 | msgpack `{eId, settings:{opacity,canAttack,zIndex,canSee,showDamageAmounts,meshScaling,nameTagInfo,_isAlive,_invincible,…}}` | Entity settings (own + mobs) | V |
| 45 | bin 348 B | Cosmetics: `hat/hat_none, head/head_0, back, body, legs, shoes, eyebrows, …` key/value strings | V |
| 11 | bin 57 B | Entity spawn/event; contains a sound name (`sheepBaa`) + floats (mob spawn) | I |
| 84 | bin, ~35–45 B | Join; Avro `[string entityId][array<long> keyBytes][long 120000][00 01 00 00]` — own entity id + **send-obfuscation key list** (§10) | V |
| 111 | bin | Join ×4; contains player name + binary (player identity/profile) | I |
| 63 | bin 25 B | Join (zeros + floats; spawn/position) | I |
| 23 | bin 5 B zeros | Join | unknown |
| 64 | bin 12 B | Join | unknown |
| 126 | bin 1 B | Periodic ~10 s ping/keepalive; value increments | V |

Block change was **not** captured as a distinct recv type in own world
(clicks while not pointer-locked didn't break/place); terrain updates
presumably arrive as type-89 chunk re-sends or schema `items` —
**unverified**.

Player list / props semantics (static + captures): there is no separate
player-list ROOM_DATA type in captures — the authoritative player list
is schema `entities` (§8, `bot.players`), with chat `entityName` /
collab presence only filling gaps. Own health/shield and respawn state
live in type-17 props (`_health`, `_shield`, `maxHealth`, `maxShield`,
`_totalMaxHealth`, `_pendingSpawn`, `secsToRespawn`,
`useRespawnButton` — field presence **V**, no death captured); alive /
invincible flags live in type-116 entity settings (`_isAlive`,
`_invincible`). Death/respawn **frames** (send plain type for respawn,
any recv death type) are **unknown**: `respawn`/`wakeUp` are
WASM-internal commands with no JS logical enum entry (§10), and
`StopSleeping:78` is a different action. Type 84's `120000` field is
constant in every capture; whether the server re-keys after 120000 ms
is **unknown** (no second type 84 captured, no JS bundle code reads the
field — the WASM core owns the key). bloxd.js re-derives the send key
on any later type 84 and emits `rekey` (unit-tested). A join can also
be rejected with a Colyseus ERROR frame instead of ROOM_DATA: after the
movement experiments (§10) the research account's next join got ERROR
code `44559`, `moderation:bannedForCheating` (24 h,
`moderation:reasonCheatHacking`) — anti-cheat accumulation is real;
stop at the first type-4 correction.

bloxd.js `Bot` typed events for these: `props` (17, also merged into
`bot.props`), `chat` (37, plus extracted `text`), `collab` (56, parsed
14-field record via `parseCollabMessage`, `presence` aliases `peers`,
raw bytes kept), `chunk` (89, `{header, chunkX, chunkY, chunkZ,
dimension, terrain, bytes}`), `inventory` (100 `{slot}`, 117
`{slots, bytes}`; full inventory also on `bot.inventory`), `ping`
(126), and `message(type, data)` for every ROOM_DATA frame.
`bot.players` is schema-backed (§8); chat `entityName` / collab
presence only fill gaps before state arrives.

## 10. Client → server: the obfuscated channel (reversed)

Client→server gameplay messages are ROOM_DATA_BYTES (**V**):

```
[17][0xcd][typeByte][0x26][obfuscated payload]
```

The transform is **reversed and implemented in pure Node**
(`research/send-obfuscation.md` for evidence: 11 captured sessions,
22,497 frames, known-plaintext chat, WASM-memory inspection, and
chosen-key oracle runs in an own guest world). The key material is the
server→client ROOM_DATA **type 84** message (§9): Avro
`[string entityId][array<long> keyBytes][long 120000][00 01 00 00]`,
where `keyBytes` are bytes 0–255 of length `N` (11–19 observed). Then:

```
block[j]  = 0x5e ^ key[j] ^ key[(j + 5) % N]
typeXor   = key[2] ^ key[6] ^ 0x5e ^ ((N + 24 + 16*floor(N/16)) & 0xff)
typeByte  = plainType ^ typeXor
cipher[i] = plain[i] ^ block[i % N] ^ ((i + 3*P) & 0xff)    P = plain length
```

- Deterministic (no nonce/counter): repeating a chat in one session
  gives a byte-identical frame. Length-preserving; keystream period
  is exactly `N`, and depends on payload length via the `3*P` term.
- `120000` may be a re-key interval (ms); no rotation was observed and
  no JS bundle code reads it (WASM core). bloxd.js re-derives on any
  later type 84 (`bot.sendKeyRotationMs`/`rekeyCount`, `rekey` event;
  unit-tested) so a server re-key is handled whenever it happens. The
  `typeXor` length term is validated for `N = 11..19` only.
- Client→server ROOM_DATA (13) analytics frames use the same type-byte
  mapping; their msgpack payloads were byte-identical across sessions.
  One fixed `[17][msgpack 128][20 B]` frame is identical in every
  session and unmapped.
- JS-side logical ids are **not** wire plain types: JS `Chat:49` is
  wire **64**; JS `CodeCollab:89` does match wire 89. JS passes
  msgpack positional arrays to the WASM core via a command ring; the
  core converts to Avro-like wire plaintext, transforms, and writes
  frames to a net-out ring that JS drains to the WebSocket.
- The bundle's `"OBFSUCATED"` string is an unrelated anti-tamper
  identifier-name check near the Avro `/code/*` schemas.

Observed client→server kinds (plain type after de-XOR):

| Plain | Kind | Size / rate | Plaintext notes | Status |
|---:|---|---|---|---|
| 18 | Movement/input tick | 148–149 B frame, ~26/s, even idle | 144–145 B record mapped below (pos/yaw/pitch/speed/flags/vecs/counter/target/`"v2"`); encoder round-trips 21,189 captured plains; counter = ROOM_DATA recv count (below) | V (schema), partial (live) |
| 20 | Periodic A | 84 B, ~9 s | 80 B = ten LE f64s `[24,160,48,96,168,20,0,0.5,1.8,1]` (render/settings) | V |
| 26 | Periodic | 10 B frame, ~10 s | 6 B: `02` + 5 varying bytes (counter + hash-like) | V |
| 29 | Periodic | 5 B, ~4 s | plain `[00]` keepalive | V |
| 32 | Big periodic | ~1.55 KB, ~10 s | analytics/feature-flag snapshot (strings: `rust_webgl2`, `mouseOnly`, `unexposed`, `control`, `wasm`, …) | V |
| 36 / 56 | Join one-offs | 6 B | plains `[04 04]` / `[02 00]`; 56 sent right before chunk burst (ready ack?) | V |
| 41 / 57 | Session kinds | 21 B / 19 B frames | `"SpecialAction1"` string records around editor interactions | V |
| 42 | Periodic | 5–6 B, ~10 s | zigzag varint = same ROOM_DATA recv-count ack as the movement counter | V |
| 51 | Join/settings | 46 B + 18 B | Avro string pairs (`"crosshairCode"`, `"chatOff"`); `bot.sendSetting()` | V |
| 64 | Chat send | text + 6 B frame | Avro `[string text][[null,string] channelName]`; null channel `00` **V**, string channel `02` + string **I** (bundle `[Bv, pv]` encoder, pv = channelName) | V/I |
| 85 | Periodic | 12 B, ~9.5 s | 8 B f64 `-10` | V |
| 89 | Code collab | 27 B Join/Leave, 29 B Cursor ~2 s; larger on Push | 9-field Avro record (§11.2) | V |
| 106 | Periodic/action | 8 B | 4 B plain (`08 00 00 00`…) around clicks | V |
| 113 | Chunk request | 25–45 B join burst | `[string "chunkX\|chunkY\|chunkZ\|dimension"][null][null][string tag][null]`; 41-chunk burst below | V |
| 121 | Periodic/action | 25 B | 21 B plain around clicks | V |

Movement plaintext (18), offsets in bytes (**V** from captures;
field names yaw/pitch/vec/target inferred from values):

```
0/8/16  f64 x/y/z position        24  f64 yaw (0 = +z, pi/2 seen)
32      f64 pitch (0 captured)    40  f64 forwardSpeed (4 = W held)
48-58   11 boolean flags          [0]=jump (Space), [10]=left click tick
59      vecA: 06 + 3xf64 + 00    (0,0,1) captured
85      vecB: 06 + 3xf64 + 00    (0,0,1) captured
111     counter zigzag varint     = cumulative ROOM_DATA (13) frames received
                          at send time (ack; exact 11,608/11,608 ticks)
var     target: 06 + 3xf64        (0,0,0) idle; looked-at block coords
+25     4 zero bytes              +29 string "v2"
```

Live movement root cause (**V**, `research/movement.md`): the offset-111
counter is **not** a tick/clock counter — it equals the cumulative
number of server→client ROOM_DATA (protocol 13) frames received at send
time, exact in **11,608/11,608** captured movement ticks; plain type 42
carries the same ack. With the correct ack counter (plus join one-offs,
periodics and early ticking), pure-Node sessions in the research
account's own world walked **12–22 blocks** (best 22.067) before the
server sent a recv type-4 correction and froze movement for the
session — so indefinite sustained movement is still **unproven**.
Remaining candidates: plain type 26's hash-like field, plain type 32
snapshot validity, trafficCode age/account reputation, exact
physics/collision. After repeated experiments the account received a
24 h `bannedForCheating` moderation ban (ERROR 44559, §9): treat
corrections as a hard stop signal, not something to push through.
`bot.walkTo`/`look`/`jump` are implemented and unit-tested but were not
cleanly live-verified end-to-end before the ban.

Chunk requests (113): at join the client requests 41 chunks around its
chunk (32-block chunks), nearest first — squared-offset shells 0–4 in
full plus the 8 squared-offset-5 chunks with `|dy|=1`. The `tag`
string is `"d"` on every 4th burst request, otherwise a per-world
constant (`"0|-1|1"`, later `"wh:in#…"`; meaning **unknown** — no JS
bundle code constructs it, so it comes from the WASM core or the
server; `chunkTagForIndex()` reproduces the pattern). Live:
`requestChunksAround()` with tag `"d"` for all 41 returned 41/41
chunk frames with matching headers, so the constant is not required
for basic chunk delivery.

JS-side **logical** message enum (chunk 332, module 43931) — what JS
passes to the WASM core, **not** wire plain types (**I**, from bundle):

```
Chat:49, UiRequestResponded:91, CodeCollab:89, SetCustomLobbyBlock:60,
UpdateBook:56, UpdateBoard:33, UpdateMyCosmetic:45, PlayEmote:90,
ReqDiscordReportKey:9, UserReport:11, LobbyReport:12, CustomGameReport:13,
IgnoreUser:34, ShopMenuChanged:26, GeneralCookieSet:72, CompleteTask:69,
OpenIronChest:80, ChangeIronChestPasskey:81, StopSleeping:78,
AnalyticsUpdate:3, AchievementRequest:97, GameCodeMessage:98,
CreatorPurchaseAnswer:99, UiRequestResp:15, QteResponse:16, ItemBought:25,
LeaderboardRequest:40, UpdateNameTag:53, LobbyManage:96
```

Encoders convert objects to positional arrays, e.g. CodeCollab:
`[kU, jU, nU, EU, KU, cU, RS, WS, mS]`; Chat `{Bv: text, pv: channelName}`
→ `[text, channelName]`, which the core turns into the Avro wire
plaintext above (channel names from props `chatChannels[].channelName`;
`encodeChatPlain`/`decodeChatPlain` exported, string branch **I**).
Other positional encoders identified from module 43931 + call sites
(all **I**, wire plain type **unknown** — do not send with the logical
id): UiRequestResponded `[id, accepted]`, UiRequestResp
`[zv=id, Yv=accepted, dv=5]`, SetCustomLobbyBlock `[cv=pos array,
ov=blockId]`, UpdateBook `[UI=pages, eI=title, RI=published]`,
UpdateBoard `[Uv, ev, Rv, Wv]`, UpdateMyCosmetic `[lU, GU]`,
PlayEmote `[Fv=emote]`, UserReport `[xv=playerId, av=chatMsgId, policy,
GI=details, Av=contextChatMsgIds]`, Lobby/CustomGameReport
`[policy, GI=details]`, IgnoreUser `[uI=playerId]`, GeneralCookieSet
`[wG=key, pG=value]`, AchievementRequest `[JSON string]`,
GameCodeMessage `[mI, lI]`, CreatorPurchaseAnswer `[Lv, accepted, Cv]`;
raw-object payloads (no positional encoder): ItemBought
`{categoryKey, itemKey, shopVersion, userInput}`, LeaderboardRequest
`{category, timeframe, seeTop}`, QteResponse `{qteId, qteResponse}`,
LobbyManage, UpdateNameTag, ShopMenuChanged, StopSleeping,
CompleteTask, ReqDiscordReportKey. Exported as `LOGICAL_SEND_TYPES` /
`LOGICAL_SEND_ENCODERS` (wire `null` = unknown).

**Block place/break, inventory click/use, respawn: unknown.** None has
a JS logical enum entry; they are WASM-internal command-ring operations
(`selectHotbarSlot`, `swapInventorySlots`, `moveInventoryItem`,
`quickMoveInventoryItem`, `removeInventoryItem`, `craftRecipe`,
`respawn`, `wakeUp`, attack/use/interact, …) with no JS positional
encoder and no identified wire plain type. Captured correlates only:
movement flag [10] (left-click tick) + target block coords, and plains
106/121 around clicks. Recv side is known for inventory (types
100/117, §9); block-change and death recv types are unidentified. No
encoders are implemented for these — plaintext shapes are not solid.

bloxd.js consequence: `bot.sendChat(text, channelName?)`,
`bot.collabJoin()`/`collabPushWs()`/`codeSubmit()` (§11),
`bot.requestChunk()`/`requestChunksAround()`, `bot.sendSetting()`,
`bot.move()`/`sendMovement()`/`walkTo()`/`look()`/`jump()` (sustained
movement partial, above; stop at corrections), `bot.exportWorld()`
(dry-run by default, §11.3) and the
`bot.sendGameplay(plainType, plainBytes)` escape hatch
work once type 84 has arrived (`'localPlayer'` event;
`bot.sendKey`/`bot.entityId` are set). Plaintext codecs
(`encode/decodeCollabPlain`, `encode/decodeChunkRequestPlain`,
`encode/decodeMovementPlain`, `encodeSettingPlain`, `encodeChatPlain`/
`decodeChatPlain`, `parseCollabMessage`) and `COLLAB_ACTIONS` /
`CHUNK_REQUEST_OFFSETS` / `chunkTagForIndex` / `LOGICAL_SEND_TYPES` /
`LOGICAL_SEND_ENCODERS` are exported. `bot.send(frame)` remains the raw escape hatch. Live
pure-Node sending requires a joined session, i.e. a user-supplied
trafficCode (§13); chat/collab/chunk correctness is verified live,
movement frame correctness byte-for-byte against captures.

## 11. World Code collab

The editor opens with F8 (`OpenCodeEditor` keybind) or Esc-menu → Code
Editor. Code read/write is plain HTTP on the game server — no WS, no
obfuscation — **but** it is gated on a joined session (below).

### 11.1 HTTP endpoints (Avro-in-envelope)

All `POST https://{gameServerHost}/code/…` with the standard
`{metricsCookies, contents}` envelope, where
`contents = {type: "Cx", data: [...Avro bytes as JSON number array]}`
(**V**, capture; this supersedes the early static-analysis guess of
protobuf bodies for `/code/*`).

Avro schemas are in the main bundle (`avsc` `Type.forSchema`, **not**
protobuf). All records start with
`{gameNameWithVariation: string, lobbyName: string, …}`:

| Endpoint | Extra Avro fields | Response (captured) | Conf |
|---|---|---|---|
| `/code/get-lobby-code` | `path: [null, string]` (e.g. `"index.js"`) | `{code: "<full current index.js source>"}` — the server **does** send current code | V |
| `/code/get-code-block` | `pos` | code-block editor state | I |
| `/code/collab-pull` | `docKey: string, fromVersion: int` | `{updates: "[]", version: 0}` (`updates` is a JSON string) | V |
| `/code/collab-push` | `docKey: string, version: int, updates: string` | `{success:true}` | V |
| `/code/schematics` | `request: string` (JSON: `{action:"preview"\|"state"\|"profile"\|"upload"\|"rename"\|…, path, …}`) | `{assets:{}, revision:0}` for `state`; `{previewBase64}` for `preview` (I) | V (`state`), I (other actions) |

Export/schematic Avro schemas (`upload-schematic`,
`download-schematic`, `cancel`, `save-to-profile`, `load-from-profile`)
are extracted in §11.3 (**I**, bundle call sites; not live-verified).

Verified byte layout example — collab-pull `data` for
`classic` / `stark_brink_619986` / `lobby:index.js` / `0`:

```
0e "classic"  24 "stark_brink_619986"  1c "lobby:index.js"  00
```

(Avro: zigzag-varint string lengths `0x0e=7`, `0x24=18`, `0x1c=14`, int 0.)

Editor-open sequence (**V**, in browser, after joining):

```
POST /code/get-lobby-code   avro{gameNameWithVariation, lobbyName, path:"index.js"}
  → {code:"<full current index.js source>"}
POST /code/schematics       avro{gameNameWithVariation, lobbyName, request:"{\"action\":\"state\"}"}
  → {assets:{}, revision:0}
POST /code/collab-pull      avro{gameNameWithVariation, lobbyName, docKey:"lobby:index.js", fromVersion:0}
  → {updates:"[]", version:0}
```

**Gating (V, live tests 2026-12-26):** `/code/*` is gated on an active
**code-editor session** for the account in that lobby — not merely on
joining. HTTP **400** `{"error":"Request rejected. ..."}` before
joining, after a seat reservation, after a successful pure-Node
`Bot.join()` (trafficCode supplied), and while the same account was
in-room via a browser with the editor closed. The editor session is
registered by the WS collab Join (§11.2), which bloxd.js sends from
pure Node: **`bot.collabJoin()` opens the gate** (verified live in the
guest's own world, no browser editor): get-lobby-code (1925 chars) →
collab-pull `{updates:"[]",version:0}` → HTTP collab-push append
`[{clientID, changes:[1925,[0,"","// comment",""]]}]` →
`{success:true}`, version 1, marker in code → revert push → version 2,
code byte-identical → WS `collabPushWs` → version 3 → WS revert →
version 4, byte-identical → `codeSubmit({keepOpen:true})` on unchanged
code → type-56 `ForceClose` (`"keptOpen"`) and the gate closes (400);
`collabJoin()` reopens it with doc version reset to 0;
`collabLeave()` closes it (400). ChangeSet JSON sections: number =
retain that many UTF-16 units, `[deleteLen, ...lines]` = replace with
`lines.join("\n")`.

bloxd.js: `getLobbyCode(client, gsHost, {lobbyName, path?})`,
`collabPull(client, gsHost, {lobbyName, docKey?, fromVersion?})`,
`collabPush(client, gsHost, {lobbyName, docKey?, version, updates})`,
`schematics(client, gsHost, {lobbyName, action|request})`, schemas in
`CODE_SCHEMAS`, Avro codec in `src/avro.js`.

### 11.2 WS collab (`sendCodeCollab`)

Client → server is plain type **89**, a 9-field Avro record (**V**:
decoded captures + bundle positional encoder
`[kU, jU, nU, EU, KU, cU, RS, WS, mS]`; `[null,T]` unions are `00` or
`02` + value):

| # | Field | Type | Used by |
|---:|---|---|---|
| 0 | action | enum long | `Join 0, Leave 1, Push 2, Cursor 3, Submit 4, ReloadAsVariation 5, CreateFile 6, RenameFile 7, DeleteFile 8, SetEngine 9, RenameFolder 10, Run 11` |
| 1 | docKey | string | `lobby:<path>` or `codeBlock:x,y,z` |
| 2 | version | `[null,long]` | Push base version; Run runId |
| 3 | updates | `[null,string]` | Push updates JSON; Submit `"keepOpen"`; ReloadAsVariation variation; SetEngine engine |
| 4/5 | anchor/head | `[null,long]` | Cursor selection |
| 6 | flag | `[null,boolean]` | Leave only (bundle `RS = !!arg \|\| null`; semantics unknown) |
| 7/8 | pathA/pathB | `[null,string]` | Create/Rename/Delete file/folder paths |

Captured shapes: Join/Leave 23 B (all-null after docKey), Cursor 25 B
~every 2 s (anchor=head=cursor offset), Push carries version + updates
JSON `[{clientID, changes}]`. Push goes over WS when the updates JSON
length is `<= 14000` (`COLLAB_PUSH_WS_MAX_LENGTH`, bundle constant),
else HTTP `/code/collab-push` (**I**).

Server → client is ROOM_DATA type **56**, a 14-field Avro record:
action (`Joined 0, Updates 1, Presence 2, RemoteCursor 3, ForceClose 4,
LobbyFilesChanged 5, EngineSettings 6`), docKey, version, editorCount,
peers JSON, updates JSON, playerId, playerName, colour, anchor, head,
existingCursors JSON, files JSON, engineSettings JSON (unions as
above; field names from the bundle's `codeCollab` event mapping).
Join answers `Joined` (peers `[{playerId,playerName,isEditor,colour}]`,
existingCursors `[]`) + `EngineSettings` for docKey `"lobby"`
(`{worldCodeEngine:"ses",engineLocked:true,fallback:null}`); each Push
echoes `Updates` with the new version; Submit answers `ForceClose`
and closes the editor gate (re-Join to reopen, version resets to 0).

bloxd.js: `bot.collabJoin/collabLeave/collabCursor/collabPushWs/
codeSubmit/collabRun/collabCreateFile/collabRenameFile/
collabDeleteFile/collabRenameFolder/collabSetEngine/
collabReloadAsVariation/collabSend`, codecs `encode/decodeCollabPlain`,
`parseCollabMessage`, `COLLAB_ACTIONS` / `COLLAB_RECV_ACTIONS`.
Join/Leave/Cursor/Push/Submit live-verified (**V**);
CreateFile/RenameFile/DeleteFile/RenameFolder/SetEngine/Run shapes are
verified against bundle call sites (chunk 267: docKey is
`lobby:<activePath>` — the editor's active file, not necessarily
`index.js`; pathA = new/from path, pathB = to path, SetEngine carries
the engine in `updates`, Run carries runId in `version`) but **not**
live-tested (**I**). Lobby code paths are validated client-side
(`isValidLobbyCodePath`: ≤64 chars, `.js` not `.min.js`/`.bundle.js`,
`.ts`/`.d.ts`, no leading `/`, no empty/`.`/`..` segments); answers
presumably arrive as type-56 `LobbyFilesChanged`/`EngineSettings`.
`lobbyDocKey()`/`codeBlockDocKey()` helpers exported.

### 11.3 Export / schematic / publish (**I**, static only)

Export is a **chat command**, not collab Submit: the export button
sends `//export` (or buys the shop item), `//export <name>` names the
export, and the ConfirmGameUpdate popup answers by sending
`//export <answer><token>` (answer prefix constants not extracted).
The server then drives plugin popups (`Plugin|WorldBuilder|ExportWorld`
/ `SaveSchematic` / `LoadSchematic` / `ListSchematics`, recv type 35
family); choosing an action answers with one POST below, closing the
popup answers `cancel` (one-shot guard: exactly one POST per popup).

Avro schemas (main bundle, all records start
`{gameNameWithVariation, lobbyName, …}`):

| Endpoint | Extra fields | Transport / response |
|---|---|---|
| `POST {gs}/schematic/download-schematic` | `name: string, includeLobbyCode: boolean` | Cx contents; `{buffer:{data:[...]}}` → saved as `<name>.bloxdschem` |
| `POST {gs}/schematic/save-to-profile` | `schematicId: [null,string]` (null = new), `name, description: string, includeLobbyCode: boolean` | Cx contents (client first checks live counts / asks before overwriting a populated game) |
| `POST {gs}/schematic/load-from-profile` | `schematicId: string` | Cx contents |
| `POST {gs}/schematic/cancel` | — | Cx contents |
| `POST {gs}/schematic/upload-schematic` | `schematic: bytes` (`.bloxdschem` file) | binary body: base64 Avro `{metricsCookies: map<string>, contents: bytes}` (§2); JSON response |

Publishing is `POST /social/update-schematic` with contents
`{texturePack, clientSideSchematicData, agreedPublishingPolicyVersion}`.
`clientSideSchematicData` is exactly 21 fields (`schematicId, name,
description, gamePublished, gameCategory, defaultGamemode,
voidDeathHeight, disableKeepInventory, disableTpRequests,
disableLobbySpawn, disableMobs, disableSpawnProtection,
disableFallDamage, worldBorder, hideLobbyCode, enableSmpMarketplace,
enableSurvivalGuns, enableSpawnReset, enableDayNight, persistWorld,
persistInventory`); `gamePublished` is the publish flag. The policy
version is a **bundle constant, currently 1**
(`PUBLISHING_POLICY_VERSION`): the form first saves with no version,
and only on the 435 user error `worldBuilder:publishingPolicyRequired`
shows the policy popup and retries with
`agreedPublishingPolicyVersion: 1`. It is not fetched from the server
in the observed call path.

bloxd.js: `bot.exportWorld(name?, {confirm})`,
`exportChatCommand()`, `planSchematicRequest()` /
`schematicRequest()` / `downloadSchematic()` /
`saveSchematicToProfile()` / `loadSchematicFromProfile()` /
`cancelSchematic()` / `uploadSchematic()`,
`buildUpdateSchematicContents()` / `publishSchematic()`,
`SCHEMATIC_SCHEMAS` / `CLIENT_SIDE_SCHEMATIC_FIELDS`. **All dry-run by
default**: they construct and return the exact request plan and send
nothing; sending needs `{dryRun: false}`, and publishing publicly
additionally needs `{confirmPublish: true}` (without it a publish
request is downgraded to a plan even with `dryRun: false`).
`client.publishGame()` defaults the policy version to 1 and re-sends
the 21 form fields. None of this was live-verified (ban); whether the
server gates `/schematic/*` on the popup state is unknown.

## 12. `social_updates` room

Same Colyseus stack, on the social shard (**V** in capture):

```
POST https://social{NN}.bloxd.io/matchmake/joinOrCreate/social_updates_{NN}
body (plain JSON): {metricsCookies, hidden:false}
→ {room:{...name:"social_updates_28", clients:~900-990, processId, roomId}, sessionId}
WS wss://social{NN}.bloxd.io/{processId}/{roomId}?sessionId=…
```

JOIN_ROOM ack as usual, then server `[13][02]`-style ROOM_DATA every ~10 s
and one client `[17]…` 23 B frame shortly after join. Payload semantics
beyond that were not decoded (**unknown**). bloxd.js catalogues the
endpoint (`client.api.matchmakeSocialUpdates`, needs `pathParams: {NN}`)
but does not wrap this room in a client class yet.

## 13. Known blockers

1. **trafficCode anti-bot gate (§6.1).** Joining a room needs a traffic
   code minted from a Turnstile/reCAPTCHA token; pure Node cannot mint
   one. Without it: matchmake + seat reservation succeed, WS join is
   rejected with ERROR 53007 `"#IV"` (**V**). Workaround verified live:
   user-supplied code from the same account's browser cache
   (`bloxd-trafficCode_cache`) — reusable across Node joins,
   account-bound, client cache policy 27.5 days; WS handshake needs
   Origin/UA headers or the room rejects with ERROR 52239 (**V**).
2. **Sustained movement (§10).** Root cause found: the movement
   counter is the cumulative ROOM_DATA recv count (11,608/11,608);
   with it, Node sessions walked 12–22 blocks before a type-4
   correction froze movement. Indefinite movement is unproven
   (candidates: type 26 hash field, type 32 snapshot validity,
   trafficCode age/reputation, exact physics), and repeated
   experiments earned a 24 h `bannedForCheating` ban — further live
   movement work needs extreme caution, own world only, stop at the
   first correction.
3. **Code read/write requires an editor session (§11.1)** — but
   `bot.collabJoin()` opens it from Node (**V**: 400 before, read/
   push/revert/submit verified, 400 after leave/submit). Export /
   schematic / publish are wrapped dry-run-safe from bundle evidence
   (§11.3) but not live-verified.
4. **Logged-in session import (§3.7)** is unverified: PP + whamm needed,
   PP refresh without provider login unknown.
5. **Schema paths unobserved in captures** (§8): `items`/`armour`
   contents, entity types 5/6, and ops other than ADD/DELETE are decoded
   generically but only synthetic-tested.
6. Open protocol questions: indefinite movement after ~12–22 blocks
   (type 26/32 candidates); movement flag bytes 1–9; chunk-request
   `tag` meaning (pattern reproduced, all-`"d"` works); collab Leave
   `flag` semantics; collab file/engine/run live behavior (**I**);
   whether type 84 re-keys after 120000 ms (bot re-derives either
   way); string chat-channel branch (**I**); block place/break,
   inventory click/use and respawn send plain types + block-change /
   death recv types (WASM-internal, §10); `/schematic/*` popup gating;
   leave frame; trafficCode server-side lifetime beyond ~17 min
   (measurement plan in `research/traffic-code.md`); whether
   custom-game lobbies use room name = variation and the same
   `/code/*` endpoints (source world via
   `POST /index/lobby/get-source-world {schematicId}`).

Transport is **not** a blocker: Node 24 `fetch` + global `WebSocket`
reach bloxd.io / game servers fine (**V** in the research VM; on a user
machine it's a direct connection).

## 14. Pinned constants and re-extraction

Things that break when Bloxd ships a new bundle, and how to detect it:

| Constant | Where | Breaks as |
|---|---|---|
| Guest-token template + position tables (187-char template, x/y/z positions) | `src/session.js` | Fresh guests get **400** on metrics/cookies |
| SP template + bit positions (28-char template) | `src/session.js` | **400** (bad SP) even with a current version |
| Client version | fetched from `/version`, never hardcoded | **420** until re-encoded (handled automatically) |
| Social shard count (29) | `SOCIAL_SHARD_COUNT` in `src/session.js` | Social calls hit the wrong shard (401/routing failure — untested) |
| Endpoint catalog (232) + contents fields | `src/endpoints.js`, `research/endpoints.md` | New/renamed endpoints missing; changed contents rejected |
| ROOM_DATA type ids (§9), Colyseus bytes (§7) | `src/bot.js` `MESSAGE_TYPES`/`PROTOCOL` | Events stop firing / misparse |
| Avro code schemas (§11) | `src/code.js` `CODE_SCHEMAS` | `/code/*` 400s |
| Send-obfuscation constants (§10: `0x5e`, offset 5, typeXor length term, plain types) | `src/bot.js` `deriveSendKey`/`SEND_TYPES` | Sent frames ignored/rejected by the room; captured-vector unit tests fail |

Re-extracting the token/SP tables after a bundle update:

1. Download `https://bloxd.io/` HTML, find `static/js/4rici8.main.<hash>.js`
   (build prefix/hash are build-specific; at research time `4rici8` /
   main `5a649d89`, 3,864,470 B, plus 706 lazy chunks totalling
   37,536,025 B).
2. Parse with a JS parser (acorn); the webpack module array is the large
   `ArrayExpression` (>500 elements). Find the module exporting `c`/`d`/`e`
   where `c` checks `250 === token.length` and compares an extracted string
   against a 187-char constant — that's the token codec. Its encode
   function is a straight-line sequence of `out += SRC[idx]` over
   template/`x`/`y`/`z`; the SP encoder is the 60-char one over a 28-char
   constant + 32-char input.
3. Regenerate position tables from those sequences; verify
   encode→decode round-trip and that decode extraction order matches.
4. Also re-check: client version constant, social shard count
   (`socialServerPorts` keys), SP template, and re-grep all chunks for
   endpoint literals to refresh the catalog.

## Appendix: research provenance

- Endpoint catalog: static analysis only, no live calls
  (`research/endpoints.md`, incl. bundle/chunk inventory).
- Guest session: verified live 2026-12-26; proof script
  `research/guest-proof.mjs` (dependency-free: creates a guest, searches,
  prints only name/id/counts).
- WS protocol: guest-only headless Chromium (chrome-headless-shell 159 +
  puppeteer-core) with CDP `Network.webSocketFrame*` capture, in a
  self-created guest personal world (`stark_brink_619986`, creative/flat);
  no public lobby joined, no public chat posted. Raw frames were kept in
  `/tmp` (ephemeral) and are not in this repo. Token values are never
  recorded in the research notes.
- Later live Node tests (recorded in `src/bot.js` / `src/code.js` headers):
  no-trafficCode join rejection (ERROR 53007 `"#IV"`) and `/code/*` 400
  before joining.
- Send obfuscation: cross-session capture analysis + WASM-memory
  inspection + chosen-key oracle runs (own guest world only), reversed
  and implemented with captured-vector tests
  (`research/send-obfuscation.md`).
- Collab/chunk/movement plaintexts: decoded captures (88/451/21,189
  plains re-encode byte-identically) + bundle action/field names +
  live pure-Node verification in the guest's own world (gate open,
  HTTP+WS push/revert, submit, 41/41 chunks, partial movement)
  (`research/collab-ws.md`).
