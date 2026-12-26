# bloxd.js

Unofficial [Bloxd.io](https://bloxd.io) client library for Node.js —
HTTP API + WebSocket bot client, guest sessions and session import,
**no browser required**. Pure Node (`fetch` + `crypto` + global
`WebSocket`), zero runtime dependencies.

> **Unofficial disclaimer:** bloxd.js is not affiliated with, endorsed by,
> or connected to Bloxd. It talks to the same private APIs the web client
> uses, reverse-engineered from the public bundles (see
> [PROTOCOL.md](./PROTOCOL.md)). Those APIs can change or break at any
> time. Use at your own risk, respect Bloxd's Terms of Service and rate
> limits, and only automate accounts and worlds you own.

## What works, what doesn't

| Capability | Status |
|---|---|
| Fresh guest account, generated in pure Node | ✅ verified live |
| Search / game details / profile / social / inventory / wallet … | ✅ |
| All 232 catalogued HTTP endpoints via `client.api.*` | ✅ (many inferred from the bundle; see PROTOCOL.md §4) |
| Session import (cookie / sessionId / saved JSON) | ✅ guest verified; logged-in import unverified |
| Joining a lobby as a bot and **receiving** state/chat/chunks/inventory | ⚠️ needs a user-supplied `trafficCode` (anti-bot gate, below); verified live with one |
| World Code read/write/run (`getLobbyCode` / `collabPull` / `collabPush` / `bot.codeSubmit()`) | ✅ verified live from pure Node: `bot.collabJoin()` opens the editor gate (400 before, works after) |
| **Sending** chat / gameplay / chunk requests from Node | ✅ send obfuscation reversed; `bot.sendChat()`, `bot.requestChunksAround()` (41/41 chunks live) work once joined (needs trafficCode, above) |
| Movement (`bot.move()` / `bot.walkTo()` / `look()` / `jump()`) | ⚠️ counter root cause found (cumulative ROOM_DATA recv count, 11,608/11,608 ticks); live server accepted 12–22-block walks, then corrected/froze — indefinite movement unproven, and repeated experiments earned a 24 h anti-cheat ban, so stop at the first correction (PROTOCOL.md §10) |
| Export / schematic / publish helpers | ⚠️ bundle-inferred, **dry-run by default** (`bot.exportWorld()`, `downloadSchematic()` …, `publishSchematic()` needs explicit `confirmPublish`); not live-verified (PROTOCOL.md §11.3) |

The main blocker, briefly: joining a room requires a **trafficCode**
minted from a Turnstile/reCAPTCHA token (`POST /index/traffic-code`),
which pure Node cannot mint — pass one copied from a browser session.
Client→server gameplay frames have a per-session randomized type byte
and obfuscated payloads, but that transform is reversed
(PROTOCOL.md §10): the
key list in the server's type-84 join message determines both, so
`bot.sendChat()` / `bot.sendGameplay()` work from pure Node once joined,
as do code-collab Join/Push/Submit, chunk requests, and movement ticks
(sustained movement is only partly verified — see table above).
Full details: [PROTOCOL.md](./PROTOCOL.md) §6/§10/§11/§13.

## Install

Not yet published to npm. For now, use it from a local checkout:

```sh
cd your-project
npm install ../bloxd.js        # file: dependency on the checkout
# (or: npm link ../bloxd.js)
```

Requires Node.js ≥ 20 for the HTTP client (global `fetch`); the bot
additionally needs a global `WebSocket` (Node ≥ 22) or a `WebSocketImpl`
option. TypeScript types are bundled (`src/index.d.ts`); there are no
runtime dependencies. Examples import from `'bloxd.js'`, so they run
both from the checkout (Node self-referencing) and copied into a project
that depends on the package:

```sh
node examples/search.mjs party
```

Once published it will be simply `npm install bloxd.js` and
`import { Bloxd, Bot } from 'bloxd.js'`.

## Quickstart (guest)

```js
import { Bloxd } from 'bloxd.js';

const client = await new Bloxd().init();   // fresh guest, registered live
console.log(client.name, client.accountId, client.socialUrl);

const { results } = await client.searchGames('party');
for (const { preview } of results) {
  console.log(preview.name, preview.ccu, preview.schematicId);
}
```

`init()` fetches the current client version, generates a guest token,
and registers it via `POST /index/metrics/cookies`. API calls auto-init
if needed, refresh the session proof once on 401, and re-encode the
version field once on 420. On 403/429 the client stops and refuses
further calls until you explicitly call `client.resume()` — those are
"slow down / stop" signals, don't retry through them.

## Session import

Instead of a fresh guest, import an existing session:

1. Open `https://bloxd.io` in a browser (as the account you want;
   a guest session is created automatically).
2. Open DevTools (F12) → **Application** → **Cookies** →
   `https://bloxd.io`.
3. Copy the value of `___Secure-3PSIDMC` — the 250-char guest token.
   That single value is the essential credential (bloxd.js calls it
   the `sessionId`); the proof/version cookies are re-minted on
   `init()` if absent.
4. Pass it to the constructor (keep it out of source control — env
   vars or a secret store):

```js
// Raw token ("sessionId"):
const client = await new Bloxd({ sessionId: process.env.BLOXD_SESSION_ID }).init();

// Whole Cookie header copied from DevTools (PP/SP picked up if present):
const client2 = await new Bloxd({ cookies: '___Secure-3PSIDMC=...; ___Secure-3PSIDMCPP=...' }).init();

// Saved session JSON (see below):
const client3 = await new Bloxd({ session: savedSessionJson }).init();
```

Save and reload a session so a guest account survives restarts. The
saved file contains the account credential — keep it private (it's
written mode `0600`), never commit it:

```js
await client.saveSession('./bloxd-session.json');   // or client.serializeSession()

import { readFile } from 'node:fs/promises';
const saved = JSON.parse(await readFile('./bloxd-session.json', 'utf8'));
const restored = await new Bloxd({ session: saved }).init();
```

Caveat: guest import is verified live. Importing a **logged-in** session
is not: logged-in clients send `3PSIDMC: "N/A"` and rely on the proof
(`3PSIDMCPP`) plus the account id (`whamm`, not stored in cookies), and
proof refresh without re-running provider login is unknown. See
PROTOCOL.md §3.7.

## Rename

```js
const res = await client.rename('MyBotName123');  // 4–21 chars, [A-Za-z0-9_]
if (res.nameExists) console.log('taken');
await client.randomName();                        // server-assigned random name
```

## API

Convenience methods on `Bloxd` (all async; contents/returns mirror the
wire — see PROTOCOL.md §4 for shapes):

| Area | Methods |
|---|---|
| Session | `init()`, `loginAsGuest({forceNew})`, `refreshSession()` / `refreshPP()`, `serializeSession()`, `saveSession(path)`, `resume()`; getters `name`, `accountId`/`whamm`, `version`, `shard`, `socialUrl`; `client.context` (last metrics response) |
| Games | `searchGames(queryOrOpts, opts)`, `topGames(opts)`, `gameDetails(id)` / `getGame(id)`, `ownedUnpublished()`, `ownedPublished(opts)`, `favouriteGames()`, `favouriteGame(id)`, `unfavouriteGame(id)`, `gameCcus()` |
| Profile/social | `playerProfile(nameOrUrlId?)`, `socialInformation(opts)`, `rename(name)`, `randomName()` |
| Studio | `updateSchematic(data)`, `publishGame(idOrData, {policyVersion?})` (defaults to the bundle policy version), `unpublishGame(...)` / `unpublish(...)`, `uploadThumbnail({image, name, schematicId})`, `setThumbnail(schematicId, thumbnailId)`, `ownedThumbnails()`, `deleteThumbnail(id)`, `studioCall(name, contents)`, `client.studio.*` |
| Lobby | `createPersonalWorld(setup?)`, `lobbyExists(name)`, `getSourceWorld(schematicId)` |
| Account | `inventory()`, `wallet()`, `creatorEligibility()` |
| Generic | `callIndex(name, contents)`, `callSocial(name, contents)`, `callGs(gsUrl, path, contents)`, `callEndpoint(nameOrPath, contents, opts)` |

**Every catalogued endpoint** (232) is also on `client.api` under a
camelCase name, with metadata (`path`, `hostType`, `category`,
`contents`, `confidence`, …) on `fn.endpoint`:

```js
await client.api.getPublishedGamePreviews({ searchQuery: 'party', searchCategories: [],
  pageNumber: 1, pageSize: 5, platformScope: 'desktop', /* … */ });
await client.api.getSocialInformation();
await client.api.codeGetLobbyCode(contents, { gsUrl });  // game-server endpoints take {gsUrl}
import { ENDPOINTS, ENDPOINT_CATEGORIES } from 'bloxd.js'; // the catalog itself
```

Catalog presence means "the web client calls this", not "a guest may" —
17 endpoints are live-verified, the rest are inferred from bundle call
sites (42 with unresolved contents). Check `endpoint.confidence` before
relying on one. Errors throw `BloxdError` (subclasses `AuthError`,
`VersionError`, `RateLimitError`, `ForbiddenError`) with `.status` /
`.body`; 435 responses carry a user-facing `errorMessageForUser`.

## Bot (WebSocket)

Join your own personal world and receive events. Joining needs a
`trafficCode` minted in a browser **for the same account** you import
into Node. Without one, matchmaking and seat reservation succeed but
the room rejects the socket join (`TrafficCodeError`).

### Getting a trafficCode

Pure Node cannot mint one (it comes from a Turnstile/reCAPTCHA token),
but a browser-minted code is reusable from Node. One browser session
gives you both values you need:

1. Open `https://bloxd.io` and **join any world once** as the account
   the bot should be (your own personal world is enough; a guest
   account works). Joining is what mints and caches the code.
2. DevTools (F12) → **Application** → **Local Storage** →
   `https://bloxd.io`: copy the value of **`bloxd-trafficCode_cache`**.
   Pass it as-is — the raw (double-stringified) cache JSON is parsed
   by `extractTrafficCode()`; extracting the inner `trafficCode`
   string yourself also works.
3. DevTools → **Application** → **Cookies** → `https://bloxd.io`:
   copy **`___Secure-3PSIDMC`** as the `sessionId` (see
   [Session import](#session-import)). It must be the **same account**
   as in step 1 — codes are account-bound, and a code minted for a
   different account (including a fresh Node guest) is rejected.
4. Hand both to Node, e.g. via env vars, and pass the code as
   `trafficCode` to `new Bot(client, {...})` / `Bot.join(client, {...})`
   as in the example below.

Lifetime, honestly: reuse from Node is verified live at code ages of
~13–17 minutes, across repeated browser and Node joins (not
single-use, no strict IP binding). The web client treats its cache as
stale after **27.5 days** and re-mints; that is the client's cache
policy, **not a measured server-side expiry** — server lifetime
beyond the ~17-minute test window is unmeasured, so if a join starts
failing with `TrafficCodeError`, re-do step 1–2 for a fresh code.
Treat the code like a credential for that account. Details and the
live reuse proof: PROTOCOL.md §6.1.

```js
import { Bloxd, Bot, TrafficCodeError } from 'bloxd.js';

// Same account in both: sessionId imported from the browser (above),
// trafficCode minted by that account joining once in the browser.
const client = await new Bloxd({ sessionId: process.env.BLOXD_SESSION_ID }).init();
const bot = new Bot(client, {
  personalWorld: true,                 // create/join own world (or lobbyName: '...')
  trafficCode: process.env.BLOXD_TRAFFIC_CODE,
});
bot.on('join', (info) => console.log('joined', info.lobbyName));
bot.on('chat', ({ text, entityName }) => console.log('chat', entityName, text));
bot.on('props', (props) => console.log('props', props._health));
bot.on('inventory', (inv) => console.log('inventory', inv));
bot.on('chunk', (chunk) => console.log('chunk', chunk.header));
bot.on('message', (type, data) => {});        // every ROOM_DATA frame
bot.on('entityAdd', (id, e) => console.log('entity', id, e.type, e.name));
bot.on('entityUpdate', (id, e, fields) => {}); // changed fields, per patch
bot.on('entityRemove', (id, e) => {});
bot.on('state', (bytes) => {});               // raw Colyseus schema state
bot.on('patch', (bytes) => {});               // raw schema patches
bot.on('error', (err) => console.error(err));
bot.on('close', ({ code }) => console.log('closed', code));

try {
  await bot.join();          // or: const bot = await Bot.join(client, opts)
} catch (err) {
  if (err instanceof TrafficCodeError) console.error(err.message); // get a trafficCode
  else throw err;
}

bot.sendChat('hi');    // works once joined (type-84 key received)
bot.requestChunksAround();          // 41 chunk requests around own position
bot.collabJoin();                   // opens the /code/* editor gate (below)
bot.move({ position: [4.5, 1, 3.5], forwardSpeed: 4 }); // one movement tick
bot.disconnect();
```

Matchmaking only (no socket): `await Bot.matchmake(client, { personalWorld: true })`
→ `{lobbyName, gameServerHost, gameNameWithVariation, knownPlayers}`.
`bot.props` (merged type-17 options), `bot.inventory`,
`bot.frameCounts` / `bot.messageCounts` are maintained for you;
`bot.send(frame)` is a raw-frame escape hatch. Only join worlds you
own or have permission to automate.

### Decoded world state

Colyseus schema state/patches are decoded in pure Node (own decoder, no
`@colyseus/schema` dependency; verified against captured sessions —
PROTOCOL.md §8). After joining:

- `bot.state` — live root object `{ entities, items, tickCounter }`,
  mutated in place as patches arrive (null until the first state frame).
- `bot.entities` / `bot.items` — `Map`s keyed by entity/item id;
  `bot.players` — the `type: 'Player'` subset. Entity objects are plain
  objects (`type`, `name`, `x/y/z`, rotations, `pose`, `heldItemName`,
  `armour` Map, mob `variation`/`aiState`, …) with non-enumerable
  `$refId`/`$typeId`; references stay live across patches.
- Events: `entityAdd`/`entityRemove` `(id, entity)`, `entityUpdate`
  `(id, entity, changedFields)` once per entity per patch, `itemAdd`/
  `itemRemove`/`itemUpdate` likewise, and `schemaChange` with the raw
  change list. Raw `state`/`patch` byte events still fire first.
- `bot.schema` — the parsed JOIN_ROOM reflection definition;
  `SchemaDecoder` / `parseReflection` are exported for standalone use.

## World Code (code collab)

Reading/writing a lobby's World Code is plain HTTP on its game server —
but it is gated on an active Code Editor session for your account in
that lobby: joining the room from Node alone still returns 400.
`bot.collabJoin()` registers that session over WS from Node (verified
live: 400 before, works after, 400 again after `collabLeave()`), no
browser editor needed. Use the bot's `gameServerHost` / `lobbyName`:

```js
import { getLobbyCode, collabPull, collabPush, schematics } from 'bloxd.js';

bot.collabJoin();   // open the editor gate; wait for 'collab' Joined
const { code } = await getLobbyCode(client, bot.gameServerHost,
  { lobbyName: bot.lobbyName, path: 'index.js' });
const { updates, version } = await collabPull(client, bot.gameServerHost,
  { lobbyName: bot.lobbyName });                    // docKey defaults to lobby:index.js
await collabPush(client, bot.gameServerHost, {
  lobbyName: bot.lobbyName, version,
  updates: [{ clientID, changes: /* CodeMirror 6 ChangeSet.toJSON() */ }],
});
await schematics(client, bot.gameServerHost, { lobbyName: bot.lobbyName, action: 'state' });
```

Pushing can also go over WS (`bot.collabPushWs(updates, version)`; the
server echoes a type-56 `Updates` collab event). **Running** the code
is `bot.codeSubmit('lobby:index.js', { keepOpen: true })` — verified
live with unchanged code. Submit answers `ForceClose` and closes the
editor gate, so call `bot.collabJoin()` again before more `/code/*`
calls (the doc version resets to 0). File actions
(`collabCreateFile`/`collabRenameFile`/`collabDeleteFile`/
`collabSetEngine`/…) share the same record; see PROTOCOL.md §11.2.

## Examples

| File | What it does |
|---|---|
| [`examples/search.mjs`](./examples/search.mjs) | Fresh guest + game search (live) |
| [`examples/session.mjs`](./examples/session.mjs) | Create guest, save session file, reload it (live) |
| [`examples/guest-bot.mjs`](./examples/guest-bot.mjs) | Join own personal world, log events (`BLOXD_SESSION_ID` + `BLOXD_TRAFFIC_CODE`); without them, demonstrates the graceful `TrafficCodeError` guidance |
| [`examples/code-push.mjs`](./examples/code-push.mjs) | Full Node flow: join own world, `collabJoin()`, read code; `--push` appends a comment, verifies, reverts, submits |

## Protocol documentation

[PROTOCOL.md](./PROTOCOL.md) — hosts, envelope, session model
(guest token / version / proof / shard), the 232-endpoint catalog
summary, error codes, the WS join sequence, Colyseus framing, the
server→client message catalog, the client→server obfuscation, code
collab, `social_updates`, known blockers, and how to re-extract pinned
constants after a bundle update. (Raw research notes live in
`research/` in the source repo; they are not part of the npm tarball.)

## Caution

- This is an unofficial client for a private API. It may break without
  notice, and using it may violate Bloxd's Terms of Service — that's
  your call and your risk. Don't use it to spam, cheat in public games,
  scrape at scale, or automate other people's accounts/worlds.
- Respect rate limits: on 403/429 the library stops; don't loop around
  that. Keep request rates human-scale.
- Session files and imported cookies are full account credentials.
  Store them like passwords.

## License

MIT — see [LICENSE](./LICENSE).
