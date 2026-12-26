// search.mjs — fresh guest + published-game search (live, no browser).
//
//   node examples/search.mjs [query] [pageSize]
//
// Creates a brand-new guest account on every run. To reuse an account
// instead, see session.mjs (save/load) or pass a sessionId/cookies to
// the Bloxd constructor.

import { Bloxd } from 'bloxd.js';

const query = process.argv[2] ?? 'party';
const pageSize = Number(process.argv[3] ?? 5);

const client = await new Bloxd().init();
console.log(`guest: ${client.name} (accountId ${client.accountId}, ${client.socialUrl})`);

const { results } = await client.searchGames(query, { pageSize });
console.log(`search ${JSON.stringify(query)}: ${results.length} result(s)`);
for (const { preview, owner } of results) {
  console.log(
    `- ${preview.name}  ccu=${preview.ccu}  favourites=${preview.favourites}` +
    `  schematicId=${preview.schematicId}  urlId=${preview.urlId}` +
    (owner?.name ? `  owner=${owner.name}` : ''),
  );
}
