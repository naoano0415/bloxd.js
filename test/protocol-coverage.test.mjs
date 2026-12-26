// protocol-coverage.test.mjs — milestone 3B static/capture coverage:
// export/schematic/publish plans, collab file actions, chunk tags,
// type-84 rekey, chat channel union, logical send catalog.
// Offline only: stub clients + fake fetch/WebSocket, no network, and
// nothing here publishes or joins anything.
import test from 'node:test';
import assert from 'node:assert/strict';

import { encode as mpEncode } from '../src/msgpack.js';
import { encode as avroEncode, decode as avroDecode } from '../src/avro.js';
import {
  Bot, SEND_TYPES, LOGICAL_SEND_TYPES, LOGICAL_SEND_ENCODERS,
  encodeChatPlain, decodeChatPlain,
  encodeCollabPlain, decodeCollabPlain, COLLAB_ACTIONS,
  COLLAB_PUSH_WS_MAX_LENGTH, lobbyDocKey, codeBlockDocKey,
  isValidLobbyCodePath, chunkTagForIndex, decodeChunkRequestPlain,
  deriveSendKey, encodeGameplayFrame, decodeGameplayFrame,
} from '../src/bot.js';
import {
  SCHEMATIC_SCHEMAS, BINARY_MESSAGE_SCHEMA, PUBLISHING_POLICY_VERSION,
  CLIENT_SIDE_SCHEMATIC_FIELDS, planSchematicRequest, schematicRequest,
  downloadSchematic, saveSchematicToProfile, uploadSchematic,
  exportChatCommand, buildUpdateSchematicContents, publishSchematic,
} from '../src/code.js';

const hex = (bytes) => Buffer.from(bytes).toString('hex');
const GS = 'game-server-test.bloxd.io';
const LOBBY = { lobbyName: 'test_lobby_123' };

function stubClient(extra = {}) {
  return {
    session: { accountId: 'x'.repeat(21), clientVersion: 897 },
    metricsCookies: () => ({ '3PSIDMC': 'tok', '3PSIDMCPP': 'pp', '3PSIDMCSP': 'sp' }),
    ...extra,
  };
}

// --- export / schematic schemas + plans -------------------------------------

test('schematic Avro schemas encode the bundle field layouts', () => {
  const cases = [
    ['download-schematic',
      { gameNameWithVariation: 'classic', lobbyName: 'abc', name: 'My Game', includeLobbyCode: true }],
    ['save-to-profile',
      { gameNameWithVariation: 'classic', lobbyName: 'abc', schematicId: null, name: 'N', description: 'D', includeLobbyCode: false }],
    ['save-to-profile',
      { gameNameWithVariation: 'classic', lobbyName: 'abc', schematicId: 'sid-1', name: 'N', description: '', includeLobbyCode: true }],
    ['load-from-profile',
      { gameNameWithVariation: 'classic', lobbyName: 'abc', schematicId: 'sid-1' }],
    ['cancel', { gameNameWithVariation: 'classic', lobbyName: 'abc' }],
    ['upload-schematic',
      { gameNameWithVariation: 'classic', lobbyName: 'abc', schematic: Uint8Array.of(1, 2, 3) }],
  ];
  for (const [action, value] of cases) {
    const bytes = avroEncode(SCHEMATIC_SCHEMAS[action], value);
    assert.deepEqual(avroDecode(SCHEMATIC_SCHEMAS[action], bytes).value, value, action);
  }
  // save-to-profile with null schematicId: union branch 0 after lobbyName.
  const plan = planSchematicRequest(GS, 'save-to-profile', { ...LOBBY, name: 'N' });
  assert.equal(plan.transport, 'cx');
  assert.equal(plan.url, `https://${GS}/schematic/save-to-profile`);
  assert.equal(plan.contents.type, 'Cx');
  assert.deepEqual(plan.contents.data, [...plan.bytes]);
  assert.equal(plan.value.schematicId, null);
  assert.equal(plan.value.includeLobbyCode, false);
});

test('schematic helpers are dry-run by default and send nothing', async () => {
  let calls = 0;
  const client = stubClient({
    callGs: async () => { calls++; return {}; },
    callSocial: async () => { calls++; return {}; },
  });
  const fetchImpl = async () => { calls++; throw new Error('must not fetch'); };
  const save = await saveSchematicToProfile(client, GS, { ...LOBBY, name: 'N', fetchImpl });
  assert.equal(save.dryRun, true);
  const dl = await downloadSchematic(client, GS, { ...LOBBY, name: 'N', fetchImpl });
  assert.equal(dl.dryRun, true);
  assert.equal(dl.action, 'download-schematic');
  const up = await uploadSchematic(client, GS,
    { ...LOBBY, schematic: Uint8Array.of(9), fetchImpl });
  assert.equal(up.transport, 'binary');
  assert.equal(up.needsMetricsCookies, true); // no credentials baked into plan
  assert.equal(up.body, undefined);
  assert.equal(calls, 0);
});

test('schematic send path (stubbed): Cx envelope and binary upload body', async () => {
  const calls = [];
  const client = stubClient();
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify(
        url.endsWith('download-schematic')
          ? { buffer: { data: [1, 2, 3] } }
          : { ok: true }),
    };
  };
  const dl = await downloadSchematic(client, GS,
    { ...LOBBY, name: 'My Game', includeLobbyCode: true, dryRun: false, fetchImpl });
  assert.deepEqual([...dl.schematic], [1, 2, 3]);
  assert.equal(dl.filename, 'My Game.bloxdschem');
  const dlBody = JSON.parse(calls[0].init.body);
  assert.equal(dlBody.contents.type, 'Cx');
  assert.deepEqual(
    avroDecode(SCHEMATIC_SCHEMAS['download-schematic'],
      Uint8Array.from(dlBody.contents.data)).value,
    { gameNameWithVariation: 'classic', lobbyName: LOBBY.lobbyName, name: 'My Game', includeLobbyCode: true });

  await uploadSchematic(client, GS,
    { ...LOBBY, schematic: Uint8Array.of(4, 5), dryRun: false, fetchImpl });
  const outer = avroDecode(BINARY_MESSAGE_SCHEMA,
    Buffer.from(calls[1].init.body, 'base64')).value;
  assert.equal(outer.metricsCookies['3PSIDMC'], 'tok');
  assert.deepEqual(
    [...avroDecode(SCHEMATIC_SCHEMAS['upload-schematic'], outer.contents).value.schematic],
    [4, 5]);
});

test('export chat command construction', () => {
  assert.equal(exportChatCommand(), '//export');
  assert.equal(exportChatCommand('My Game'), '//export My Game');
  assert.throws(() => exportChatCommand('a\nb'), /single/);
});

// --- publish helper ----------------------------------------------------------

test('buildUpdateSchematicContents: exact form fields, policy version gating', () => {
  assert.equal(PUBLISHING_POLICY_VERSION, 1);
  assert.equal(CLIENT_SIDE_SCHEMATIC_FIELDS.length, 21);
  const contents = buildUpdateSchematicContents(
    { schematicId: 'sid', name: 'N', gamePublished: false, bogus: 1, persistWorld: true },
    { published: true });
  assert.deepEqual(Object.keys(contents.clientSideSchematicData),
    ['schematicId', 'name', 'gamePublished', 'persistWorld']);
  assert.equal(contents.clientSideSchematicData.gamePublished, true);
  assert.equal('agreedPublishingPolicyVersion' in contents, false);
  const agreed = buildUpdateSchematicContents(
    { schematicId: 'sid' }, { published: true, agreedPublishingPolicyVersion: 1 });
  assert.equal(agreed.agreedPublishingPolicyVersion, 1);
  const omitted = buildUpdateSchematicContents(
    { schematicId: 'sid' }, { published: true, policyVersion: null });
  assert.equal('agreedPublishingPolicyVersion' in omitted, false);
  assert.throws(() => buildUpdateSchematicContents({ name: 'N' }), /schematicId/);
});

test('publishSchematic cannot publish without explicit confirm', async () => {
  let calls = 0;
  const client = stubClient({
    updateSchematic: async (contents) => { calls++; return { sent: contents }; },
  });
  const settings = { schematicId: 'sid', name: 'N' };
  // Default: plan only.
  const plan = await publishSchematic(client, settings);
  assert.equal(plan.dryRun, true);
  assert.equal(plan.wouldPublish, true);
  assert.equal(plan.requiresConfirm, true);
  // dryRun:false without confirm still only plans.
  const plan2 = await publishSchematic(client, settings, { dryRun: false });
  assert.equal(plan2.dryRun, true);
  assert.equal(calls, 0);
  // Confirm + dryRun:false sends, with the bundle policy version.
  const sent = await publishSchematic(client, settings,
    { dryRun: false, confirmPublish: true });
  assert.equal(calls, 1);
  assert.equal(sent.sent.clientSideSchematicData.gamePublished, true);
  assert.equal(sent.sent.agreedPublishingPolicyVersion, PUBLISHING_POLICY_VERSION);
  // Unpublish needs no confirm (it cannot make anything public).
  const unpub = await publishSchematic(client, settings,
    { dryRun: false, published: false });
  assert.equal(calls, 2);
  assert.equal(unpub.sent.clientSideSchematicData.gamePublished, false);
});

// --- collab file/engine/run shapes -------------------------------------------

test('collab file actions: pathA/pathB/updates/version placement', () => {
  const create = decodeCollabPlain(encodeCollabPlain(
    { action: 'CreateFile', docKey: lobbyDocKey('index.js'), pathA: 'lib/util.js' }));
  assert.deepEqual([create.action, create.pathA, create.pathB, create.updates, create.version],
    [COLLAB_ACTIONS.CreateFile, 'lib/util.js', null, null, null]);
  const rename = decodeCollabPlain(encodeCollabPlain(
    { action: 'RenameFile', pathA: 'a.js', pathB: 'b.js' }));
  assert.deepEqual([rename.actionName, rename.pathA, rename.pathB],
    ['RenameFile', 'a.js', 'b.js']);
  const del = decodeCollabPlain(encodeCollabPlain(
    { action: 'DeleteFile', pathA: 'a.js' }));
  assert.deepEqual([del.actionName, del.pathA, del.pathB], ['DeleteFile', 'a.js', null]);
  const folder = decodeCollabPlain(encodeCollabPlain(
    { action: 'RenameFolder', pathA: 'lib', pathB: 'src' }));
  assert.deepEqual([folder.actionName, folder.pathA, folder.pathB],
    ['RenameFolder', 'lib', 'src']);
  const engine = decodeCollabPlain(encodeCollabPlain(
    { action: 'SetEngine', updates: 'ses' }));
  assert.deepEqual([engine.actionName, engine.updates], ['SetEngine', 'ses']);
  const run = decodeCollabPlain(encodeCollabPlain({ action: 'Run', version: 12345 }));
  assert.deepEqual([run.actionName, run.version, run.updates], ['Run', 12345, null]);
  assert.equal(COLLAB_PUSH_WS_MAX_LENGTH, 14000);
  assert.equal(codeBlockDocKey([1, -2, 3]), 'codeBlock:1,-2,3');
});

test('lobby code path validation matches editor rules', () => {
  for (const ok of ['index.js', 'lib/util.ts', 'types.d.ts', 'a/b/c.js']) {
    assert.equal(isValidLobbyCodePath(ok), true, ok);
  }
  for (const bad of ['', ' index.js', '/index.js', 'a\\b.js', 'x.min.js',
    'x.bundle.js', 'noext', 'a//b.js', 'a/./b.js', 'a/../b.js',
    `${'a'.repeat(62)}.js`]) {
    assert.equal(isValidLobbyCodePath(bad), false, bad);
  }
});

// --- chunk tag pattern --------------------------------------------------------

test('chunk tag: "d" every 4th, constant otherwise', () => {
  const tags = Array.from({ length: 41 }, (_, i) => chunkTagForIndex(i));
  assert.deepEqual(tags.filter((t) => t === 'd').length, 10);
  assert.deepEqual([tags[0], tags[3], tags[4], tags[7], tags[40]],
    ['0|-1|1', 'd', '0|-1|1', 'd', '0|-1|1']);
  assert.equal(chunkTagForIndex(0, 'wh:in#x'), 'wh:in#x');
  assert.equal(chunkTagForIndex(3, 'wh:in#x'), 'd');
});

// --- chat channel union --------------------------------------------------------

test('chat plaintext: null channel captured shape, string channel union', () => {
  assert.equal(hex(encodeChatPlain('hi')), '04686900');
  assert.equal(hex(encodeChatPlain('hi', 'team')), '04686902087465616d');
  assert.deepEqual(decodeChatPlain(encodeChatPlain('hi')), { text: 'hi', channelName: null });
  assert.deepEqual(decodeChatPlain(encodeChatPlain('hi', 'team')),
    { text: 'hi', channelName: 'team' });
});

// --- logical send catalog ------------------------------------------------------

test('logical send catalog: ids and known/unknown wire mapping', () => {
  assert.equal(LOGICAL_SEND_TYPES.Chat, 49);
  assert.equal(LOGICAL_SEND_TYPES.CodeCollab, 89);
  assert.equal(LOGICAL_SEND_ENCODERS.Chat.wire, SEND_TYPES.CHAT);
  assert.equal(LOGICAL_SEND_ENCODERS.CodeCollab.wire, SEND_TYPES.CODE_COLLAB);
  for (const [name, enc] of Object.entries(LOGICAL_SEND_ENCODERS)) {
    assert.ok(name in LOGICAL_SEND_TYPES, name);
    if (name !== 'Chat' && name !== 'CodeCollab') {
      assert.equal(enc.wire, null, `${name} wire must stay unknown`);
    }
  }
});

// --- type-84 rekey -------------------------------------------------------------

function type84Payload(entityId, keyHex) {
  return avroEncode(
    {
      type: 'record',
      fields: [
        { name: 'entityId', type: 'string' },
        { name: 'key', type: { type: 'array', items: 'long' } },
        { name: 'rotationMs', type: 'long' },
        { name: 'a', type: 'boolean' }, { name: 'b', type: 'boolean' },
        { name: 'c', type: 'boolean' }, { name: 'd', type: 'boolean' },
      ],
    },
    {
      entityId, key: [...Buffer.from(keyHex, 'hex')], rotationMs: 120000,
      a: false, b: true, c: false, d: false,
    },
  );
}

class FakeWebSocket {
  static instances = [];
  constructor(url, opts) {
    this.url = url; this.opts = opts; this.readyState = 0;
    this.sent = []; this.listeners = {};
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit('message', {
        data: Uint8Array.from([10, 9, ...Buffer.from('token1234'), 6, ...Buffer.from('schema'), 0]).buffer,
      });
    });
  }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  emit(name, event) { for (const fn of this.listeners[name] ?? []) fn(event); }
  send(frame) { this.sent.push(Uint8Array.from(frame)); }
  close() { this.readyState = 3; this.emit('close', { code: 1000, reason: '' }); }
  push(frame) { this.emit('message', { data: Uint8Array.from(frame).buffer }); }
}

const dataFrame = (type, payload) =>
  Uint8Array.from([13, ...mpEncode(type), ...mpEncode(payload)]);

test('bot re-derives send key on a second type 84 (rekey)', async () => {
  FakeWebSocket.instances = [];
  const client = stubClient({
    callSocial: async (path) => path === '/social/lobby-known-players'
      ? { knownPlayers: [] }
      : { lobbyName: LOBBY.lobbyName, gameNameWithVariation: 'classic', gameServerHost: GS },
  });
  const bot = new Bot(client, {
    lobbyName: LOBBY.lobbyName, trafficCode: 'tc',
    fetchImpl: async () => ({
      ok: true, status: 200,
      text: async () => JSON.stringify({
        room: { processId: 'p', roomId: 'r', name: 'classic' }, sessionId: 's',
      }),
    }),
    WebSocketImpl: FakeWebSocket,
  });
  const events = [];
  bot.on('localPlayer', (info) => events.push(['localPlayer', info.isRekey]));
  bot.on('rekey', (info) => events.push(['rekey', info.rekeyCount]));
  await bot.join();
  const ws = FakeWebSocket.instances[0];

  const keyA = '0922db40f87c554b2b849f';
  const keyB = '97f4ca915081b9980c584f07b206';
  ws.push(dataFrame(84, type84Payload('-1', keyA)));
  assert.equal(bot.sendKeyRotationMs, 120000);
  assert.equal(bot.rekeyCount, 0);
  bot.sendChat('hi');
  const frameA = ws.sent.at(-1);
  assert.deepEqual(decodeGameplayFrame(Buffer.from(keyA, 'hex'), frameA).plain,
    encodeChatPlain('hi'));

  // Second type 84: new key takes over immediately.
  ws.push(dataFrame(84, type84Payload('-1', keyB)));
  assert.equal(bot.rekeyCount, 1);
  assert.deepEqual(events, [['localPlayer', false], ['localPlayer', true], ['rekey', 1]]);
  bot.sendChat('hi');
  const frameB = ws.sent.at(-1);
  assert.notDeepEqual(frameB, frameA);
  assert.deepEqual(frameB, encodeGameplayFrame(
    deriveSendKey(Buffer.from(keyB, 'hex')), SEND_TYPES.CHAT, encodeChatPlain('hi')));

  // exportWorld is dry-run unless confirmed.
  assert.deepEqual(bot.exportWorld(), { dryRun: true, chatCommand: '//export' });
  assert.deepEqual(bot.exportWorld('My Game'), { dryRun: true, chatCommand: '//export My Game' });
  const sentBefore = ws.sent.length;
  bot.exportWorld(null, { confirm: true });
  assert.equal(ws.sent.length, sentBefore + 1);
  assert.deepEqual(
    decodeChatPlain(decodeGameplayFrame(Buffer.from(keyB, 'hex'), ws.sent.at(-1)).plain),
    { text: '//export', channelName: null });

  // requestChunksAround uses the captured tag pattern by default.
  const keys = bot.requestChunksAround({ position: [4.5, 1, 2.5] });
  assert.equal(keys.length, 41);
  const chunkPlains = ws.sent.slice(-41)
    .map((f) => decodeChunkRequestPlain(decodeGameplayFrame(Buffer.from(keyB, 'hex'), f).plain));
  assert.equal(chunkPlains[0].tag, '0|-1|1');
  assert.equal(chunkPlains[3].tag, 'd');

  // Collab file helpers validate paths before sending.
  assert.throws(() => bot.collabCreateFile('/abs.js'), /invalid lobby code path/);
  bot.collabCreateFile('lib/util.js');
  assert.equal(
    decodeCollabPlain(decodeGameplayFrame(Buffer.from(keyB, 'hex'), ws.sent.at(-1)).plain).pathA,
    'lib/util.js');
  bot.disconnect();
});
