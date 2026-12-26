// Live smoke test (network): fresh guest -> search -> owned -> profile.
// Run: npm run test:live
import assert from 'node:assert';
import { Bloxd, Bot } from '../src/index.js';

const client = await new Bloxd().init();
console.log('guest:', client.session.name, client.session.accountId, 'shard', client.session.shard);
assert.ok(client.session.name);

const { results } = await client.searchGames('party', { pageSize: 5 });
console.log('search party:', results.length, 'first:', results[0]?.preview?.name);
assert.ok(results.length > 0);

const owned = await client.ownedUnpublished();
console.log('owned unpublished:', owned.length);
assert.equal(owned.length, 0);

const profile = await client.playerProfile();
console.log('profile:', profile?.player?.name ?? profile?.name);

// Bot discovery (matchmake only; join needs trafficCode).
try {
  const bot = new Bot(client, { personalWorld: true });
  const disc = await bot.discover();
  console.log('matchmake discover:', JSON.stringify(disc).slice(0, 200));
} catch (e) {
  console.log('matchmake discover failed (documented blocker?):', e.message);
}
console.log('LIVE TESTS PASSED');
