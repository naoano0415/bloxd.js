# Guest session generation — pure Node, no Chromium

Verified live 2026-12-26 against bloxd.io (client version 897, bundle
`static/js/4rici8.main.5a649d89.js`). **Pure-Node guest creation works.**
Working proof: [`guest-proof.mjs`](./guest-proof.mjs) (no dependencies;
creates a guest, searches, prints only name/id/counts).

Corrections to `~/workspace/bloxd/cli/API.md`:

- The guest token does **not** encode a shard. `whamm` is the account id
  itself (the token's `x` field, 21 chars). The social shard is derived
  client-side by hashing the account id (see below).
- `POST /index/metrics/cookies` for a guest does **not** return `whamm`
  (only provider logins do). The client computes whamm by decoding its own
  token.
- `3PSIDMCSP` is not random: it encodes the client version (see below).

## Algorithm

### Random ids (bundle module 1125)

Nanoid-style: `crypto.getRandomValues(new Uint8Array(21))`, each byte
`b &= 63`, mapped `0-9 → '0'-'9'`, `10-35 → 'a'-'z'`, `36-61 → 'A'-'Z'`,
`62 → '_'`, `63 → '-'`. (Slight modulo bias, same as the real client;
`crypto.randomBytes` + same mapping is equivalent in Node.)

### 3PSIDMC guest token (bundle module 1134, exports `e`=encode, `c`=decode)

250 chars = fixed 187-char template interleaved with three random 21-char
ids at fixed positions:

```
token = interleave(TEMPLATE[187], x[21], y[21], z[21])   // 187+63 = 250
```

- `x` — account id, a.k.a. `whamm`. Public (used for shard derivation,
  friend/profile lookups). Client treats `decode(token).x` as accountId.
- `y`, `z` — secrets. The server records them at first registration:
  replaying the same `x` with different `y`/`z` gets **401**. So the full
  token is the credential; knowing `x` alone is not enough.
- The template is a fixed constant in the bundle (not a signature — no
  checksum/HMAC anywhere). The server validates it exactly: flipping one
  template char on a fresh token gets **400**. If Bloxd rotates the
  template/permutation in a future bundle, pinned tables break with 400s;
  re-extract (procedure below) or detect-and-fail with a clear error.
- Charset of the whole token: `[A-Za-z0-9_-]`.

Exact template + position tables are embedded in `guest-proof.mjs`
(`TEMPLATE`, `TEMPLATE_POS`, `X_POS`, `Y_POS`, `Z_POS`), extracted
mechanically from the bundle AST and verified: encode→decode round-trips
and the bundle's own decode order matches the encode tables.

Client-side lifecycle (module 1119): token read from cookie
`___Secure-3PSIDMC`, else partitioned cookie `___Secure-3PSIDMCPT`, else
localStorage `bloxd-guestTokenBackup` (JSON-stringified); if none, generate
fresh and store. Cookie attrs: `SameSite=None; Secure`, 395-day expiry.

### 3PSIDMCSP (bundle modules 1134 `d`, 2573 `f`, 467)

60 chars = fixed 28-char template interleaved with the 32-char binary
representation of the client version (`(version>>>0).toString(2).padStart(32,'0')`).
Deterministic per version. Tables in `guest-proof.mjs`
(`SP_TEMPLATE`, `SP_TEMPLATE_POS`, `SP_BIT_POS`).

- Current version: `GET https://static7.bloxd.io/version` →
  `{"version":897}` (static1 also works). Fetch at session creation and
  on 420; do not hardcode.
- Server enforcement (verified): SP `"N/A"` → **400**; SP encoding an old
  version (896, 1) → **420** (client shows "updated, reloading").

### 3PSIDMCPP

526-char opaque proof issued by `POST /index/metrics/cookies`
(3 dot-separated base64url segments, 36/402/86 chars; not a JWT — segments
don't decode to JSON). Required on social calls: missing/`"N/A"` PP →
**401** with body `null`. Every metrics call issues a fresh PP. The web
client treats its user context as expired after 50 min (hard expiry 58 min)
and refreshes; library should refresh PP via metrics before ~50 min or on
any 401, then retry once.

### Social shard (bundle modules 1500 `O`, 1508, 147)

```
h = 0; for (c of accountId) h = (h<<5) - h + c.charCodeAt(0) | 0   // Java hash
shard = 1 + Math.abs(h) % 29                                        // prod: 1..29
host  = https://social{shard}.bloxd.io
```

(Shard count comes from the bundle's `socialServerPorts` keys, 1–29 in
prod; if Bloxd adds servers this changes — another pinned constant to
watch. Wrong shard presumably still routes or 401s; not tested.)

## Exact request sequence

All calls: `POST`, JSON body `{metricsCookies, contents?}` (`contents`
omitted when empty), headers `Accept: application/json`,
`Origin: https://bloxd.io`, `Referer: https://bloxd.io/`.
Index calls use `Content-Type: application/json`; social calls use
`Content-Type: text/plain` (browser CORS-preflight avoidance; Node doesn't
need it but matching the client is safest). No cookies are sent or needed
for guests — the token travels in the body. No `Set-Cookie` is returned.

1. `GET https://static7.bloxd.io/version` → `{version}`
2. Generate `x/y/z`, token, SP. Build:
   ```json
   {"metricsCookies": {
     "3PAPISID":"N/A","1PAPISID":"N/A","3PSID":"N/A","1PSID":"N/A",
     "3PSIDMC":"<250-char token>","3PSIDMCPP":"N/A","3PSIDMCSP":"<60-char SP>"}}
   ```
3. `POST https://bloxd.io/index/metrics/cookies` (no `contents`, or
   `contents:{instanceId}` in Discord embeds). First call **registers**
   the guest (server assigns name/cosmetics); later calls with the same
   token return the same account with a fresh PP. Response (redacted):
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
   Default guest names are `<Adjective><Noun><7 digits>` (server-assigned
   here; the client has the same generator for onboarding).
4. Put the returned PP into `metricsCookies["3PSIDMCPP"]` and use that
   object for every subsequent call.

The server does **not** issue a token itself: all-`"N/A"` metricsCookies →
**400** `{"error":"Request rejected. ..."}` and no `Set-Cookie`. Client-side
generation is the only guest path — which is exactly what makes pure-Node
guests possible.

### Error map (all verified live)

| Situation | Result |
|---|---|
| All-`N/A` metricsCookies | 400 `{"error":"Request rejected…"}` |
| One template char flipped (fresh token) | 400 same |
| SP `"N/A"` | 400 same |
| SP encodes stale client version | 420 (client shows "updated, reloading") |
| Same `x`, different `y`/`z` | 401 |
| Social call with PP `"N/A"`/missing | 401, body `null` |
| Search with `pageNumber:0` / missing `searchCategories` | 400 `{"error":…}` |

Client recovery behaviour worth mirroring (module 1399): on 401 from
metrics with a stored token, it generates a **fresh guest** and retries
(that's the `guest_token_fallback` path) — a library should only do this
for explicitly-ephemeral guests, never silently for a persisted session.

## Verified endpoints with a pure-Node guest

- **Whoami**: `POST /index/metrics/cookies` (above) — name, cosmetics,
  ranks. There is no separate whoami endpoint.
- **Search**: `POST social{NN}/social/get-published-game-previews`,
  contents (exact client shape; `pageNumber` is **1-based**,
  `searchCategories` required, `platformScope` ∈ `all|mobile|tablet|desktop`):
  ```json
  {"searchQuery":"party","searchCategories":[],"pageNumber":1,"pageSize":5,
   "onlyFavouriteGames":false,"onlyOwnedGames":false,"onlyApprovedGames":false,
   "schematicIdsToExclude":[],"gameCategories":[],"upAndComing":false,
   "platformScope":"desktop"}
  ```
  → `{results:[{type:"customGame",preview:{schematicId,urlId,name,ccu,…},…}]}`.
  (`searchCategories` is computed from the query by the client; `[]` works.)
- **Owned drafts**: `POST social{NN}/social/get-owned-unpublished-games`
  (no contents) → `[]` for a fresh guest.
- **Profile**: `POST social{NN}/social/get-player-profile` contents
  `{"playerLowerCaseName":"<lowercase name>"}` (or `{"playerUrlId":"…"}`) →
  `{player:{name,urlId,ranks,cosmetics,nameColour},releasedGames,
  totalPlayMinutes,matchesPlayed,privacy,lastOnline,playDays,…,
  accountCreatedAt}`. `urlId` is the numeric profile id
  (`bloxd.io/player/<urlId>/<name>`).
- **Social info**: `POST social{NN}/social/get-social-information` →
  `{requests,friends,sameNetwork,hideSocialLocationFrom,…}`.
- **Rename**: `POST https://bloxd.io/index/name/update` contents
  `{"name":"…"}` → `{"nameExists":false}` on success,
  `{"nameExists":true}` if taken, `{"err":"…"}` if refused (429 = too
  fast). Verified on own guest (`CarefulGoose3408502` → `BloxdJsProof9056`,
  reflected by next metrics call). Name rules (client): 4–21 chars,
  letters/numbers/`_` only. Also `POST /index/name/random` (no contents)
  → `{name}` assigns a random name (bundle-verified in profile chunk 182,
  not live-tested). Both live in lazy chunk `4rici8.182.*.chunk.js`, not
  the main bundle.

## Session serialization proposal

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

- Store mode `0600`; the token is a full credential for the guest account.
- On load: if PP stale/missing, `POST /index/metrics/cookies` to refresh
  (also revalidates the token and returns current name). On 420, fetch
  `/version`, re-encode SP, retry. On 400 with a previously-working token,
  suspect template rotation → error telling the user to update bloxd.js.
- Shard is always derived from `accountId`, never stored.

## Session import from a browser

What a user copies from DevTools → Application → Cookies for
`https://bloxd.io` (guest case):

| Cookie | Needed? | Notes |
|---|---|---|
| `___Secure-3PSIDMC` | **Yes** | The 250-char guest token. Only essential value. |
| `___Secure-3PSIDMCPT` | fallback | Partitioned-cookie copy of the same token (embedded contexts). |
| `___Secure-3PSIDMCPP` | optional | If present; otherwise mint via metrics. |
| `___Secure-3PSIDMCSP` | optional | Re-encodable from client version. |
| `__Secure-3PAPISID`, `__Secure-1PAPISID`, `__Secure-3PSID`, `__Secure-1PSID` | optional | Read into metricsCookies by the client; `"N/A"` works for guests. |
| `recoveredGuestId` | no | Recovery bookkeeping only. |

Alternative source: localStorage `bloxd-guestTokenBackup` (JSON-stringified
token) on bloxd.io.

**Logged-in caveat (unverified, needs its own pass):** when logged in, the
client marks its metricsCookies so the body sends `"3PSIDMC":"N/A"` — the
PP becomes the credential, and `whamm` (account id) comes from the login
response, not from the guest token. So importing a logged-in session needs
at minimum PP + whamm (shard derives from whamm), and how PP refresh works
without re-running provider login is unknown. Guest import above is fully
verified; account import is not.

## Re-extracting tables after a bundle update

1. Download `https://bloxd.io/` HTML, find `static/js/4rici8.main.<hash>.js`.
2. Parse with a JS parser (acorn); the webpack module array is the large
   `ArrayExpression` (>500 elements). Find the module exporting
   `c`/`d`/`e` where `c` checks `250 === token.length` and compares an
   extracted string against a 187-char constant — that's the token codec.
   Its encode function is a straight-line sequence of
   `out += SRC[idx]` over template/`x`/`y`/`z`; the SP encoder is the
   60-char one over a 28-char constant + 32-char input.
3. Regenerate position tables from those sequences; verify encode→decode
   round-trip and that decode extraction order matches.
4. Also re-check: client version constant, social shard count
   (`socialServerPorts` keys), and SP template.

## Guests created during this research

- `CarefulGoose3408502` → renamed `BloxdJsProof9056`,
  accountId `sOjw91eQ5D6c_t95hTe3Y`, urlId `7830987`, shard social2.
- Proof-script run: `SpicyWorm9708841`, accountId `w2Obxz5BWABgG2OwJoVn5`,
  urlId `7829803`, shard social25; search "party" → 5 results.
- One flipped-template attempt was rejected (400); no account created.
- Session files were kept only in `/tmp` (mode 0600), not in the workspace.
  `guest-proof.mjs --out <file>` writes the proposed session JSON.
