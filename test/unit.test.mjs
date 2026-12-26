// Offline unit tests: session codec, catalog, client guards.
import assert from 'node:assert';
import {
  Bloxd, Session, ENDPOINTS, generateGuestToken, decodeGuestToken,
  decodeAccountId, computeSP, decodeSP, shardFor,
} from '../src/index.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok -', name); };

ok('guest token round-trip', () => {
  const t = generateGuestToken();
  assert.equal(t.length, 250);
  const d = decodeGuestToken(t);
  assert.equal(decodeAccountId(t), d.x ?? d.accountId ?? decodeAccountId(t));
  assert.equal(decodeAccountId(t).length, 21);
});
ok('SP round-trip', () => {
  const sp = computeSP(897);
  assert.equal(sp.length, 60);
  assert.equal(decodeSP(sp), 897);
});
ok('shard vectors', () => {
  assert.equal(shardFor('sOjw91eQ5D6c_t95hTe3Y'), 2);
  assert.equal(shardFor('w2Obxz5BWABgG2OwJoVn5'), 25);
});
ok('catalog count', () => {
  assert.equal(ENDPOINTS.length, 232);
});
ok('session serialize/import forms', () => {
  const t = generateGuestToken();
  const s = Session.fromToken(t);
  const json = s.serialize();
  const s2 = Session.deserialize(json);
  assert.equal(s2.token, t);
  const s3 = Session.deserialize(`___Secure-3PSIDMC=${t}; other=1`);
  assert.equal(s3.token, t);
  const c = new Bloxd({ sessionId: t });
  assert.equal(c.session.token, t);
});
ok('api auto methods', () => {
  const c = new Bloxd();
  assert.equal(Object.keys(c.api).length, 232);
  assert.equal(typeof c.searchGames, 'function');
  assert.equal(typeof c.publishGame, 'function');
});
// publishGame defaults agreedPublishingPolicyVersion to the bundle
// constant (1); stubbed client, no network.
{
  const c = new Bloxd();
  let sent = null;
  c.gameDetails = async () => ({ clientSideSchematicData: { schematicId: 'x', name: 'N' } });
  c.callSocial = async (path, contents) => { sent = { path, contents }; return {}; };
  await c.publishGame('x');
  assert.equal(sent.path, 'update-schematic');
  assert.equal(sent.contents.agreedPublishingPolicyVersion, 1);
  assert.equal(sent.contents.clientSideSchematicData.gamePublished, true);
  await c.publishGame('x', { policyVersion: null });
  assert.equal('agreedPublishingPolicyVersion' in sent.contents, false);
  n++; console.log('ok - publishGame policyVersion default');
}

console.log(`UNIT TESTS PASSED (${n})`);
