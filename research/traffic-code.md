# trafficCode — minting flow, cache format, and reuse proof

Live research 2026-12-26 (client v897). Fresh guest created in headless
Chromium (chrome-headless-shell 159 + puppeteer-core, egress via the local
proxy forwarder), own personal world only, no public chat, no
captcha-solving service — the browser passed the normal invisible
reCAPTCHA. Token values are never recorded here; lengths/shapes only.
The extracted session + code were kept in `/tmp` mode `0600`.

## Minting flow (captured)

Scripts load at page boot, but no code is minted on the homepage:
`recaptcha/api.js?onload=onRecaptchaLoaded&render=<sitekey>` and
`challenges.cloudflare.com/turnstile/v0/.../api.js` load within ~4 s, and
the invisible reCAPTCHA anchor iframe is preloaded. Minting happens at
**join time** (prefetch when the user context is created for a join /
`getTrafficCode("join")`), after matchmaking:

```
POST social{NN}/social/bloxd-matchmake            -> {gameServerHost}
POST www.recaptcha.net/recaptcha/api2/reload      (invisible execute)
POST https://bloxd.io/index/traffic-code
  {metricsCookies, contents:{x:{b:"<2553-char reCAPTCHA token>"}}}
  -> {trafficCode:"<730 chars>"}                  (segments 36/606/86)
POST https://{gameServerHost}/matchmake/joinOrCreate/classic
  generalCookies.trafficCode = <730 chars>        -> seat reservation
WSS  wss://{gameServerHost}/{processId}/{roomId}?sessionId=...
```

Provider selection (bundle `gU` + live capture): method A is Turnstile
(sitekey `0x4AAAAAAAa4cz8QxEw-M2SE` on bloxd.io; mirror hostnames have
their own `m1`–`m4` sitekeys), rendered with `action:"Greenlight"`,
`cData = whamm`, theme dark, retry/refresh-expired never. A boot-time
Turnstile token is prefetched when no fresh cached code exists and is
accepted for 240 s if its `cData` matches the account. Method B is
invisible reCAPTCHA (sitekey `6LcPavIpAAAAANyg3LnQvmaWqESD8DUTRgQ7TRDk`,
`size=invisible`). In this capture Turnstile produced no token
(headless), so the client fell back to method B with no click:
`contents.x = {b}` only (`a`/`w` deleted when null; `w` is the extra
Turnstile widget id when A succeeds). A 400 for a widget token also
falls back to `{x:{b}}`. The traffic-code POST carries one extra header
(bundle `mi.X` -> client value; not needed by Node consumers, who never
mint). Flag `recaptcha_at_join_v1` was off, `connect_retry_v1` on.
App contexts use `/index/app-traffic-code {appCheckToken}` instead.

After a method-B mint the client sets localStorage
`bloxd-trafficCode_b_until = now + 6048e5` (7 days): during that window
`useTurnstile` is skipped and B is used directly. A Turnstile fault
timestamp (`bloxd-trafficCode_a_fault_at`, also 7 days) switches to an
extra widget variant.

## Cache format (localStorage)

Key: **`bloxd-trafficCode_cache`** (the `bloxd-` prefix is the storage
wrapper; bundle key is `trafficCode_cache`). The stored value is a JSON
string of a JSON object (double-stringified by the wrapper):

```jsonc
"{\"whamm_<base64(whamm)>_<base64(type)>\":{\"trafficCode\":\"<730 chars>\",\"createdAt\":<epoch ms>}}"
```

- `type` is `"anonymous"` for guests, so a guest key is 47 chars:
  `whamm_` + 28-char base64(21-char whamm) + `_` + 12-char
  base64("anonymous").
- One entry per account+type; `createdAt` is the mint completion time.
- Client-side staleness: entry is dropped/refetched when
  `now - createdAt > 2376e5` ms = **27.5 days** (or `createdAt` is in the
  future). This is the web client's cache policy, not a measured server
  expiry.
- Also present: `bloxd-trafficCode_b_until` (above). The guest token
  cookie `___Secure-3PSIDMC` (250 chars) is the only session cookie set;
  PP/SP are not stored as cookies in this capture.

`extractTrafficCode()` in `src/bot.js` parses the raw copied value, the
inner object, a single entry, or a bare code, optionally selecting by
accountId.

## Reuse proof (pure Node, bloxd.js Bot)

Same guest session (`sessionId` import) + the browser-minted code,
joining the same guest's personal world:

| Attempt | Result |
|---|---|
| Browser join (mint + join) | OK |
| Node join, WS handshake without Origin/UA headers | ERROR frame code **52239**, message `""` |
| Browser rejoin (cached code, no new traffic-code request) | OK |
| Node join with `Origin: https://bloxd.io` + browser UA on the WS handshake | **OK** (repeatedly: at code ages ~13, ~14, ~17 min, after several browser/Node joins had already used it) |
| Second Node join, same session + same code | **OK** |
| Fresh Node guest (own personal world) + same code | ERROR frame (code 52495) — **account-bound** |
| Node join, HTTP UA omitted / `compliance` cookie omitted (WS headers present) | OK — neither is required |
| Pure Node global `WebSocket` with `{headers}` option, cache JSON passed as `trafficCode` | **OK** |

So the code is **not single-use and not IP-bound** in any strict sense
(egress IPs rotated per connection throughout); it is bound to the
minting account (whamm, consistent with Turnstile `cData=whamm` and the
cache key). Server-side lifetime beyond ~17 min was not measured; the
client cache policy (27.5 days) is the best available bound.

Receive verification (12–20 s per join, own world): JOIN_ROOM, 1 state
frame (~134–138 B), patches ~20/s (238–398), ROOM_DATA types
17 props (64–99, 172 merged keys, `canEditCode:true`), 37 chat (3,
incl. welcome), 117 full inventory (51 slots, 2 filled), 35 plugin (6),
43 recipes (6), 116 entity settings, 111/84/63/64/45/23 join burst.
No chunk (89) or inventory-slot (100) frames: those need client chunk
requests from the obfuscated channel. Connection stayed up for the
whole observation window each time; no ping (126) seen within 20 s.

**Library fix landed:** `Bot` now sends `Origin` + `User-Agent`
(browserInfo.ua) on the WS handshake (Node's global WebSocket accepts a
non-standard `{headers}` option; plain-constructor fallback for other
implementations) and a matching UA on the seat-reservation POST.

## Code collab (HTTP) — editor-session gate

With only a Node join (or a browser in-room without the editor),
`/code/get-lobby-code` and `/code/collab-pull` return **400**. While the
browser has the Code Editor open in that lobby (which registers the
editor session via the obfuscated WS `sendCodeCollab` Join), the same
Node HTTP calls succeed. Verified live on the guest's own world:

```
getLobbyCode  -> {code: "<1925 chars>"}
collabPull    -> {updates: "[]", version: 0}
collabPush version 0, updates:
  [{"clientID":"bloxdjs-xxxxxxxx",
    "changes":[1925,[0,"","// bloxd.js trafficCode reuse test",""]]}]
  -> {success:true}
collabPull    -> version 1, updates echo the push verbatim
getLobbyCode  -> 1961 chars, marker present
collabPush version 1, changes [1925,[36]]   (revert)
  -> {success:true}; version 2; code byte-identical to the original
```

ChangeSet JSON (CodeMirror 6 `ChangeSet.toJSON()`): array of sections —
a number retains that many UTF-16 code units, `[deleteLen, ...lines]`
replaces `deleteLen` units with `lines.join("\n")`. Appending
`"\n// comment\n"` to a 1925-char doc is `[1925,[0,"","// comment",""]]`;
deleting those 36 chars again is `[1925,[36]]`.

Remaining blocker for pure-Node code editing: opening the editor gate
(the WS collab Join is on the obfuscated channel, PROTOCOL.md §10).
Submit/run/export remains blocked the same way.

## Lifetime: known vs unmeasured + measurement plan

Known (2026-12-26, own guest account/world): a browser-minted code is
reusable from Node for the same account at ages ~13, ~14 and ~17 min,
after repeated browser/Node joins (not single-use), with no strict IP
binding observed (egress IPs rotated). It is account-bound (a different
fresh guest was rejected). The web client caches it in localStorage
`bloxd-trafficCode_cache` as `{trafficCode, createdAt}` and drops it
after `2376e5` ms = 27.5 days — that is the client's cache policy,
**not** a measured server expiry. Server-side lifetime beyond ~17 min
is unmeasured; do not claim 27.5 days server validity.

Measurement plan (only after any ban has expired; own account/world
only; sparse joins to avoid anti-cheat/rate signals):

1. Mint once in the browser; record only the mint timestamp and client
   version in notes — never the code value. Keep a secure copy outside
   the browser cache so cache expiry (27.5 d) can be distinguished from
   server rejection.
2. From Node, join the own personal world with that same code at
   increasing ages, one attempt per checkpoint: ~1 h, 6 h, 24 h, 3 d,
   7 d, 14 d, 27.5 d, and just after 27.5 d if still valid. Do not mint
   a replacement during the measurement (that resets the experiment),
   and do not re-join from the browser in between (it may re-mint).
3. Per attempt record: code age, success or ERROR code/message,
   whether the browser cache still held the entry, client version.
   A success at age X proves lifetime >= X; the first rejection after
   successes bounds it — report the bracket, not a point value.
4. Stop immediately on 403/429, a moderation/ban error, or any
   rate-limit signal; do not retry with another account (codes are
   account-bound anyway) and do not attempt to evade the gate.
