#!/usr/bin/env node
// guest-proof.mjs — pure-Node Bloxd guest session proof (no dependencies).
//
// Creates a fresh guest account exactly the way the web client does:
//   1. Generate a 250-char 3PSIDMC token client-side: three random 21-char
//      ids (x = account id/"whamm", y, z = secrets) interleaved at fixed
//      positions into a fixed 187-char template (permutation tables below,
//      extracted from bloxd.io main bundle module 1134, client v897).
//   2. Build 3PSIDMCSP (60 chars): the 32-bit client version in binary,
//      interleaved into a fixed 28-char template. The server rejects stale
//      versions with HTTP 420, so the current version is fetched first.
//   3. POST https://bloxd.io/index/metrics/cookies with metricsCookies
//      (everything else "N/A"). First call registers the guest and returns
//      {name, 3PSIDMCPP, ...}; PP is then required on social API calls.
//   4. Social shard = 1 + abs(javaHash(accountId)) % 29 -> social{NN}.bloxd.io
//
// Usage: node guest-proof.mjs [--out session.json] [--query party]
// Prints only the guest name/id and result counts — never token values.
// With --out, the full session (tokens included) is written mode 0600.
import fs from 'node:fs';

const TEMPLATE = "-OUv0hdWLNE4_EvgagxGBAuuxA5zKtG_kc2KXpv-DupjG-OugR56GFbhNcz0WCQx3Mg7hm-4xA45nErR8275n2PDPQcDclD9mRRgyIAAigWD6xHFj3pSSJwo5XkPpRg3Fg9vEoD7KdcfwXva0SM6CspiVn4IzwFv_PrHcZS7LVXuNSBgC58QHGKxUAS";
const TEMPLATE_POS = [221,18,226,209,139,150,6,53,181,86,83,4,2,178,202,228,38,174,186,233,133,200,57,98,52,136,170,64,124,142,0,102,92,188,152,155,21,205,122,118,35,160,158,87,55,11,225,191,143,234,203,76,138,180,172,141,217,126,68,194,244,125,71,229,148,10,145,12,104,161,190,207,135,159,96,144,74,168,100,90,176,128,60,134,199,70,14,34,24,69,183,165,248,31,48,197,41,23,211,222,19,243,173,212,116,29,163,47,185,223,171,44,130,129,39,59,154,45,153,81,94,213,111,121,101,75,227,79,93,3,32,82,5,51,84,157,224,184,232,220,151,236,169,80,240,78,17,49,204,245,249,108,237,61,65,22,114,230,193,206,62,30,137,146,58,175,28,166,120,140,216,99,164,63,182,235,7,123,27,97,231,177,105,179,117,167,149];
const X_POS = [95,16,46,198,195,196,132,72,201,215,26,113,110,77,25,73,210,241,239,54,109];
const Y_POS = [15,214,219,56,13,131,106,42,88,119,66,238,107,103,43,147,9,1,85,187,37];
const Z_POS = [189,247,67,162,156,36,33,192,208,115,246,20,242,89,127,112,40,50,218,8,91];
const SP_TEMPLATE = "wqMm7LRJ1jI9sp9B6bWKtsw3fJ7j";
const SP_TEMPLATE_POS = [29,37,32,12,28,31,41,8,24,1,30,11,45,35,33,49,7,56,57,6,44,26,46,5,3,53,58,21];
const SP_BIT_POS = [23,38,51,43,9,50,40,17,36,15,2,54,10,52,19,4,18,39,25,48,42,22,47,20,34,27,0,14,59,16,55,13];

// nanoid-style id, exactly as bundle module 1125: crypto bytes & 63 mapped
// 0-9 -> '0'-'9', 10-35 -> 'a'-'z', 36-61 -> 'A'-'Z', 62 -> '_', 63 -> '-'.
function randomId(length = 21) {
  return [...crypto.getRandomValues(new Uint8Array(length))]
    .map((b) => {
      b &= 63;
      return b < 36 ? b.toString(36)
        : b < 62 ? (b - 26).toString(36).toUpperCase()
        : b > 62 ? '-' : '_';
    })
    .join('');
}

function encodeGuestToken(x, y, z) {
  const t = new Array(250);
  [...TEMPLATE].forEach((c, i) => { t[TEMPLATE_POS[i]] = c; });
  [x, y, z].forEach((s, k) => {
    const pos = [X_POS, Y_POS, Z_POS][k];
    [...s].forEach((c, i) => { t[pos[i]] = c; });
  });
  return t.join('');
}

export function decodeGuestToken(token) {
  if (!token || token.length !== 250) return null;
  if (TEMPLATE_POS.map((p) => token[p]).join('') !== TEMPLATE) return null;
  return {
    x: X_POS.map((p) => token[p]).join(''),
    y: Y_POS.map((p) => token[p]).join(''),
    z: Z_POS.map((p) => token[p]).join(''),
  };
}

function encodeSP(clientVersion) {
  const bits = (clientVersion >>> 0).toString(2).padStart(32, '0');
  const t = new Array(60);
  [...SP_TEMPLATE].forEach((c, i) => { t[SP_TEMPLATE_POS[i]] = c; });
  [...bits].forEach((c, i) => { t[SP_BIT_POS[i]] = c; });
  return t.join('');
}

function socialShard(accountId) {
  let h = 0;
  for (let i = 0; i < accountId.length; i++) h = (h << 5) - h + accountId.charCodeAt(i) | 0;
  return 1 + Math.abs(h) % 29; // prod social servers are numbered 1..29
}

async function currentClientVersion() {
  for (const host of ['static7.bloxd.io', 'static1.bloxd.io']) {
    try {
      const r = await fetch(`https://${host}/version`);
      if (r.ok) return (await r.json()).version;
    } catch { /* try next */ }
  }
  throw new Error('could not fetch client version');
}

async function postJson(url, metricsCookies, contents, contentType = 'application/json') {
  const body = contents && Object.keys(contents).length
    ? { metricsCookies, contents }
    : { metricsCookies };
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      Accept: 'application/json',
      Origin: 'https://bloxd.io',
      Referer: 'https://bloxd.io/',
    },
    body: JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status} ${JSON.stringify(json)?.slice(0, 160)}`);
  return json;
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;
  const queryIdx = args.indexOf('--query');
  const query = queryIdx >= 0 ? args[queryIdx + 1] : 'party';

  const version = await currentClientVersion();
  const accountId = randomId(); // x; also the "whamm"
  const token = encodeGuestToken(accountId, randomId(), randomId());
  const metricsCookies = {
    '3PAPISID': 'N/A', '1PAPISID': 'N/A', '3PSID': 'N/A', '1PSID': 'N/A',
    '3PSIDMC': token, '3PSIDMCPP': 'N/A', '3PSIDMCSP': encodeSP(version),
  };

  // Registers the guest on first call; returns name + 3PSIDMCPP proof.
  const context = await postJson('https://bloxd.io/index/metrics/cookies', metricsCookies, {});
  metricsCookies['3PSIDMCPP'] = context['3PSIDMCPP'];
  console.log(`guest name: ${context.name}`);
  console.log(`account id (whamm): ${accountId}`);
  console.log(`client version: ${version}, social shard: social${socialShard(accountId)}`);

  const social = `https://social${socialShard(accountId)}.bloxd.io`;
  // Social calls use Content-Type: text/plain (avoids CORS preflight in browser).
  const search = await postJson(`${social}/social/get-published-game-previews`, metricsCookies, {
    searchQuery: query, searchCategories: [], pageNumber: 1, pageSize: 5,
    onlyFavouriteGames: false, onlyOwnedGames: false, onlyApprovedGames: false,
    schematicIdsToExclude: [], gameCategories: [], upAndComing: false,
    platformScope: 'desktop',
  }, 'text/plain');
  console.log(`search "${query}": ${search.results.length} results, first: ${search.results[0]?.preview?.name ?? '(none)'}`);

  const owned = await postJson(`${social}/social/get-owned-unpublished-games`, metricsCookies, {}, 'text/plain');
  console.log(`owned unpublished games: ${owned.length}`);

  const profile = await postJson(`${social}/social/get-player-profile`, metricsCookies,
    { playerLowerCaseName: context.name.toLowerCase() }, 'text/plain');
  console.log(`profile urlId: ${profile.player.urlId}`);

  if (outPath) {
    fs.writeFileSync(outPath, JSON.stringify({
      type: 'guest', accountId, name: context.name, metricsCookies,
      ppIssuedAt: Date.now(), clientVersion: version,
    }, null, 2), { mode: 0o600 });
    console.log(`session written to ${outPath} (mode 0600)`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
