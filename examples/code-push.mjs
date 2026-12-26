// code-push.mjs — read/push/submit your own world's World Code from Node.
//
//   BLOXD_SESSION_ID=<___Secure-3PSIDMC cookie> \
//   BLOXD_TRAFFIC_CODE=<code or trafficCode_cache JSON> \
//     node examples/code-push.mjs            # read only
//   ... node examples/code-push.mjs --push   # append a comment, verify,
//                                            # revert, submit unchanged
//
// Full pure-Node flow (PROTOCOL.md §11): join own personal world,
// bot.collabJoin() registers the code-editor session over WS (this is
// what opens the /code/* HTTP gate — 400 before, works after), then
// getLobbyCode/collabPull/collabPush over HTTP. Pushing writes the doc;
// bot.codeSubmit() runs it (and closes the gate; collabJoin() again to
// reopen). Joining needs a trafficCode minted in a browser for the SAME
// account (see guest-bot.mjs header); without BLOXD_SESSION_ID a fresh
// guest is created, whose trafficCode cannot exist yet, so the example
// then only matchmakes and explains the 400 gate.

import { Bloxd, Bot, TrafficCodeError, getLobbyCode, collabPull, collabPush } from 'bloxd.js';

const doPush = process.argv.includes('--push');
const trafficCode = process.env.BLOXD_TRAFFIC_CODE || undefined;
const sessionId = process.env.BLOXD_SESSION_ID || undefined;

const client = await new Bloxd(sessionId ? { sessionId } : {}).init();
console.log(`account: ${client.name}`);
const personalWorld = client.context?.personalWorldLobbyName || true;

let bot = null;
let lobbyName;
let gameServerHost;

if (trafficCode) {
  bot = new Bot(client, { personalWorld, trafficCode });
  bot.on('error', (err) => console.error('bot error:', err.message));
  bot.on('collab', (c) => console.log('collab:', c.actionName, c.docKey, 'version', c.version));
  try {
    await bot.join();
  } catch (err) {
    if (err instanceof TrafficCodeError) {
      console.error('Join rejected even with a trafficCode (stale/other account?):', err.message);
      process.exit(1);
    }
    throw err;
  }
  ({ lobbyName, gameServerHost } = bot);
  console.log(`joined own world ${lobbyName} on ${gameServerHost}`);

  // Open the /code/* editor gate from Node (WS collab Join), and wait
  // for the server's Joined reply before calling HTTP.
  const joined = new Promise((resolve) => {
    const onCollab = (c) => {
      if (c.actionName === 'Joined') { bot.off('collab', onCollab); resolve(); }
    };
    bot.on('collab', onCollab);
    setTimeout(resolve, 5000);
  });
  bot.collabJoin();
  await joined;
} else {
  const found = await Bot.matchmake(client, { personalWorld });
  ({ lobbyName, gameServerHost } = found);
  console.log(`matchmade own world ${lobbyName} on ${gameServerHost} (not joined: no trafficCode)`);
}

try {
  const { code } = await getLobbyCode(client, gameServerHost, { lobbyName, path: 'index.js' });
  console.log(`index.js: ${code.length} chars`);
  console.log(code.split('\n').slice(0, 5).join('\n'));

  let pulled = await collabPull(client, gameServerHost, { lobbyName });
  console.log('collab-pull:', pulled);

  if (!doPush) {
    console.log('\nRead-only run. Re-run with --push to append a harmless comment,');
    console.log('verify it, revert it, and submit the unchanged code.');
  } else if (!bot) {
    console.error('\n--push needs a joined bot (set BLOXD_TRAFFIC_CODE + BLOXD_SESSION_ID).');
    process.exitCode = 1;
  } else {
    const marker = '// bloxd.js code-push example';
    const inserted = `\n${marker}\n`;
    const push = (version, changes) => collabPush(client, gameServerHost, {
      lobbyName, version,
      updates: [{ clientID: 'bloxdjs-example', changes }],
    });

    console.log('push ack:', await push(pulled.version, [code.length, [0, '', marker, '']]));
    pulled = await collabPull(client, gameServerHost, { lobbyName });
    const after = (await getLobbyCode(client, gameServerHost, { lobbyName })).code;
    console.log(`after push: ${after.length} chars, marker present: ${after.includes(marker)}, version ${pulled.version}`);

    console.log('revert ack:', await push(pulled.version, [code.length, [inserted.length]]));
    const reverted = (await getLobbyCode(client, gameServerHost, { lobbyName })).code;
    console.log(`after revert: byte-identical to original: ${reverted === code}`);

    // Run the (unchanged) code. Submit closes the editor gate
    // (ForceClose), so re-join if you need /code/* again afterwards.
    bot.codeSubmit('lobby:index.js', { keepOpen: true });
    console.log('submitted unchanged code; waiting 3s for ForceClose...');
    await new Promise((r) => setTimeout(r, 3000));
    bot.collabJoin();
    await new Promise((r) => setTimeout(r, 1500));
    const final = (await getLobbyCode(client, gameServerHost, { lobbyName })).code;
    console.log(`after submit + re-join: code unchanged: ${final === code}`);
    bot.collabLeave();
  }
} catch (err) {
  if (err?.status === 400 && !trafficCode) {
    console.error('\n/code/* returned 400 — expected without an editor session.');
    console.error('Set BLOXD_SESSION_ID + BLOXD_TRAFFIC_CODE (see header) and run again;');
    console.error('the example then opens the gate itself via bot.collabJoin().');
    process.exitCode = 1;
  } else {
    throw err;
  }
} finally {
  bot?.disconnect();
}
