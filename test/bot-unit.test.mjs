// bot-unit.test.mjs — offline unit tests for msgpack / avro / WS framing /
// bot join flow (stub client + fake fetch/WebSocket). No network.
// Run: node test/bot-unit.test.mjs   (or: node --test test/bot-unit.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';

import { encode as mpEncode, decode as mpDecode, decodeAt as mpDecodeAt, MsgpackExt } from '../src/msgpack.js';
import { encode as avroEncode, decode as avroDecode } from '../src/avro.js';
import {
  Bot, parseFrame, PROTOCOL, TrafficCodeError, extractTrafficCode,
  SEND_TYPES, parseSendKey, deriveSendKey, encodeGameplayFrame, decodeGameplayFrame,
  COLLAB_ACTIONS, CHUNK_REQUEST_OFFSETS, chunkKey,
  encodeCollabPlain, decodeCollabPlain, parseCollabMessage,
  encodeChunkRequestPlain, decodeChunkRequestPlain,
  encodeMovementPlain, decodeMovementPlain, encodeSettingPlain,
} from '../src/bot.js';
import { CODE_SCHEMAS, getLobbyCode, collabPull, collabPush, schematics } from '../src/code.js';

const hex = (bytes) => Buffer.from(bytes).toString('hex');

// --- msgpack ----------------------------------------------------------------

test('msgpack round-trips scalars at format boundaries', () => {
  const values = [
    null, true, false,
    0, 1, 127, 128, 255, 256, 65535, 65536, 2 ** 32 - 1, 2 ** 32,
    -1, -32, -33, -128, -129, -32768, -32769, -(2 ** 31),
    1.5, -0.25, Math.PI, Infinity, -Infinity,
    '', 'classic', 'lobby:index.js', '日本語🎮',
  ];
  for (const v of values) assert.deepEqual(mpDecode(mpEncode(v)), v, String(v));
  assert.ok(Number.isNaN(mpDecode(mpEncode(NaN))));
});

test('msgpack encodes ROOM_DATA type ids like the server (uint16 for >255… and small ints)', () => {
  assert.equal(hex(mpEncode(17)), '11');
  assert.equal(hex(mpEncode(126)), '7e');
  assert.equal(hex(mpEncode(0x2607)), 'cd2607'); // client->server shape [17][cd <typeByte> 26]
});

test('msgpack round-trips bin, arrays, nested maps', () => {
  const value = {
    content: [{ str: 'hello', style: { colour: '#fff' } }],
    bin: new Uint8Array([0, 1, 2, 255]),
    nested: { a: [1, [2, [3]]], b: null },
    big: Array.from({ length: 40 }, (_, i) => i), // forces array16
    longStr: 'x'.repeat(300),                     // forces str16
  };
  assert.deepEqual(mpDecode(mpEncode(value)), value);
});

test('msgpack decodes fixext (0xd4 0x72 …) seen in type-17 props', () => {
  const bytes = Uint8Array.of(0xd4, 0x72, 0x7f);
  const value = mpDecode(bytes);
  assert.ok(value instanceof MsgpackExt);
  assert.equal(value.type, 0x72);
  assert.deepEqual([...value.data], [0x7f]);
  assert.deepEqual(mpEncode(value), bytes);
});

test('msgpack decodeAt splits sequential values (ROOM_DATA framing)', () => {
  const frame = Uint8Array.from([13, ...mpEncode(37), ...mpEncode({ content: [{ str: 'hi' }] })]);
  const type = mpDecodeAt(frame, 1);
  assert.equal(type.value, 37);
  const payload = mpDecodeAt(frame, type.offset);
  assert.deepEqual(payload.value, { content: [{ str: 'hi' }] });
  assert.equal(payload.offset, frame.length);
});

test('msgpack rejects truncated / trailing input', () => {
  assert.throws(() => mpDecode(Uint8Array.of(0x92, 0x01)), /unexpected end/);
  assert.throws(() => mpDecode(Uint8Array.of(0x01, 0x02)), /trailing/);
});

// --- avro -------------------------------------------------------------------

test('avro collab-pull matches the captured byte layout exactly', () => {
  const bytes = avroEncode(CODE_SCHEMAS.collabPull, {
    gameNameWithVariation: 'classic',
    lobbyName: 'stark_brink_619986',
    docKey: 'lobby:index.js',
    fromVersion: 0,
  });
  const expected = Buffer.concat([
    Buffer.from([0x0e]), Buffer.from('classic'),
    Buffer.from([0x24]), Buffer.from('stark_brink_619986'),
    Buffer.from([0x1c]), Buffer.from('lobby:index.js'),
    Buffer.from([0x00]),
  ]);
  assert.deepEqual(Buffer.from(bytes), expected);
  assert.deepEqual(avroDecode(CODE_SCHEMAS.collabPull, bytes).value, {
    gameNameWithVariation: 'classic',
    lobbyName: 'stark_brink_619986',
    docKey: 'lobby:index.js',
    fromVersion: 0,
  });
});

test('avro get-lobby-code union path: string and null', () => {
  const withPath = avroEncode(CODE_SCHEMAS.getLobbyCode, {
    gameNameWithVariation: 'classic', lobbyName: 'abc', path: 'index.js',
  });
  // …union index 1 -> zigzag 0x02, string len 8 -> 0x10
  assert.deepEqual([...withPath.subarray(-10)], [0x02, 0x10, ...Buffer.from('index.js')]);
  const nullPath = avroEncode(CODE_SCHEMAS.getLobbyCode, {
    gameNameWithVariation: 'classic', lobbyName: 'abc', path: null,
  });
  assert.equal(nullPath[nullPath.length - 1], 0x00); // union index 0
  assert.equal(avroDecode(CODE_SCHEMAS.getLobbyCode, withPath).value.path, 'index.js');
  assert.equal(avroDecode(CODE_SCHEMAS.getLobbyCode, nullPath).value.path, null);
});

test('avro round-trips collab-push / schematics schemas and generic types', () => {
  const push = {
    gameNameWithVariation: 'classic', lobbyName: 'abc', docKey: 'lobby:index.js',
    version: 42, updates: '[{"clientID":"x","changes":[0]}]',
  };
  assert.deepEqual(avroDecode(CODE_SCHEMAS.collabPush, avroEncode(CODE_SCHEMAS.collabPush, push)).value, push);

  const schema = {
    type: 'record',
    fields: [
      { name: 'i', type: 'int' },
      { name: 'neg', type: 'long' },
      { name: 'f', type: 'double' },
      { name: 'b', type: 'boolean' },
      { name: 'raw', type: 'bytes' },
      { name: 'list', type: { type: 'array', items: 'string' } },
      { name: 'empty', type: { type: 'array', items: 'int' } },
      { name: 'map', type: { type: 'map', values: 'long' } },
      { name: 'maybe', type: ['null', 'string'] },
    ],
  };
  const value = {
    i: -123456, neg: -(2 ** 40), f: 2.5, b: true,
    raw: new Uint8Array([9, 8, 7]), list: ['a', 'bb'], empty: [],
    map: { k: 7 }, maybe: null,
  };
  assert.deepEqual(avroDecode(schema, avroEncode(schema, value)).value, value);
});

// --- framing ----------------------------------------------------------------

function dataFrame(type, payload) {
  return Uint8Array.from([PROTOCOL.ROOM_DATA, ...mpEncode(type), ...mpEncode(payload)]);
}

// ROOM_DATA type-84 payload: Avro [string entityId][array<long> key]
// [long 120000][00 01 00 00], as captured in the join burst.
function type84Payload(entityId, keyHex) {
  return avroEncode(
    {
      type: 'record',
      fields: [
        { name: 'entityId', type: 'string' },
        { name: 'key', type: { type: 'array', items: 'long' } },
        { name: 'rotationMs', type: 'long' },
        { name: 'a', type: 'boolean' },
        { name: 'b', type: 'boolean' },
        { name: 'c', type: 'boolean' },
        { name: 'd', type: 'boolean' },
      ],
    },
    {
      entityId,
      key: [...Buffer.from(keyHex, 'hex')],
      rotationMs: 120000,
      a: false, b: true, c: false, d: false,
    },
  );
}

test('parseFrame: JOIN_ROOM token/serializer/schema split', () => {
  const frame = Uint8Array.from([
    10, 9, ...Buffer.from('token1234'), 6, ...Buffer.from('schema'), 1, 2, 3,
  ]);
  const parsed = parseFrame(frame);
  assert.equal(parsed.kind, 'join');
  assert.equal(parsed.reconnectionToken, 'token1234');
  assert.equal(parsed.serializerId, 'schema');
  assert.deepEqual([...parsed.schemaBytes], [1, 2, 3]);
});

test('parseFrame: state/patch/data/dataBytes/unknown', () => {
  assert.equal(parseFrame(Uint8Array.of(14, 1, 2)).kind, 'state');
  assert.deepEqual([...parseFrame(Uint8Array.of(15, 3)).patch], [3]);
  const chat = parseFrame(dataFrame(37, { content: [{ str: 'hi' }] }));
  assert.equal(chat.kind, 'data');
  assert.equal(chat.type, 37);
  assert.deepEqual(chat.data, { content: [{ str: 'hi' }] });
  assert.equal(parseFrame(Uint8Array.of(17, 0xcd, 7, 0x26, 9)).kind, 'dataBytes');
  assert.equal(parseFrame(Uint8Array.of(99)).kind, 'unknown');
  // Live-observed join rejection: [11][uint16 53007][str "#IV"]
  const err = parseFrame(Uint8Array.of(0x0b, 0xcd, 0xcf, 0x0f, 0xa3, 0x23, 0x49, 0x56));
  assert.equal(err.kind, 'error');
  assert.equal(err.code, 53007);
  assert.equal(err.message, '#IV');
});

// --- send obfuscation (captured vectors, own guest personal world) --------
// Key lists + chat frames from live captures (research/send-obfuscation.md);
// no session ids/tokens. Plain chat = Avro string + 0x00 (null channel).

test('parseSendKey + deriveSendKey reproduce captured type-84 keys', () => {
  const parsed = parseSendKey(type84Payload('-15', '0922db40f87c554b2b849f'));
  assert.equal(parsed.entityId, '-15');
  assert.equal(hex(parsed.key), '0922db40f87c554b2b849f');
  assert.equal(parsed.rotationMs, 120000);
  assert.deepEqual([...parsed.tail], [0, 1, 0, 0]);
  const derived = deriveSendKey(parsed.key);
  assert.equal(hex(derived.block), '2b29ce3522bd0237ae9a39');
  assert.equal(derived.typeXor, 243);
});

test('encodeGameplayFrame reproduces captured chat frames exactly', () => {
  const vectors = [
    // [keyHex, chatText, capturedFrameHex]
    ['0922db40f87c554b2b849f', 'A'.repeat(32),
      '11cdb3260d0fe71d09972f1b81b4081b1afc00168a340e96a1031615f10be37dc1f56b5efeac'],
    ['1e58bdb0e371ce402729e1bac5a62c5c', 'hello from my own world test',
      '11cd552653fb9af8a6fe6adccf57eabfc85b8ae72ccdefd395d336ce8d5cf2fcc132'],
    ['97f4ca915081b9980c584f07b206', 'A', '11cd4b26435807'],
    ['97f4ca915081b9980c584f07b206', 'AA', '11cd4b26405f43cc'],
    ['97f4ca915081b9980c584f07b206', 'AAA', '11cd4b2641425c9045'],
  ];
  for (const [keyHex, text, frameHex] of vectors) {
    const key = Buffer.from(keyHex, 'hex');
    const textBytes = Buffer.from(text);
    const plain = Uint8Array.from([textBytes.length << 1, ...textBytes, 0]);
    assert.equal(hex(encodeGameplayFrame(key, SEND_TYPES.CHAT, plain)), frameHex, text);
    const decoded = decodeGameplayFrame(key, Buffer.from(frameHex, 'hex'));
    assert.equal(decoded.plainType, SEND_TYPES.CHAT);
    assert.deepEqual(decoded.plain, plain);
  }
});

test('deriveSendKey: zero key and impulse keys (chosen-key oracle captures)', () => {
  // Server key list replaced in-page with chosen values in own world;
  // observed typeXor/block below (research/send-obfuscation.md).
  const zero17 = deriveSendKey(new Uint8Array(17));
  assert.equal(zero17.typeXor, 103);
  assert.ok(zero17.block.every((b) => b === 0x5e));
  const impulse = deriveSendKey(Uint8Array.from([1, ...new Array(11).fill(0)]));
  assert.equal(impulse.typeXor, 122);
  assert.equal(hex(impulse.block), '5f5e5e5e5e5e5e5f5e5e5e5e');
});

// --- bot behaviour with stubs ----------------------------------------------

function stubClient() {
  return {
    session: { accountId: 'x'.repeat(21), clientVersion: 897 },
    metricsCookies: () => ({ '3PSIDMC': 'tok', '3PSIDMCPP': 'pp', '3PSIDMCSP': 'sp' }),
    callIndex: async (path) => {
      assert.equal(path, '/index/lobby/create-personal-world');
      return { personalWorldLobbyName: 'test_lobby_123' };
    },
    callSocial: async (path) => {
      if (path === '/social/lobby-known-players') return { knownPlayers: [] };
      if (path === '/social/bloxd-matchmake') {
        return { succeeded: true, lobbyName: 'test_lobby_123', gameNameWithVariation: 'classic', gameServerHost: 'game-server-test.bloxd.io' };
      }
      throw new Error(`unexpected social path ${path}`);
    },
  };
}

class FakeWebSocket {
  static instances = [];
  constructor(url, opts) {
    this.url = url;
    this.opts = opts;
    this.readyState = 0;
    this.sent = [];
    this.listeners = {};
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.emit('message', { data: Uint8Array.from([10, 9, ...Buffer.from('token1234'), 6, ...Buffer.from('schema'), 0]).buffer });
    });
  }
  addEventListener(name, fn) { (this.listeners[name] ??= []).push(fn); }
  emit(name, event) { for (const fn of this.listeners[name] ?? []) fn(event); }
  send(frame) { this.sent.push(Uint8Array.from(frame)); }
  close() { this.readyState = 3; this.emit('close', { code: 1000, reason: '' }); }
  push(frame) { this.emit('message', { data: Uint8Array.from(frame).buffer }); }
}

const okFetch = async (url, init) => {
  assert.match(url, /^https:\/\/game-server-test\.bloxd\.io\/matchmake\/joinOrCreate\/classic$/);
  const body = JSON.parse(init.body);
  assert.equal(body.lobbyName, 'test_lobby_123');
  assert.equal(body.generalCookies.trafficCode, 'tc-123');
  assert.equal(body.generalCookies['3PSIDMC'], 'tok');
  assert.equal(body.wasmClient, true);
  return {
    ok: true, status: 200,
    text: async () => JSON.stringify({
      room: { processId: 'proc1', roomId: 'room1', name: 'classic' },
      sessionId: 'sess12345',
    }),
  };
};

test('bot join flow: discover -> reservation -> WS ack -> events', async () => {
  FakeWebSocket.instances = [];
  const bot = new Bot(stubClient(), {
    personalWorld: true, trafficCode: 'tc-123',
    fetchImpl: okFetch, WebSocketImpl: FakeWebSocket,
  });
  const events = [];
  for (const name of ['join', 'state', 'patch', 'props', 'chat', 'chunk', 'inventory', 'collab', 'ping', 'message']) {
    bot.on(name, (...args) => events.push([name, ...args]));
  }
  await bot.join();
  assert.equal(bot.lobbyName, 'test_lobby_123');
  assert.equal(bot.gameServerHost, 'game-server-test.bloxd.io');
  const ws = FakeWebSocket.instances[0];
  assert.equal(ws.url, 'wss://game-server-test.bloxd.io/proc1/room1?sessionId=sess12345');
  // Room rejects joins without browser-like WS handshake headers (52239).
  assert.equal(ws.opts.headers.Origin, 'https://bloxd.io');
  assert.match(ws.opts.headers['User-Agent'], /Chrome/);
  assert.deepEqual([...ws.sent[0]], [10]); // JOIN_ROOM ack

  ws.push([14, 1, 2, 3]);
  ws.push([15, 4]);
  ws.push(dataFrame(17, { canFly: true, _health: 100 }));
  ws.push(dataFrame(37, { content: [{ str: 'hello ' }, { str: 'world' }], entityName: 'SomePlayer1' }));
  ws.push(dataFrame(89, new Uint8Array([...Buffer.from('\x05-1|2|-3|overworld'), 9, 9, 9])));
  ws.push(dataFrame(117, new Uint8Array(Buffer.from(JSON.stringify([{ name: 'Torch', amount: 1 }, null]) + '\x00\x01'))));
  ws.push(dataFrame(56, new Uint8Array(Buffer.from('\x00lobby:index.js\x00[{"playerId":"-1","playerName":"Me","isEditor":true}]\x00'))));
  ws.push(dataFrame(126, new Uint8Array([7])));

  const byName = Object.fromEntries(events.map(([n, ...a]) => [n, a]));
  assert.equal(byName.join[0].lobbyName, 'test_lobby_123');
  assert.deepEqual([...byName.state[0]], [1, 2, 3]);
  assert.equal(bot.props.canFly, true);
  assert.equal(byName.chat[0].text, 'hello world');
  assert.equal(byName.chunk[0].chunkX, -1);
  assert.equal(byName.chunk[0].chunkY, 2);
  assert.equal(byName.chunk[0].chunkZ, -3);
  assert.equal(byName.chunk[0].dimension, 'overworld');
  assert.equal(bot.inventory[0].name, 'Torch');
  assert.equal(byName.collab[0].docKey, 'lobby:index.js');
  assert.equal(byName.collab[0].presence[0].playerName, 'Me');
  assert.ok(bot.players.has('SomePlayer1'));
  assert.ok(bot.players.has('-1'));
  assert.equal(bot.messageCounts[37], 1);

  // Raw escape hatch; gameplay sends need the type-84 key first.
  bot.send(Uint8Array.of(13, 1, 2));
  assert.deepEqual([...ws.sent.at(-1)], [13, 1, 2]);
  assert.throws(() => bot.sendChat('hi'), /send key not received/);
  assert.throws(() => bot.collabJoin(), /send key not received/);
  assert.throws(() => bot.move({}), /needs a position/);

  // Type-84 key delivery enables sendChat (captured vector, see below).
  ws.push(dataFrame(84, type84Payload('-15', '0922db40f87c554b2b849f')));
  assert.equal(bot.entityId, '-15');
  bot.sendChat('A'.repeat(32));
  assert.equal(hex(ws.sent.at(-1)),
    '11cdb3260d0fe71d09972f1b81b4081b1afc00168a340e96a1031615f10be37dc1f56b5efeac');

  // Collab / chunk / movement sends decode back to their plaintexts.
  const key = Buffer.from('0922db40f87c554b2b849f', 'hex');
  const lastPlain = () => decodeGameplayFrame(key, ws.sent.at(-1));
  bot.collabJoin();
  assert.equal(lastPlain().plainType, SEND_TYPES.CODE_COLLAB);
  assert.equal(decodeCollabPlain(lastPlain().plain).actionName, 'Join');
  assert.ok(bot.collabDocs.has('lobby:index.js'));
  bot.collabPushWs([{ clientID: 'x', changes: [1925, [0, '', '// hi', '']] }], 0);
  assert.equal(decodeCollabPlain(lastPlain().plain).actionName, 'Push');
  bot.codeSubmit('lobby:index.js', { keepOpen: true });
  const submit = decodeCollabPlain(lastPlain().plain);
  assert.equal(submit.actionName, 'Submit');
  assert.equal(submit.updates, 'keepOpen');
  bot.collabLeave();
  assert.equal(decodeCollabPlain(lastPlain().plain).actionName, 'Leave');
  assert.equal(bot.requestChunk(0, 0, 0), '0|0|0|overworld');
  assert.equal(lastPlain().plainType, SEND_TYPES.CHUNK_REQUEST);
  assert.equal(decodeChunkRequestPlain(lastPlain().plain).key, '0|0|0|overworld');
  const keys = bot.requestChunksAround({ position: [4.5, 1, 2.5] });
  assert.equal(keys.length, 41);
  assert.equal(keys[0], '0|0|0|overworld');
  bot.move({ position: [4.5, 1, 3.5], forwardSpeed: 4 });
  assert.equal(lastPlain().plainType, SEND_TYPES.MOVEMENT);
  assert.deepEqual(decodeMovementPlain(lastPlain().plain).position, [4.5, 1, 3.5]);

  bot.disconnect();
  assert.deepEqual([...ws.sent.at(-1)], [12]); // LEAVE_ROOM
});

test('bot join without trafficCode surfaces TrafficCodeError on rejection', async () => {
  const bot = new Bot(stubClient(), {
    lobbyName: 'test_lobby_123',
    fetchImpl: async () => ({ ok: false, status: 403, text: async () => '{"error":"traffic"}' }),
    WebSocketImpl: FakeWebSocket,
  });
  await assert.rejects(bot.join(), (err) => {
    assert.ok(err instanceof TrafficCodeError);
    assert.equal(err.status, 403);
    assert.match(err.message, /trafficCode/);
    return true;
  });
});

// --- code HTTP with stub fetch ----------------------------------------------

test('code endpoints send Cx envelope with Avro data', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => '{"code":"// hi","updates":"[]","version":0,"assets":{},"revision":0}' };
  };
  const client = stubClient();
  const gs = 'https://game-server-test.bloxd.io/';
  await getLobbyCode(client, gs, { lobbyName: 'abc', fetchImpl });
  await collabPull(client, gs, { lobbyName: 'abc', fetchImpl });
  await collabPush(client, gs, { lobbyName: 'abc', version: 0, updates: [{ clientID: 'x', changes: [] }], fetchImpl });
  await schematics(client, gs, { lobbyName: 'abc', action: 'state', fetchImpl });

  assert.deepEqual(calls.map((c) => c.url), [
    'https://game-server-test.bloxd.io/code/get-lobby-code',
    'https://game-server-test.bloxd.io/code/collab-pull',
    'https://game-server-test.bloxd.io/code/collab-push',
    'https://game-server-test.bloxd.io/code/schematics',
  ]);
  for (const call of calls) {
    assert.equal(call.body.metricsCookies['3PSIDMC'], 'tok');
    assert.equal(call.body.contents.type, 'Cx');
    assert.ok(Array.isArray(call.body.contents.data));
  }
  const push = avroDecode(CODE_SCHEMAS.collabPush, Uint8Array.from(calls[2].body.contents.data)).value;
  assert.equal(push.updates, '[{"clientID":"x","changes":[]}]');
  const schem = avroDecode(CODE_SCHEMAS.schematics, Uint8Array.from(calls[3].body.contents.data)).value;
  assert.equal(schem.request, '{"action":"state"}');
});

test('extractTrafficCode parses browser cache shapes', () => {
  const whamm = 'a'.repeat(21);
  const key = `whamm_${Buffer.from(whamm).toString('base64')}_${Buffer.from('anonymous').toString('base64')}`;
  const cache = { [key]: { trafficCode: 'code-1', createdAt: 100 }, other: { trafficCode: 'code-2', createdAt: 200 } };
  assert.equal(extractTrafficCode('code-0'), 'code-0');
  assert.equal(extractTrafficCode(JSON.stringify(JSON.stringify(cache)), whamm), 'code-1');
  assert.equal(extractTrafficCode(cache), 'code-2'); // newest by default
  assert.equal(extractTrafficCode({ trafficCode: 'code-3', createdAt: 1 }), 'code-3');
  assert.equal(extractTrafficCode('{}'), null);
  assert.equal(extractTrafficCode(null), null);
});

// --- collab / chunk / movement plaintexts (captured vectors) ---------------
// Plains decoded from own-guest-world captures (research/collab-ws.md);
// encoders round-trip every captured frame of these types.

test('collab plaintext: Join/Cursor/Push/Leave captured layouts', () => {
  assert.equal(hex(encodeCollabPlain({ action: 'Join' })),
    '001c6c6f6262793a696e6465782e6a7300000000000000');
  assert.equal(hex(encodeCollabPlain({ action: 'Leave' })),
    '021c6c6f6262793a696e6465782e6a7300000000000000');
  // Cursor heartbeat at selection 25 (after typing 25 chars).
  assert.equal(hex(encodeCollabPlain({ action: 'Cursor', anchor: 25, head: 25 })),
    '061c6c6f6262793a696e6465782e6a73000002320232000000');
  const push = encodeCollabPlain({
    action: 'Push', version: 0,
    updates: [{ clientID: 'x', changes: [[0, '/'], 1925] }],
  });
  const decoded = decodeCollabPlain(push);
  assert.equal(decoded.action, COLLAB_ACTIONS.Push);
  assert.equal(decoded.version, 0);
  assert.deepEqual(JSON.parse(decoded.updates),
    [{ clientID: 'x', changes: [[0, '/'], 1925] }]);
  assert.equal(decoded.anchor, null);
  // Submit / file actions carry their payload in updates/pathA/pathB.
  assert.equal(decodeCollabPlain(encodeCollabPlain(
    { action: 'Submit', updates: 'keepOpen' })).updates, 'keepOpen');
  const rename = decodeCollabPlain(encodeCollabPlain(
    { action: 'RenameFile', pathA: 'a.js', pathB: 'b.js' }));
  assert.deepEqual([rename.actionName, rename.pathA, rename.pathB],
    ['RenameFile', 'a.js', 'b.js']);
  assert.throws(() => encodeCollabPlain({ action: 'Nope' }), /unknown collab action/);
});

test('parseCollabMessage: Joined/Updates/EngineSettings records', () => {
  // Captured Joined (presence JSON, existingCursors "[]").
  const joined = parseCollabMessage(Buffer.from(
    '001c6c6f6262793a696e6465782e6a730200020202b2015b7b22706c617965724964223a222d3233222c22706c617965724e616d65223a225769747479547572746c6539383939323034222c226973456469746f72223a747275652c22636f6c6f7572223a2223653563303762227d5d00000000000002045b5d0000',
    'hex'));
  assert.equal(joined.actionName, 'Joined');
  assert.equal(joined.docKey, 'lobby:index.js');
  assert.equal(joined.version, 0);
  assert.equal(joined.editorCount, 1);
  assert.equal(joined.presence[0].playerId, '-23');
  assert.deepEqual(joined.existingCursors, []);
  // EngineSettings: docKey "lobby", engine JSON in the last field.
  const engineJson = '{"worldCodeEngine":"ses","engineLocked":true,"fallback":null}';
  const engine = parseCollabMessage(Uint8Array.from([
    0x0c, 0x0a, ...Buffer.from('lobby'), ...new Array(11).fill(0),
    0x02, engineJson.length << 1, ...Buffer.from(engineJson),
  ]));
  assert.equal(engine.actionName, 'EngineSettings');
  assert.equal(engine.engineSettings.worldCodeEngine, 'ses');
});

test('chunk request plaintext + offsets', () => {
  assert.equal(hex(encodeChunkRequestPlain('0|0|0|overworld', 'd')),
    '1e307c307c307c6f766572776f726c640000026400');
  assert.equal(hex(encodeChunkRequestPlain('-1|0|0|overworld', '0|-1|1')),
    '202d317c307c307c6f766572776f726c6400000c307c2d317c3100');
  const decoded = decodeChunkRequestPlain(
    encodeChunkRequestPlain(chunkKey(-1, 2, -3), 'd'));
  assert.deepEqual(
    [decoded.chunkX, decoded.chunkY, decoded.chunkZ, decoded.dimension, decoded.tag],
    [-1, 2, -3, 'overworld', 'd']);
  assert.equal(CHUNK_REQUEST_OFFSETS.length, 41);
  assert.deepEqual(CHUNK_REQUEST_OFFSETS[0], [0, 0, 0]);
});

test('movement plaintext: captured idle/W records round-trip', () => {
  const idle = Buffer.from(
    '000000000000e0bf000000000000f03f0000000000000c4000000000000000000000000000000000000000000000000000000000000000000000000600000000000000000000000000000000000000000000f03f000600000000000000000000000000000000000000000000f03f00b6020600000000000000000000000000000000000000000000000000000000047632',
    'hex');
  const decodedIdle = decodeMovementPlain(idle);
  assert.deepEqual(decodedIdle.position, [-0.5, 1, 3.5]);
  assert.equal(decodedIdle.forwardSpeed, 0);
  assert.deepEqual(decodedIdle.vecA, [0, 0, 1]);
  assert.deepEqual(decodedIdle.target, [0, 0, 0]);
  assert.equal(decodedIdle.versionTag, 'v2');
  assert.equal(hex(encodeMovementPlain(decodedIdle)), hex(idle));

  const w = Buffer.from(
    '000000000000e0bf000000000000f03f0000002025dd204000000000000000000000000000000000000000000000104000000000000000000000000600000000000000000000000000000000000000000000f03f000600000000000000000000000000000000000000000000f03f00b6060600000000000000000000000000000000000000000000000000000000047632',
    'hex');
  const decodedW = decodeMovementPlain(w);
  assert.equal(decodedW.forwardSpeed, 4); // walking speed while W held
  assert.ok(decodedW.position[2] > 8);
  assert.equal(hex(encodeMovementPlain(decodedW)), hex(w));

  // Jump flag is flags[0]; counter varint length varies total size.
  const jump = decodeMovementPlain(encodeMovementPlain(
    { position: [0, 1, 0], jump: true, counter: 10 }));
  assert.equal(jump.flags[0], true);
  assert.equal(jump.counter, 10);
  assert.equal(encodeMovementPlain({ position: [0, 1, 0], counter: 10 }).length, 144);
});

test('setting plaintext: Avro string pair', () => {
  assert.equal(hex(encodeSettingPlain('chatOff', 'false')),
    '0e636861744f66660a66616c7365');
});

// --- sustained movement loop (research/movement.md) -------------------------

async function joinedBotWithKey() {
  FakeWebSocket.instances = [];
  const bot = new Bot(stubClient(), {
    personalWorld: true, trafficCode: 'tc-123',
    fetchImpl: okFetch, WebSocketImpl: FakeWebSocket,
  });
  await bot.join();
  const ws = FakeWebSocket.instances[0];
  ws.push(dataFrame(84, type84Payload('-1', '0922db40f87c554b2b849f')));
  const key = Buffer.from('0922db40f87c554b2b849f', 'hex');
  const plains = () => ws.sent
    .filter((f) => f[0] === 17 && f[1] === 0xcd)
    .map((f) => decodeGameplayFrame(key, f));
  return { bot, ws, plains };
}

test('movement counter defaults to ROOM_DATA recv count (ack)', async () => {
  const { bot, ws, plains } = await joinedBotWithKey();
  assert.equal(bot.recvDataCount, 1); // the type-84 frame itself
  ws.push(dataFrame(17, { walkingSpeed: 4 }));
  ws.push(dataFrame(126, new Uint8Array([2])));
  assert.equal(bot.recvDataCount, 3);
  bot.move({ position: [0, 1, 0] });
  assert.equal(decodeMovementPlain(plains().at(-1).plain).counter, 3);
  // Explicit counter still wins (captured-vector tests rely on it).
  bot.sendMovement({ position: [0, 1, 0], counter: 99 });
  assert.equal(decodeMovementPlain(plains().at(-1).plain).counter, 99);
  bot.disconnect();
});

test('join sequence: settings, one-offs, 41 chunks in captured order', async () => {
  const { bot, plains } = await joinedBotWithKey();
  assert.equal(bot.sendJoinSequence({ position: [4.5, 1, 2.5] }), true);
  assert.equal(bot.sendJoinSequence({ position: [4.5, 1, 2.5] }), false);
  const sent = plains();
  assert.deepEqual(sent.slice(0, 3).map((p) => p.plainType), [51, 56, 36]);
  assert.deepEqual([...sent[1].plain], [2, 0]);
  assert.deepEqual([...sent[2].plain], [4, 4]);
  const chunks = sent.slice(3);
  assert.equal(chunks.length, 41);
  assert.ok(chunks.every((p) => p.plainType === SEND_TYPES.CHUNK_REQUEST));
  assert.equal(decodeChunkRequestPlain(chunks[0].plain).key, '0|0|0|overworld');
  assert.equal(decodeChunkRequestPlain(chunks[0].plain).tag, '0|-1|1');
  assert.equal(decodeChunkRequestPlain(chunks[3].plain).tag, 'd');
  bot.disconnect();
});

test('movement loop ticks + periodics; walkTo/look/jump steer claimed state', async () => {
  const { bot, plains } = await joinedBotWithKey();
  bot.entities.set('-1', { type: 'Player', x: 0, y: 1, z: 0, yRotation: 0 });
  const loop = bot.startMovementLoop({ position: [0, 1, 0], tickMs: 5 });
  assert.equal(bot.startMovementLoop(), loop); // idempotent
  const kinds = plains().map((p) => p.plainType);
  assert.ok(kinds.includes(SEND_TYPES.PERIODIC_A)); // 20 at start
  assert.ok(kinds.includes(SEND_TYPES.PERIODIC_ACK)); // 42 at start
  assert.ok(kinds.includes(SEND_TYPES.MOVEMENT));

  const walk = await bot.walkTo(0, 2, { speed: 20, settleMs: 10 });
  assert.equal(walk.reached, true);
  assert.deepEqual(walk.claimed, [0, 1, 2]);
  assert.equal(walk.corrections, 0);
  const lastMove = plains().filter((p) => p.plainType === SEND_TYPES.MOVEMENT).at(-1);
  const decoded = decodeMovementPlain(lastMove.plain);
  assert.deepEqual(decoded.position, [0, 1, 2]);
  assert.equal(decoded.yaw, 0); // +z

  const look = await bot.look(Math.PI / 2, 0, { holdMs: 20 });
  assert.equal(look.yaw, Math.PI / 2);
  assert.equal(loop.state.yaw, Math.PI / 2);

  const jump = await bot.jump({ durationMs: 60, settleMs: 10 });
  assert.equal(jump.startY, 1);
  assert.equal(loop.state.position[1], 1); // landed back at base height
  assert.equal(loop.state.jump, false);

  bot.stopMovementLoop();
  assert.equal(bot._moveLoop, null);
  bot.disconnect();
});

test('type-4 correction emits, counts, and resyncs claimed position', async () => {
  const { bot, ws } = await joinedBotWithKey();
  const loop = bot.startMovementLoop({ position: [0, 1, 0], tickMs: 5, joinSequence: false });
  const payload = new Uint8Array(59);
  payload[0] = 4;
  const dv = new DataView(payload.buffer);
  dv.setFloat64(1, 4.5, true);
  dv.setFloat64(9, 1, true);
  dv.setFloat64(17, 22.415, true);
  const seen = [];
  bot.on('correction', (c) => seen.push(c));
  ws.push(dataFrame(4, payload));
  assert.equal(bot.corrections, 1);
  assert.deepEqual(seen[0].position, [4.5, 1, 22.415]);
  assert.deepEqual(loop.state.position, [4.5, 1, 22.415]);
  bot.disconnect();
  assert.equal(bot._moveLoop, null); // disconnect stops the loop
});
