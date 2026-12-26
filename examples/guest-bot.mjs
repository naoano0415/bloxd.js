// guest-bot.mjs — join your OWN personal world as a bot and log events.
//
//   BLOXD_SESSION_ID=<___Secure-3PSIDMC cookie> \
//   BLOXD_TRAFFIC_CODE=<code or trafficCode_cache JSON> \
//     node examples/guest-bot.mjs
//
// Joining is gated by an anti-bot trafficCode (minted in a browser from a
// Turnstile/reCAPTCHA token; pure Node cannot mint one — PROTOCOL.md
// §6.1, README "Getting a trafficCode"). Exact steps:
//
//   1. Open https://bloxd.io in a browser and join any world once, as
//      the account you want the bot to be (a guest is fine).
//   2. DevTools (F12) > Application > Local Storage > https://bloxd.io:
//      copy the value of `bloxd-trafficCode_cache`.
//   3. DevTools > Application > Cookies > https://bloxd.io: copy the
//      value of `___Secure-3PSIDMC` (the sessionId).
//   4. Pass both via the env vars above. The raw cache JSON works as-is
//      for BLOXD_TRAFFIC_CODE (extractTrafficCode parses it).
//
// Codes are bound to the account that minted them and reusable across
// joins (verified live ~17 min after minting; the web client caches
// them ~27.5 days; server-side lifetime beyond that is unmeasured).
// A code minted for a different account is rejected, so BLOXD_SESSION_ID
// must be the same account as in step 1. Without either env var this
// example creates a fresh guest and attempts the join anyway:
// matchmaking succeeds, the room rejects the socket, and the example
// prints the TrafficCodeError guidance instead of crashing.
//
// Receiving (state/chat/chunks/inventory/props) works, and so does
// sending: the client->server obfuscation is reversed (PROTOCOL.md
// §10), so bot.sendChat(), bot.collabJoin(), bot.requestChunksAround()
// and bot.move() (one movement tick; sustained movement is partly
// verified) work once joined.
//
// Only join worlds you own or have permission to automate.

import { Bloxd, Bot, TrafficCodeError } from 'bloxd.js';

const sessionId = process.env.BLOXD_SESSION_ID || undefined;
const client = await new Bloxd(sessionId ? { sessionId } : {}).init();
console.log(`${sessionId ? 'imported account' : 'fresh guest'}: ${client.name}`);

const bot = new Bot(client, {
  personalWorld: true, // create/join this guest's own personal world
  trafficCode: process.env.BLOXD_TRAFFIC_CODE || undefined,
});

let chunks = 0;
bot.on('join', (info) => console.log('joined', info.lobbyName, 'on', info.gameServerHost));
bot.on('chat', ({ text, entityName }) => console.log('chat:', entityName ?? '', text));
bot.on('props', (props) => {
  if ('_health' in props || '_pendingSpawn' in props) {
    console.log('props:', { health: props._health, pendingSpawn: props._pendingSpawn });
  }
});
bot.on('inventory', (inv) => console.log('inventory:', inv.slot ?? `${inv.slots?.filter(Boolean).length} filled slot(s)`));
bot.on('collab', (collab) => console.log('collab:', collab.docKey, collab.presence ?? ''));
bot.on('chunk', (chunk) => { if (++chunks % 10 === 1) console.log('chunk:', chunk.header, `(${chunks} so far)`); });
bot.on('ping', () => console.log('ping'));
bot.on('error', (err) => console.error('bot error:', err.message));
bot.on('close', ({ code, reason }) => console.log('closed:', code, reason));

try {
  await bot.join();
} catch (err) {
  if (err instanceof TrafficCodeError) {
    console.error('\nCould not join: no (valid) trafficCode.');
    console.error(err.message);
    console.error('\nMatchmaking worked — lobby:', bot.lobbyName, 'game server:', bot.gameServerHost);
    console.error('To fix: join any world once in a browser as this account, then set');
    console.error('BLOXD_SESSION_ID (___Secure-3PSIDMC cookie) and BLOXD_TRAFFIC_CODE');
    console.error('(localStorage bloxd-trafficCode_cache) — exact steps in the header');
    console.error('of this file and in README "Getting a trafficCode".');
    process.exit(1);
  }
  throw err;
}

console.log('in world — Ctrl-C to leave.');
process.on('SIGINT', () => {
  console.log('\nframe counts:', bot.frameCounts, 'message counts:', bot.messageCounts);
  bot.disconnect();
  process.exit(0);
});
