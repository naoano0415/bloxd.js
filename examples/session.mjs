// session.mjs — create a guest, save its session to a file, reload it.
//
//   node examples/session.mjs [session-file]
//
// The session file contains the guest account credential (the 250-char
// token). It is written with mode 0600; keep it private, never commit it.
// Reloading revalidates the token and refreshes the proof via
// POST /index/metrics/cookies, so the same account (and name) comes back.

import { readFile } from 'node:fs/promises';
import { Bloxd } from 'bloxd.js';

const path = process.argv[2] ?? './bloxd-session.json';

// 1. Fresh guest, registered live.
const client = await new Bloxd().init();
console.log(`created guest: ${client.name} (accountId ${client.accountId})`);

// 2. Save. serializeSession() returns the same shape as JSON if you want
//    to store it yourself (database, secret manager, ...).
await client.saveSession(path);
console.log(`saved session to ${path} (mode 0600 — contains the credential)`);

// 3. Load it back into a new client and confirm it's the same account.
const saved = JSON.parse(await readFile(path, 'utf8'));
const restored = await new Bloxd({ session: saved }).init();
console.log(`restored guest: ${restored.name} (accountId ${restored.accountId})`);
console.log(restored.accountId === client.accountId
  ? 'same account ✓'
  : 'WARNING: accountId changed');

// Importing from a browser instead (DevTools → Application → Cookies
// for https://bloxd.io):
//   new Bloxd({ sessionId: '<___Secure-3PSIDMC value>' })
//   new Bloxd({ cookies: '<Cookie header>' })
